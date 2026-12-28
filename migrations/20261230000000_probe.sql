-- Temporary, for the preview only: shows a caller the headers the database receives from them.
create function public.terino_probe() returns text
language sql stable set search_path = '' as $$ select current_setting('request.headers', true) $$;
grant execute on function public.terino_probe() to anon;
