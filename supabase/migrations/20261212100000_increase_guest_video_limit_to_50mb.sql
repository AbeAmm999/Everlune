alter table public.guest_photos
  drop constraint if exists guest_photos_file_size_check;

alter table public.guest_photos
  add constraint guest_photos_file_size_check
  check (file_size is null or file_size between 1 and 52428800);

update storage.buckets
set file_size_limit = 52428800
where id = 'everlune-guest-photos';
