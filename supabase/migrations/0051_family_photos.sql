-- 2026-12-08: students and parents set the photo themselves (tap the circle
-- in the profile). Only for their own members rows, only in that member's
-- folder: member-photos/<club_id>/<member_id>/<file>.

drop policy if exists member_photos_family_write on storage.objects;
create policy member_photos_family_write on storage.objects for insert to authenticated
with check (
  bucket_id = 'member-photos'
  and exists (
    select 1 from members m
    where m.id::text = (storage.foldername(name))[2]
      and m.club_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid()
  )
);

drop policy if exists member_photos_family_delete on storage.objects;
create policy member_photos_family_delete on storage.objects for delete to authenticated
using (
  bucket_id = 'member-photos'
  and exists (
    select 1 from members m
    where m.id::text = (storage.foldername(name))[2]
      and m.club_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid()
  )
);

-- Points the member at the new photo. Families can't update members rows
-- directly, so this only touches photo_path, only for their own row, and only
-- with a file from that member's own folder. Returns the old path to clean up.
create or replace function set_my_member_photo(p_member_id uuid, p_path text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_club uuid;
  v_old text;
begin
  select club_id, photo_path into v_club, v_old from members where id = p_member_id and user_id = auth.uid();
  if v_club is null then
    raise exception 'not allowed';
  end if;
  if p_path is not null and p_path not like v_club::text || '/' || p_member_id::text || '/%' then
    raise exception 'bad path';
  end if;
  update members set photo_path = p_path where id = p_member_id;
  return v_old;
end;
$$;

revoke execute on function set_my_member_photo(uuid, text) from public, anon;
grant execute on function set_my_member_photo(uuid, text) to authenticated;
