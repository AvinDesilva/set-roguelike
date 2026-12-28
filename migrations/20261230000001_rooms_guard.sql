-- Stops one network from using up the limit on group games. Starting a game still needs
-- no sign-in.

drop function if exists public.terino_probe(); -- used once, to choose the header below

-- Who opened the game: a hash of their network's address, never the address itself.
alter table public.terino_rooms add column origin text;
create index terino_rooms_origin on public.terino_rooms (origin);

-- Internal. CloudFront, in front of the backend, sets this header itself and replaces
-- anything a caller sends under the same name. One IPv6 customer has a whole /64 of
-- addresses, so those count as one.
create function public.terino_origin() returns text
language plpgsql stable security definer set search_path = '' as $$
declare
  seen text := nullif(current_setting('request.headers', true), '')::json->>'cloudfront-viewer-address';
  address inet;
begin
  address := translate(regexp_replace(seen, ':[0-9]+$', ''), '[]', '')::inet;
  if family(address) = 6 then address := network(set_masklen(address, 64)); end if;
  return md5(host(address));
exception when invalid_text_representation then
  return md5(seen);
end $$;
revoke execute on function public.terino_origin() from public, anon, authenticated;

create or replace function public.terino_room_new(name text, setup jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  fresh text := substr(replace(gen_random_uuid()::text, '-', ''), 1, 12);
  caller text := public.terino_origin();
  key uuid;
begin
  delete from public.terino_rooms r where r.touched < now() - interval '3 hours'
    or (not r.started and r.touched < now() - interval '30 minutes');
  -- Without the lock, requests sent all at once would each count before any had landed.
  perform pg_advisory_xact_lock(hashtext(caller));
  if (select count(*) from public.terino_rooms r where r.origin = caller) >= 20 then
    raise exception 'Too many games from your network. Try again later.';
  end if;
  if (select count(*) from public.terino_rooms) >= 2000 then
    raise exception 'Too many games right now. Try again later.';
  end if;
  insert into public.terino_rooms (code, setup, origin) values (fresh, terino_room_new.setup, caller);
  insert into public.terino_seats (code, seat, name)
  values (fresh, 0, trim(terino_room_new.name)) returning terino_seats.token into key;
  return jsonb_build_object('code', fresh, 'token', key, 'seat', 0);
end $$;
