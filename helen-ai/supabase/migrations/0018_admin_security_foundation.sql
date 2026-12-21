begin;

do $$
begin
  if current_user <> 'postgres'
    or not exists (
      select 1
      from pg_catalog.pg_roles
      where rolname = current_user and rolsuper
    ) then
    raise exception 'Migration must run as the trusted postgres superuser';
  end if;
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'postgres') then
    raise exception 'Trusted postgres operator role is unavailable';
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'admin_security_owner') then
    raise exception 'admin_security_owner already exists; audit it before creating this migration role';
  end if;
  if exists (
    select 1
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'provision_initial_platform_admin'
  ) then
    raise exception 'A bootstrap function already exists; inspect and remove stale overloads before migration';
  end if;
  if pg_catalog.pg_has_role('anon', 'postgres', 'MEMBER')
    or pg_catalog.pg_has_role('authenticated', 'postgres', 'MEMBER')
    or pg_catalog.pg_has_role('service_role', 'postgres', 'MEMBER')
    or pg_catalog.pg_has_role('authenticator', 'postgres', 'MEMBER') then
    raise exception 'Application roles must not be members of the trusted postgres role';
  end if;
  execute 'create role admin_security_owner nologin noinherit nobypassrls';
end
$$;

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_delete_own" on public.profiles;

revoke all on public.profiles from public, anon, authenticated, service_role, authenticator;
grant select on public.profiles to authenticated, service_role;
grant update (full_name) on public.profiles to authenticated;

do $$
declare
  policy_row record;
begin
  for policy_row in
    select policyname
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and tablename = 'profiles'
  loop
    execute pg_catalog.format(
      'drop policy %I on public.profiles',
      policy_row.policyname
    );
  end loop;
end
$$;

create policy "profiles_select_own"
  on public.profiles
  for select
  to authenticated
  using (auth.uid() = id);

create policy "profiles_update_full_name_self"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

create or replace function public.keep_profile_authorization_fields_system_managed()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  if new.role is distinct from old.role then
    raise exception 'profile role is system managed';
  end if;
  if new.student_id is distinct from old.student_id then
    raise exception 'student_id is system managed';
  end if;
  if new.email is distinct from old.email then
    raise exception 'profile email is system managed';
  end if;
  return new;
end;
$$;

drop trigger if exists keep_profile_role_system_managed on public.profiles;
drop trigger if exists keep_profile_authorization_fields_system_managed on public.profiles;
create trigger keep_profile_authorization_fields_system_managed
  before update of role, student_id, email on public.profiles
  for each row execute function public.keep_profile_authorization_fields_system_managed();

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  requested_role text := new.raw_user_meta_data->>'role';
  new_role public.user_role;
  teacher_institute text;
  teacher_place text;
begin
  new_role := case
    when requested_role in ('student', 'teacher', 'parent') then requested_role::public.user_role
    else 'student'::public.user_role
  end;

  insert into public.profiles (id, email, full_name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''), new_role)
  on conflict (id) do nothing;

  if new_role = 'teacher' then
    teacher_institute := nullif(trim(new.raw_user_meta_data->>'institute_name'), '');
    teacher_place := nullif(trim(new.raw_user_meta_data->>'place'), '');
    if teacher_institute is null or teacher_place is null then
      raise exception 'Teacher registration requires an institute name and place';
    end if;

    insert into public.teacher_profiles (id, institute_name, place, designation)
    values (new.id, teacher_institute, teacher_place,
            nullif(trim(new.raw_user_meta_data->>'designation'), ''))
    on conflict (id) do nothing;
  end if;

  return new;
end;
$$;

do $$
begin
  if pg_catalog.to_regclass('public.platform_admin_grants') is not null
    or pg_catalog.to_regclass('public.platform_admin_change_requests') is not null
    or pg_catalog.to_regclass('public.platform_admin_change_request_approvals') is not null
    or pg_catalog.to_regclass('public.admin_audit_log') is not null
    or pg_catalog.to_regclass('public.admin_bootstrap_state') is not null then
    raise exception 'Admin security tables already exist; inspect and reconcile before migration';
  end if;
end
$$;

create table public.platform_admin_grants (
  grant_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  permission text not null check (permission in (
    'platform.control.grant',
    'platform.control.revoke',
    'platform.control.approve',
    'platform.audit.read',
    'platform.metrics.read'
  )),
  grantor uuid references auth.users(id) on delete set null,
  granted_at timestamptz not null default now(),
  grant_reason text not null check (length(trim(grant_reason)) > 0),
  grant_source text not null
    check (grant_source in ('initial_bootstrap', 'change_request')),
  revoked_by uuid references auth.users(id) on delete set null,
  revoked_at timestamptz,
  revoke_reason text,
  status text not null default 'active'
    check (status in ('active', 'revoked')),
  check (
    (status = 'active' and revoked_at is null and revoked_by is null and revoke_reason is null)
    or
    (status = 'revoked' and revoked_at is not null and revoked_by is not null
      and length(trim(revoke_reason)) > 0)
  )
);

create unique index if not exists platform_admin_grants_one_active
  on public.platform_admin_grants (user_id, permission)
  where status = 'active';
create index if not exists platform_admin_grants_permission_active
  on public.platform_admin_grants (permission, status);

create or replace function public.prevent_platform_admin_grant_reactivation()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  if old.status = 'revoked' then
    raise exception 'revoked administrator grants are immutable';
  end if;
  if old.user_id is distinct from new.user_id
    or old.permission is distinct from new.permission
    or old.grantor is distinct from new.grantor
    or old.granted_at is distinct from new.granted_at
    or old.grant_reason is distinct from new.grant_reason
    or old.grant_source is distinct from new.grant_source then
    raise exception 'administrator grant identity is immutable';
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_platform_admin_grant_reactivation on public.platform_admin_grants;
create trigger prevent_platform_admin_grant_reactivation
  before update on public.platform_admin_grants
  for each row execute function public.prevent_platform_admin_grant_reactivation();

create table public.platform_admin_change_requests (
  request_id uuid primary key default gen_random_uuid(),
  requester_user_id uuid not null references auth.users(id) on delete restrict,
  target_user_id uuid not null references auth.users(id) on delete restrict,
  change_type text not null
    check (change_type in ('grant_permission', 'appointment', 'sensitive_permission_change', 'revoke_permission')),
  permission text not null check (permission in (
    'platform.control.grant',
    'platform.control.revoke',
    'platform.control.approve',
    'platform.audit.read',
    'platform.metrics.read'
  )),
  request_reason text not null check (length(trim(request_reason)) > 0),
  status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected')),
  required_approvals integer not null default 2 check (required_approvals = 2),
  decision_reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  check (
    (status = 'pending' and decided_at is null and decided_by is null and decision_reason is null)
    or
    (status in ('approved', 'rejected') and decided_at is not null and decided_by is not null
      and length(trim(decision_reason)) > 0)
  )
);

create table public.platform_admin_change_request_approvals (
  request_id uuid not null references public.platform_admin_change_requests(request_id) on delete restrict,
  approver_user_id uuid not null references auth.users(id) on delete restrict,
  approved_at timestamptz not null default now(),
  auth_time bigint not null check (auth_time > 0),
  reason text not null check (length(trim(reason)) > 0),
  primary key (request_id, approver_user_id)
);

create table public.admin_audit_log (
  audit_id uuid primary key default gen_random_uuid(),
  action text not null,
  actor_user_id uuid,
  target_user_id uuid,
  permission text,
  reason text,
  correlation_id uuid not null,
  created_at timestamptz not null default now(),
  actor_db_role text,
  evidence_reference text
);

create table public.admin_bootstrap_state (
  singleton boolean primary key default true check (singleton),
  completed_at timestamptz not null,
  operator_db_role name not null,
  external_approval_reference text not null,
  first_admin_user_id uuid not null references auth.users(id) on delete restrict,
  second_admin_user_id uuid not null references auth.users(id) on delete restrict,
  third_admin_user_id uuid not null references auth.users(id) on delete restrict,
  check (
    first_admin_user_id <> second_admin_user_id
    and first_admin_user_id <> third_admin_user_id
    and second_admin_user_id <> third_admin_user_id
  )
);

grant create, usage on schema public to admin_security_owner;
grant usage on schema auth to admin_security_owner;
grant execute on function auth.uid() to admin_security_owner;
grant execute on function auth.jwt() to admin_security_owner;

create or replace function public.log_admin_security_denial(
  p_action text,
  p_actor uuid,
  p_target uuid,
  p_permission text,
  p_reason_code text,
  p_correlation_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  raise log '%', pg_catalog.jsonb_build_object(
    'event', 'admin_security_denial',
    'action', p_action,
    'actor_user_id', p_actor,
    'target_user_id', p_target,
    'permission', p_permission,
    'reason_code', p_reason_code,
    'correlation_id', p_correlation_id,
    'database_session_user', session_user,
    'occurred_at', pg_catalog.clock_timestamp()
  )::text;
end;
$$;

alter table public.platform_admin_grants owner to admin_security_owner;
alter table public.platform_admin_change_requests owner to admin_security_owner;
alter table public.platform_admin_change_request_approvals owner to admin_security_owner;
alter table public.admin_audit_log owner to admin_security_owner;
alter table public.admin_bootstrap_state owner to admin_security_owner;

alter table public.platform_admin_grants enable row level security;
alter table public.platform_admin_change_requests enable row level security;
alter table public.platform_admin_change_request_approvals enable row level security;
alter table public.admin_audit_log enable row level security;
alter table public.admin_bootstrap_state enable row level security;

alter table public.platform_admin_grants force row level security;
alter table public.platform_admin_change_requests force row level security;
alter table public.platform_admin_change_request_approvals force row level security;
alter table public.admin_audit_log force row level security;
alter table public.admin_bootstrap_state force row level security;

revoke all on public.platform_admin_grants,
  public.platform_admin_change_requests,
  public.platform_admin_change_request_approvals,
  public.admin_audit_log,
  public.admin_bootstrap_state
  from public, anon, authenticated, service_role, authenticator;

create policy owner_full_access_grants
  on public.platform_admin_grants
  for all
  to admin_security_owner
  using (true)
  with check (true);
create policy owner_full_access_requests
  on public.platform_admin_change_requests
  for all
  to admin_security_owner
  using (true)
  with check (true);
create policy owner_full_access_request_approvals
  on public.platform_admin_change_request_approvals
  for all
  to admin_security_owner
  using (true)
  with check (true);
create policy owner_full_access_audit
  on public.admin_audit_log
  for all
  to admin_security_owner
  using (true)
  with check (true);
create policy owner_full_access_bootstrap_state
  on public.admin_bootstrap_state
  for all
  to admin_security_owner
  using (true)
  with check (true);

create or replace function public.prevent_admin_audit_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, pg_temp
as $$
begin
  raise exception 'admin_audit_log is append-only';
end;
$$;

drop trigger if exists prevent_admin_audit_mutation on public.admin_audit_log;
create trigger prevent_admin_audit_mutation
  before update or delete on public.admin_audit_log
  for each row execute function public.prevent_admin_audit_mutation();
drop trigger if exists prevent_admin_audit_truncate on public.admin_audit_log;
create trigger prevent_admin_audit_truncate
  before truncate on public.admin_audit_log
  for each statement execute function public.prevent_admin_audit_mutation();

alter function public.prevent_admin_audit_mutation() owner to admin_security_owner;
alter function public.log_admin_security_denial(text, uuid, uuid, text, text, uuid)
  owner to admin_security_owner;
alter function public.prevent_platform_admin_grant_reactivation()
  owner to admin_security_owner;

grant execute on function public.log_admin_security_denial(text, uuid, uuid, text, text, uuid)
  to admin_security_owner;

create or replace function public.user_has_platform_permission(
  p_user_id uuid,
  p_permission text
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select p_user_id is not null and exists (
    select 1
    from public.platform_admin_grants g
    where g.user_id = p_user_id
      and g.permission = p_permission
      and g.status = 'active'
  );
$$;

create or replace function public.has_platform_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
  select public.user_has_platform_permission(auth.uid(), p_permission);
$$;

create or replace function public.has_fresh_platform_permission(p_permission text)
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
  if v_claims is null then
    return false;
  end if;
  if not public.has_platform_permission(p_permission) then
    return false;
  end if;
  if v_claims ->> 'aal' is distinct from 'aal2' then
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
  if v_auth_time <= 0 or v_auth_time > v_now then
    return false;
  end if;
  return v_now - v_auth_time between 0 and 600;
end;
$$;

create or replace function public.authorized_admin_audit_read(
  p_since timestamptz default '-infinity',
  p_limit integer default 100
)
returns setof public.admin_audit_log
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if not public.has_platform_permission('platform.audit.read') then
    raise exception 'administrative audit read denied';
  end if;
  if p_limit < 1 or p_limit > 500 then
    raise exception 'invalid audit read limit';
  end if;
  return query
    select *
    from public.admin_audit_log
    where created_at >= p_since
    order by created_at desc
    limit p_limit;
end;
$$;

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
    'platform.metrics.read'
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
      'change_request', v_actor, p_target_user_id, p_permission, 'invalid_change_type', p_correlation_id
    );
    raise exception 'invalid change type';
  end if;
  if p_change_type = 'revoke_permission' then
    if not public.has_fresh_platform_permission('platform.control.revoke') then
      perform public.log_admin_security_denial(
        'change_request', v_actor, p_target_user_id, p_permission, 'fresh_mfa_or_revoke_permission_denied',
        p_correlation_id
      );
      raise exception 'fresh MFA required';
    end if;
  else
    if not public.has_fresh_platform_permission('platform.control.grant') then
      perform public.log_admin_security_denial(
        'change_request', v_actor, p_target_user_id, p_permission, 'fresh_mfa_or_grant_permission_denied',
        p_correlation_id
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
  from public.platform_admin_change_requests
  where request_id = p_request_id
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
    select 1
    from public.platform_admin_change_request_approvals a
    where a.request_id = p_request_id and a.approver_user_id = v_actor
  ) then
    perform public.log_admin_security_denial(
      'approval', v_actor, v_request.target_user_id, v_request.permission,
      'duplicate_approval', p_correlation_id
    );
    raise exception 'duplicate approval';
  end if;

  insert into public.platform_admin_change_request_approvals
    (request_id, approver_user_id, auth_time, reason)
  values (p_request_id, v_actor, (auth.jwt() ->> 'auth_time')::bigint, p_reason);

  insert into public.admin_audit_log
    (action, actor_user_id, target_user_id, permission, reason, correlation_id)
  values ('approval_recorded', v_actor, v_request.target_user_id, v_request.permission,
          p_reason, p_correlation_id);

  select count(*) into v_approval_count
  from public.platform_admin_change_request_approvals
  where request_id = p_request_id;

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
        v_request.requester_user_id,
        'platform.control.revoke'
      ) then
        perform public.log_admin_security_denial(
          'approval', v_actor, v_request.target_user_id, v_request.permission,
          'requester_permission_revoked', p_correlation_id
        );
        raise exception 'requester no longer has the required permission';
      end if;
    elsif not public.user_has_platform_permission(
      v_request.requester_user_id,
      'platform.control.grant'
    ) then
      perform public.log_admin_security_denial(
        'approval', v_actor, v_request.target_user_id, v_request.permission,
        'requester_permission_revoked', p_correlation_id
      );
      raise exception 'requester no longer has the required permission';
    end if;

    if v_request.change_type = 'revoke_permission' then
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
        select 1
        from public.platform_admin_grants
        where user_id = v_request.target_user_id
          and permission = v_request.permission
          and status = 'active'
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

create or replace function public.reject_platform_admin_change_request(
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
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('platform_admin_control'));
  if v_actor is null or not public.has_fresh_platform_permission('platform.control.approve') then
    perform public.log_admin_security_denial(
      'rejection', v_actor, null, 'platform.control.approve',
      'fresh_mfa_or_approval_permission_denied', p_correlation_id
    );
    raise exception 'permission denied';
  end if;
  if nullif(pg_catalog.btrim(p_reason), '') is null
    or pg_catalog.length(p_reason) > 500
    or p_reason ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    perform public.log_admin_security_denial(
      'rejection', v_actor, null, 'platform.control.approve', 'invalid_decision_reason',
      p_correlation_id
    );
    raise exception 'a concise rejection reason is required';
  end if;
  select * into v_request
  from public.platform_admin_change_requests
  where request_id = p_request_id
  for update;
  if v_request.request_id is null then
    perform public.log_admin_security_denial(
      'rejection', v_actor, null, null, 'request_not_found', p_correlation_id
    );
    raise exception 'change request not found';
  end if;
  if v_request.status <> 'pending' then
    perform public.log_admin_security_denial(
      'rejection', v_actor, v_request.target_user_id, v_request.permission,
      'request_not_pending', p_correlation_id
    );
    raise exception 'change request is no longer pending';
  end if;
  if v_actor = v_request.requester_user_id then
    perform public.log_admin_security_denial(
      'rejection', v_actor, v_request.target_user_id, v_request.permission,
      'requester_cannot_reject', p_correlation_id
    );
    raise exception 'requester cannot reject their own request';
  end if;
  if v_actor = v_request.target_user_id then
    perform public.log_admin_security_denial(
      'rejection', v_actor, v_request.target_user_id, v_request.permission,
      'target_cannot_reject', p_correlation_id
    );
    raise exception 'target cannot reject their own privilege change';
  end if;

  update public.platform_admin_change_requests
  set status = 'rejected',
      decision_reason = p_reason,
      decided_at = now(),
      decided_by = v_actor
  where request_id = p_request_id;

  insert into public.admin_audit_log
    (action, actor_user_id, target_user_id, permission, reason, correlation_id)
  values ('approval_rejected', v_actor, v_request.target_user_id, v_request.permission,
          p_reason, p_correlation_id);
  return p_request_id;
end;
$$;

create or replace function public.grant_platform_permission(
  p_target_user_id uuid,
  p_permission text,
  p_reason text,
  p_source text default 'change_request'
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if p_source is distinct from 'change_request' then
    raise exception 'public grant function does not support direct provisioning';
  end if;
  return public.request_platform_admin_change(
    p_target_user_id,
    'grant_permission',
    p_permission,
    p_reason
  );
end;
$$;

create or replace function public.revoke_platform_permission(
  p_target_user_id uuid,
  p_permission text,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  return public.request_platform_admin_change(
    p_target_user_id,
    'revoke_permission',
    p_permission,
    p_reason
  );
end;
$$;

create or replace function public.provision_initial_platform_admin(
  p_first_admin_user_id uuid,
  p_second_admin_user_id uuid,
  p_third_admin_user_id uuid,
  p_external_approval_reference text,
  p_reason text,
  p_correlation_id uuid default pg_catalog.gen_random_uuid()
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
begin
  if session_user <> 'postgres' then
    perform public.log_admin_security_denial(
      'initial_bootstrap', null, null, null, 'untrusted_database_session', p_correlation_id
    );
    raise exception 'initial provisioning requires a direct trusted postgres session';
  end if;
  if p_first_admin_user_id is null
    or p_second_admin_user_id is null
    or p_third_admin_user_id is null
    or p_first_admin_user_id = p_second_admin_user_id
    or p_first_admin_user_id = p_third_admin_user_id
    or p_second_admin_user_id = p_third_admin_user_id then
    perform public.log_admin_security_denial(
      'initial_bootstrap', null, null, null, 'invalid_initial_targets', p_correlation_id
    );
    raise exception 'exactly three distinct initial administrators are required';
  end if;
  if nullif(pg_catalog.btrim(p_external_approval_reference), '') is null
    or pg_catalog.length(p_external_approval_reference) > 128
    or p_external_approval_reference !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$'
    or nullif(pg_catalog.btrim(p_reason), '') is null
    or pg_catalog.length(p_reason) > 500
    or p_reason ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    perform public.log_admin_security_denial(
      'initial_bootstrap', null, null, null, 'missing_approval_evidence', p_correlation_id
    );
    raise exception 'external approval reference and provisioning reason are required';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('platform_admin_control'));
  if exists (select 1 from public.admin_bootstrap_state where singleton) then
    perform public.log_admin_security_denial(
      'initial_bootstrap', null, null, null, 'bootstrap_already_completed', p_correlation_id
    );
    raise exception 'initial administrator bootstrap has already completed';
  end if;
  if exists (
    select 1
    from public.platform_admin_grants
    where status = 'active'
      and permission in (
        'platform.control.grant',
        'platform.control.revoke',
        'platform.control.approve',
        'platform.audit.read'
      )
  ) then
    perform public.log_admin_security_denial(
      'initial_bootstrap', null, null, null, 'preexisting_control_grant', p_correlation_id
    );
    raise exception 'existing control grants prevent initial bootstrap';
  end if;
  if (
    select count(*)
    from auth.users u
    where u.id in (
      p_first_admin_user_id,
      p_second_admin_user_id,
      p_third_admin_user_id
    )
  ) <> 3 then
    perform public.log_admin_security_denial(
      'initial_bootstrap', null, null, null, 'initial_target_not_found', p_correlation_id
    );
    raise exception 'all three approved initial administrator accounts must exist';
  end if;

  insert into public.platform_admin_grants
    (user_id, permission, grant_reason, grant_source)
  select target.user_id, permission.permission, p_reason, 'initial_bootstrap'
  from (values
    (p_first_admin_user_id),
    (p_second_admin_user_id),
    (p_third_admin_user_id)
  ) as target(user_id)
  cross join (values
    ('platform.control.grant'),
    ('platform.control.revoke'),
    ('platform.control.approve'),
    ('platform.audit.read')
  ) as permission(permission);

  insert into public.admin_bootstrap_state (
    singleton, completed_at, operator_db_role, external_approval_reference,
    first_admin_user_id, second_admin_user_id, third_admin_user_id
  ) values (
    true, pg_catalog.clock_timestamp(), session_user, p_external_approval_reference,
    p_first_admin_user_id, p_second_admin_user_id, p_third_admin_user_id
  );

  if (
    select count(*)
    from public.platform_admin_grants g
    where g.user_id in (
      p_first_admin_user_id,
      p_second_admin_user_id,
      p_third_admin_user_id
    )
      and g.status = 'active'
      and g.permission in (
        'platform.control.grant',
        'platform.control.revoke',
        'platform.control.approve',
        'platform.audit.read'
      )
  ) <> 12 then
    raise exception 'initial administrator grant set is incomplete';
  end if;

  insert into public.admin_audit_log (
    action, actor_user_id, target_user_id, permission, reason, correlation_id,
    actor_db_role, evidence_reference
  )
  select
    'initial_control_admin_provisioned', null, target.user_id, permission.permission,
    p_reason, p_correlation_id, session_user::text, p_external_approval_reference
  from (values
    (p_first_admin_user_id),
    (p_second_admin_user_id),
    (p_third_admin_user_id)
  ) as target(user_id)
  cross join (values
    ('platform.control.grant'),
    ('platform.control.revoke'),
    ('platform.control.approve'),
    ('platform.audit.read')
  ) as permission(permission);
end;
$$;

revoke all on function public.has_platform_permission(text)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.user_has_platform_permission(uuid, text)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.has_fresh_platform_permission(text)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.authorized_admin_audit_read(timestamptz, integer)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.request_platform_admin_change(uuid, text, text, text, uuid)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.approve_platform_admin_change_request(uuid, text, uuid)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.reject_platform_admin_change_request(uuid, text, uuid)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.grant_platform_permission(uuid, text, text, text)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.revoke_platform_permission(uuid, text, text)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.provision_initial_platform_admin(uuid, uuid, uuid, text, text, uuid)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.log_admin_security_denial(text, uuid, uuid, text, text, uuid)
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.prevent_admin_audit_mutation()
  from public, anon, authenticated, service_role, authenticator;
revoke all on function public.prevent_platform_admin_grant_reactivation()
  from public, anon, authenticated, service_role, authenticator;

grant execute on function public.provision_initial_platform_admin(uuid, uuid, uuid, text, text, uuid)
  to postgres;

grant execute on function public.has_platform_permission(text) to authenticated;
grant execute on function public.has_fresh_platform_permission(text) to authenticated;
grant execute on function public.authorized_admin_audit_read(timestamptz, integer) to authenticated;
grant execute on function public.request_platform_admin_change(uuid, text, text, text, uuid) to authenticated;
grant execute on function public.approve_platform_admin_change_request(uuid, text, uuid) to authenticated;
grant execute on function public.reject_platform_admin_change_request(uuid, text, uuid) to authenticated;
grant execute on function public.grant_platform_permission(uuid, text, text, text) to authenticated;
grant execute on function public.revoke_platform_permission(uuid, text, text) to authenticated;

alter function public.has_platform_permission(text) owner to admin_security_owner;
alter function public.user_has_platform_permission(uuid, text) owner to admin_security_owner;
alter function public.has_fresh_platform_permission(text) owner to admin_security_owner;
alter function public.authorized_admin_audit_read(timestamptz, integer) owner to admin_security_owner;
alter function public.request_platform_admin_change(uuid, text, text, text, uuid) owner to admin_security_owner;
alter function public.approve_platform_admin_change_request(uuid, text, uuid) owner to admin_security_owner;
alter function public.reject_platform_admin_change_request(uuid, text, uuid) owner to admin_security_owner;
alter function public.grant_platform_permission(uuid, text, text, text) owner to admin_security_owner;
alter function public.revoke_platform_permission(uuid, text, text) owner to admin_security_owner;
alter function public.provision_initial_platform_admin(uuid, uuid, uuid, text, text, uuid)
  owner to postgres;
alter function public.handle_new_user() owner to postgres;

revoke all on function public.handle_new_user()
  from public, anon, authenticated, service_role, authenticator;
revoke create on schema public from admin_security_owner;

do $$
declare
  v_owner pg_catalog.oid;
  v_valid boolean;
  v_function_count integer;
begin
  select oid into v_owner
  from pg_catalog.pg_roles
  where rolname = 'admin_security_owner'
    and not rolsuper
    and not rolcanlogin
    and not rolinherit
    and not rolbypassrls;
  if v_owner is null then
    raise exception 'admin_security_owner role attributes are unsafe';
  end if;
  if pg_catalog.has_schema_privilege('admin_security_owner', 'public', 'CREATE') then
    raise exception 'admin_security_owner retained CREATE on public';
  end if;
  if pg_catalog.pg_has_role('anon', 'admin_security_owner', 'MEMBER')
    or pg_catalog.pg_has_role('authenticated', 'admin_security_owner', 'MEMBER')
    or pg_catalog.pg_has_role('service_role', 'admin_security_owner', 'MEMBER')
    or pg_catalog.pg_has_role('authenticator', 'admin_security_owner', 'MEMBER') then
    raise exception 'Application roles must not be members of admin_security_owner';
  end if;

  select count(*) = 5 into v_valid
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public'
    and c.relname in (
      'platform_admin_grants',
      'platform_admin_change_requests',
      'platform_admin_change_request_approvals',
      'admin_audit_log',
      'admin_bootstrap_state'
    )
    and c.relowner = v_owner
    and c.relrowsecurity
    and c.relforcerowsecurity;
  if not v_valid then
    raise exception 'Protected table ownership or RLS configuration is invalid';
  end if;
  if exists (
    select 1
    from (values
      ('platform_admin_grants', 'owner_full_access_grants'),
      ('platform_admin_change_requests', 'owner_full_access_requests'),
      ('platform_admin_change_request_approvals', 'owner_full_access_request_approvals'),
      ('admin_audit_log', 'owner_full_access_audit'),
      ('admin_bootstrap_state', 'owner_full_access_bootstrap_state')
    ) expected(table_name, policy_name)
    where not exists (
      select 1
      from pg_catalog.pg_policies p
      where p.schemaname = 'public'
        and p.tablename = expected.table_name
        and p.policyname = expected.policy_name
        and p.cmd = 'ALL'
        and p.roles = array['admin_security_owner']::name[]
    )
  ) then
    raise exception 'Protected-table RLS policies are not explicitly scoped';
  end if;
  if not exists (
    select 1 from pg_catalog.pg_policies p
    where p.schemaname = 'public'
      and p.tablename = 'profiles'
      and p.policyname = 'profiles_select_own'
      and p.cmd = 'SELECT'
      and p.roles = array['authenticated']::name[]
  ) or not exists (
    select 1 from pg_catalog.pg_policies p
    where p.schemaname = 'public'
      and p.tablename = 'profiles'
      and p.policyname = 'profiles_update_full_name_self'
      and p.cmd = 'UPDATE'
      and p.roles = array['authenticated']::name[]
  ) then
    raise exception 'Profile SELECT/UPDATE policies are not explicitly scoped';
  end if;

  if exists (
    select 1
    from pg_catalog.unnest(array[
      'platform_admin_grants',
      'platform_admin_change_requests',
      'platform_admin_change_request_approvals',
      'admin_audit_log',
      'admin_bootstrap_state'
    ]) as table_names(table_name)
    cross join pg_catalog.unnest(array[
      'anon', 'authenticated', 'service_role', 'authenticator'
    ]) as role_names(role_name)
    where pg_catalog.has_table_privilege(
        role_name, pg_catalog.format('public.%I', table_name), 'SELECT'
      )
      or pg_catalog.has_table_privilege(
        role_name, pg_catalog.format('public.%I', table_name), 'INSERT'
      )
      or pg_catalog.has_table_privilege(
        role_name, pg_catalog.format('public.%I', table_name), 'UPDATE'
      )
      or pg_catalog.has_table_privilege(
        role_name, pg_catalog.format('public.%I', table_name), 'DELETE'
      )
      or pg_catalog.has_table_privilege(
        role_name, pg_catalog.format('public.%I', table_name), 'TRUNCATE'
      )
  ) then
    raise exception 'Application roles have direct protected-table privileges';
  end if;
  if pg_catalog.has_table_privilege('authenticated', 'public.profiles', 'INSERT')
    or pg_catalog.has_table_privilege('authenticated', 'public.profiles', 'DELETE')
    or pg_catalog.has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
    or not pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'full_name', 'UPDATE')
    or pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'role', 'UPDATE')
    or pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'student_id', 'UPDATE')
    or pg_catalog.has_column_privilege('authenticated', 'public.profiles', 'email', 'UPDATE')
    or pg_catalog.has_table_privilege('service_role', 'public.profiles', 'INSERT')
    or pg_catalog.has_table_privilege('service_role', 'public.profiles', 'UPDATE')
    or pg_catalog.has_table_privilege('service_role', 'public.profiles', 'DELETE') then
    raise exception 'Profile table privileges are broader than approved';
  end if;

  if pg_catalog.has_function_privilege(
      'authenticated',
      'public.provision_initial_platform_admin(uuid,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or pg_catalog.has_function_privilege(
      'anon',
      'public.provision_initial_platform_admin(uuid,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or pg_catalog.has_function_privilege(
      'service_role',
      'public.provision_initial_platform_admin(uuid,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or pg_catalog.has_function_privilege(
      'authenticator',
      'public.provision_initial_platform_admin(uuid,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or not pg_catalog.has_function_privilege(
      'postgres',
      'public.provision_initial_platform_admin(uuid,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    ) then
    raise exception 'Initial bootstrap EXECUTE grants are invalid';
  end if;
  if not pg_catalog.has_function_privilege(
      'authenticated',
      'public.has_platform_permission(text)'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or not pg_catalog.has_function_privilege(
      'authenticated',
      'public.request_platform_admin_change(uuid,text,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or not pg_catalog.has_function_privilege(
      'authenticated',
      'public.approve_platform_admin_change_request(uuid,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    ) then
    raise exception 'Required application function EXECUTE grants are missing';
  end if;

  select p.proowner = v_owner into v_valid
  from pg_catalog.pg_proc p
  where p.oid = 'public.has_platform_permission(text)'::pg_catalog.regprocedure;
  if not v_valid then
    raise exception 'Permission function owner is invalid';
  end if;
  select p.proowner = (select oid from pg_catalog.pg_roles where rolname = 'postgres')
    into v_valid
  from pg_catalog.pg_proc p
  where p.oid = 'public.provision_initial_platform_admin(uuid,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure;
  if not v_valid then
    raise exception 'Bootstrap function owner is invalid';
  end if;
  select p.proowner = (select oid from pg_catalog.pg_roles where rolname = 'postgres')
      and p.prosecdef into v_valid
  from pg_catalog.pg_proc p
  where p.oid = 'public.handle_new_user()'::pg_catalog.regprocedure;
  if not v_valid then
    raise exception 'Signup trigger function owner is invalid';
  end if;
  select count(*) into v_function_count
  from pg_catalog.pg_proc p
  where p.oid in (
    'public.user_has_platform_permission(uuid,text)'::pg_catalog.regprocedure,
    'public.has_platform_permission(text)'::pg_catalog.regprocedure,
    'public.has_fresh_platform_permission(text)'::pg_catalog.regprocedure,
    'public.authorized_admin_audit_read(timestamptz,integer)'::pg_catalog.regprocedure,
    'public.request_platform_admin_change(uuid,text,text,text,uuid)'::pg_catalog.regprocedure,
    'public.approve_platform_admin_change_request(uuid,text,uuid)'::pg_catalog.regprocedure,
    'public.reject_platform_admin_change_request(uuid,text,uuid)'::pg_catalog.regprocedure,
    'public.grant_platform_permission(uuid,text,text,text)'::pg_catalog.regprocedure,
    'public.revoke_platform_permission(uuid,text,text)'::pg_catalog.regprocedure,
    'public.log_admin_security_denial(text,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure
  )
    and p.proowner = v_owner
    and p.prosecdef;
  if v_function_count <> 10 then
    raise exception 'Security-definer function ownership is incomplete';
  end if;
  if pg_catalog.has_function_privilege(
      'authenticated',
      'public.log_admin_security_denial(text,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or pg_catalog.has_function_privilege(
      'service_role',
      'public.log_admin_security_denial(text,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    ) then
    raise exception 'Application roles can directly write denial events';
  end if;
  if pg_catalog.has_function_privilege(
      'authenticated',
      'public.user_has_platform_permission(uuid,text)'::pg_catalog.regprocedure,
      'EXECUTE'
    ) then
    raise exception 'Application roles can query other users permission grants';
  end if;
  if exists (
    select 1
    from pg_catalog.pg_proc p
    cross join lateral pg_catalog.aclexplode(
      coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))
    ) acl
    where p.oid in (
      'public.user_has_platform_permission(uuid,text)'::pg_catalog.regprocedure,
      'public.has_platform_permission(text)'::pg_catalog.regprocedure,
      'public.has_fresh_platform_permission(text)'::pg_catalog.regprocedure,
      'public.authorized_admin_audit_read(timestamptz,integer)'::pg_catalog.regprocedure,
      'public.request_platform_admin_change(uuid,text,text,text,uuid)'::pg_catalog.regprocedure,
      'public.approve_platform_admin_change_request(uuid,text,uuid)'::pg_catalog.regprocedure,
      'public.reject_platform_admin_change_request(uuid,text,uuid)'::pg_catalog.regprocedure,
      'public.grant_platform_permission(uuid,text,text,text)'::pg_catalog.regprocedure,
      'public.revoke_platform_permission(uuid,text,text)'::pg_catalog.regprocedure,
      'public.provision_initial_platform_admin(uuid,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure,
      'public.log_admin_security_denial(text,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure,
      'public.handle_new_user()'::pg_catalog.regprocedure
    )
      and (
        acl.grantee = 0
        or pg_catalog.pg_get_userbyid(acl.grantee) in (
          'anon', 'service_role', 'authenticator'
        )
        or (
          pg_catalog.pg_get_userbyid(acl.grantee) = 'authenticated'
          and p.oid in (
            'public.provision_initial_platform_admin(uuid,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure,
            'public.log_admin_security_denial(text,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure,
            'public.handle_new_user()'::pg_catalog.regprocedure
          )
        )
      )
  ) then
    raise exception 'Security-definer function ACLs contain unintended execution grants';
  end if;
  if exists (
    select 1
    from pg_catalog.pg_proc p
    where p.prosecdef
      and p.oid in (
        'public.user_has_platform_permission(uuid,text)'::pg_catalog.regprocedure,
        'public.has_platform_permission(text)'::pg_catalog.regprocedure,
        'public.has_fresh_platform_permission(text)'::pg_catalog.regprocedure,
        'public.authorized_admin_audit_read(timestamptz,integer)'::pg_catalog.regprocedure,
        'public.request_platform_admin_change(uuid,text,text,text,uuid)'::pg_catalog.regprocedure,
        'public.approve_platform_admin_change_request(uuid,text,uuid)'::pg_catalog.regprocedure,
        'public.reject_platform_admin_change_request(uuid,text,uuid)'::pg_catalog.regprocedure,
        'public.grant_platform_permission(uuid,text,text,text)'::pg_catalog.regprocedure,
        'public.revoke_platform_permission(uuid,text,text)'::pg_catalog.regprocedure,
        'public.provision_initial_platform_admin(uuid,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure,
        'public.handle_new_user()'::pg_catalog.regprocedure,
        'public.log_admin_security_denial(text,uuid,uuid,text,text,uuid)'::pg_catalog.regprocedure
      )
      and not (
        coalesce(p.proconfig, array[]::text[])
        @> array['search_path=pg_catalog, pg_temp']::text[]
      )
  ) then
    raise exception 'A SECURITY DEFINER function has an unexpected search_path';
  end if;
end
$$;

commit;
