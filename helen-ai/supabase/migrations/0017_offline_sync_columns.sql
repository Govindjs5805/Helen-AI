alter table public.documents
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists deleted_at timestamptz null;

alter table public.student_activity
  add column if not exists id uuid not null default gen_random_uuid(),
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists deleted_at timestamptz null;

create unique index if not exists student_activity_id_uidx
  on public.student_activity (id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists documents_set_updated_at on public.documents;
create trigger documents_set_updated_at
  before insert or update on public.documents
  for each row execute function public.set_updated_at();

drop trigger if exists student_activity_set_updated_at on public.student_activity;
create trigger student_activity_set_updated_at
  before insert or update on public.student_activity
  for each row execute function public.set_updated_at();
