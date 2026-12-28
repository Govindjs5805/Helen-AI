begin;

do $$
declare
  v_owner oid;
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
    and not rolsuper and not rolcanlogin and not rolinherit and not rolbypassrls;
  if v_owner is null then
    raise exception 'The Phase 4 admin security owner is missing or unsafe';
  end if;
  if pg_catalog.to_regclass('public.institutions') is null
    or pg_catalog.to_regclass('public.teacher_verification_applications') is null
    or pg_catalog.to_regclass('public.verification_audit_log') is null then
    raise exception 'Apply the Phase 6 verification migration before this migration';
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
    'platform.institution.admin.manage',
    'platform.user.read',
    'platform.user.manage'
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
    'platform.institution.admin.manage',
    'platform.user.read',
    'platform.user.manage'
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
    'platform.institution.admin.manage',
    'platform.user.read',
    'platform.user.manage'
  ) then
    perform public.log_admin_security_denial(
      'change_request', v_actor, p_target_user_id, null, 'invalid_permission', p_correlation_id
    );
    raise exception 'permission is not allowlisted';
  end if;
  if p_permission = 'platform.institution.admin.manage' then
    perform public.log_admin_security_denial(
      'change_request', v_actor, p_target_user_id, p_permission,
      'institution_specific_approval_required', p_correlation_id
    );
    raise exception 'institution administrator changes must use the institution-specific approval workflow';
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
  from public, anon, service_role, authenticator;
grant execute on function public.request_platform_admin_change(uuid, text, text, text, uuid)
  to authenticated;

create table public.platform_account_status (
  user_id uuid primary key references auth.users(id) on delete restrict,
  status text not null check (status in ('active', 'suspended')),
  changed_by uuid not null references auth.users(id) on delete restrict,
  changed_at timestamptz not null default now(),
  reason text not null check (length(trim(reason)) between 2 and 500)
);

alter table public.platform_account_status enable row level security;
alter table public.platform_account_status force row level security;
revoke all on public.platform_account_status
  from public, anon, authenticated, service_role, authenticator;
grant select, insert, update on public.platform_account_status to admin_security_owner;
create policy platform_account_status_owner_access
  on public.platform_account_status for all to admin_security_owner
  using (true) with check (true);

grant select on public.focus_sessions to admin_security_owner;
create policy phase6_owner_focus_sessions_read
  on public.focus_sessions for select to admin_security_owner using (true);

create or replace function public.reactivate_suspended_teacher(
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
begin
  if v_actor is null
    or not public.has_fresh_platform_permission('platform.teacher_verification.review') then
    raise exception 'fresh teacher-review permission required' using errcode = '42501';
  end if;
  if v_actor = p_teacher_id
    or nullif(pg_catalog.btrim(p_reason), '') is null
    or pg_catalog.length(p_reason) > 500
    or p_reason ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    raise exception 'a different teacher and concise reactivation reason are required';
  end if;
  if not exists (
    select 1 from public.profiles
    where id = p_teacher_id and role = 'teacher'
  ) then
    raise exception 'teacher account not found';
  end if;
  update public.teacher_profiles
  set verification_status = 'approved',
      verification_reason = pg_catalog.btrim(p_reason),
      verification_updated_at = now()
  where id = p_teacher_id and verification_status = 'suspended';
  if not found then
    raise exception 'only a suspended teacher can be reactivated';
  end if;
  insert into public.verification_audit_log (
    actor_user_id, target_type, target_id, action, previous_status, new_status,
    reason, correlation_id
  ) values (
    v_actor, 'teacher', p_teacher_id, 'teacher_reactivated',
    'suspended', 'approved', pg_catalog.btrim(p_reason), p_correlation_id
  );
  return p_teacher_id;
end;
$$;

create or replace function public.admin_dashboard_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_result jsonb;
begin
  if auth.uid() is null
    or not public.has_fresh_platform_permission('platform.dashboard.read')
    or not public.has_fresh_platform_permission('platform.metrics.read') then
    raise exception 'fresh dashboard and metrics permissions are required'
      using errcode = '42501';
  end if;

  select jsonb_build_object(
    'total_users', (select count(*) from public.profiles),
    'students', (select count(*) from public.profiles where role = 'student'),
    'parents', (select count(*) from public.profiles where role = 'parent'),
    'teachers', (select count(*) from public.profiles where role = 'teacher'),
    'institution_admins', (
      select count(distinct user_id) from public.institution_admins where revoked_at is null
    ),
    'active_accounts', (
      select count(*) from public.profiles p
      where not exists (
        select 1 from public.platform_account_status s
        where s.user_id = p.id and s.status = 'suspended'
      )
    ),
    'suspended_accounts', (
      select count(*) from public.platform_account_status where status = 'suspended'
    ),
    'total_institutions', (select count(*) from public.institutions),
    'institutions_pending', (
      select count(*) from public.institutions where status = 'pending'
    ),
    'institutions_approved', (
      select count(*) from public.institutions where status = 'approved'
    ),
    'institutions_rejected', (
      select count(*) from public.institutions where status = 'rejected'
    ),
    'institutions_suspended', (
      select count(*) from public.institutions where status = 'suspended'
    ),
    'teacher_applications_pending', (
      select count(*) from public.teacher_verification_applications where status = 'pending'
    ),
    'teacher_applications_approved', (
      select count(*) from public.teacher_verification_applications where status = 'approved'
    ),
    'teacher_applications_rejected', (
      select count(*) from public.teacher_verification_applications where status = 'rejected'
    ),
    'teachers_suspended', (
      select count(*) from public.teacher_profiles where verification_status = 'suspended'
    ),
    'pending_admin_actions', (
      select count(*) from public.platform_admin_change_requests where status = 'pending'
    ),
    'active_students_7d', (
      select count(*) from public.student_activity
      where last_active_date >= current_date - 6
    ),
    'active_students_30d', (
      select count(*) from public.student_activity
      where last_active_date >= current_date - 29
    ),
    'focus_sessions_30d', (
      select count(*) from public.focus_sessions
      where started_at >= now() - interval '30 days'
    ),
    'registration_growth', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', to_char(month_start, 'YYYY-MM'),
        'registrations', registration_count
      ) order by month_start)
      from (
        select months.month_start, count(p.id) as registration_count
        from generate_series(
          date_trunc('month', now()) - interval '11 months',
          date_trunc('month', now()),
          interval '1 month'
        ) as months(month_start)
        left join public.profiles p
          on p.created_at >= months.month_start
          and p.created_at < months.month_start + interval '1 month'
        group by months.month_start
      ) growth
    ), '[]'::jsonb),
    'focus_usage', coalesce((
      select jsonb_agg(jsonb_build_object(
        'week', to_char(week_start, 'YYYY-MM-DD'),
        'sessions', session_count
      ) order by week_start)
      from (
        select weeks.week_start, count(fs.id) as session_count
        from generate_series(
          date_trunc('week', now()) - interval '11 weeks',
          date_trunc('week', now()),
          interval '1 week'
        ) as weeks(week_start)
        left join public.focus_sessions fs
          on fs.started_at >= weeks.week_start
          and fs.started_at < weeks.week_start + interval '1 week'
        group by weeks.week_start
      ) usage
    ), '[]'::jsonb),
    'recent_registrations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', recent.id,
        'full_name', recent.full_name,
        'email', recent.email,
        'role', recent.role::text,
        'created_at', recent.created_at
      ) order by recent.created_at desc)
      from (
        select id, full_name, email, role, created_at
        from public.profiles
        order by created_at desc
        limit 8
      ) recent
    ), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.admin_list_platform_users(
  p_search text default null,
  p_role text default null,
  p_status text default null,
  p_sort text default 'newest',
  p_limit integer default 25,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_total bigint;
  v_users jsonb;
begin
  if auth.uid() is null or not public.has_fresh_platform_permission('platform.user.read') then
    raise exception 'fresh user-read permission is required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100
    or p_offset is null or p_offset < 0 or p_offset > 100000
    or p_sort is null or p_sort not in ('newest', 'oldest')
    or (p_search is not null and length(p_search) > 120)
    or (p_role is not null and p_role not in (
      'student', 'parent', 'teacher', 'institution_admin', 'admin'
    ))
    or (p_status is not null and p_status not in ('active', 'suspended')) then
    raise exception 'invalid user search or pagination values';
  end if;

  with filtered as (
    select p.id, p.full_name, p.email, p.role::text as role, p.created_at,
      coalesce(s.status, 'active') as status,
      coalesce(tp.verification_status, 'not_applicable') as verification_status,
      exists (
        select 1 from public.institution_admins ia
        where ia.user_id = p.id and ia.revoked_at is null
      ) as institution_admin
    from public.profiles p
    left join public.platform_account_status s on s.user_id = p.id
    left join public.teacher_profiles tp on tp.id = p.id
    where (
      nullif(btrim(p_search), '') is null
      or p.full_name ilike '%' || p_search || '%'
      or p.email ilike '%' || p_search || '%'
      or p.id::text = p_search
    )
      and (
        p_role is null
        or (p_role = 'institution_admin' and exists (
          select 1 from public.institution_admins ia
          where ia.user_id = p.id and ia.revoked_at is null
        ))
        or p.role::text = p_role
      )
      and (p_status is null or coalesce(s.status, 'active') = p_status)
  )
  select count(*) into v_total from filtered;

  with filtered as (
    select p.id, p.full_name, p.email, p.role::text as role, p.created_at,
      coalesce(s.status, 'active') as status,
      coalesce(tp.verification_status, 'not_applicable') as verification_status,
      exists (
        select 1 from public.institution_admins ia
        where ia.user_id = p.id and ia.revoked_at is null
      ) as institution_admin
    from public.profiles p
    left join public.platform_account_status s on s.user_id = p.id
    left join public.teacher_profiles tp on tp.id = p.id
    where (
      nullif(btrim(p_search), '') is null
      or p.full_name ilike '%' || p_search || '%'
      or p.email ilike '%' || p_search || '%'
      or p.id::text = p_search
    )
      and (
        p_role is null
        or (p_role = 'institution_admin' and exists (
          select 1 from public.institution_admins ia
          where ia.user_id = p.id and ia.revoked_at is null
        ))
        or p.role::text = p_role
      )
      and (p_status is null or coalesce(s.status, 'active') = p_status)
  )
  select coalesce(jsonb_agg(to_jsonb(page) order by page.created_at desc, page.id), '[]'::jsonb)
    into v_users
  from (
    select * from filtered
    order by
      case when p_sort = 'oldest' then created_at end asc,
      case when p_sort = 'newest' then created_at end desc,
      id
    limit p_limit offset p_offset
  ) page;

  return jsonb_build_object('total', v_total, 'items', v_users);
end;
$$;

create or replace function public.admin_user_relationships(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_role text;
  v_result jsonb;
begin
  if auth.uid() is null or not public.has_fresh_platform_permission('platform.user.read') then
    raise exception 'fresh user-read permission is required' using errcode = '42501';
  end if;
  select role::text into v_role from public.profiles where id = p_user_id;
  if v_role is null then
    raise exception 'user not found';
  end if;

  select coalesce(jsonb_agg(to_jsonb(relationships)), '[]'::jsonb)
  into v_result
  from (
    select distinct
      'parent'::text as relationship_type,
      related.id as related_user_id,
      related.full_name,
      related.email,
      null::uuid as institution_id,
      null::text as institution_name
    from public.attention_shares s
    join public.profiles related on related.id = s.recipient_user_id
    where v_role = 'student' and s.student_id = p_user_id
      and s.recipient_role = 'parent' and s.revoked_at is null
    union
    select distinct
      'student'::text,
      related.id,
      related.full_name,
      related.email,
      null::uuid,
      null::text
    from public.attention_shares s
    join public.profiles related on related.id = s.student_id
    where v_role = 'parent' and s.recipient_user_id = p_user_id
      and s.recipient_role = 'parent' and s.revoked_at is null
    union
    select distinct
      'teacher'::text,
      related.id,
      related.full_name,
      related.email,
      null::uuid,
      null::text
    from public.classroom_students cs
    join public.profiles student on student.student_id = cs.student_id
    join public.classrooms c on c.id = cs.classroom_id
    join public.profiles related on related.id = c.teacher_id
    where v_role = 'student' and student.id = p_user_id
    union
    select distinct
      'student'::text,
      related.id,
      related.full_name,
      related.email,
      null::uuid,
      null::text
    from public.classroom_students cs
    join public.profiles related on related.student_id = cs.student_id
    join public.classrooms c on c.id = cs.classroom_id
    where v_role = 'teacher' and c.teacher_id = p_user_id
    union
    select distinct
      'institution_admin'::text,
      null::uuid,
      null::text,
      null::text,
      i.id,
      i.name
    from public.institution_admins ia
    join public.institutions i on i.id = ia.institution_id
    where ia.user_id = p_user_id and ia.revoked_at is null
  ) relationships;

  return jsonb_build_object('relationships', v_result);
end;
$$;

create or replace function public.admin_user_history(p_user_id uuid, p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_history jsonb;
begin
  if auth.uid() is null or not public.has_fresh_platform_permission('platform.user.read') then
    raise exception 'fresh user-read permission is required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'invalid user history limit';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'user not found';
  end if;

  select coalesce(jsonb_agg(to_jsonb(history) order by history.created_at desc), '[]'::jsonb)
  into v_history
  from (
    select actor_user_id, action, reason, created_at, target_id
    from (
      select a.actor_user_id, a.action, a.reason, a.created_at,
        a.target_user_id as target_id
      from public.admin_audit_log a
      where a.target_user_id = p_user_id
      union all
      select v.actor_user_id, v.action, v.reason, v.created_at, v.target_id
      from public.verification_audit_log v
      where v.target_id = p_user_id
        or v.target_id in (
          select a.id from public.teacher_verification_applications a
          where a.teacher_id = p_user_id
        )
    ) combined
    order by created_at desc
    limit p_limit
  ) history;
  return jsonb_build_object('history', v_history);
end;
$$;

create or replace function public.admin_recent_activity(p_limit integer default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_activity jsonb;
begin
  if auth.uid() is null or not public.has_fresh_platform_permission('platform.audit.read') then
    raise exception 'fresh audit-read permission is required' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 then
    raise exception 'invalid activity limit';
  end if;

  select coalesce(jsonb_agg(to_jsonb(activity) order by activity.created_at desc), '[]'::jsonb)
  into v_activity
  from (
    select actor_user_id, action, target_user_id, permission, reason, created_at
    from (
      select a.actor_user_id, a.action, a.target_user_id, a.permission, a.reason, a.created_at
      from public.admin_audit_log a
      union all
      select v.actor_user_id, v.action, v.target_id, null::text, v.reason, v.created_at
      from public.verification_audit_log v
    ) combined
    order by created_at desc
    limit p_limit
  ) activity;
  return jsonb_build_object('activities', v_activity);
end;
$$;

create or replace function public.admin_platform_control_snapshot()
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_grants jsonb;
  v_requests jsonb;
begin
  if auth.uid() is null
    or not public.has_fresh_platform_permission('platform.control.approve') then
    raise exception 'fresh approval permission is required' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(to_jsonb(grant_row) order by grant_row.granted_at desc), '[]'::jsonb)
  into v_grants
  from (
    select g.grant_id, g.user_id, p.full_name, p.email, g.permission,
      g.status, g.granted_at, g.grant_reason
    from public.platform_admin_grants g
    left join public.profiles p on p.id = g.user_id
    where g.status = 'active'
  ) grant_row;

  select coalesce(jsonb_agg(to_jsonb(request_row) order by request_row.created_at), '[]'::jsonb)
  into v_requests
  from (
    select r.request_id, r.requester_user_id, r.target_user_id,
      p.full_name as target_name, p.email as target_email,
      r.change_type, r.permission, r.request_reason, r.created_at,
      (select count(*) from public.platform_admin_change_request_approvals a
       where a.request_id = r.request_id) as approval_count
    from public.platform_admin_change_requests r
    left join public.profiles p on p.id = r.target_user_id
    where r.status = 'pending'
      and r.permission <> 'platform.institution.admin.manage'
      and r.requester_user_id <> auth.uid()
      and r.target_user_id <> auth.uid()
      and not exists (
        select 1 from public.platform_admin_change_request_approvals a
        where a.request_id = r.request_id and a.approver_user_id = auth.uid()
      )
  ) request_row;

  return jsonb_build_object('grants', v_grants, 'requests', v_requests);
end;
$$;

create or replace function public.admin_set_account_status(
  p_user_id uuid,
  p_suspended boolean,
  p_reason text,
  p_correlation_id uuid default gen_random_uuid()
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, pg_temp
as $$
declare
  v_actor uuid := auth.uid();
  v_old_status text;
  v_new_status text;
begin
  if v_actor is null
    or not public.has_fresh_platform_permission('platform.user.manage') then
    raise exception 'fresh user-management permission is required' using errcode = '42501';
  end if;
  if p_user_id is null or p_user_id = v_actor then
    raise exception 'self-targeted account changes are denied' using errcode = '42501';
  end if;
  if p_suspended is null
    or nullif(btrim(p_reason), '') is null
    or length(p_reason) > 500
    or p_reason ~* '(bearer[[:space:]]+[[:alnum:]_.-]+|eyJ[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{8,}|(password|token|secret|api[_-]?key)[[:space:]]*[:=])' then
    raise exception 'a concise account status reason is required';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'account not found';
  end if;
  if p_suspended and exists (
    select 1 from public.platform_admin_grants
    where user_id = p_user_id and status = 'active'
  ) then
    raise exception 'active platform permissions must be revoked through approval before suspension';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('platform_account_status'),
    pg_catalog.hashtext(p_user_id::text)
  );
  select coalesce(s.status, 'active') into v_old_status
  from public.profiles p
  left join public.platform_account_status s on s.user_id = p.id
  where p.id = p_user_id;

  v_new_status := case when p_suspended then 'suspended' else 'active' end;
  if v_old_status = v_new_status then
    raise exception 'account already has the requested status';
  end if;

  insert into public.platform_account_status (user_id, status, changed_by, reason)
  values (p_user_id, v_new_status, v_actor, btrim(p_reason))
  on conflict (user_id) do update
  set status = excluded.status,
      changed_by = excluded.changed_by,
      changed_at = now(),
      reason = excluded.reason;

  insert into public.admin_audit_log
    (action, actor_user_id, target_user_id, reason, correlation_id)
  values (
    case when p_suspended then 'account_suspended' else 'account_reactivated' end,
    v_actor, p_user_id, btrim(p_reason), p_correlation_id
  );
  return v_new_status;
end;
$$;

alter function public.admin_dashboard_summary() owner to admin_security_owner;
alter function public.reactivate_suspended_teacher(uuid, text, uuid)
  owner to admin_security_owner;
alter function public.admin_list_platform_users(text, text, text, text, integer, integer)
  owner to admin_security_owner;
alter function public.admin_user_relationships(uuid) owner to admin_security_owner;
alter function public.admin_user_history(uuid, integer) owner to admin_security_owner;
alter function public.admin_recent_activity(integer) owner to admin_security_owner;
alter function public.admin_platform_control_snapshot() owner to admin_security_owner;
alter function public.admin_set_account_status(uuid, boolean, text, uuid)
  owner to admin_security_owner;

revoke all on function public.admin_dashboard_summary()
  from public, anon, service_role, authenticator;
revoke all on function public.reactivate_suspended_teacher(uuid, text, uuid)
  from public, anon, service_role, authenticator;
revoke all on function public.admin_list_platform_users(text, text, text, text, integer, integer)
  from public, anon, service_role, authenticator;
revoke all on function public.admin_user_relationships(uuid)
  from public, anon, service_role, authenticator;
revoke all on function public.admin_user_history(uuid, integer)
  from public, anon, service_role, authenticator;
revoke all on function public.admin_recent_activity(integer)
  from public, anon, service_role, authenticator;
revoke all on function public.admin_platform_control_snapshot()
  from public, anon, service_role, authenticator;
revoke all on function public.admin_set_account_status(uuid, boolean, text, uuid)
  from public, anon, service_role, authenticator;

grant execute on function public.admin_dashboard_summary() to authenticated;
grant execute on function public.reactivate_suspended_teacher(uuid, text, uuid)
  to authenticated;
grant execute on function public.admin_list_platform_users(text, text, text, text, integer, integer)
  to authenticated;
grant execute on function public.admin_user_relationships(uuid) to authenticated;
grant execute on function public.admin_user_history(uuid, integer) to authenticated;
grant execute on function public.admin_recent_activity(integer) to authenticated;
grant execute on function public.admin_platform_control_snapshot() to authenticated;
grant execute on function public.admin_set_account_status(uuid, boolean, text, uuid)
  to authenticated;

commit;
