-- 0004_storage.sql
-- Storage buckets and policies.
--
-- Path conventions:
--   avatars/{user_id}/{filename}
--   attachments/{conversation_id}/{filename}

insert into storage.buckets (id, name, public)
values
  ('avatars', 'avatars', true),
  ('attachments', 'attachments', false)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- avatars (public read, owner write)
-- ---------------------------------------------------------------------------
create policy "avatars_read_all"
on storage.objects
for select
using (bucket_id = 'avatars');

create policy "avatars_insert_own"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "avatars_update_own"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
)
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

create policy "avatars_delete_own"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.uid())::text
);

-- ---------------------------------------------------------------------------
-- attachments (private, participants of the conversation only)
-- ---------------------------------------------------------------------------
create policy "attachments_read_participants"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'attachments'
  and public.can_view_conversation(public.try_uuid((storage.foldername(name))[1]))
);

create policy "attachments_insert_participants"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'attachments'
  and public.can_view_conversation(public.try_uuid((storage.foldername(name))[1]))
);
