-- Terino's accounts, friends and best scores. Safe to run in a project shared with another
-- app: everything is named terino_*, and nothing outside those names is touched.
--
-- The tables are closed to the API. The only way in is the functions below, each of which
-- works from the signed-in player's own id.
-- Also needed once, in the dashboard: Authentication > Providers > Email > turn off
-- "Confirm email" (usernames stand in for addresses, so there is nothing to confirm).

create table public.terino_players (
  id uuid primary key references auth.users on delete cascade,
  name text not null unique check (name ~ '^[a-z0-9_]{3,14}$')
);

-- `sender` asked; `receiver` has said yes once `accepted` is true.
create table public.terino_friends (
  sender uuid not null references public.terino_players on delete cascade,
  receiver uuid not null references public.terino_players on delete cascade,
  accepted boolean not null default false,
  primary key (sender, receiver),
  check (sender <> receiver)
);
create index terino_friends_receiver on public.terino_friends (receiver);
create unique index terino_friends_pair on public.terino_friends (least(sender, receiver), greatest(sender, receiver));

-- One best solo run per player per setup. The score cap is far above real play.
create table public.terino_scores (
  player uuid not null references public.terino_players on delete cascade,
  floors smallint not null check (floors in (8, 12, 16)),
  mode text not null check (mode in ('classic', 'strict')),
  secs smallint not null check (secs in (30, 60, 90)),
  score integer not null check (score >= 0 and score <= floors * 1500),
  cleared boolean not null,
  primary key (player, floors, mode, secs)
);

alter table public.terino_players enable row level security;
alter table public.terino_friends enable row level security;
alter table public.terino_scores enable row level security;
revoke all on public.terino_players, public.terino_friends, public.terino_scores from anon, authenticated;

create function public.terino_join() returns void
language plpgsql security definer set search_path = '' as $$
declare
  address text := auth.jwt() ->> 'email';
begin
  if split_part(address, '@', 2) <> 'players.set-roguelike.amplify.app' then
    raise exception 'Not a Terino account.';
  end if;
  insert into public.terino_players (id, name) values (auth.uid(), split_part(address, '@', 1))
  on conflict (id) do nothing;
end $$;

create function public.terino_submit(floors int, mode text, secs int, score int, cleared boolean) returns void
language sql security definer set search_path = '' as $$
  insert into public.terino_scores as s (player, floors, mode, secs, score, cleared)
  values (auth.uid(), $1, $2, $3, $4, $5)
  on conflict (player, floors, mode, secs) do update set score = excluded.score, cleared = excluded.cleared
  where excluded.score > s.score;
$$;

-- The signed-in player's best for one setup, and their friends'.
create function public.terino_board(floors int, mode text, secs int)
returns table (name text, score int, cleared boolean, me boolean)
language sql stable security definer set search_path = '' as $$
  select p.name, s.score, s.cleared, p.id = auth.uid()
  from public.terino_scores s join public.terino_players p on p.id = s.player
  where s.floors = $1 and s.mode = $2 and s.secs = $3
    and (s.player = auth.uid() or exists (
      select 1 from public.terino_friends f where f.accepted
        and ((f.sender = auth.uid() and f.receiver = s.player) or (f.receiver = auth.uid() and f.sender = s.player))))
  order by s.score desc, p.name;
$$;

-- state: 'friend', 'asked' (they want to add you) or 'sent' (waiting on them).
create function public.terino_friends() returns table (id uuid, name text, state text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, case when f.accepted then 'friend' when f.receiver = auth.uid() then 'asked' else 'sent' end
  from public.terino_friends f
  join public.terino_players p on p.id = case when f.sender = auth.uid() then f.receiver else f.sender end
  where auth.uid() in (f.sender, f.receiver)
  order by p.name;
$$;

-- Returns 'sent', or 'friend' when they had already asked you.
create function public.terino_add(name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  other uuid;
  done boolean;
begin
  select p.id into other from public.terino_players p where p.name = terino_add.name;
  if other is null then raise exception 'No player by that name.'; end if;
  if other = auth.uid() then raise exception 'That’s you.'; end if;
  update public.terino_friends f set accepted = true where f.sender = other and f.receiver = auth.uid();
  if found then return 'friend'; end if;
  if (select count(*) from public.terino_friends f where f.sender = auth.uid() and not f.accepted) >= 50 then
    raise exception 'Too many requests still waiting.';
  end if;
  insert into public.terino_friends (sender, receiver) values (auth.uid(), other) on conflict do nothing;
  select f.accepted into done from public.terino_friends f where f.sender = auth.uid() and f.receiver = other;
  return case when done then 'friend' else 'sent' end;
end $$;

create function public.terino_accept(other uuid) returns void
language sql security definer set search_path = '' as $$
  update public.terino_friends set accepted = true where sender = $1 and receiver = auth.uid();
$$;

-- Declines, cancels or unfriends.
create function public.terino_remove(other uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.terino_friends
  where (sender = auth.uid() and receiver = $1) or (receiver = auth.uid() and sender = $1);
$$;

revoke execute on function public.terino_join(), public.terino_submit(int, text, int, int, boolean),
  public.terino_board(int, text, int), public.terino_friends(), public.terino_add(text),
  public.terino_accept(uuid), public.terino_remove(uuid) from public, anon;
grant execute on function public.terino_join(), public.terino_submit(int, text, int, int, boolean),
  public.terino_board(int, text, int), public.terino_friends(), public.terino_add(text),
  public.terino_accept(uuid), public.terino_remove(uuid) to authenticated;
