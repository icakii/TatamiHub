-- 2026-12-08: the Hub's logo upload uses upsert, which in Supabase Storage
-- also needs SELECT on the object (to see whether it already exists). The
-- club-assets bucket only had insert/update/delete for founders, so saving
-- branding failed with "new row violates row-level security policy".
-- The files are public anyway (public bucket); this only lets founders see
-- the rows when they upload.
drop policy if exists club_assets_admin_select on storage.objects;
create policy club_assets_admin_select on storage.objects for select to authenticated
using (bucket_id = 'club-assets' and is_platform_admin());
