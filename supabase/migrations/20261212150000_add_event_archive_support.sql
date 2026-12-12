alter table public.events add column if not exists archived_at timestamptz null;
create index if not exists events_owner_archived_created_idx on public.events (owner_id, archived_at, created_at desc);
