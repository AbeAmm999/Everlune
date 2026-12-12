alter table public.guest_photos
  add column if not exists file_name text;

alter table public.guest_photos
  drop constraint if exists guest_photos_media_type_check;

alter table public.guest_photos
  add constraint guest_photos_media_type_check
  check (media_type in ('image', 'video', 'audio', 'file'));

update storage.buckets
set allowed_mime_types = null
where id = 'everlune-guest-photos';
