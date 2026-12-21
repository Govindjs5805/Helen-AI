begin;

do $$
declare
  v_owner oid;
begin
  if current_user <> 'postgres'
    or not exists (
      select 1
      from pg_catalog.pg_roles
      where rolname = current_user and rolsuper
    ) then
    raise exception 'Migration must run as the trusted postgres superuser';
  end if;
  if pg_catalog.to_regclass('public.platform_admin_grants') is null
    or pg_catalog.to_regclass('public.platform_admin_change_requests') is null then
    raise exception 'Apply the Admin Security Foundation before this permission extension';
  end if;

  select oid into v_owner
  from pg_catalog.pg_roles
  where rolname = 'admin_security_owner'
    and not rolsuper
    and not rolcanlogin
    and not rolinherit
    and not rolbypassrls;
  if v_owner is null then
    raise exception 'admin_security_owner role is missing or unsafe';
  end if;
  if not exists (
    select 1
    from pg_catalog.pg_proc p
    where p.oid = 'public.request_platform_admin_change(uuid,text,text,text,uuid)'::pg_catalog.regprocedure
      and p.proowner = v_owner
      and p.prosecdef
      and coalesce(p.proconfig, array[]::text[])
        @> array['search_path=pg_catalog, pg_temp']::text[]
  ) then
    raise exception 'The Phase 4 request function is missing or does not meet its security contract';
  end if;
  if not exists (
    select 1
    from pg_catalog.pg_constraint c
    where c.conrelid = 'public.platform_admin_grants'::pg_catalog.regclass
      and c.conname = 'platform_admin_grants_permission_check'
      and c.contype = 'c'
  ) or not exists (
    select 1
    from pg_catalog.pg_constraint c
    where c.conrelid = 'public.platform_admin_change_requests'::pg_catalog.regclass
      and c.conname = 'platform_admin_change_requests_permission_check'
      and c.contype = 'c'
  ) then
    raise exception 'Expected Phase 4 permission constraints are missing';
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
    'platform.dashboard.read'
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
    'platform.dashboard.read'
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
    'platform.dashboard.read'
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

alter function public.request_platform_admin_change(uuid, text, text, text, uuid)
  owner to admin_security_owner;
revoke all on function public.request_platform_admin_change(uuid, text, text, text, uuid)
  from public, anon, authenticated, service_role, authenticator;
grant execute on function public.request_platform_admin_change(uuid, text, text, text, uuid)
  to authenticated;

do $$
declare
  v_owner oid;
begin
  select oid into v_owner
  from pg_catalog.pg_roles
  where rolname = 'admin_security_owner';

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
    raise exception 'Dashboard permission constraints were not installed correctly';
  end if;
  if not exists (
    select 1
    from pg_catalog.pg_proc p
    where p.oid = 'public.request_platform_admin_change(uuid,text,text,text,uuid)'::pg_catalog.regprocedure
      and p.proowner = v_owner
      and p.prosecdef
      and coalesce(p.proconfig, array[]::text[])
        @> array['search_path=pg_catalog, pg_temp']::text[]
      and pg_catalog.pg_get_functiondef(p.oid) like '%platform.dashboard.read%'
  ) then
    raise exception 'Dashboard permission request workflow is not correctly secured';
  end if;
  if pg_catalog.has_function_privilege(
      'authenticated',
      'public.request_platform_admin_change(uuid,text,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    ) is false
    or pg_catalog.has_function_privilege(
      'anon',
      'public.request_platform_admin_change(uuid,text,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    )
    or pg_catalog.has_function_privilege(
      'service_role',
      'public.request_platform_admin_change(uuid,text,text,text,uuid)'::pg_catalog.regprocedure,
      'EXECUTE'
    ) then
    raise exception 'Dashboard permission request function ACL is invalid';
  end if;
end
$$;

commit;
