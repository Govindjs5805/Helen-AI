begin;

do $$
declare
  v_owner oid;
  v_definer_count integer;
begin
  if current_user <> 'postgres'
    or not exists (
      select 1 from pg_catalog.pg_roles
      where rolname = current_user and rolsuper
    ) then
    raise exception 'Migration must run as the trusted postgres superuser';
  end if;

  select oid into v_owner
  from pg_catalog.pg_roles
  where rolname = 'admin_security_owner'
    and not rolsuper
    and not rolcanlogin
    and not rolinherit
    and not rolbypassrls;
  if v_owner is null then
    raise exception 'The Phase 4 admin security owner is missing or unsafe';
  end if;
  if not exists (
    select 1
    from pg_catalog.pg_constraint c
    where c.conrelid = 'public.platform_admin_grants'::pg_catalog.regclass
      and c.conname = 'platform_admin_grants_permission_check'
      and c.convalidated
      and pg_catalog.pg_get_constraintdef(c.oid) like '%platform.dashboard.read%'
  ) or not exists (
    select 1
    from pg_catalog.pg_constraint c
    where c.conrelid = 'public.platform_admin_change_requests'::pg_catalog.regclass
      and c.conname = 'platform_admin_change_requests_permission_check'
      and c.convalidated
      and pg_catalog.pg_get_constraintdef(c.oid) like '%platform.dashboard.read%'
  ) then
    raise exception 'Apply and validate the Phase 5 permission extension first';
  end if;
end
$$;

alter table public.platform_admin_grants
  drop constraint platform_admin_grants_permission_check;
alter table public.platform_admin_grants
  add constraint platform_admin_grants_permission_check
  check (permission in (
    'platform.control.grant',
    'platform.control.revoke',
    'platform.control.approve',
    'platform.audit.read',
    'platform.metrics.read',
    'platform.dashboard.read',
    'platform.teacher_verification.review',
    'platform.institution.review',
    'platform.institution.admin.manage'
  ));

alter table public.platform_admin_change_requests
  drop constraint platform_admin_change_requests_permission_check;
alter table public.platform_admin_change_requests
  add constraint platform_admin_change_requests_permission_check
  check (permission in (
    'platform.control.grant',
    'platform.control.revoke',
    'platform.control.approve',
    'platform.audit.read',
    'platform.metrics.read',
    'platform.dashboard.read',
    'platform.teacher_verification.review',
    'platform.institution.review',
    'platform.institution.admin.manage'
  ));

create or replace function public.request_platform_admin_change(
  p_target_user_id uuid,
  p_change_type text,
  p_permission text,
  p_reason text,
  p_correlation_id uuid default gen_random_uuid()
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_request_id uuid;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('platform_admin_control'));
  if v_actor is null then
    perform public.log_admin_security_denial(
      'change_request', null, p_target_user_id, null, 'missing_identity', p_correlation_id
    );
    raise exception 'authentication required';
  end if;
  if p_target_user_id is null
    or nullif(pg_catalog.btrim(p_reason), '') is null
    or pg_catalog.length(p_reason) > 500
    or p_reason ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    perform public.log_admin_security_denial(
      'change_request', v_actor, p_target_user_id, null, 'invalid_request_fields',
      p_correlation_id
    );
    raise exception 'target and a concise request reason are required';
  end if;
  if p_permission is null or p_permission not in (
    'platform.control.grant',
    'platform.control.revoke',
    'platform.control.approve',
    'platform.audit.read',
    'platform.metrics.read',
    'platform.dashboard.read',
    'platform.teacher_verification.review',
    'platform.institution.review',
    'platform.institution.admin.manage'
  ) then
    perform public.log_admin_security_denial(
      'change_request', v_actor, p_target_user_id, null, 'invalid_permission', p_correlation_id
    );
    raise exception 'permission is not allowlisted';
  end if;
  if v_actor = p_target_user_id then
    perform public.log_admin_security_denial(
      'change_request', v_actor, p_target_user_id, p_permission, 'self_target', p_correlation_id
    );
    raise exception 'self-targeted privilege changes are denied';
  end if;
  if p_change_type is null or p_change_type not in (
    'grant_permission', 'appointment', 'sensitive_permission_change', 'revoke_permission'
  ) then
    perform public.log_admin_security_denial(
      'change_request', v_actor, p_target_user_id, p_permission, 'invalid_change_type',
      p_correlation_id
    );
    raise exception 'invalid change type';
  end if;
  if p_change_type = 'revoke_permission' then
    if not public.has_fresh_platform_permission('platform.control.revoke') then
      perform public.log_admin_security_denial(
        'change_request', v_actor, p_target_user_id, p_permission,
        'fresh_mfa_or_revoke_permission_denied', p_correlation_id
      );
      raise exception 'fresh MFA required';
    end if;
  else
    if not public.has_fresh_platform_permission('platform.control.grant') then
      perform public.log_admin_security_denial(
        'change_request', v_actor, p_target_user_id, p_permission,
        'fresh_mfa_or_grant_permission_denied', p_correlation_id
      );
      raise exception 'fresh MFA required';
    end if;
  end if;

  insert into public.platform_admin_change_requests
    (requester_user_id, target_user_id, change_type, permission, request_reason)
  values (v_actor, p_target_user_id, p_change_type, p_permission, p_reason)
  returning request_id into v_request_id;

  insert into public.admin_audit_log
    (action, actor_user_id, target_user_id, permission, reason, correlation_id)
  values ('approval_requested', v_actor, p_target_user_id, p_permission, p_reason, p_correlation_id);

  return v_request_id;
end;
$$;

alter function public.request_platform_admin_change(uuid, text, text, text, uuid)
  owner to admin_security_owner;
revoke all on function public.request_platform_admin_change(uuid, text, text, text, uuid)
  from public, anon, authenticated, service_role, authenticator;
grant execute on function public.request_platform_admin_change(uuid, text, text, text, uuid)
  to authenticated;

create table public.institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 2 and 200),
  institution_type text not null
    check (institution_type in ('school', 'college', 'university', 'organization', 'other')),
  location text not null check (length(trim(location)) between 2 and 500),
  contact_name text not null check (length(trim(contact_name)) between 1 and 160),
  contact_email text not null
    check (length(trim(contact_email)) between 5 and 254)
    check (contact_email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  contact_phone text not null check (length(trim(contact_phone)) between 5 and 40),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'suspended')),
  submitted_by uuid not null references auth.users(id) on delete restrict,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  decision_reason text,
  check (
    (status = 'pending' and decided_by is null and decided_at is null and decision_reason is null)
    or (status <> 'pending' and decided_by is not null and decided_at is not null
      and nullif(trim(decision_reason), '') is not null)
  )
);
create unique index institutions_active_identity_uidx
  on public.institutions (pg_catalog.lower(name), pg_catalog.lower(location))
  where status <> 'rejected';

alter table public.teacher_profiles
  add column verification_status text not null default 'pending'
    check (verification_status in ('pending', 'approved', 'rejected', 'suspended')),
  add column institution_id uuid references public.institutions(id) on delete set null,
  add column verification_reason text,
  add column verification_updated_at timestamptz not null default now();

create table public.teacher_verification_applications (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references auth.users(id) on delete restrict,
  institution_id uuid references public.institutions(id) on delete set null,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  status text not null default 'draft' check (status in ('draft', 'pending', 'approved', 'rejected')),
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewer_user_id uuid references auth.users(id) on delete set null,
  decision_reason text,
  check (
    (status in ('draft', 'pending') and reviewed_at is null)
    or (status in ('approved', 'rejected') and reviewed_at is not null)
  )
);
create unique index teacher_verification_one_pending_application
  on public.teacher_verification_applications (teacher_id)
  where status = 'pending';
create index teacher_verification_application_queue_idx
  on public.teacher_verification_applications (status, submitted_at desc);
create index teacher_verification_institution_idx
  on public.teacher_verification_applications (institution_id, status);

create table public.institution_admins (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  assigned_by uuid not null references auth.users(id) on delete restrict,
  assigned_at timestamptz not null default now(),
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text,
  check (
    (revoked_at is null and revoked_by is null and revoke_reason is null)
    or (revoked_at is not null and revoked_by is not null
      and nullif(trim(revoke_reason), '') is not null)
  )
);
create unique index institution_admins_one_active_assignment
  on public.institution_admins (institution_id, user_id)
  where revoked_at is null;
create index institution_admins_user_idx
  on public.institution_admins (user_id, institution_id)
  where revoked_at is null;
create table public.institution_admin_change_requests (
  request_id uuid primary key
    references public.platform_admin_change_requests(request_id) on delete restrict,
  institution_id uuid not null references public.institutions(id) on delete restrict,
  target_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('assign', 'revoke')),
  created_at timestamptz not null default now()
);
create index institution_admin_change_requests_institution_idx
  on public.institution_admin_change_requests (institution_id, action, created_at desc);
create index teacher_profiles_institution_verification_idx
  on public.teacher_profiles (institution_id, verification_status, id)
  where institution_id is not null;

create table public.institution_teacher_invitations (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete restrict,
  recipient_email text not null check (length(trim(recipient_email)) between 5 and 254),
  token_hash text not null unique,
  invited_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_by uuid references auth.users(id) on delete set null,
  accepted_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  check (expires_at > created_at),
  check ((accepted_at is null) = (accepted_by is null)),
  check ((revoked_at is null) = (revoked_by is null))
);
create index institution_teacher_invites_lookup_idx
  on public.institution_teacher_invitations (token_hash, expires_at)
  where accepted_at is null and revoked_at is null;
create index institution_teacher_invites_institution_idx
  on public.institution_teacher_invitations (institution_id, created_at desc);

create table public.verification_documents (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('teacher_application', 'institution')),
  owner_id uuid not null,
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  object_path text not null unique,
  original_filename text not null check (length(trim(original_filename)) between 1 and 180),
  content_type text not null check (
    content_type in ('application/pdf', 'image/jpeg', 'image/png')
  ),
  byte_size integer not null check (byte_size between 1 and 10485760),
  created_at timestamptz not null default now()
);
create index verification_documents_owner_idx
  on public.verification_documents (owner_type, owner_id, created_at);

create table public.verification_audit_log (
  id bigint generated always as identity primary key,
  actor_user_id uuid references auth.users(id) on delete set null,
  target_type text not null check (
    target_type in ('teacher', 'teacher_application', 'institution', 'institution_admin', 'document')
  ),
  target_id uuid,
  action text not null check (length(trim(action)) between 2 and 80),
  previous_status text,
  new_status text,
  reason text not null check (length(trim(reason)) between 2 and 500),
  correlation_id uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now()
);
create index verification_audit_target_idx
  on public.verification_audit_log (target_type, target_id, created_at desc);

alter table public.institutions enable row level security;
alter table public.institutions force row level security;
alter table public.teacher_profiles enable row level security;
alter table public.teacher_profiles force row level security;
alter table public.teacher_verification_applications enable row level security;
alter table public.teacher_verification_applications force row level security;
alter table public.institution_admins enable row level security;
alter table public.institution_admins force row level security;
alter table public.institution_admin_change_requests enable row level security;
alter table public.institution_admin_change_requests force row level security;
alter table public.institution_teacher_invitations enable row level security;
alter table public.institution_teacher_invitations force row level security;
alter table public.verification_documents enable row level security;
alter table public.verification_documents force row level security;
alter table public.verification_audit_log enable row level security;
alter table public.verification_audit_log force row level security;

revoke all on public.institutions, public.teacher_profiles,
  public.teacher_verification_applications, public.institution_admins,
  public.institution_admin_change_requests,
  public.institution_teacher_invitations, public.verification_documents,
  public.verification_audit_log
  from public, anon, authenticated, service_role, authenticator;
grant select on public.institutions, public.teacher_profiles,
  public.teacher_verification_applications, public.institution_admins,
  public.verification_documents, public.verification_audit_log
  to authenticated;
grant select on public.institutions, public.teacher_profiles,
  public.teacher_verification_applications, public.institution_admins,
  public.institution_admin_change_requests,
  public.institution_teacher_invitations, public.verification_documents,
  public.verification_audit_log to service_role;
grant select on public.profiles to admin_security_owner;
grant select, update (verification_status, institution_id, verification_reason, verification_updated_at)
  on public.teacher_profiles to admin_security_owner;
grant select, insert, update on public.institutions,
  public.teacher_verification_applications, public.institution_admins,
  public.institution_admin_change_requests,
  public.institution_teacher_invitations to admin_security_owner;
grant select, insert on public.verification_documents, public.verification_audit_log
  to admin_security_owner;
grant select on public.classrooms, public.classroom_students, public.student_activity
  to admin_security_owner;
grant select, insert, update on public.attention_shares to admin_security_owner;
grant select, update on public.attention_share_invites to admin_security_owner;

create or replace function public.is_verified_teacher_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select p_user_id is not null and exists (
    select 1
    from public.profiles p
    join public.teacher_profiles tp on tp.id = p.id
    left join public.institutions i on i.id = tp.institution_id
    where p.id = p_user_id
      and p.role = 'teacher'
      and tp.verification_status = 'approved'
      and (tp.institution_id is null or i.status = 'approved')
  );
$$;

create or replace function public.is_current_user_verified_teacher()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select public.is_verified_teacher_user(auth.uid());
$$;

create or replace function public.is_current_user_institution_admin(p_institution_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.institution_admins ia
    join public.institutions i on i.id = ia.institution_id
    where ia.institution_id = p_institution_id
      and ia.user_id = auth.uid()
      and ia.revoked_at is null
      and i.status = 'approved'
  );
$$;

alter function public.is_verified_teacher_user(uuid) owner to admin_security_owner;
alter function public.is_current_user_verified_teacher() owner to admin_security_owner;
alter function public.is_current_user_institution_admin(uuid) owner to admin_security_owner;
revoke all on function public.is_verified_teacher_user(uuid)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.is_current_user_verified_teacher()
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.is_current_user_institution_admin(uuid)
  from public, anon, authenticated, service_role, authenticator;
grant execute on function public.is_current_user_verified_teacher() to authenticated;
grant execute on function public.is_current_user_institution_admin(uuid) to authenticated;

drop policy if exists teacher_profiles_select_own on public.teacher_profiles;
drop policy if exists teacher_profiles_insert_own on public.teacher_profiles;
drop policy if exists teacher_profiles_update_own on public.teacher_profiles;

create or replace function public.has_fresh_verification_auth()
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_claims jsonb := auth.jwt();
  v_auth_time bigint;
  v_now bigint := extract(epoch from now())::bigint;
begin
  if v_claims is null or v_claims ->> 'aal' is distinct from 'aal2' then
    return false;
  end if;
  if pg_catalog.jsonb_typeof(v_claims -> 'amr') is distinct from 'array' then
    return false;
  end if;
  if not exists (
    select 1
    from pg_catalog.jsonb_array_elements(v_claims -> 'amr') as m(value)
    where pg_catalog.jsonb_typeof(m.value) = 'object'
      and m.value ->> 'method' in ('totp', 'phone', 'webauthn')
  ) then
    return false;
  end if;
  if pg_catalog.jsonb_typeof(v_claims -> 'auth_time') is distinct from 'number'
    or ((v_claims ->> 'auth_time') ~ '^[0-9]{1,12}$') is not true then
    return false;
  end if;
  v_auth_time := (v_claims ->> 'auth_time')::bigint;
  return v_auth_time > 0 and v_auth_time <= v_now and v_now - v_auth_time <= 600;
end;
$$;
alter function public.has_fresh_verification_auth() owner to admin_security_owner;
revoke all on function public.has_fresh_verification_auth()
  from public, anon, authenticated, service_role, authenticator;
grant execute on function public.has_fresh_verification_auth() to authenticated;

create policy phase6_owner_profiles_select
  on public.profiles for select to admin_security_owner using (true);
create policy phase6_owner_teacher_profiles
  on public.teacher_profiles for all to admin_security_owner using (true) with check (true);
create policy phase6_teacher_profiles_select_own
  on public.teacher_profiles for select to authenticated using (auth.uid() = id);
create policy phase6_owner_institutions
  on public.institutions for all to admin_security_owner using (true) with check (true);
create policy phase6_owner_teacher_applications
  on public.teacher_verification_applications for all to admin_security_owner
  using (true) with check (true);
create policy phase6_owner_institution_admins
  on public.institution_admins for all to admin_security_owner using (true) with check (true);
create policy phase6_owner_institution_admin_change_requests
  on public.institution_admin_change_requests for all to admin_security_owner
  using (true) with check (true);
create policy phase6_owner_institution_invites
  on public.institution_teacher_invitations for all to admin_security_owner
  using (true) with check (true);
create policy phase6_owner_documents
  on public.verification_documents for all to admin_security_owner using (true) with check (true);
create policy phase6_owner_verification_audit
  on public.verification_audit_log for all to admin_security_owner using (true) with check (true);
create policy phase6_teacher_applications_select_own
  on public.teacher_verification_applications for select to authenticated
  using (teacher_id = auth.uid());
create policy phase6_teacher_applications_select_institution_admin
  on public.teacher_verification_applications for select to authenticated
  using (
    institution_id is not null
    and public.is_current_user_institution_admin(institution_id)
  );
create policy phase6_institutions_select_own_or_managed
  on public.institutions for select to authenticated
  using (
    submitted_by = auth.uid()
    or public.is_current_user_institution_admin(id)
  );
create policy phase6_institutions_update_managed
  on public.institutions for update to authenticated
  using (public.is_current_user_institution_admin(id))
  with check (public.is_current_user_institution_admin(id));
create policy phase6_institution_admins_select_own
  on public.institution_admins for select to authenticated
  using (user_id = auth.uid());
create policy phase6_institution_invites_select_managed
  on public.institution_teacher_invitations for select to authenticated
  using (public.is_current_user_institution_admin(institution_id));
create policy phase6_documents_select_uploader
  on public.verification_documents for select to authenticated
  using (
    uploaded_by = auth.uid()
    or (
      owner_type = 'institution'
      and (
        exists (
          select 1 from public.institutions i
          where i.id = owner_id and i.submitted_by = auth.uid()
        )
        or (
          public.is_current_user_institution_admin(owner_id)
          and public.has_fresh_verification_auth()
        )
        or (
          public.has_platform_permission('platform.institution.review')
          and public.has_fresh_verification_auth()
        )
      )
    )
    or (
      owner_type = 'teacher_application'
      and public.has_platform_permission('platform.teacher_verification.review')
      and public.has_fresh_verification_auth()
    )
    or (
      owner_type = 'teacher_application'
      and exists (
        select 1 from public.teacher_verification_applications a
        where a.id = owner_id
          and a.institution_id is not null
          and public.is_current_user_institution_admin(a.institution_id)
          and public.has_fresh_verification_auth()
      )
    )
  );
create policy phase6_verification_audit_select_admin
  on public.verification_audit_log for select to authenticated
  using (
    (
      public.has_platform_permission('platform.teacher_verification.review')
      or public.has_platform_permission('platform.institution.review')
      or public.has_platform_permission('platform.institution.admin.manage')
    )
    and public.has_fresh_verification_auth()
  );

create or replace function public.protect_teacher_verification_fields()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  if current_user not in ('postgres', 'admin_security_owner')
    and (
      new.verification_status is distinct from old.verification_status
      or new.institution_id is distinct from old.institution_id
      or new.verification_reason is distinct from old.verification_reason
      or new.verification_updated_at is distinct from old.verification_updated_at
    ) then
    raise exception 'teacher verification fields are system managed';
  end if;
  return new;
end;
$$;

create trigger protect_teacher_verification_fields
  before update on public.teacher_profiles
  for each row execute function public.protect_teacher_verification_fields();
revoke all on function public.protect_teacher_verification_fields()
  from public, anon, authenticated, service_role, authenticator;

create or replace function public.protect_institution_status_fields()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  if current_user not in ('postgres', 'admin_security_owner')
    and (
      new.status is distinct from old.status
      or new.submitted_by is distinct from old.submitted_by
      or new.decided_by is distinct from old.decided_by
      or new.decided_at is distinct from old.decided_at
      or new.decision_reason is distinct from old.decision_reason
    ) then
    raise exception 'institution verification fields are system managed';
  end if;
  return new;
end;
$$;
create trigger protect_institution_status_fields
  before update on public.institutions
  for each row execute function public.protect_institution_status_fields();
revoke all on function public.protect_institution_status_fields()
  from public, anon, authenticated, service_role, authenticator;

create or replace function public.prevent_verification_audit_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  raise exception 'verification audit records are append-only';
end;
$$;
create trigger verification_audit_append_only
  before update or delete on public.verification_audit_log
  for each row execute function public.prevent_verification_audit_mutation();
create trigger verification_audit_prevent_truncate
  before truncate on public.verification_audit_log
  for each statement execute function public.prevent_verification_audit_mutation();
revoke all on function public.prevent_verification_audit_mutation()
  from public, anon, authenticated, service_role, authenticator;

create or replace function public.record_new_teacher_pending_application()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_application_id uuid;
begin
  insert into public.teacher_verification_applications (teacher_id, details)
  values (
    new.id,
    pg_catalog.jsonb_build_object(
      'institute_name', new.institute_name,
      'place', new.place,
      'designation', new.designation,
      'subjects_taught', new.subjects_taught,
      'legacy_import', false
    )
  )
  returning id into v_application_id;

  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status, reason
  ) values (
    new.id, 'teacher_application', v_application_id, 'teacher_application_draft_created',
    null, 'draft', 'New teacher registration requires verification'
  );
  return new;
end;
$$;
alter function public.record_new_teacher_pending_application() owner to admin_security_owner;
revoke all on function public.record_new_teacher_pending_application()
  from public, anon, authenticated, service_role, authenticator;
create trigger record_new_teacher_pending_application
  after insert on public.teacher_profiles
  for each row execute function public.record_new_teacher_pending_application();

insert into public.teacher_verification_applications (teacher_id, details, status, submitted_at)
select tp.id,
  pg_catalog.jsonb_build_object(
    'institute_name', tp.institute_name,
    'place', tp.place,
    'designation', tp.designation,
    'subjects_taught', tp.subjects_taught,
    'legacy_import', true
  ),
  'draft',
  null
from public.teacher_profiles tp
where not exists (
  select 1 from public.teacher_verification_applications a
  where a.teacher_id = tp.id and a.status = 'pending'
);

insert into public.verification_audit_log (
  actor_user_id, target_type, target_id, action, previous_status, new_status, reason
)
select tp.id, 'teacher', tp.id, 'legacy_teacher_pending', null, 'pending',
  'Existing teacher has no verification evidence'
from public.teacher_profiles tp
where tp.verification_status = 'pending'
  and not exists (
    select 1 from public.verification_audit_log a
    where a.target_type = 'teacher'
      and a.target_id = tp.id
      and a.action = 'legacy_teacher_pending'
  );

create or replace function public.submit_teacher_verification_application(p_statement text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_profile public.teacher_profiles%rowtype;
  v_application_id uuid;
begin
  if v_actor is null or not exists (
    select 1 from public.profiles p where p.id = v_actor and p.role = 'teacher'
  ) then
    raise exception 'teacher account required' using errcode = '42501';
  end if;
  if nullif(pg_catalog.btrim(p_statement), '') is null
    or pg_catalog.length(p_statement) > 4000
    or p_statement ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    raise exception 'application statement is required and must be 4000 characters or fewer';
  end if;
  select * into v_profile
  from public.teacher_profiles tp
  where tp.id = v_actor
  for update;
  if v_profile.id is null then
    raise exception 'teacher profile not found';
  end if;
  if v_profile.verification_status = 'approved' then
    raise exception 'verified teachers cannot submit another application';
  end if;
  if exists (
    select 1 from public.teacher_verification_applications a
    where a.teacher_id = v_actor and a.status = 'pending'
  ) then
    raise exception 'a pending teacher application already exists';
  end if;
  select a.id into v_application_id
  from public.teacher_verification_applications a
  where a.teacher_id = v_actor and a.status = 'draft'
  order by a.submitted_at nulls first
  limit 1
  for update;
  if v_application_id is null then
    insert into public.teacher_verification_applications (teacher_id, status, submitted_at, details)
    values (
      v_actor, 'pending', now(),
      pg_catalog.jsonb_build_object(
        'institute_name', v_profile.institute_name,
        'place', v_profile.place,
        'designation', v_profile.designation,
        'subjects_taught', v_profile.subjects_taught,
        'statement', pg_catalog.btrim(p_statement)
      )
    )
    returning id into v_application_id;
  else
    update public.teacher_verification_applications
    set status = 'pending',
        submitted_at = now(),
        details = pg_catalog.jsonb_build_object(
      'institute_name', v_profile.institute_name,
      'place', v_profile.place,
      'designation', v_profile.designation,
      'subjects_taught', v_profile.subjects_taught,
      'statement', pg_catalog.btrim(p_statement)
        )
    where id = v_application_id;
  end if;
  update public.teacher_profiles
  set verification_status = 'pending',
      verification_reason = null,
      verification_updated_at = now()
  where id = v_actor;
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status, reason
  ) values (
    v_actor, 'teacher_application', v_application_id, 'teacher_application_resubmitted',
    v_profile.verification_status, 'pending', 'Teacher submitted a new verification application'
  );
  return v_application_id;
end;
$$;

create or replace function public.submit_institution_application(
  p_name text,
  p_institution_type text,
  p_location text,
  p_contact_name text,
  p_contact_email text,
  p_contact_phone text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_institution_id uuid;
begin
  if v_actor is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_institution_type not in ('school', 'college', 'university', 'organization', 'other')
    or nullif(pg_catalog.btrim(p_name), '') is null
    or pg_catalog.length(p_name) > 200
    or nullif(pg_catalog.btrim(p_location), '') is null
    or pg_catalog.length(p_location) > 500
    or nullif(pg_catalog.btrim(p_contact_name), '') is null
    or pg_catalog.length(p_contact_name) > 160
    or nullif(pg_catalog.btrim(p_contact_email), '') is null
    or pg_catalog.length(p_contact_email) > 254
    or p_contact_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    or nullif(pg_catalog.btrim(p_contact_phone), '') is null
    or pg_catalog.length(p_contact_phone) > 40 then
    raise exception 'institution application details are invalid';
  end if;
  insert into public.institutions (
    name, institution_type, location, contact_name, contact_email, contact_phone, submitted_by
  ) values (
    pg_catalog.btrim(p_name), p_institution_type, pg_catalog.btrim(p_location),
    pg_catalog.btrim(p_contact_name), pg_catalog.lower(pg_catalog.btrim(p_contact_email)),
    pg_catalog.btrim(p_contact_phone), v_actor
  ) returning id into v_institution_id;
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status, reason
  ) values (
    v_actor, 'institution', v_institution_id, 'institution_application_submitted',
    null, 'pending', 'Institution submitted for verification'
  );
  return v_institution_id;
end;
$$;

create or replace function public.update_managed_institution(
  p_institution_id uuid,
  p_name text,
  p_institution_type text,
  p_location text,
  p_contact_name text,
  p_contact_email text,
  p_contact_phone text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_institution public.institutions%rowtype;
  v_previous_status text;
begin
  select * into v_institution
  from public.institutions i
  where i.id = p_institution_id
  for update;
  if v_institution.id is null
    or not (
      (v_institution.submitted_by = v_actor and v_institution.status in ('pending', 'rejected'))
      or public.is_current_user_institution_admin(p_institution_id)
    ) then
    raise exception 'institution access denied' using errcode = '42501';
  end if;
  if public.is_current_user_institution_admin(p_institution_id)
    and not public.has_fresh_verification_auth() then
    raise exception 'fresh MFA is required for institution administration'
      using errcode = '42501';
  end if;
  if v_institution.status = 'suspended' then
    raise exception 'suspended institutions cannot be edited';
  end if;
  if p_institution_type not in ('school', 'college', 'university', 'organization', 'other')
    or nullif(pg_catalog.btrim(p_name), '') is null
    or pg_catalog.length(p_name) > 200
    or nullif(pg_catalog.btrim(p_location), '') is null
    or pg_catalog.length(p_location) > 500
    or nullif(pg_catalog.btrim(p_contact_name), '') is null
    or pg_catalog.length(p_contact_name) > 160
    or nullif(pg_catalog.btrim(p_contact_email), '') is null
    or pg_catalog.length(p_contact_email) > 254
    or p_contact_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    or nullif(pg_catalog.btrim(p_contact_phone), '') is null
    or pg_catalog.length(p_contact_phone) > 40 then
    raise exception 'institution details are invalid';
  end if;
  v_previous_status := v_institution.status;
  update public.institutions
  set name = pg_catalog.btrim(p_name),
      institution_type = p_institution_type,
      location = pg_catalog.btrim(p_location),
      contact_name = pg_catalog.btrim(p_contact_name),
      contact_email = pg_catalog.lower(pg_catalog.btrim(p_contact_email)),
      contact_phone = pg_catalog.btrim(p_contact_phone),
      status = case when v_institution.status = 'rejected' then 'pending' else v_institution.status end,
      decided_by = case when v_institution.status = 'rejected' then null else decided_by end,
      decided_at = case when v_institution.status = 'rejected' then null else decided_at end,
      decision_reason = case when v_institution.status = 'rejected' then null else decision_reason end,
      updated_at = now()
  where id = p_institution_id;
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status, reason
  ) values (
    v_actor, 'institution', p_institution_id,
    case when v_previous_status = 'rejected'
      then 'institution_resubmitted' else 'institution_profile_updated' end,
    v_previous_status,
    case when v_previous_status = 'rejected' then 'pending' else v_previous_status end,
    'Institution profile updated by an authorized manager'
  );
  return p_institution_id;
end;
$$;

create or replace function public.create_institution_teacher_invitation(
  p_institution_id uuid,
  p_recipient_email text,
  p_token_hash text,
  p_expires_at timestamptz
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_invitation_id uuid;
begin
  if v_actor is null or not public.is_current_user_institution_admin(p_institution_id) then
    raise exception 'institution administrator access required' using errcode = '42501';
  end if;
  if not public.has_fresh_verification_auth() then
    raise exception 'fresh MFA is required for institution administration'
      using errcode = '42501';
  end if;
  perform 1 from public.institutions i
  where i.id = p_institution_id and i.status = 'approved'
  for update;
  if not found then
    raise exception 'institution is not currently approved';
  end if;
  if p_token_hash !~ '^[0-9a-f]{64}$'
    or p_recipient_email !~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    or p_expires_at <= now()
    or p_expires_at > now() + interval '7 days' then
    raise exception 'institution invitation details are invalid';
  end if;
  insert into public.institution_teacher_invitations (
    institution_id, recipient_email, token_hash, invited_by, expires_at
  ) values (
    p_institution_id, pg_catalog.lower(pg_catalog.btrim(p_recipient_email)),
    p_token_hash, v_actor, p_expires_at
  ) returning id into v_invitation_id;
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status, reason
  ) values (
    v_actor, 'institution', p_institution_id, 'teacher_invitation_created',
    null, null, 'Institution administrator invited a teacher'
  );
  return v_invitation_id;
end;
$$;

create or replace function public.redeem_institution_teacher_invitation(p_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_email text;
  v_invitation public.institution_teacher_invitations%rowtype;
  v_application_id uuid;
  v_profile public.teacher_profiles%rowtype;
  v_invitation_institution_id uuid;
begin
  if v_actor is null or not exists (
    select 1 from public.profiles p where p.id = v_actor and p.role = 'teacher'
  ) then
    raise exception 'teacher account required' using errcode = '42501';
  end if;
  select pg_catalog.lower(p.email) into v_email
  from public.profiles p where p.id = v_actor;
  select * into v_profile
  from public.teacher_profiles tp
  where tp.id = v_actor
  for update;
  if v_profile.id is null or v_profile.verification_status = 'approved' then
    raise exception 'this teacher account cannot accept an institution invitation';
  end if;
  select i.institution_id into v_invitation_institution_id
  from public.institution_teacher_invitations i
  where i.token_hash = p_token_hash
    and pg_catalog.lower(i.recipient_email) = v_email
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now();
  if v_invitation_institution_id is null then
    raise exception 'institution invitation is invalid, expired, or belongs to another account';
  end if;
  perform 1 from public.institutions org
  where org.id = v_invitation_institution_id and org.status = 'approved'
  for update;
  if not found then
    raise exception 'institution invitation is invalid, expired, or belongs to another account';
  end if;
  select i.* into v_invitation
  from public.institution_teacher_invitations i
  where i.token_hash = p_token_hash
    and i.institution_id = v_invitation_institution_id
    and pg_catalog.lower(i.recipient_email) = v_email
    and i.accepted_at is null
    and i.revoked_at is null
    and i.expires_at > now()
  for update;
  if v_invitation.id is null then
    raise exception 'institution invitation is invalid, expired, or belongs to another account';
  end if;
  if exists (
    select 1 from public.teacher_verification_applications a
    where a.teacher_id = v_actor and a.status in ('draft', 'pending')
      and a.institution_id is not null
      and a.institution_id <> v_invitation.institution_id
  ) then
    raise exception 'a pending application is already linked to another institution';
  end if;
  update public.institution_teacher_invitations
  set accepted_by = v_actor, accepted_at = now()
  where id = v_invitation.id;
  select a.id into v_application_id
  from public.teacher_verification_applications a
  where a.teacher_id = v_actor and a.status in ('draft', 'pending')
  order by case when a.status = 'pending' then 0 else 1 end, a.submitted_at desc nulls first
  limit 1
  for update;
  if v_application_id is null then
    insert into public.teacher_verification_applications (teacher_id, institution_id, details)
    values (
      v_actor, v_invitation.institution_id,
      pg_catalog.jsonb_build_object(
        'institute_name', v_profile.institute_name,
        'place', v_profile.place,
        'designation', v_profile.designation,
        'subjects_taught', v_profile.subjects_taught
      )
    ) returning id into v_application_id;
  else
    update public.teacher_verification_applications
    set institution_id = v_invitation.institution_id
    where id = v_application_id;
  end if;
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status, reason
  ) values (
    v_actor, 'teacher_application', v_application_id, 'institution_invitation_accepted',
    null, 'pending', 'Teacher accepted an institution invitation'
  );
  return v_application_id;
end;
$$;

create or replace function public.review_teacher_verification_application(
  p_application_id uuid,
  p_decision text,
  p_reason text,
  p_correlation_id uuid default gen_random_uuid()
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_application public.teacher_verification_applications%rowtype;
  v_previous_status text;
begin
  if v_actor is null
    or not public.has_fresh_platform_permission('platform.teacher_verification.review') then
    raise exception 'fresh teacher-review permission required' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected')
    or nullif(pg_catalog.btrim(p_reason), '') is null
    or pg_catalog.length(p_reason) > 500
    or p_reason ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    raise exception 'a valid decision and concise reason are required';
  end if;
  select * into v_application
  from public.teacher_verification_applications a
  where a.id = p_application_id
  for update;
  if v_application.id is null or v_application.status <> 'pending' then
    raise exception 'pending teacher application not found';
  end if;
  if v_application.teacher_id = v_actor then
    raise exception 'reviewers cannot decide their own application' using errcode = '42501';
  end if;
  if p_decision = 'approved' and v_application.institution_id is not null then
    perform 1
    from public.institutions i
    where i.id = v_application.institution_id and i.status = 'approved'
    for update;
    if not found then
      raise exception 'the linked institution is not approved';
    end if;
  end if;
  select tp.verification_status into v_previous_status
  from public.teacher_profiles tp
  where tp.id = v_application.teacher_id
  for update;
  if v_previous_status is null then
    raise exception 'teacher profile not found';
  end if;
  update public.teacher_verification_applications
  set status = p_decision,
      reviewed_at = now(),
      reviewer_user_id = v_actor,
      decision_reason = pg_catalog.btrim(p_reason)
  where id = p_application_id;
  update public.teacher_profiles
  set verification_status = p_decision,
      verification_reason = pg_catalog.btrim(p_reason),
      verification_updated_at = now(),
      institution_id = case when p_decision = 'approved'
        then v_application.institution_id else institution_id end
  where id = v_application.teacher_id;
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status,
    reason, correlation_id
  ) values (
    v_actor, 'teacher_application', p_application_id,
    'teacher_application_' || p_decision, v_previous_status, p_decision,
    pg_catalog.btrim(p_reason), p_correlation_id
  );
  return p_application_id;
end;
$$;

create or replace function public.suspend_verified_teacher(
  p_teacher_id uuid,
  p_reason text,
  p_correlation_id uuid default gen_random_uuid()
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_email text;
begin
  if v_actor is null
    or not public.has_fresh_platform_permission('platform.teacher_verification.review') then
    raise exception 'fresh teacher-review permission required' using errcode = '42501';
  end if;
  if v_actor = p_teacher_id
    or nullif(pg_catalog.btrim(p_reason), '') is null
    or pg_catalog.length(p_reason) > 500
    or p_reason ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    raise exception 'a different teacher and concise suspension reason are required';
  end if;
  select pg_catalog.lower(p.email) into v_email
  from public.profiles p
  where p.id = p_teacher_id and p.role = 'teacher';
  if v_email is null then
    raise exception 'teacher account not found';
  end if;
  update public.teacher_profiles
  set verification_status = 'suspended',
      verification_reason = pg_catalog.btrim(p_reason),
      verification_updated_at = now()
  where id = p_teacher_id and verification_status = 'approved';
  if not found then
    raise exception 'only an approved teacher can be suspended';
  end if;
  update public.attention_shares
  set revoked_at = now()
  where recipient_user_id = p_teacher_id
    and recipient_role = 'teacher'
    and revoked_at is null;
  update public.attention_share_invites
  set revoked_at = now()
  where pg_catalog.lower(recipient_email) = v_email
    and redeemed_at is null
    and revoked_at is null;
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status,
    reason, correlation_id
  ) values (
    v_actor, 'teacher', p_teacher_id, 'teacher_suspended',
    'approved', 'suspended', pg_catalog.btrim(p_reason), p_correlation_id
  );
  return p_teacher_id;
end;
$$;

create or replace function public.review_institution_application(
  p_institution_id uuid,
  p_decision text,
  p_reason text,
  p_correlation_id uuid default gen_random_uuid()
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
begin
  if v_actor is null
    or not public.has_fresh_platform_permission('platform.institution.review') then
    raise exception 'fresh institution-review permission required' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approved', 'rejected')
    or nullif(pg_catalog.btrim(p_reason), '') is null
    or pg_catalog.length(p_reason) > 500
    or p_reason ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    raise exception 'a valid decision and concise reason are required';
  end if;
  update public.institutions
  set status = p_decision,
      decided_by = v_actor,
      decided_at = now(),
      decision_reason = pg_catalog.btrim(p_reason),
      updated_at = now()
  where id = p_institution_id and status = 'pending'
    and submitted_by <> v_actor;
  if not found then
    raise exception 'pending institution application not found or self-review denied';
  end if;
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status,
    reason, correlation_id
  ) values (
    v_actor, 'institution', p_institution_id, 'institution_' || p_decision,
    'pending', p_decision, pg_catalog.btrim(p_reason), p_correlation_id
  );
  return p_institution_id;
end;
$$;

create or replace function public.set_institution_suspension(
  p_institution_id uuid,
  p_suspend boolean,
  p_reason text,
  p_correlation_id uuid default gen_random_uuid()
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_old_status text;
  v_teacher record;
begin
  if v_actor is null
    or not public.has_fresh_platform_permission('platform.institution.review') then
    raise exception 'fresh institution-review permission required' using errcode = '42501';
  end if;
  if p_suspend is null
    or nullif(pg_catalog.btrim(p_reason), '') is null
    or pg_catalog.length(p_reason) > 500
    or p_reason ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    raise exception 'a concise status-change reason is required';
  end if;
  select i.status into v_old_status
  from public.institutions i
  where i.id = p_institution_id
  for update;
  if v_old_status is null or (p_suspend and v_old_status <> 'approved')
    or (not p_suspend and v_old_status <> 'suspended') then
    raise exception 'institution is not in a suspendable or reactivatable state';
  end if;
  update public.institutions
  set status = case when p_suspend then 'suspended' else 'approved' end,
      decided_by = v_actor,
      decided_at = now(),
      decision_reason = pg_catalog.btrim(p_reason),
      updated_at = now()
  where id = p_institution_id;
  if p_suspend then
    update public.institution_teacher_invitations
    set revoked_by = v_actor, revoked_at = now()
    where institution_id = p_institution_id
      and accepted_at is null
      and revoked_at is null;
    for v_teacher in
      select tp.id, p.email
      from public.teacher_profiles tp
      join public.profiles p on p.id = tp.id
      where tp.institution_id = p_institution_id
        and tp.verification_status = 'approved'
      for update
    loop
      update public.teacher_profiles
      set verification_status = 'suspended',
          verification_reason = pg_catalog.btrim(p_reason),
          verification_updated_at = now()
      where id = v_teacher.id;
      update public.attention_shares
      set revoked_at = now()
      where recipient_user_id = v_teacher.id
        and recipient_role = 'teacher'
        and revoked_at is null;
      update public.attention_share_invites
      set revoked_at = now()
      where pg_catalog.lower(recipient_email) = pg_catalog.lower(v_teacher.email)
        and redeemed_at is null
        and revoked_at is null;
      insert into public.verification_audit_log (
        actor_user_id, target_type, target_id, action, previous_status, new_status,
        reason, correlation_id
      ) values (
        v_actor, 'teacher', v_teacher.id, 'teacher_suspended_by_institution',
        'approved', 'suspended', pg_catalog.btrim(p_reason), p_correlation_id
      );
    end loop;
  end if;
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status,
    reason, correlation_id
  ) values (
    v_actor, 'institution', p_institution_id,
    case when p_suspend then 'institution_suspended' else 'institution_reactivated' end,
    v_old_status, case when p_suspend then 'suspended' else 'approved' end,
    pg_catalog.btrim(p_reason), p_correlation_id
  );
  return p_institution_id;
end;
$$;

create or replace function public.apply_institution_admin_change_request(
  p_request_id uuid,
  p_decision_reason text,
  p_correlation_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.platform_admin_change_requests%rowtype;
  v_change public.institution_admin_change_requests%rowtype;
  v_institution_status text;
  v_assignment_id uuid;
  v_approval_count integer;
  v_valid_approver_count integer;
begin
  select * into v_request
  from public.platform_admin_change_requests r
  where r.request_id = p_request_id
  for update;
  select * into v_change
  from public.institution_admin_change_requests c
  where c.request_id = p_request_id;

  if v_request.request_id is null
    or v_change.request_id is null
    or v_request.permission <> 'platform.institution.admin.manage'
    or v_request.target_user_id <> v_change.target_user_id
    or (v_change.action = 'assign' and v_request.change_type <> 'grant_permission')
    or (v_change.action = 'revoke' and v_request.change_type <> 'revoke_permission') then
    perform public.log_admin_security_denial(
      'institution_admin_change', v_actor, v_request.target_user_id,
      v_request.permission, 'invalid_request_mapping', p_correlation_id
    );
    raise exception 'institution administrator approval request is invalid';
  end if;
  if not public.user_has_platform_permission(
    v_request.requester_user_id,
    'platform.institution.admin.manage'
  ) then
    perform public.log_admin_security_denial(
      'institution_admin_change', v_actor, v_change.target_user_id,
      v_request.permission, 'requester_management_permission_revoked', p_correlation_id
    );
    raise exception 'requester no longer has institution administrator management permission';
  end if;

  select pg_catalog.count(*),
         pg_catalog.count(*) filter (
           where a.approver_user_id <> v_request.requester_user_id
             and a.approver_user_id <> v_request.target_user_id
             and public.user_has_platform_permission(
               a.approver_user_id, 'platform.control.approve'
             )
         )
  into v_approval_count, v_valid_approver_count
  from public.platform_admin_change_request_approvals a
  where a.request_id = p_request_id;
  if v_approval_count <> 2 or v_valid_approver_count <> 2 then
    perform public.log_admin_security_denial(
      'institution_admin_change', v_actor, v_change.target_user_id,
      v_request.permission, 'two_current_distinct_approvers_required', p_correlation_id
    );
    raise exception 'two distinct currently authorized approvers are required';
  end if;

  select i.status into v_institution_status
  from public.institutions i
  where i.id = v_change.institution_id
  for update;
  if v_institution_status is null
    or (v_change.action = 'assign' and v_institution_status <> 'approved') then
    perform public.log_admin_security_denial(
      'institution_admin_change', v_actor, v_change.target_user_id,
      v_request.permission, 'institution_not_eligible', p_correlation_id
    );
    raise exception 'institution is unavailable for this administrator change';
  end if;

  if v_change.action = 'assign' then
    if not exists (
      select 1 from public.profiles p where p.id = v_change.target_user_id
    ) or exists (
      select 1 from public.institution_admins ia
      where ia.institution_id = v_change.institution_id
        and ia.user_id = v_change.target_user_id
        and ia.revoked_at is null
    ) then
      perform public.log_admin_security_denial(
        'institution_admin_change', v_actor, v_change.target_user_id,
        v_request.permission, 'assignment_target_not_eligible', p_correlation_id
      );
      raise exception 'target account is missing or is already an institution administrator';
    end if;
    insert into public.institution_admins (institution_id, user_id, assigned_by)
    values (v_change.institution_id, v_change.target_user_id, v_request.requester_user_id)
    returning id into v_assignment_id;
    insert into public.verification_audit_log (
      actor_user_id, target_type, target_id, action, previous_status, new_status,
      reason, correlation_id
    ) values (
      v_actor, 'institution_admin', v_assignment_id, 'institution_admin_assigned',
      null, 'active', pg_catalog.btrim(p_decision_reason), p_correlation_id
    );
    insert into public.admin_audit_log (
      action, actor_user_id, target_user_id, permission, reason, correlation_id
    ) values (
      'institution_admin_assigned', v_actor, v_change.target_user_id,
      v_request.permission, pg_catalog.btrim(p_decision_reason), p_correlation_id
    );
  else
    update public.institution_admins
    set revoked_by = v_actor,
        revoked_at = now(),
        revoke_reason = pg_catalog.btrim(p_decision_reason)
    where institution_id = v_change.institution_id
      and user_id = v_change.target_user_id
      and revoked_at is null
    returning id into v_assignment_id;
    if v_assignment_id is null then
      perform public.log_admin_security_denial(
        'institution_admin_change', v_actor, v_change.target_user_id,
        v_request.permission, 'active_assignment_not_found', p_correlation_id
      );
      raise exception 'active institution administrator assignment not found';
    end if;
    insert into public.verification_audit_log (
      actor_user_id, target_type, target_id, action, previous_status, new_status,
      reason, correlation_id
    ) values (
      v_actor, 'institution_admin', v_assignment_id, 'institution_admin_revoked',
      'active', 'revoked', pg_catalog.btrim(p_decision_reason), p_correlation_id
    );
    insert into public.admin_audit_log (
      action, actor_user_id, target_user_id, permission, reason, correlation_id
    ) values (
      'institution_admin_revoked', v_actor, v_change.target_user_id,
      v_request.permission, pg_catalog.btrim(p_decision_reason), p_correlation_id
    );
  end if;
end;
$$;

create or replace function public.approve_platform_admin_change_request(
  p_request_id uuid,
  p_reason text,
  p_correlation_id uuid default gen_random_uuid()
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.platform_admin_change_requests%rowtype;
  v_change public.institution_admin_change_requests%rowtype;
  v_approval_count integer;
  v_control_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('platform_admin_control'));
  if v_actor is null or not public.has_fresh_platform_permission('platform.control.approve') then
    perform public.log_admin_security_denial(
      'approval', v_actor, null, 'platform.control.approve',
      'fresh_mfa_or_approval_permission_denied', p_correlation_id
    );
    raise exception 'permission denied';
  end if;
  if nullif(pg_catalog.btrim(p_reason), '') is null
    or pg_catalog.length(p_reason) > 500
    or p_reason ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    perform public.log_admin_security_denial(
      'approval', v_actor, null, 'platform.control.approve', 'invalid_decision_reason',
      p_correlation_id
    );
    raise exception 'a concise approval reason is required';
  end if;

  select * into v_request
  from public.platform_admin_change_requests r
  where r.request_id = p_request_id
  for update;
  if v_request.request_id is null then
    perform public.log_admin_security_denial(
      'approval', v_actor, null, null, 'request_not_found', p_correlation_id
    );
    raise exception 'change request not found';
  end if;
  if v_request.status <> 'pending' then
    perform public.log_admin_security_denial(
      'approval', v_actor, v_request.target_user_id, v_request.permission,
      'request_not_pending', p_correlation_id
    );
    raise exception 'change request is no longer pending';
  end if;
  if v_actor = v_request.requester_user_id then
    perform public.log_admin_security_denial(
      'approval', v_actor, v_request.target_user_id, v_request.permission,
      'requester_cannot_approve', p_correlation_id
    );
    raise exception 'requester cannot approve their own request';
  end if;
  if v_actor = v_request.target_user_id then
    perform public.log_admin_security_denial(
      'approval', v_actor, v_request.target_user_id, v_request.permission,
      'target_cannot_approve', p_correlation_id
    );
    raise exception 'target cannot approve their own privilege change';
  end if;
  if exists (
    select 1 from public.platform_admin_change_request_approvals a
    where a.request_id = p_request_id and a.approver_user_id = v_actor
  ) then
    perform public.log_admin_security_denial(
      'approval', v_actor, v_request.target_user_id, v_request.permission,
      'duplicate_approval', p_correlation_id
    );
    raise exception 'duplicate approval';
  end if;
  select * into v_change
  from public.institution_admin_change_requests c
  where c.request_id = p_request_id;
  if (v_request.permission = 'platform.institution.admin.manage'
      and (v_change.request_id is null
        or v_request.target_user_id <> v_change.target_user_id
        or (v_change.action = 'assign' and v_request.change_type <> 'grant_permission')
        or (v_change.action = 'revoke' and v_request.change_type <> 'revoke_permission')))
    or (v_change.request_id is not null
      and v_request.permission <> 'platform.institution.admin.manage') then
    perform public.log_admin_security_denial(
      'approval', v_actor, v_request.target_user_id, v_request.permission,
      'institution_change_mapping_invalid', p_correlation_id
    );
    raise exception 'institution administrator request mapping is invalid';
  end if;

  insert into public.platform_admin_change_request_approvals
    (request_id, approver_user_id, auth_time, reason)
  values (p_request_id, v_actor, (auth.jwt() ->> 'auth_time')::bigint, p_reason);
  insert into public.admin_audit_log
    (action, actor_user_id, target_user_id, permission, reason, correlation_id)
  values ('approval_recorded', v_actor, v_request.target_user_id, v_request.permission,
          p_reason, p_correlation_id);

  select count(*) into v_approval_count
  from public.platform_admin_change_request_approvals a
  where a.request_id = p_request_id;
  if v_approval_count > v_request.required_approvals then
    perform public.log_admin_security_denial(
      'approval', v_actor, v_request.target_user_id, v_request.permission,
      'approval_count_exceeded', p_correlation_id
    );
    raise exception 'approval count exceeded';
  end if;
  if v_approval_count = v_request.required_approvals then
    if v_request.change_type = 'revoke_permission' then
      if not public.user_has_platform_permission(
        v_request.requester_user_id, 'platform.control.revoke'
      ) then
        perform public.log_admin_security_denial(
          'approval', v_actor, v_request.target_user_id, v_request.permission,
          'requester_permission_revoked', p_correlation_id
        );
        raise exception 'requester no longer has the required permission';
      end if;
    elsif not public.user_has_platform_permission(
      v_request.requester_user_id, 'platform.control.grant'
    ) then
      perform public.log_admin_security_denial(
        'approval', v_actor, v_request.target_user_id, v_request.permission,
        'requester_permission_revoked', p_correlation_id
      );
      raise exception 'requester no longer has the required permission';
    end if;

    if v_change.request_id is not null then
      perform public.apply_institution_admin_change_request(
        p_request_id, p_reason, p_correlation_id
      );
    elsif v_request.change_type = 'revoke_permission' then
      update public.platform_admin_grants
      set status = 'revoked',
          revoked_by = v_actor,
          revoked_at = now(),
          revoke_reason = p_reason
      where user_id = v_request.target_user_id
        and permission = v_request.permission
        and status = 'active';
      if not found then
        perform public.log_admin_security_denial(
          'revocation', v_actor, v_request.target_user_id, v_request.permission,
          'active_grant_not_found', p_correlation_id
        );
        raise exception 'active grant not found';
      end if;
      select count(*) into v_control_count
      from (
        select g.user_id
        from public.platform_admin_grants g
        where g.status = 'active'
          and g.permission in (
            'platform.control.grant',
            'platform.control.revoke',
            'platform.control.approve',
            'platform.audit.read'
          )
        group by g.user_id
        having count(distinct g.permission) = 4
      ) control_admins;
      if v_control_count < 3 then
        perform public.log_admin_security_denial(
          'revocation', v_actor, v_request.target_user_id, v_request.permission,
          'minimum_control_admin_invariant', p_correlation_id
        );
        raise exception 'revocation would violate the minimum three-control-admin invariant';
      end if;
      insert into public.admin_audit_log
        (action, actor_user_id, target_user_id, permission, reason, correlation_id)
      values ('permission_revoked', v_actor, v_request.target_user_id, v_request.permission,
              p_reason, p_correlation_id);
    else
      if exists (
        select 1 from public.platform_admin_grants g
        where g.user_id = v_request.target_user_id
          and g.permission = v_request.permission
          and g.status = 'active'
      ) then
        perform public.log_admin_security_denial(
          'grant', v_actor, v_request.target_user_id, v_request.permission,
          'active_grant_already_exists', p_correlation_id
        );
        raise exception 'active grant already exists';
      end if;
      insert into public.platform_admin_grants
        (user_id, permission, grantor, grant_reason, grant_source)
      values (v_request.target_user_id, v_request.permission, v_actor,
              v_request.request_reason, 'change_request');
      insert into public.admin_audit_log
        (action, actor_user_id, target_user_id, permission, reason, correlation_id)
      values ('permission_granted', v_actor, v_request.target_user_id, v_request.permission,
              p_reason, p_correlation_id);
    end if;
    update public.platform_admin_change_requests
    set status = 'approved',
        decision_reason = p_reason,
        decided_at = now(),
        decided_by = v_actor
    where request_id = p_request_id;
  end if;
  return p_request_id;
end;
$$;

create or replace function public.list_institution_admin_change_requests()
returns table (
  request_id uuid,
  institution_id uuid,
  action text,
  target_user_id uuid,
  requester_user_id uuid,
  request_reason text,
  approval_count bigint,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if auth.uid() is null
    or not public.has_fresh_platform_permission('platform.control.approve') then
    raise exception 'fresh approval permission required' using errcode = '42501';
  end if;
  return query
  select r.request_id, c.institution_id, c.action, c.target_user_id,
         r.requester_user_id, r.request_reason,
         (select count(*) from public.platform_admin_change_request_approvals a
          where a.request_id = r.request_id),
         r.created_at
  from public.platform_admin_change_requests r
  join public.institution_admin_change_requests c on c.request_id = r.request_id
  where r.status = 'pending'
    and r.permission = 'platform.institution.admin.manage'
    and r.requester_user_id <> auth.uid()
    and r.target_user_id <> auth.uid()
    and not exists (
      select 1 from public.platform_admin_change_request_approvals a
      where a.request_id = r.request_id and a.approver_user_id = auth.uid()
    )
  order by r.created_at;
end;
$$;

create or replace function public.assign_institution_admin(
  p_institution_id uuid,
  p_user_id uuid,
  p_reason text,
  p_correlation_id uuid default gen_random_uuid()
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_request_id uuid;
  v_institution_status text;
  v_correlation_id uuid := coalesce(p_correlation_id, gen_random_uuid());
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('platform_admin_control'));
  if v_actor is null
    or not public.has_fresh_platform_permission('platform.institution.admin.manage') then
    perform public.log_admin_security_denial(
      'institution_admin_assignment_request', v_actor, p_user_id,
      'platform.institution.admin.manage', 'fresh_management_permission_denied', v_correlation_id
    );
    raise exception 'fresh institution administrator management permission required'
      using errcode = '42501';
  end if;
  if p_user_id is null or v_actor = p_user_id
    or nullif(pg_catalog.btrim(p_reason), '') is null
    or pg_catalog.length(p_reason) > 500
    or p_reason ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    perform public.log_admin_security_denial(
      'institution_admin_assignment_request', v_actor, p_user_id,
      'platform.institution.admin.manage', 'invalid_or_self_targeted_request', v_correlation_id
    );
    raise exception 'a different target and concise reason are required';
  end if;
  select i.status into v_institution_status
  from public.institutions i
  where i.id = p_institution_id
  for update;
  if v_institution_status is distinct from 'approved'
    or not exists (select 1 from public.profiles p where p.id = p_user_id)
    or exists (
      select 1 from public.institution_admins ia
      where ia.institution_id = p_institution_id
        and ia.user_id = p_user_id
        and ia.revoked_at is null
    )
    or exists (
      select 1
      from public.institution_admin_change_requests c
      join public.platform_admin_change_requests r on r.request_id = c.request_id
      where c.institution_id = p_institution_id
        and c.target_user_id = p_user_id
        and c.action = 'assign'
        and r.status = 'pending'
    ) then
    perform public.log_admin_security_denial(
      'institution_admin_assignment_request', v_actor, p_user_id,
      'platform.institution.admin.manage', 'institution_or_target_not_eligible', v_correlation_id
    );
    raise exception 'approved institution and an unassigned existing target are required';
  end if;
  v_request_id := public.request_platform_admin_change(
    p_user_id, 'grant_permission', 'platform.institution.admin.manage',
    p_reason, v_correlation_id
  );
  insert into public.institution_admin_change_requests
    (request_id, institution_id, target_user_id, action)
  values (v_request_id, p_institution_id, p_user_id, 'assign');
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status,
    reason, correlation_id
  ) values (
    v_actor, 'institution_admin', v_request_id, 'institution_admin_assignment_requested',
    null, 'pending', pg_catalog.btrim(p_reason), v_correlation_id
  );
  return v_request_id;
end;
$$;

create or replace function public.revoke_institution_admin(
  p_institution_id uuid,
  p_user_id uuid,
  p_reason text,
  p_correlation_id uuid default gen_random_uuid()
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_request_id uuid;
  v_institution_id uuid;
  v_correlation_id uuid := coalesce(p_correlation_id, gen_random_uuid());
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('platform_admin_control'));
  if v_actor is null
    or not public.has_fresh_platform_permission('platform.institution.admin.manage') then
    perform public.log_admin_security_denial(
      'institution_admin_revocation_request', v_actor, p_user_id,
      'platform.institution.admin.manage', 'fresh_management_permission_denied', v_correlation_id
    );
    raise exception 'fresh institution administrator management permission required'
      using errcode = '42501';
  end if;
  if p_user_id is null or v_actor = p_user_id
    or nullif(pg_catalog.btrim(p_reason), '') is null
    or pg_catalog.length(p_reason) > 500
    or p_reason ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    perform public.log_admin_security_denial(
      'institution_admin_revocation_request', v_actor, p_user_id,
      'platform.institution.admin.manage', 'invalid_or_self_targeted_request', v_correlation_id
    );
    raise exception 'a different target and concise reason are required';
  end if;
  select i.id into v_institution_id
  from public.institutions i
  where i.id = p_institution_id
  for update;
  if v_institution_id is null
    or not exists (
      select 1 from public.institution_admins ia
      where ia.institution_id = p_institution_id
        and ia.user_id = p_user_id
        and ia.revoked_at is null
    )
    or exists (
      select 1
      from public.institution_admin_change_requests c
      join public.platform_admin_change_requests r on r.request_id = c.request_id
      where c.institution_id = p_institution_id
        and c.target_user_id = p_user_id
        and c.action = 'revoke'
        and r.status = 'pending'
    ) then
    perform public.log_admin_security_denial(
      'institution_admin_revocation_request', v_actor, p_user_id,
      'platform.institution.admin.manage', 'active_assignment_not_eligible', v_correlation_id
    );
    raise exception 'an active institution administrator assignment is required';
  end if;
  v_request_id := public.request_platform_admin_change(
    p_user_id, 'revoke_permission', 'platform.institution.admin.manage',
    p_reason, v_correlation_id
  );
  insert into public.institution_admin_change_requests
    (request_id, institution_id, target_user_id, action)
  values (v_request_id, p_institution_id, p_user_id, 'revoke');
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status,
    reason, correlation_id
  ) values (
    v_actor, 'institution_admin', v_request_id, 'institution_admin_revocation_requested',
    'active', 'pending_revocation', pg_catalog.btrim(p_reason), v_correlation_id
  );
  return v_request_id;
end;
$$;

create or replace function public.record_verification_document(
  p_owner_type text,
  p_owner_id uuid,
  p_object_path text,
  p_original_filename text,
  p_content_type text,
  p_byte_size integer
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_document_id uuid;
  v_allowed boolean := false;
begin
  if v_actor is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if p_owner_type = 'teacher_application' then
    select exists (
      select 1 from public.teacher_verification_applications a
      where a.id = p_owner_id and a.teacher_id = v_actor and a.status in ('draft', 'pending')
    ) into v_allowed;
  elsif p_owner_type = 'institution' then
    select exists (
      select 1 from public.institutions i
      where i.id = p_owner_id
        and i.status in ('pending', 'approved')
        and (
          i.submitted_by = v_actor
          or public.is_current_user_institution_admin(i.id)
        )
    ) into v_allowed;
  end if;
  if not v_allowed then
    raise exception 'document owner access denied' using errcode = '42501';
  end if;
  if p_owner_type = 'institution'
    and public.is_current_user_institution_admin(p_owner_id)
    and not public.has_fresh_verification_auth() then
    raise exception 'fresh MFA is required for institution document access'
      using errcode = '42501';
  end if;
  if p_owner_type not in ('teacher_application', 'institution')
    or p_object_path !~ (
      '^' || v_actor::text || '/' || p_owner_type || '/' || p_owner_id::text || '/[0-9a-f-]{36}$'
    )
    or p_content_type not in ('application/pdf', 'image/jpeg', 'image/png')
    or p_byte_size < 1 or p_byte_size > 10485760
    or nullif(pg_catalog.btrim(p_original_filename), '') is null
    or pg_catalog.length(p_original_filename) > 180 then
    raise exception 'verification document metadata is invalid';
  end if;
  insert into public.verification_documents (
    owner_type, owner_id, uploaded_by, object_path, original_filename, content_type, byte_size
  ) values (
    p_owner_type, p_owner_id, v_actor, p_object_path, p_original_filename, p_content_type, p_byte_size
  ) returning id into v_document_id;
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status, reason
  ) values (
    v_actor, 'document', v_document_id, 'verification_document_uploaded',
    null, null, 'Verification document uploaded'
  );
  return v_document_id;
end;
$$;

alter function public.submit_teacher_verification_application(text) owner to admin_security_owner;
alter function public.submit_institution_application(text, text, text, text, text, text)
  owner to admin_security_owner;
alter function public.update_managed_institution(uuid, text, text, text, text, text, text)
  owner to admin_security_owner;
alter function public.create_institution_teacher_invitation(uuid, text, text, timestamptz)
  owner to admin_security_owner;
alter function public.redeem_institution_teacher_invitation(text) owner to admin_security_owner;
alter function public.review_teacher_verification_application(uuid, text, text, uuid)
  owner to admin_security_owner;
alter function public.suspend_verified_teacher(uuid, text, uuid) owner to admin_security_owner;
alter function public.review_institution_application(uuid, text, text, uuid)
  owner to admin_security_owner;
alter function public.set_institution_suspension(uuid, boolean, text, uuid)
  owner to admin_security_owner;
alter function public.apply_institution_admin_change_request(uuid, text, uuid)
  owner to admin_security_owner;
alter function public.approve_platform_admin_change_request(uuid, text, uuid)
  owner to admin_security_owner;
alter function public.list_institution_admin_change_requests()
  owner to admin_security_owner;
alter function public.assign_institution_admin(uuid, uuid, text, uuid) owner to admin_security_owner;
alter function public.revoke_institution_admin(uuid, uuid, text, uuid) owner to admin_security_owner;
alter function public.record_verification_document(text, uuid, text, text, text, integer)
  owner to admin_security_owner;

revoke all on function public.submit_teacher_verification_application(text)
  from public, anon, service_role, authenticator;
revoke all on function public.submit_institution_application(text, text, text, text, text, text)
  from public, anon, service_role, authenticator;
revoke all on function public.update_managed_institution(uuid, text, text, text, text, text, text)
  from public, anon, service_role, authenticator;
revoke all on function public.create_institution_teacher_invitation(uuid, text, text, timestamptz)
  from public, anon, service_role, authenticator;
revoke all on function public.redeem_institution_teacher_invitation(text)
  from public, anon, service_role, authenticator;
revoke all on function public.review_teacher_verification_application(uuid, text, text, uuid)
  from public, anon, service_role, authenticator;
revoke all on function public.suspend_verified_teacher(uuid, text, uuid)
  from public, anon, service_role, authenticator;
revoke all on function public.review_institution_application(uuid, text, text, uuid)
  from public, anon, service_role, authenticator;
revoke all on function public.set_institution_suspension(uuid, boolean, text, uuid)
  from public, anon, service_role, authenticator;
revoke all on function public.apply_institution_admin_change_request(uuid, text, uuid)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.list_institution_admin_change_requests()
  from public, anon, service_role, authenticator;
revoke all on function public.assign_institution_admin(uuid, uuid, text, uuid)
  from public, anon, service_role, authenticator;
revoke all on function public.revoke_institution_admin(uuid, uuid, text, uuid)
  from public, anon, service_role, authenticator;
revoke all on function public.record_verification_document(text, uuid, text, text, text, integer)
  from public, anon, service_role, authenticator;

grant execute on function public.submit_teacher_verification_application(text) to authenticated;
grant execute on function public.submit_institution_application(text, text, text, text, text, text)
  to authenticated;
grant execute on function public.update_managed_institution(uuid, text, text, text, text, text, text)
  to authenticated;
grant execute on function public.create_institution_teacher_invitation(uuid, text, text, timestamptz)
  to authenticated;
grant execute on function public.redeem_institution_teacher_invitation(text) to authenticated;
grant execute on function public.review_teacher_verification_application(uuid, text, text, uuid)
  to authenticated;
grant execute on function public.suspend_verified_teacher(uuid, text, uuid) to authenticated;
grant execute on function public.review_institution_application(uuid, text, text, uuid)
  to authenticated;
grant execute on function public.set_institution_suspension(uuid, boolean, text, uuid)
  to authenticated;
grant execute on function public.apply_institution_admin_change_request(uuid, text, uuid)
  to admin_security_owner;
grant execute on function public.approve_platform_admin_change_request(uuid, text, uuid)
  to authenticated;
grant execute on function public.list_institution_admin_change_requests()
  to authenticated;
grant execute on function public.assign_institution_admin(uuid, uuid, text, uuid)
  to authenticated;
grant execute on function public.revoke_institution_admin(uuid, uuid, text, uuid)
  to authenticated;
grant execute on function public.record_verification_document(text, uuid, text, text, text, integer)
  to authenticated;

drop policy if exists "teachers_manage_own_classrooms" on public.classrooms;
create policy teachers_manage_own_verified_classrooms
  on public.classrooms for all to authenticated
  using (auth.uid() = teacher_id and public.is_current_user_verified_teacher())
  with check (auth.uid() = teacher_id and public.is_current_user_verified_teacher());
create policy phase6_owner_classrooms_read
  on public.classrooms for select to admin_security_owner using (true);

drop policy if exists "teachers_read_own_classroom_students" on public.classroom_students;
create policy teachers_read_own_verified_classroom_students
  on public.classroom_students for select to authenticated
  using (
    public.is_current_user_verified_teacher()
    and exists (
      select 1 from public.classrooms c
      where c.id = classroom_id and c.teacher_id = auth.uid()
    )
  );
drop policy if exists "teachers_add_students_to_own_classrooms" on public.classroom_students;
create policy teachers_add_students_to_own_verified_classrooms
  on public.classroom_students for insert to authenticated
  with check (
    public.is_current_user_verified_teacher()
    and exists (
      select 1 from public.classrooms c
      where c.id = classroom_id and c.teacher_id = auth.uid()
    )
  );
drop policy if exists "teachers_remove_students_from_own_classrooms" on public.classroom_students;
create policy teachers_remove_students_from_own_verified_classrooms
  on public.classroom_students for delete to authenticated
  using (
    public.is_current_user_verified_teacher()
    and exists (
      select 1 from public.classrooms c
      where c.id = classroom_id and c.teacher_id = auth.uid()
    )
  );
create policy phase6_owner_classroom_students_read
  on public.classroom_students for select to admin_security_owner using (true);

drop policy if exists "teachers_manage_assignments_for_own_classes" on public.classroom_assignments;
create policy teachers_manage_assignments_for_verified_own_classes
  on public.classroom_assignments for all to authenticated
  using (
    auth.uid() = teacher_id
    and public.is_current_user_verified_teacher()
    and exists (
      select 1 from public.classrooms c
      where c.id = classroom_id and c.teacher_id = auth.uid()
    )
  )
  with check (
    auth.uid() = teacher_id
    and public.is_current_user_verified_teacher()
    and exists (
      select 1 from public.classrooms c
      where c.id = classroom_id and c.teacher_id = auth.uid()
    )
  );

create or replace function public.lookup_student_by_id(p_student_id text)
returns table (id uuid, student_id text, full_name text)
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if not public.is_current_user_verified_teacher() then
    raise exception 'verified teacher access required' using errcode = '42501';
  end if;
  return query
    select p.id, p.student_id, coalesce(p.full_name, '')
    from public.profiles p
    where p.student_id = p_student_id and p.role = 'student';
end;
$$;

create or replace function public.get_classroom_roster(p_classroom_id uuid)
returns table (id uuid, student_id text, full_name text, joined_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if not public.is_current_user_verified_teacher() or not exists (
    select 1 from public.classrooms c
    where c.id = p_classroom_id and c.teacher_id = auth.uid()
  ) then
    raise exception 'verified classroom access required' using errcode = '42501';
  end if;
  return query
    select cs.id, p.student_id, coalesce(p.full_name, ''), cs.joined_at
    from public.classroom_students cs
    join public.profiles p on p.student_id = cs.student_id and p.role = 'student'
    where cs.classroom_id = p_classroom_id
    order by p.full_name, p.student_id;
end;
$$;

create or replace function public.get_rostered_student_progress(p_student_id text)
returns table (
  student_id text,
  full_name text,
  xp_total integer,
  current_streak integer,
  last_active_date date
)
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if not public.is_current_user_verified_teacher() or not exists (
    select 1
    from public.classroom_students cs
    join public.classrooms c on c.id = cs.classroom_id
    where cs.student_id = p_student_id and c.teacher_id = auth.uid()
  ) then
    raise exception 'verified roster access required' using errcode = '42501';
  end if;
  return query
    select p.student_id, coalesce(p.full_name, ''),
      coalesce(sa.xp_total, 0), coalesce(sa.current_streak, 0), sa.last_active_date
    from public.profiles p
    left join public.student_activity sa on sa.student_id = p.id
    where p.student_id = p_student_id and p.role = 'student';
end;
$$;

create or replace function public.is_teacher_rostered_student(p_auth_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select public.is_current_user_verified_teacher() and exists (
    select 1
    from public.profiles p
    join public.classroom_students cs on cs.student_id = p.student_id
    join public.classrooms c on c.id = cs.classroom_id
    where p.id = p_auth_user_id and c.teacher_id = auth.uid()
  );
$$;

alter function public.lookup_student_by_id(text) owner to admin_security_owner;
alter function public.get_classroom_roster(uuid) owner to admin_security_owner;
alter function public.get_rostered_student_progress(text) owner to admin_security_owner;
alter function public.is_teacher_rostered_student(uuid) owner to admin_security_owner;
revoke all on function public.lookup_student_by_id(text)
  from public, anon, service_role, authenticator;
revoke all on function public.get_classroom_roster(uuid)
  from public, anon, service_role, authenticator;
revoke all on function public.get_rostered_student_progress(text)
  from public, anon, service_role, authenticator;
revoke all on function public.is_teacher_rostered_student(uuid)
  from public, anon, service_role, authenticator;
grant execute on function public.lookup_student_by_id(text) to authenticated;
grant execute on function public.get_classroom_roster(uuid) to authenticated;
grant execute on function public.get_rostered_student_progress(text) to authenticated;
grant execute on function public.is_teacher_rostered_student(uuid) to authenticated;
drop policy if exists teachers_read_rostered_student_activity on public.student_activity;
create policy teachers_read_rostered_student_activity
  on public.student_activity for select to authenticated
  using (public.is_teacher_rostered_student(student_id));
create policy phase6_owner_rostered_student_activity_read
  on public.student_activity for select to admin_security_owner
  using (public.is_teacher_rostered_student(student_id));

create or replace function public.prevent_unverified_teacher_attention_share()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_institution_id uuid;
begin
  if new.recipient_role = 'teacher'
    and new.revoked_at is null
  then
    select tp.institution_id into v_institution_id
    from public.teacher_profiles tp
    where tp.id = new.recipient_user_id;
    if not found then
      raise exception 'teacher verification is required for attention sharing'
        using errcode = '42501';
    end if;
    if v_institution_id is not null then
      perform 1 from public.institutions i
      where i.id = v_institution_id and i.status = 'approved'
      for share;
      if not found then
        raise exception 'teacher verification is required for attention sharing'
          using errcode = '42501';
      end if;
    end if;
    perform 1 from public.teacher_profiles tp
    where tp.id = new.recipient_user_id and tp.verification_status = 'approved'
    for share;
    if not found or not public.is_verified_teacher_user(new.recipient_user_id) then
      raise exception 'teacher verification is required for attention sharing'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
alter function public.prevent_unverified_teacher_attention_share() owner to admin_security_owner;
revoke all on function public.prevent_unverified_teacher_attention_share()
  from public, anon, authenticated, service_role, authenticator;
create trigger prevent_unverified_teacher_attention_share
  before insert or update on public.attention_shares
  for each row execute function public.prevent_unverified_teacher_attention_share();

drop policy if exists attention_shares_student_select on public.attention_shares;
create policy attention_shares_student_select
  on public.attention_shares for select to authenticated
  using (auth.uid() = student_id);
drop policy if exists attention_share_invites_student_select on public.attention_share_invites;
create policy attention_share_invites_student_select
  on public.attention_share_invites for select to authenticated
  using (auth.uid() = student_id);
drop policy if exists attention_shares_recipient_select on public.attention_shares;
create policy attention_shares_recipient_select
  on public.attention_shares for select to authenticated
  using (
    auth.uid() = recipient_user_id
    and revoked_at is null
    and (
      recipient_role <> 'teacher'
      or public.is_current_user_verified_teacher()
    )
  );

create or replace function public.redeem_attention_share_invite(
  p_token_hash text,
  p_recipient_user_id uuid,
  p_recipient_email text,
  p_recipient_role text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_invite public.attention_share_invites%rowtype;
  v_email text;
  v_role text;
begin
  select pg_catalog.lower(p.email), p.role
    into v_email, v_role
  from public.profiles p
  where p.id = p_recipient_user_id;

  if v_email is null
    or p_recipient_email is null
    or p_recipient_role is null
    or v_email <> pg_catalog.lower(p_recipient_email)
    or v_role <> p_recipient_role
    or v_role not in ('parent', 'teacher') then
    return false;
  end if;

  select i.* into v_invite
  from public.attention_share_invites i
  where i.token_hash = p_token_hash
    and pg_catalog.lower(i.recipient_email) = v_email
    and i.redeemed_at is null
    and i.revoked_at is null
    and i.expires_at > now()
  for update;
  if not found then
    return false;
  end if;

  if p_recipient_role = 'teacher'
    and not public.is_verified_teacher_user(p_recipient_user_id) then
    return false;
  end if;
  if p_recipient_role = 'teacher' and not exists (
    select 1
    from public.profiles student_profile
    join public.classroom_students membership
      on membership.student_id = student_profile.student_id
    join public.classrooms classroom
      on classroom.id = membership.classroom_id
    where student_profile.id = v_invite.student_id
      and classroom.teacher_id = p_recipient_user_id
  ) then
    return false;
  end if;
  if exists (
    select 1 from public.attention_shares s
    where s.student_id = v_invite.student_id
      and s.recipient_user_id = p_recipient_user_id
      and s.revoked_at is null
  ) then
    return false;
  end if;

  update public.attention_share_invites
  set redeemed_by = p_recipient_user_id, redeemed_at = now()
  where id = v_invite.id;
  insert into public.attention_shares (
    student_id, recipient_user_id, recipient_role,
    share_focus_summary, share_task_progress, share_accommodations
  ) values (
    v_invite.student_id, p_recipient_user_id, p_recipient_role,
    v_invite.share_focus_summary, v_invite.share_task_progress,
    v_invite.share_accommodations
  )
  on conflict (student_id, recipient_user_id) do update
  set recipient_role = excluded.recipient_role,
      share_focus_summary = excluded.share_focus_summary,
      share_task_progress = excluded.share_task_progress,
      share_accommodations = excluded.share_accommodations,
      created_at = now(),
      revoked_at = null;
  return true;
end;
$$;
alter function public.redeem_attention_share_invite(text, uuid, text, text)
  owner to admin_security_owner;
revoke all on function public.redeem_attention_share_invite(text, uuid, text, text)
  from public, anon, authenticated, authenticator, admin_security_owner;
grant execute on function public.redeem_attention_share_invite(text, uuid, text, text)
  to service_role;

create policy phase6_owner_attention_shares
  on public.attention_shares for all to admin_security_owner using (true) with check (true);
create policy phase6_owner_attention_invites
  on public.attention_share_invites for all to admin_security_owner using (true) with check (true);

with revoked as (
  update public.attention_shares s
  set revoked_at = now()
  where s.recipient_role = 'teacher'
    and s.revoked_at is null
    and not public.is_verified_teacher_user(s.recipient_user_id)
  returning s.recipient_user_id
)
insert into public.verification_audit_log (
  actor_user_id, target_type, target_id, action, previous_status, new_status, reason
)
select null, 'teacher', r.recipient_user_id, 'legacy_teacher_attention_share_revoked',
  'active', 'revoked', 'Teacher verification is pending; renewed student consent is required'
from (select distinct recipient_user_id from revoked) r;

with revoked as (
  update public.attention_share_invites invite
  set revoked_at = now()
  where invite.redeemed_at is null
    and invite.revoked_at is null
    and exists (
      select 1
      from public.profiles p
      join public.teacher_profiles tp on tp.id = p.id
      where p.role = 'teacher'
        and pg_catalog.lower(p.email) = pg_catalog.lower(invite.recipient_email)
        and not public.is_verified_teacher_user(p.id)
    )
  returning invite.recipient_email
)
insert into public.verification_audit_log (
  actor_user_id, target_type, target_id, action, previous_status, new_status, reason
)
select null, 'teacher', tp.id, 'legacy_teacher_attention_invite_revoked',
  'pending', 'revoked', 'Teacher verification is pending; renewed student consent is required'
from public.teacher_profiles tp
join public.profiles p on p.id = tp.id
where exists (
  select 1 from revoked r
  where pg_catalog.lower(r.recipient_email) = pg_catalog.lower(p.email)
);

insert into storage.buckets as existing_bucket
  (id, name, public, file_size_limit, allowed_mime_types)
values (
  'verification-documents',
  'verification-documents',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']::text[]
)
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = least(
      coalesce(existing_bucket.file_size_limit, excluded.file_size_limit),
      excluded.file_size_limit
    ),
    allowed_mime_types = case
      when existing_bucket.allowed_mime_types is null then excluded.allowed_mime_types
      else coalesce((
        select array_agg(existing_mime.mime order by existing_mime.mime)
        from unnest(existing_bucket.allowed_mime_types) as existing_mime(mime)
        join unnest(excluded.allowed_mime_types) as required_mime(mime)
          on required_mime.mime = existing_mime.mime
      ), array[]::text[])
    end;
create policy verification_documents_owner_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'verification-documents'
    and exists (
      select 1 from public.verification_documents d
      where d.object_path = storage.objects.name
        and d.uploaded_by = auth.uid()
    )
  );

do $$
declare
  v_owner oid;
  v_definer_count bigint;
begin
  select oid into v_owner
  from pg_catalog.pg_roles
  where rolname = 'admin_security_owner'
    and not rolsuper and not rolcanlogin and not rolinherit and not rolbypassrls
    and not rolcreatedb and not rolcreaterole and not rolreplication;
  if v_owner is null
    or pg_catalog.pg_has_role('authenticated', 'admin_security_owner', 'MEMBER')
    or pg_catalog.pg_has_role('anon', 'admin_security_owner', 'MEMBER')
    or pg_catalog.pg_has_role('admin_security_owner', 'authenticated', 'MEMBER')
    or pg_catalog.pg_has_role('admin_security_owner', 'anon', 'MEMBER')
    or pg_catalog.pg_has_role('admin_security_owner', 'service_role', 'MEMBER')
    or pg_catalog.pg_has_role('admin_security_owner', 'authenticator', 'MEMBER')
    or pg_catalog.pg_has_role('authenticator', 'admin_security_owner', 'MEMBER')
    or pg_catalog.pg_has_role('service_role', 'admin_security_owner', 'MEMBER') then
    raise exception 'Phase 4 security owner attributes or memberships are unsafe';
  end if;
  if (
    select pg_catalog.count(*)
    from pg_catalog.pg_class c
    where c.oid in (
      'public.teacher_profiles'::pg_catalog.regclass,
      'public.institutions'::pg_catalog.regclass,
      'public.teacher_verification_applications'::pg_catalog.regclass,
      'public.institution_admins'::pg_catalog.regclass,
      'public.institution_admin_change_requests'::pg_catalog.regclass,
      'public.institution_teacher_invitations'::pg_catalog.regclass,
      'public.verification_documents'::pg_catalog.regclass,
      'public.verification_audit_log'::pg_catalog.regclass
    )
      and c.relrowsecurity
      and c.relforcerowsecurity
  ) <> 8 then
    raise exception 'Phase 6 tables are missing RLS or FORCE RLS';
  end if;
  if pg_catalog.has_table_privilege('authenticated', 'public.teacher_profiles', 'UPDATE')
    or pg_catalog.has_table_privilege('authenticated', 'public.teacher_profiles', 'INSERT')
    or pg_catalog.has_table_privilege('authenticated', 'public.teacher_profiles', 'DELETE')
    or pg_catalog.has_column_privilege(
      'authenticated', 'public.teacher_profiles', 'verification_status', 'UPDATE'
    )
    or pg_catalog.has_table_privilege('authenticated', 'public.institution_admins', 'INSERT')
    or pg_catalog.has_table_privilege('authenticated', 'public.institution_admins', 'UPDATE')
    or pg_catalog.has_table_privilege('authenticated', 'public.institution_admin_change_requests', 'SELECT')
    or pg_catalog.has_table_privilege('authenticated', 'public.institution_admin_change_requests', 'INSERT')
    or pg_catalog.has_table_privilege('authenticated', 'public.institution_admin_change_requests', 'UPDATE')
    or pg_catalog.has_table_privilege('authenticated', 'public.institution_admin_change_requests', 'DELETE')
    or pg_catalog.has_table_privilege('authenticated', 'public.verification_audit_log', 'UPDATE')
    or pg_catalog.has_table_privilege('authenticated', 'public.verification_audit_log', 'DELETE')
    or pg_catalog.has_table_privilege('authenticated', 'public.verification_audit_log', 'TRUNCATE')
    or pg_catalog.has_table_privilege('service_role', 'public.verification_audit_log', 'INSERT')
    or pg_catalog.has_table_privilege('service_role', 'public.verification_audit_log', 'UPDATE')
    or pg_catalog.has_table_privilege('service_role', 'public.verification_audit_log', 'DELETE')
    or pg_catalog.has_table_privilege('service_role', 'public.verification_audit_log', 'TRUNCATE')
    or pg_catalog.has_table_privilege('anon', 'public.verification_audit_log', 'INSERT')
    or pg_catalog.has_table_privilege('anon', 'public.verification_audit_log', 'UPDATE')
    or pg_catalog.has_table_privilege('anon', 'public.verification_audit_log', 'DELETE')
    or pg_catalog.has_table_privilege('anon', 'public.verification_audit_log', 'TRUNCATE') then
    raise exception 'Application roles have unintended verification write privileges';
  end if;
  if not exists (
      select 1 from pg_catalog.pg_trigger t
      where t.tgrelid = 'public.verification_audit_log'::pg_catalog.regclass
        and t.tgname = 'verification_audit_append_only'
        and not t.tgisinternal
    )
    or not exists (
      select 1 from pg_catalog.pg_trigger t
      where t.tgrelid = 'public.verification_audit_log'::pg_catalog.regclass
        and t.tgname = 'verification_audit_prevent_truncate'
        and not t.tgisinternal
    ) then
    raise exception 'Verification audit mutation protections are incomplete';
  end if;
  if pg_catalog.has_function_privilege(
      'anon',
      'public.review_teacher_verification_application(uuid,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or pg_catalog.has_function_privilege(
      'service_role',
      'public.review_teacher_verification_application(uuid,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or not pg_catalog.has_function_privilege(
      'authenticated',
      'public.review_teacher_verification_application(uuid,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    ) then
    raise exception 'Teacher review function ACL is invalid';
  end if;
  if pg_catalog.has_function_privilege(
      'authenticated',
      'public.is_verified_teacher_user(uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    ) then
    raise exception 'Application roles can query arbitrary teacher verification status';
  end if;
  if pg_catalog.has_function_privilege(
      'authenticated',
      'public.apply_institution_admin_change_request(uuid,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or pg_catalog.has_function_privilege(
      'anon',
      'public.list_institution_admin_change_requests()'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or pg_catalog.has_function_privilege(
      'service_role',
      'public.list_institution_admin_change_requests()'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or not pg_catalog.has_function_privilege(
      'authenticated',
      'public.list_institution_admin_change_requests()'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or not pg_catalog.has_function_privilege(
      'authenticated',
      'public.approve_platform_admin_change_request(uuid,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    ) then
    raise exception 'Institution administrator approval function ACL is invalid';
  end if;
  select pg_catalog.count(*) into v_definer_count
  from (values
    ('public.is_verified_teacher_user(uuid)'::pg_catalog.regprocedure),
    ('public.is_current_user_verified_teacher()'::pg_catalog.regprocedure),
    ('public.is_current_user_institution_admin(uuid)'::pg_catalog.regprocedure),
    ('public.has_fresh_verification_auth()'::pg_catalog.regprocedure),
    ('public.record_new_teacher_pending_application()'::pg_catalog.regprocedure),
    ('public.submit_teacher_verification_application(text)'::pg_catalog.regprocedure),
    ('public.submit_institution_application(text,text,text,text,text,text)'::pg_catalog.regprocedure),
    ('public.update_managed_institution(uuid,text,text,text,text,text,text)'::pg_catalog.regprocedure),
    ('public.create_institution_teacher_invitation(uuid,text,text,timestamptz)'::pg_catalog.regprocedure),
    ('public.redeem_institution_teacher_invitation(text)'::pg_catalog.regprocedure),
    ('public.review_teacher_verification_application(uuid,text,text,uuid)'::pg_catalog.regprocedure),
    ('public.suspend_verified_teacher(uuid,text,uuid)'::pg_catalog.regprocedure),
    ('public.review_institution_application(uuid,text,text,uuid)'::pg_catalog.regprocedure),
    ('public.set_institution_suspension(uuid,boolean,text,uuid)'::pg_catalog.regprocedure),
    ('public.assign_institution_admin(uuid,uuid,text,uuid)'::pg_catalog.regprocedure),
    ('public.revoke_institution_admin(uuid,uuid,text,uuid)'::pg_catalog.regprocedure),
    ('public.record_verification_document(text,uuid,text,text,text,integer)'::pg_catalog.regprocedure),
    ('public.lookup_student_by_id(text)'::pg_catalog.regprocedure),
    ('public.get_classroom_roster(uuid)'::pg_catalog.regprocedure),
    ('public.get_rostered_student_progress(text)'::pg_catalog.regprocedure),
    ('public.is_teacher_rostered_student(uuid)'::pg_catalog.regprocedure),
    ('public.apply_institution_admin_change_request(uuid,text,uuid)'::pg_catalog.regprocedure),
    ('public.list_institution_admin_change_requests()'::pg_catalog.regprocedure),
    ('public.prevent_unverified_teacher_attention_share()'::pg_catalog.regprocedure),
    ('public.redeem_attention_share_invite(text,uuid,text,text)'::pg_catalog.regprocedure)
  ) expected(function_oid)
  join pg_catalog.pg_proc p on p.oid = expected.function_oid
  where p.proowner = v_owner
    and p.prosecdef
    and coalesce(p.proconfig, array[]::text[])
      @> array['search_path=pg_catalog, pg_temp']::text[];
  if v_definer_count <> 25 then
    raise exception 'Phase 6 SECURITY DEFINER ownership or search_path verification failed';
  end if;
end
$$;

commit;
