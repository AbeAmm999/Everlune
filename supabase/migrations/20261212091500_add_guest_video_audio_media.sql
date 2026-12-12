alter table public.guest_photos
  add column if not exists media_type text not null default 'image',
  add column if not exists content_type text,
  add column if not exists file_size bigint;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'guest_photos_media_type_check'
      and conrelid = 'public.guest_photos'::regclass
  ) then
    alter table public.guest_photos
      add constraint guest_photos_media_type_check
      check (media_type in ('image', 'video', 'audio'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'guest_photos_file_size_check'
      and conrelid = 'public.guest_photos'::regclass
  ) then
    alter table public.guest_photos
      add constraint guest_photos_file_size_check
      check (file_size is null or file_size between 1 and 15728640);
  end if;
end $$;

update storage.buckets
set file_size_limit = 15728640,
    allowed_mime_types = array[
      'image/jpeg','image/png','image/webp',
      'video/mp4','video/webm',
      'audio/webm','audio/mp4','audio/mpeg','audio/ogg','audio/wav','audio/aac'
    ]
where id = 'everlune-guest-photos';
