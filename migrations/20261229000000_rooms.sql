-- Group games on separate phones. Nobody needs an account: a game is reached by its
-- unguessable code, and each seat proves itself with the token it was given on joining.
--
-- The tables are closed to the data API. The only way in is the functions below.
-- Each phone works out its own turns and reports where it stands, so these hold only
-- what the others need to see, plus the tricks waiting to land.

create table public.terino_rooms (
  code text primary key,
  setup jsonb not null check (octet_length(setup::text) <= 500),
  started boolean not null default false,
  touched timestamptz not null default now()
);

create table public.terino_seats (
  code text not null references public.terino_rooms on delete cascade,
  seat int not null,
  token uuid not null default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 14),
  state jsonb check (octet_length(state::text) <= 4000),
  hex jsonb,
  hexes int not null default 0,
  gone boolean not null default false,
  seen timestamptz not null default now(),
  primary key (code, seat)
);

alter table public.terino_rooms enable row level security;
alter table public.terino_seats enable row level security;
revoke all on public.terino_rooms, public.terino_seats from anon, authenticated;

-- Internal: the caller's seat, or an error if the game is over and gone.
create function public.terino_seat(code text, token uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare mine int;
begin
  select s.seat into mine from public.terino_seats s join public.terino_rooms r on r.code = s.code
  where s.code = terino_seat.code and s.token = terino_seat.token and r.touched > now() - interval '3 hours';
  if mine is null then raise exception 'That game has ended.'; end if;
  return mine;
end $$;

create function public.terino_room_new(name text, setup jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  fresh text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  key uuid;
begin
  -- Old games are cleared as new ones are made, so nothing needs a schedule.
  delete from public.terino_rooms r where r.touched < now() - interval '3 hours';
  if (select count(*) from public.terino_rooms) >= 500 then
    raise exception 'Too many games right now. Try again later.';
  end if;
  insert into public.terino_rooms (code, setup) values (fresh, terino_room_new.setup);
  insert into public.terino_seats (code, seat, name)
  values (fresh, 0, trim(terino_room_new.name)) returning terino_seats.token into key;
  return jsonb_build_object('code', fresh, 'token', key, 'seat', 0);
end $$;

create function public.terino_room_join(code text, name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  room public.terino_rooms;
  free int;
  key uuid;
begin
  -- The lock makes two phones joining at once take different seats.
  select * into room from public.terino_rooms r
  where r.code = terino_room_join.code and r.touched > now() - interval '3 hours' for update;
  if room.code is null then raise exception 'That game has ended.'; end if;
  if room.started then raise exception 'That game has already started.'; end if;
  select min(n) into free from generate_series(0, 4) n
  where not exists (select 1 from public.terino_seats s where s.code = room.code and s.seat = n);
  if free is null then raise exception 'That game is full.'; end if;
  insert into public.terino_seats (code, seat, name)
  values (room.code, free, trim(terino_room_join.name)) returning terino_seats.token into key;
  return jsonb_build_object('code', room.code, 'token', key, 'seat', free);
end $$;

-- Each phone calls this every couple of seconds: it reports its own player and hears
-- about everyone else. `took` is the number of a trick that has now landed.
create function public.terino_room_sync(code text, token uuid, state jsonb default null, took int default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  mine int := public.terino_seat(terino_room_sync.code, terino_room_sync.token);
begin
  update public.terino_seats s set seen = now(),
    state = coalesce(terino_room_sync.state, s.state),
    hex = case when (s.hex->>'n')::int = terino_room_sync.took then null else s.hex end
  where s.code = terino_room_sync.code and s.seat = mine;
  update public.terino_rooms r set touched = now()
  where r.code = terino_room_sync.code and r.touched < now() - interval '1 minute';
  return (select jsonb_build_object(
    'setup', r.setup,
    'started', r.started,
    'players', (select jsonb_agg(jsonb_build_object(
        'seat', s.seat, 'name', s.name, 'state', s.state, 'gone', s.gone, 'hexed', s.hex is not null,
        'idle', floor(extract(epoch from now() - s.seen))::int) order by s.seat)
      from public.terino_seats s where s.code = r.code),
    'hex', (select s.hex from public.terino_seats s where s.code = r.code and s.seat = mine))
    from public.terino_rooms r where r.code = terino_room_sync.code);
end $$;

-- Whoever holds the lowest seat starts the game.
create function public.terino_room_start(code text, token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  mine int := public.terino_seat(terino_room_start.code, terino_room_start.token);
begin
  perform 1 from public.terino_rooms r where r.code = terino_room_start.code for update;
  if mine <> (select min(s.seat) from public.terino_seats s where s.code = terino_room_start.code) then
    raise exception 'Only the host can start.';
  end if;
  if (select count(*) from public.terino_seats s where s.code = terino_room_start.code) < 2 then
    raise exception 'Wait for someone to join.';
  end if;
  update public.terino_rooms r set started = true, touched = now() where r.code = terino_room_start.code;
end $$;

-- One trick at a time can be waiting for a player. False means one already is.
create function public.terino_room_trick(code text, token uuid, target int, trick text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  mine int := public.terino_seat(terino_room_trick.code, terino_room_trick.token);
begin
  if terino_room_trick.trick not in ('mud', 'leash', 'chew') or terino_room_trick.target = mine then
    return false;
  end if;
  update public.terino_seats s set hexes = s.hexes + 1,
    hex = jsonb_build_object('id', terino_room_trick.trick, 'from', mine, 'n', s.hexes + 1)
  where s.code = terino_room_trick.code and s.seat = terino_room_trick.target and s.hex is null and not s.gone;
  return found;
end $$;

-- Before the start a leaver frees the seat. After it, they stay listed as gone.
create function public.terino_room_leave(code text, token uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  mine int := public.terino_seat(terino_room_leave.code, terino_room_leave.token);
begin
  if (select r.started from public.terino_rooms r where r.code = terino_room_leave.code for update) then
    update public.terino_seats s set gone = true where s.code = terino_room_leave.code and s.seat = mine;
  else
    delete from public.terino_seats s where s.code = terino_room_leave.code and s.seat = mine;
    delete from public.terino_rooms r where r.code = terino_room_leave.code
      and not exists (select 1 from public.terino_seats s where s.code = r.code);
  end if;
end $$;

-- Lets the others finish without a phone that has been silent for two minutes.
create function public.terino_room_drop(code text, token uuid, target int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public.terino_seat(terino_room_drop.code, terino_room_drop.token);
  update public.terino_seats s set gone = true
  where s.code = terino_room_drop.code and s.seat = terino_room_drop.target
    and s.seen < now() - interval '2 minutes';
end $$;

revoke execute on function public.terino_seat(text, uuid), public.terino_room_new(text, jsonb),
  public.terino_room_join(text, text), public.terino_room_sync(text, uuid, jsonb, int),
  public.terino_room_start(text, uuid), public.terino_room_trick(text, uuid, int, text),
  public.terino_room_leave(text, uuid), public.terino_room_drop(text, uuid, int) from public, anon, authenticated;
grant execute on function public.terino_room_new(text, jsonb),
  public.terino_room_join(text, text), public.terino_room_sync(text, uuid, jsonb, int),
  public.terino_room_start(text, uuid), public.terino_room_trick(text, uuid, int, text),
  public.terino_room_leave(text, uuid), public.terino_room_drop(text, uuid, int) to anon, authenticated;
