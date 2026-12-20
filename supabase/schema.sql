-- Glow Club database. Paste this whole file into Supabase: SQL Editor -> New query -> Run.
-- Everything the app saves lives in one table of JSON documents, addressed by a path
-- such as "posts/abc123" or "profiles/<user id>".

create table if not exists public.docs (
  path       text primary key,
  col        text not null,                       -- the path without its last part, e.g. "posts"
  owner      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  private    boolean not null default false,      -- rows under data/users/<id>/ are only for that person
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists docs_col_idx on public.docs (col, updated_at desc);

alter table public.docs enable row level security;
alter table public.docs replica identity full;

-- Who may do what:
--  * Signed-in club members read everything except other people's private rows.
--  * Private rows (data/users/<id>/...) can only be read or written by <id>.
--  * Profiles can only be written by their own person.
--  * Anyone signed in can update shared rows (that is how reactions, comments, RSVPs and challenge joins work).
--  * Only the person who created a row can delete it.
create or replace function public.can_touch(p_path text) returns boolean
language sql stable as $$
  select case
    when p_path like 'data/users/%' then p_path like 'data/users/' || auth.uid()::text || '/%'
    when p_path like 'profiles/%'   then p_path = 'profiles/' || auth.uid()::text
    else true end
$$;

drop policy if exists docs_read on public.docs;
create policy docs_read on public.docs for select to authenticated
  using (not private or owner = auth.uid());

drop policy if exists docs_insert on public.docs;
create policy docs_insert on public.docs for insert to authenticated
  with check (owner = auth.uid() and public.can_touch(path) and private = (path like 'data/users/%'));

drop policy if exists docs_update on public.docs;
create policy docs_update on public.docs for update to authenticated
  using (public.can_touch(path) and (not private or owner = auth.uid()))
  with check (public.can_touch(path));

drop policy if exists docs_delete on public.docs;
create policy docs_delete on public.docs for delete to authenticated
  using (owner = auth.uid());

-- Merge a patch into a document (nested objects merge, everything else replaces),
-- so two friends reacting at the same moment don't overwrite each other.
create or replace function public.jsonb_deep_merge(a jsonb, b jsonb) returns jsonb
language plpgsql immutable as $$
declare k text; v jsonb; r jsonb := coalesce(a, '{}'::jsonb);
begin
  if jsonb_typeof(a) is distinct from 'object' or jsonb_typeof(b) is distinct from 'object' then return b; end if;
  for k, v in select * from jsonb_each(b) loop
    if jsonb_typeof(v) = 'object' and jsonb_typeof(r -> k) = 'object'
      then r := jsonb_set(r, array[k], public.jsonb_deep_merge(r -> k, v));
      else r := jsonb_set(r, array[k], v);
    end if;
  end loop;
  return r;
end $$;

create or replace function public.doc_merge(p_path text, p_patch jsonb) returns jsonb
language plpgsql security invoker as $$
declare result jsonb;
begin
  update public.docs set data = public.jsonb_deep_merge(data, p_patch), updated_at = now()
    where path = p_path returning data into result;
  if result is null then raise exception 'document % not found', p_path using errcode = '42501'; end if;
  return result;
end $$;

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists docs_touch on public.docs;
create trigger docs_touch before update on public.docs for each row execute function public.touch_updated_at();

-- Let signed-in members use the table and the merge function.
grant select, insert, update, delete on public.docs to authenticated;
grant execute on function public.doc_merge(text, jsonb), public.jsonb_deep_merge(jsonb, jsonb), public.can_touch(text) to authenticated;

-- Live updates in the app.
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- Photo storage: a public "photos" bucket. Each person uploads into a folder named after their id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 8388608, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

drop policy if exists photos_upload on storage.objects;
create policy photos_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists photos_delete on storage.objects;
create policy photos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and owner = auth.uid());
