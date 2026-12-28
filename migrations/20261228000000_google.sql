-- Signing in with Google. A Google account has a real address and name, which friends must
-- never see, so its player picks a username before getting a row. Username-and-password
-- players still take theirs from the made-up address, as before.

create or replace function public.terino_join() returns void
language plpgsql security definer set search_path = '' as $$
declare
  address text := (select u.email from auth."user" u where u.id = auth.uid());
begin
  if exists (select 1 from public.terino_players p where p.id = auth.uid()) then return; end if;
  if split_part(address, '@', 2) is distinct from 'players.set-roguelike.amplify.app' then
    raise exception 'Pick a username first.';
  end if;
  insert into public.terino_players (id, name) values (auth.uid(), split_part(address, '@', 1))
  on conflict (id) do nothing;
exception when unique_violation then
  raise exception 'That username is taken.';
end $$;

-- The signed-in player's username, or null if they haven't picked one.
create function public.terino_me() returns text
language sql stable security definer set search_path = '' as $$
  select p.name from public.terino_players p where p.id = auth.uid();
$$;

create function public.terino_claim(name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first.'; end if;
  if terino_claim.name !~ '^[a-z0-9_]{3,14}$' then
    raise exception 'Usernames are 3 to 14 letters, numbers or _.';
  end if;
  -- A password account owns its username even before its row is made.
  if exists (select 1 from auth."user" u
    where u.email = terino_claim.name || '@players.set-roguelike.amplify.app' and u.id <> auth.uid()) then
    raise exception 'That username is taken.';
  end if;
  insert into public.terino_players (id, name) values (auth.uid(), terino_claim.name)
  on conflict (id) do nothing;
exception when unique_violation then
  raise exception 'That username is taken.';
end $$;

-- Asked before making a password account, so nobody ends up with an account whose name a
-- Google player already holds. It tells a visitor no more than trying to sign up would.
create function public.terino_name_free(name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.terino_players p where p.name = terino_name_free.name);
$$;

revoke execute on function public.terino_me(), public.terino_claim(text), public.terino_name_free(text) from public, anon;
grant execute on function public.terino_me(), public.terino_claim(text) to authenticated;
grant execute on function public.terino_name_free(text) to anon, authenticated;
