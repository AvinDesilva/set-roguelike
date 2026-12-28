-- Fixes to group games. The first file has already run on the preview, so they go here.

-- A trick is refused, and so refunded, once its target can't take another turn.
create or replace function public.terino_room_trick(code text, token uuid, target int, trick text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  mine int := public.terino_seat(terino_room_trick.code, terino_room_trick.token);
begin
  if terino_room_trick.trick not in ('mud', 'leash', 'chew') or terino_room_trick.target = mine then
    return false;
  end if;
  update public.terino_seats s set hexes = s.hexes + 1,
    hex = jsonb_build_object('id', terino_room_trick.trick, 'from', mine, 'n', s.hexes + 1)
  where s.code = terino_room_trick.code and s.seat = terino_room_trick.target and s.hex is null and not s.gone
    and s.state->>'done' is distinct from 'true' and s.state->>'hearts' is distinct from '0';
  return found;
end $$;

-- A lobby nobody has been in for half an hour is cleared too, so abandoned or made-up
-- games can't hold the limit for long.
create or replace function public.terino_room_new(name text, setup jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  fresh text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  key uuid;
begin
  delete from public.terino_rooms r where r.touched < now() - interval '3 hours'
    or (not r.started and r.touched < now() - interval '30 minutes');
  if (select count(*) from public.terino_rooms) >= 500 then
    raise exception 'Too many games right now. Try again later.';
  end if;
  insert into public.terino_rooms (code, setup) values (fresh, terino_room_new.setup);
  insert into public.terino_seats (code, seat, name)
  values (fresh, 0, trim(terino_room_new.name)) returning terino_seats.token into key;
  return jsonb_build_object('code', fresh, 'token', key, 'seat', 0);
end $$;
