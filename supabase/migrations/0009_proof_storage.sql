-- Payment proofs and maintenance photos go to Storage (private bucket) instead of big data-URL columns.
alter table public.payment_requests add column if not exists proof_path text;
alter table public.maintenance_tickets add column if not exists photo_path text;

-- {building}/_proofs/{unit}/{file}: a resident uploads/reads only their own unit's folder; admins and auditors read all.
create policy "members upload own unit proofs" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'attachments' and (storage.foldername(name))[2] = '_proofs'
    and public.is_member_of(((storage.foldername(name))[1])::uuid)
    and (public.is_admin_of(((storage.foldername(name))[1])::uuid)
         or (storage.foldername(name))[3] = public.my_unit(((storage.foldername(name))[1])::uuid))
  );
create policy "read unit proofs" on storage.objects for select to authenticated
  using (
    bucket_id = 'attachments' and (storage.foldername(name))[2] = '_proofs'
    and (public.can_inspect(((storage.foldername(name))[1])::uuid)
         or (public.is_member_of(((storage.foldername(name))[1])::uuid)
             and (storage.foldername(name))[3] = public.my_unit(((storage.foldername(name))[1])::uuid)))
  );

-- {building}/_tickets/{file}: any member can attach a photo to a ticket; all members can see ticket photos.
create policy "members upload ticket photos" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'attachments' and (storage.foldername(name))[2] = '_tickets'
    and public.is_member_of(((storage.foldername(name))[1])::uuid)
  );
create policy "members read ticket photos" on storage.objects for select to authenticated
  using (
    bucket_id = 'attachments' and (storage.foldername(name))[2] = '_tickets'
    and public.is_member_of(((storage.foldername(name))[1])::uuid)
  );
