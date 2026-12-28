-- Shows a caller the headers the database receives from them. It was used on the preview to
-- choose a header, and the next file removes it. It stays because the preview has run it.
create function public.terino_probe() returns text
language sql stable set search_path = '' as $$ select current_setting('request.headers', true) $$;
grant execute on function public.terino_probe() to anon;
