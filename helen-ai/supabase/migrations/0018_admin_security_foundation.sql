begin;

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'admin_security_owner') then
    create role admin_security_owner nologin nobypassrls;
  else
    if exists (
      select 1
      from pg_roles
      where rolname = 'admin_security_owner'
        and (rolsuper or rolinherit = false or rolbypassrls)
    ) then
      raise exception 'Unsafe admin_security_owner role configuration';
    end if;
  end if;
end
$$;

alter table public.profiles enable row level security;
alter table public.profiles force row level security;

drop policy if exists "profiles_insert_own" on public.profiles;
drop policy if exists "profiles_delete_own" on public.profiles;

revoke insert, delete on public.profiles from public, anon, authenticated;
revoke update on public.profiles from public, anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name) on public.profiles to authenticated;

revoke insert, update, delete on public.profiles from anon;
alter default privileges in schema public
  revoke insert, update, delete on tables from anon, authenticated;

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_full_name_self"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

create or replace function public.keep_profile_authorization_fields_system_managed()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is not null then
    if new.role is distinct from old.role then
      raise exception 'profile role is system managed';
    end if;
    if new.student_id is distinct from old.student_id then
      raise exception 'student_id is system managed';
    end if;
    if new.email is distinct from old.email then
      raise exception 'profile email is system managed';
    end if;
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
set search_path = pg_catalog, public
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

create table if not exists public.platform_admin_grants (
  grant_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  permission text not null check (length(trim(permission)) > 0),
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

create table if not exists public.platform_admin_change_requests (
  request_id uuid primary key default gen_random_uuid(),
  requester_user_id uuid not null references auth.users(id) on delete cascade,
  target_user_id uuid not null references auth.users(id) on delete cascade,
  change_type text not null
    check (change_type in ('grant_permission', 'appointment', 'sensitive_permission_change', 'revoke_permission')),
  permission text not null check (length(trim(permission)) > 0),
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

create table if not exists public.platform_admin_change_request_approvals (
  request_id uuid not null references public.platform_admin_change_requests(request_id) on delete cascade,
  approver_user_id uuid not null references auth.users(id) on delete cascade,
  approved_at timestamptz not null default now(),
  reason text not null check (length(trim(reason)) > 0),
  primary key (request_id, approver_user_id)
);

create table if not exists public.admin_audit_log (
  audit_id uuid primary key default gen_random_uuid(),
  action text not null,
  actor_user_id uuid references auth.users(id) on delete set null,
  target_user_id uuid references auth.users(id) on delete set null,
  permission text,
  reason text,
  correlation_id uuid not null,
  created_at timestamptz not null default now()
);

alter table public.platform_admin_grants owner to admin_security_owner;
alter table public.platform_admin_change_requests owner to admin_security_owner;
alter table public.platform_admin_change_request_approvals owner to admin_security_owner;
alter table public.admin_audit_log owner to admin_security_owner;

alter table public.platform_admin_grants enable row level security;
alter table public.platform_admin_change_requests enable row level security;
alter table public.platform_admin_change_request_approvals enable row level security;
alter table public.admin_audit_log enable row level security;

alter table public.platform_admin_grants force row level security;
alter table public.platform_admin_change_requests force row level security;
alter table public.platform_admin_change_request_approvals force row level security;
alter table public.admin_audit_log force row level security;

revoke all on public.platform_admin_grants,
  public.platform_admin_change_requests,
  public.platform_admin_change_request_approvals,
  public.admin_audit_log
  from public, anon, authenticated;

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

create or replace function public.prevent_admin_audit_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'admin_audit_log is append-only';
end;
$$;

drop trigger if exists prevent_admin_audit_mutation on public.admin_audit_log;
create trigger prevent_admin_audit_mutation
  before update or delete on public.admin_audit_log
  for each row execute function public.prevent_admin_audit_mutation();

alter function public.prevent_admin_audit_mutation() owner to admin_security_owner;

create or replace function public.has_platform_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.platform_admin_grants g
    where g.user_id = auth.uid()
      and g.permission = p_permission
      and g.status = 'active'
  );
$$;

create or replace function public.has_fresh_platform_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select public.has_platform_permission(p_permission);
$$;

create or replace function public.authorized_admin_audit_read(
  p_since timestamptz default '-infinity',
  p_limit integer default 100
)
returns setof public.admin_audit_log
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.has_platform_permission('platform.audit.read') then
    raise exception 'administrative audit read denied';
  end;
  if p_limit < 1 or p_limit > 500 then
    raise exception 'invalid audit read limit';
  end;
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
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_request_id uuid;
begin
  if v_actor is null then
    raise exception 'authentication required';
  end if;
  if v_actor = p_target_user_id then
    insert into public.admin_audit_log
      (action, actor_user_id, target_user_id, permission, reason, correlation_id)
    values ('denied_self_privilege_change', v_actor, p_target_user_id, p_permission,
            'Self-granting and self-targeted privilege changes are denied', p_correlation_id);
    raise exception 'self-targeted privilege changes are denied';
  end if;
  if p_change_type = 'revoke_permission' then
    if not public.has_platform_permission('platform.control.revoke') then
      raise exception 'permission denied';
    end if;
  elsif not public.has_platform_permission('platform.control.grant') then
    raise exception 'permission denied';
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
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.platform_admin_change_requests%rowtype;
  v_approval_count integer;
  v_control_count integer;
begin
  if v_actor is null or not public.has_platform_permission('platform.control.approve') then
    raise exception 'permission denied';
  end if;

  select * into v_request
  from public.platform_admin_change_requests
  where request_id = p_request_id
  for update;

  if v_request.request_id is null then
    raise exception 'change request not found';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'change request is no longer pending';
  end if;
  if v_actor = v_request.requester_user_id then
    raise exception 'requester cannot approve their own request';
  end if;
  if v_actor = v_request.target_user_id then
    raise exception 'target cannot approve their own privilege change';
  end if;
  if exists (
    select 1
    from public.platform_admin_change_request_approvals a
    where a.request_id = p_request_id and a.approver_user_id = v_actor
  ) then
    raise exception 'duplicate approval';
  end if;

  insert into public.platform_admin_change_request_approvals
    (request_id, approver_user_id, reason)
  values (p_request_id, v_actor, p_reason);

  insert into public.admin_audit_log
    (action, actor_user_id, target_user_id, permission, reason, correlation_id)
  values ('approval_recorded', v_actor, v_request.target_user_id, v_request.permission,
          p_reason, p_correlation_id);

  select count(*) into v_approval_count
  from public.platform_admin_change_request_approvals
  where request_id = p_request_id;

  if v_approval_count >= v_request.required_approvals then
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

      if v_control_count < 2 then
        raise exception 'revocation would violate the minimum two-control-admin invariant';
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
end if;
$$;

create or replace function public.reject_platform_admin_change_request(
  p_request_id uuid,
  p_reason text,
  p_correlation_id uuid default gen_random_uuid()
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_request public.platform_admin_change_requests%rowtype;
begin
  if v_actor is null or not public.has_platform_permission('platform.control.approve') then
    raise exception 'permission denied';
  end if;
  select * into v_request
  from public.platform_admin_change_requests
  where request_id = p_request_id
  for update;
  if v_request.request_id is null then
    raise exception 'change request not found';
  end if;
  if v_request.status <> 'pending' then
    raise exception 'change request is no longer pending';
  end if;
  if v_actor = v_request.requester_user_id then
    raise exception 'requester cannot reject their own request';
  end if;
  if v_actor = v_request.target_user_id then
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
set search_path = pg_catalog, public
as $$
begin
  if p_source <> 'change_request' then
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
set search_path = pg_catalog, public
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
  p_target_user_id uuid,
  p_permission text,
  p_reason text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor uuid := auth.uid();
  v_grant_id uuid;
begin
  if v_actor is not null then
    raise exception 'initial provisioning requires an out-of-band trusted operator';
  end if;
  if p_permission not in (
    'platform.control.grant',
    'platform.control.revoke',
    'platform.control.approve',
    'platform.audit.read'
  ) then
    raise exception 'invalid initial control permission';
  end if;

  insert into public.platform_admin_grants
    (user_id, permission, grant_reason, grant_source)
  values (p_target_user_id, p_permission, p_reason, 'initial_bootstrap')
  on conflict do nothing
  returning grant_id into v_grant_id;

  if v_grant_id is not null then
    insert into public.admin_audit_log
      (action, actor_user_id, target_user_id, permission, reason, correlation_id)
    values ('initial_control_admin_provisioned', null, p_target_user_id, p_permission,
            p_reason, gen_random_uuid());
  end if;
  return v_grant_id;
end;
$$;

revoke all on function public.has_platform_permission(text) from public, anon, authenticated;
revoke all on function public.has_fresh_platform_permission(text) from public, anon, authenticated;
revoke all on function public.authorized_admin_audit_read(timestamptz, integer) from public, anon, authenticated;
revoke all on function public.request_platform_admin_change(uuid, text, text, text, uuid) from public, anon, authenticated;
revoke all on function public.approve_platform_admin_change_request(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.reject_platform_admin_change_request(uuid, text, uuid) from public, anon, authenticated;
revoke all on function public.grant_platform_permission(uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.revoke_platform_permission(uuid, text, text) from public, anon, authenticated;
revoke all on function public.provision_initial_platform_admin(uuid, text, text) from public, anon, authenticated;

grant execute on function public.has_platform_permission(text) to authenticated;
grant execute on function public.has_fresh_platform_permission(text) to authenticated;
grant execute on function public.authorized_admin_audit_read(timestamptz, integer) to authenticated;
grant execute on function public.request_platform_admin_change(uuid, text, text, text, uuid) to authenticated;
grant execute on function public.approve_platform_admin_change_request(uuid, text, uuid) to authenticated;
grant execute on function public.reject_platform_admin_change_request(uuid, text, uuid) to authenticated;
grant execute on function public.grant_platform_permission(uuid, text, text, text) to authenticated;
grant execute on function public.revoke_platform_permission(uuid, text, text) to authenticated;

alter function public.has_platform_permission(text) owner to admin_security_owner;
alter function public.has_fresh_platform_permission(text) owner to admin_security_owner;
alter function public.authorized_admin_audit_read(timestamptz, integer) owner to admin_security_owner;
alter function public.request_platform_admin_change(uuid, text, text, text, uuid) owner to admin_security_owner;
alter function public.approve_platform_admin_change_request(uuid, text, uuid) owner to admin_security_owner;
alter function public.reject_platform_admin_change_request(uuid, text, uuid) owner to admin_security_owner;
alter function public.grant_platform_permission(uuid, text, text, text) owner to admin_security_owner;
alter function public.revoke_platform_permission(uuid, text, text) owner to admin_security_owner;
alter function public.provision_initial_platform_admin(uuid, text, text) owner to admin_security_owner;

alter function public.handle_new_user() owner to admin_security_owner;

revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to service_role;

commit;
