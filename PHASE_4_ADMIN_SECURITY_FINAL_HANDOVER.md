# Phase 4 Admin Security Foundation - Final Handover

## Scope and Git state

- Branch: `main`.
- No database migration was executed; no staging/production access, deployment, commit, or push occurred.
- Four modified source files and this new handover report are the only task files in the final working tree. `backend/requirements.txt` was inspected and is unchanged; its snapshot is included as context because it was tagged with the request.
- No unrelated changes were overwritten. No onboarding or dashboard files were changed.

### Modified files

1. `helen-ai/supabase/migrations/0018_admin_security_foundation.sql`
2. `helen-ai/backend/admin_auth.py`
3. `helen-ai/backend/test_admin_auth.py`
4. `helen-ai/supabase/ADMIN_SECURITY_FOUNDATION.md`
5. `PHASE_4_ADMIN_SECURITY_FINAL_HANDOVER.md` (new delivery artifact)

## Bootstrap transition decision

**Selected: Approach A - exactly three independently verified initial control administrators, provisioned only through the trusted out-of-band PostgreSQL bootstrap.** The function now requires three non-null, pairwise distinct IDs that exist in `auth.users`; creates the complete four-permission control set for each (12 grants); verifies all 12; records all three IDs in one-shot bootstrap state; writes 12 audit rows; and does this atomically. It is postgres-owned, executable only by `postgres`, checks `session_user`, records an external approval reference, and rejects an existing bootstrap state, pre-existing control grants, or a stale bootstrap-function overload. It does not interpret null JWT identity as trust or promote legacy admin-role profiles.

The external operator procedure must independently verify each person's identity, account, role eligibility, independence/conflicts, and MFA enrollment, and record approvals/evidence in access-controlled change management. The database can check IDs, distinctness, evidence-reference format, and direct trusted connection; it cannot prove the evidence or human identity/MFA on its own.

**Approach B considered:** retain two initial administrators and authorize a special, one-use out-of-band first-additional-admin ceremony. This leaves an additional privileged pathway and requires separate one-time ACL/state/recovery logic. It is more complex and easier to misconfigure or accidentally expose. Approach A preserves the normal requester + two distinct approvers + separate target rule uniformly after bootstrap, and is selected as the smaller authorization surface.

The workflow requires at least three complete control administrators after any control revocation; the invariant was tightened from two because two would recreate the deadlock. At three, all three must remain available and pass fresh MFA to complete a sensitive change. The normal workflow should be used to fully provision a fourth administrator while the initial three remain available, as an availability measure. To replace a control administrator, fully grant the successor all four control permissions through normal approvals first, then revoke the old target with three other eligible administrators. If fewer than three eligible people remain available, the workflow fails closed; account/MFA recovery must use the organization's independent identity-recovery procedure. This is an availability limitation, not a bypass.

## Revalidation and protections

- **Approvals/concurrency:** requester and target cannot decide their own request; approvers require active approval permission and fresh MFA; request row locks plus a shared transaction advisory lock serialize operations; a primary key prevents duplicate approvals; only exactly two distinct valid approvals execute a change transactionally; final requests cannot be acted on again. Grant/revoke wrappers route through the request workflow.
- **Revocation/lockout:** revocation is transactionally rejected if fewer than three users retain the complete four-permission control set. This count supports three distinct eligible actors for later changes. Successor provisioning must precede revoking an administrator when needed.
- **JWT/MFA:** FastAPI verifies JWT signatures and allowed algorithms, issuer, audience, required time/subject claims, and active Supabase session. SQL sensitive functions independently check active permission, AAL2, supported MFA AMR, and numeric integer `auth_time` that is positive, not future, and no older than 600 seconds. Python rejects malformed claims/configuration and limits configured freshness to at most 600 seconds.
- **RLS/ownership/ACLs:** migration guards trusted superuser execution and stale bootstrap overloads; verifies the `admin_security_owner` role is NOLOGIN/NOINHERIT/NOBYPASSRLS, not superuser or app-role member; removes its public-schema CREATE; asserts protected table ownership, RLS + FORCE RLS, explicit role-scoped policies, function owner/security-definer/search-path configuration, and app-role ACLs. Admin tables have no direct application table grants.
- **Profiles/signup:** authenticated users can select own profile and update only `full_name`; INSERT/DELETE are revoked. Trigger rejects changes to role/student ID/email even with null `auth.uid()`. Signup retains student/teacher/parent roles, defaults other role metadata to student, and creates teacher profile data via the postgres-owned trigger, not application execution.
- **Audit:** successful sensitive changes and audit rows share a transaction; audit UPDATE/DELETE/TRUNCATE are blocked; apps have no direct audit INSERT. SQL denial events use structured PostgreSQL `RAISE LOG` because a denial table insert would roll back; FastAPI permission denials log actor/permission without bearer tokens. Log shipping/retention must be confirmed before release; pre-function ACL denials require PostgREST/database request logs.

## Tests and checks actually run

1. Backend, from `helen-ai/backend`:
   `\.venv\Scripts\python.exe -m unittest discover -s . -p 'test_*.py'` - **81 tests passed**.
2. Python compilation, from `helen-ai/backend`:
   `\.venv\Scripts\python.exe -m compileall -q admin_auth.py main.py test_admin_auth.py` - **passed**.
3. Frontend, from `helen-ai`:
   `npm test` - **12 test files, 204 tests passed**.
4. Frontend production build, from `helen-ai`:
   `npm run build` - **passed**. Vite warned that a minified chunk exceeds 500 kB; PWA files were generated in ignored `dist`.
5. SQL grammar: local `pglast` parsed **110 SQL statements, 15 PL/pgSQL functions, and 4 DO blocks**.
6. Static SQL consistency assertions passed: no old bootstrap function signature; all nine catalog/ACL references use the new signature; third target column/parameter exist; grant completeness checks 12; revocation guard requires at least 3.
7. `git diff --check` - **passed**.
8. The FastAPI/Starlette test client emitted an installed-dependency deprecation warning; tests passed.

The parser and static checks do not prove PostgreSQL catalog semantics or runtime behavior. `psql`, `postgres`, `pg_ctl`, `docker`, and `supabase` CLIs were unavailable. No PostgreSQL/Supabase instance was used, so bootstrap behavior, privilege assertions, RLS, signup, log retention, transaction semantics, approvals, and concurrency remain **unverified at database level**.

## Remaining risks

- Three initial operators are the minimum to operate the strict approval model. Any loss of one person or fresh-MFA availability before a fourth is provisioned can halt sensitive changes. Provision a fourth through ordinary approvals while all three are available.
- A request to revoke a control admin requires three other eligible administrators. Replace-first sequencing is mandatory; the function fails closed rather than sacrificing the three-person invariant.
- External evidence references are stored, not externally verified by PostgreSQL. Protect the postgres credential and evidence system; hosted Supabase role capabilities and `auth.uid()`/`auth.jwt()` privileges must be confirmed in a disposable project.
- PostgreSQL relies on Supabase/PostgREST to validate caller JWTs before SQL consumes `auth.jwt()` claims.
- The migration history has duplicate `0017` prefixes; check the full `0018_admin_security_foundation.sql` filename in the target migration ledger.

## Staging-only verification checklist

1. Review and approve the three-admin bootstrap process and evidence procedure; identify three independently verified accounts and a fourth reserve candidate. Do not automatically promote `profiles.role = 'admin'` accounts.
2. Confirm the full migration filename is unused in the disposable project's migration ledger.
3. Verify the trusted direct `postgres` connection has the asserted superuser/session properties; do not use `SET ROLE postgres` as a substitute.
4. Apply only in an isolated disposable Supabase project. Inspect `pg_roles`, `pg_auth_members`, `pg_class.relowner`, `pg_proc.proowner/prosecdef/proconfig/proacl`, `pg_policies`, `relrowsecurity`, and `relforcerowsecurity`; verify every migration-time assertion and no app-role membership/table/function grants.
5. Test bootstrap denial for PUBLIC/anon/authenticated/service_role and indirect role switching; direct postgres-only execution; missing, duplicate, nonexistent and valid three IDs; all 12 grants/audit rows; completeness; repeat provisioning; rollback; and stale-function-overload precondition.
6. Test student/teacher/parent signup and invalid admin metadata; own full-name update; profile INSERT/DELETE and protected-column denial; null-identity trigger behavior; teacher profile creation.
7. Test requester/approver/target separation, fresh and stale/malformed MFA, requester permission revocation, duplicate approvals, final-state decisions, wrappers, concurrent approvals/rejections/revocations, audit transactionality, minimum-three invariant, and successor-first administrator replacement.
8. Cause privileged denials; confirm structured PostgreSQL LOG and application/PostgREST denial events reach access-controlled retained logs without JWTs, secrets, or document content.
9. Test FastAPI access with valid/invalid tokens and permissions, fresh/stale MFA, key rotation/JWKS behavior, freshness configuration, and aggregate-only metrics responses.
10. Only after all disposable database tests and log-retention checks pass should a separate staging change be considered. This handover did not apply or deploy the migration.

## Final Git status

Branch `main`. At final check, modified tracked files were the four listed above; the handover report is the only new untracked file. `git diff --check` passed. No commit, push, deployment, or migration execution occurred.

## Complete final source snapshots

The embedded snapshots below are complete. The changed-source snapshots and the supplemental unchanged requirements snapshot were verified byte-for-text against repository files after generation. The report itself is a delivery document, not a security implementation source file.

### `helen-ai/supabase/migrations/0018_admin_security_foundation.sql`

````sql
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
````

### `helen-ai/backend/admin_auth.py`

````python
from __future__ import annotations

import json
import logging
import math
import os
import time
from typing import Any

import httpx
import jwt
from fastapi import Depends, Header, HTTPException

logger = logging.getLogger(__name__)


class AuthenticatedIdentity(dict):
    pass


async def fetch_jwks(supabase_url: str) -> dict[str, Any]:
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            response = await client.get(f'{supabase_url}/auth/v1/.well-known/jwks.json')
        if response.is_error:
            raise HTTPException(status_code=401, detail='The access token signing keys could not be verified.')
        jwks = response.json()
        if not isinstance(jwks, dict) or not isinstance(jwks.get('keys'), list):
            raise HTTPException(status_code=401, detail='The access token signing keys are invalid.')
        return jwks
    except HTTPException:
        raise
    except (httpx.TimeoutException, httpx.ConnectError, httpx.RequestError):
        raise HTTPException(status_code=401, detail='The access token could not be verified.')
    except (json.JSONDecodeError, ValueError, TypeError):
        raise HTTPException(status_code=401, detail='The access token signing keys are malformed.')


def _validate_numeric_timestamp(claims: dict[str, Any], name: str, now: int) -> int:
    value = claims.get(name)
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise HTTPException(status_code=401, detail=f'The access token {name} claim is invalid.')
    if not math.isfinite(value):
        raise HTTPException(status_code=401, detail=f'The access token {name} claim is invalid.')
    value = int(value)
    if value != claims[name]:
        raise HTTPException(status_code=401, detail=f'The access token {name} claim is invalid.')
    if value < 1 or value > now + 31_536_000:
        raise HTTPException(status_code=401, detail=f'The access token {name} claim is invalid.')
    return value


async def validate_jwt_claims(token: str, expected_subject: str | None = None) -> dict[str, Any]:
    try:
        unverified = jwt.decode(
            token,
            options={'verify_signature': False, 'verify_exp': False, 'verify_aud': False, 'verify_iss': False},
        )
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail='The access token is malformed.')
    if not isinstance(unverified, dict):
        raise HTTPException(status_code=401, detail='The access token is malformed.')

    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail='The access token is malformed.')
    algorithm = header.get('alg')
    if algorithm in (None, 'none') or not isinstance(algorithm, str):
        raise HTTPException(status_code=401, detail='The access token signing algorithm is unsupported.')
    if algorithm not in ('HS256', 'RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'ES512'):
        raise HTTPException(status_code=401, detail='The access token signing algorithm is unsupported.')

    supabase_url = os.getenv('SUPABASE_URL', '').rstrip('/')
    if not supabase_url:
        raise HTTPException(status_code=503, detail='Authentication service is unavailable.')
    try:
        if algorithm == 'HS256':
            signing_key = os.getenv('SUPABASE_JWT_SECRET', '')
            if not signing_key:
                raise HTTPException(status_code=401, detail='The access token signing key is unavailable.')
        else:
            jwks = await fetch_jwks(supabase_url)
            signing_keys = jwt.PyJWKSet.from_dict(jwks).keys
            kid = header.get('kid')
            candidates = [
                item for item in signing_keys
                if getattr(item, 'algorithm_name', algorithm) == algorithm
                and (kid is None or getattr(item, 'key_id', None) == kid)
            ]
            if not candidates:
                raise HTTPException(status_code=401, detail='The access token signing key is unavailable.')
            signing_key = candidates[0].key
        claims = jwt.decode(
            token,
            signing_key,
            algorithms=[algorithm],
            issuer=os.getenv('SUPABASE_JWT_ISSUER', '').strip()
            or f'{supabase_url}/auth/v1',
            audience=os.getenv('SUPABASE_JWT_AUDIENCE', 'authenticated').strip(),
            options={
                'require': ['sub', 'exp', 'iat', 'iss', 'aud'],
                'verify_signature': True,
                'verify_exp': True,
                'verify_iat': True,
                'verify_iss': True,
                'verify_aud': True,
            },
        )
    except HTTPException:
        raise
    except (jwt.PyJWTError, KeyError, TypeError, ValueError, OverflowError):
        raise HTTPException(status_code=401, detail='The access token signature or claims are invalid.')

    now = int(time.time())
    subject = claims.get('sub')
    expires_at = _validate_numeric_timestamp(claims, 'exp', now)
    issued_at = _validate_numeric_timestamp(claims, 'iat', now)
    issuer = claims.get('iss')
    audience = claims.get('aud')

    if not isinstance(subject, str) or not subject:
        raise HTTPException(status_code=401, detail='The access token subject is invalid.')
    if expected_subject is not None and subject != expected_subject:
        raise HTTPException(status_code=401, detail='The access token subject is invalid.')
    if expires_at <= now:
        raise HTTPException(status_code=401, detail='Your session expired. Sign in and try again.')
    if issued_at > now + 30 or issued_at < now - 31_536_000:
        raise HTTPException(status_code=401, detail='The access token is invalid.')
    if issued_at > expires_at:
        raise HTTPException(status_code=401, detail='The access token is invalid.')

    supabase_url = os.getenv('SUPABASE_URL', '').rstrip('/')
    expected_issuer = os.getenv('SUPABASE_JWT_ISSUER', '').strip() or (
        f'{supabase_url}/auth/v1' if supabase_url else ''
    )
    if expected_issuer and issuer != expected_issuer:
        raise HTTPException(status_code=401, detail='The access token issuer is invalid.')
    if not issuer:
        raise HTTPException(status_code=401, detail='The access token issuer is invalid.')

    expected_audience = os.getenv('SUPABASE_JWT_AUDIENCE', 'authenticated').strip()
    audiences = audience if isinstance(audience, list) else [audience]
    if expected_audience not in audiences:
        raise HTTPException(status_code=401, detail='The access token audience is invalid.')
    return claims


def aal2_claims(claims: dict[str, Any]) -> bool:
    if claims.get('aal') != 'aal2':
        return False
    amr = claims.get('amr')
    if not isinstance(amr, list):
        return False
    mfa_methods = {'totp', 'phone', 'webauthn'}
    return any(
        isinstance(entry, dict) and entry.get('method') in mfa_methods
        for entry in amr
    )


def is_fresh_mfa_claim(claims: dict[str, Any], max_age_seconds: int = 600) -> bool:
    if not isinstance(max_age_seconds, int) or isinstance(max_age_seconds, bool):
        return False
    if max_age_seconds < 1 or max_age_seconds > 600:
        return False
    if not aal2_claims(claims):
        return False
    auth_time = claims.get('auth_time')
    if isinstance(auth_time, bool) or not isinstance(auth_time, (int, float)):
        return False
    if not math.isfinite(auth_time):
        return False
    if not float(auth_time).is_integer():
        return False
    now = int(time.time())
    auth_time = int(auth_time)
    if auth_time > now:
        return False
    return now - auth_time <= max_age_seconds


def fresh_auth_max_age_seconds() -> int:
    raw_max_age = os.getenv('PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS', '600')
    try:
        max_age = int(raw_max_age)
    except (TypeError, ValueError):
        raise HTTPException(status_code=503, detail='Fresh authentication configuration is invalid.')
    if str(max_age) != str(raw_max_age).strip() or not 1 <= max_age <= 600:
        raise HTTPException(status_code=503, detail='Fresh authentication configuration is invalid.')
    return max_age


async def validate_supabase_bearer_token(
    authorization: str | None,
) -> tuple[str, dict[str, Any], dict[str, Any]]:
    if not authorization or not authorization.lower().startswith('bearer '):
        raise HTTPException(status_code=401, detail='Please sign in again to continue.')
    token = authorization.split(' ', 1)[1].strip()
    if not token:
        raise HTTPException(status_code=401, detail='Please sign in again to continue.')

    supabase_url = os.getenv('SUPABASE_URL', '').rstrip('/')
    anon_key = os.getenv('SUPABASE_ANON_KEY', '')
    if not supabase_url or not anon_key:
        raise HTTPException(status_code=503, detail='Authentication service is unavailable.')

    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.get(
                f'{supabase_url}/auth/v1/user',
                headers={'apikey': anon_key, 'Authorization': f'Bearer {token}'},
            )
    except (httpx.TimeoutException, httpx.ConnectError, httpx.RequestError):
        raise HTTPException(status_code=401, detail='The access token could not be verified.')
    if response.is_error:
        raise HTTPException(status_code=401, detail='Your session expired. Sign in and try again.')
    try:
        auth_user = response.json()
    except (json.JSONDecodeError, ValueError, TypeError):
        raise HTTPException(status_code=401, detail='The authentication response is malformed.')
    if not isinstance(auth_user, dict):
        raise HTTPException(status_code=401, detail='The authentication response is malformed.')
    user_id = auth_user.get('id')
    if not isinstance(user_id, str) or not user_id:
        raise HTTPException(status_code=401, detail='Your session could not be verified.')

    claims = await validate_jwt_claims(token, expected_subject=user_id)
    return token, auth_user, claims


async def authenticated_identity(
    authorization: str | None = Header(default=None),
) -> AuthenticatedIdentity:
    token, auth_user, claims = await validate_supabase_bearer_token(authorization)
    return AuthenticatedIdentity(
        user_id=auth_user['id'],
        email=auth_user.get('email') or '',
        aal=claims.get('aal'),
        amr=claims.get('amr') if isinstance(claims.get('amr'), list) else [],
        access_token=token,
        claims=claims,
    )


async def has_platform_permission(
    permission: str,
    identity: AuthenticatedIdentity,
) -> bool:
    supabase_url = os.getenv('SUPABASE_URL', '').rstrip('/')
    anon_key = os.getenv('SUPABASE_ANON_KEY', '')
    token = identity['access_token']
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post(
                f'{supabase_url}/rest/v1/rpc/has_platform_permission',
                headers={
                    'apikey': anon_key,
                    'Authorization': f'Bearer {token}',
                    'Content-Type': 'application/json',
                },
                json={'p_permission': permission},
            )
    except (httpx.TimeoutException, httpx.ConnectError, httpx.RequestError):
        logger.warning(
            'Platform permission check unavailable: actor=%s permission=%s',
            identity.get('user_id', 'unknown'),
            permission,
        )
        raise HTTPException(status_code=403, detail='Platform authorization could not be verified.')
    if response.is_error:
        if response.status_code in (401, 403):
            logger.warning(
                'Platform permission denied: actor=%s permission=%s',
                identity.get('user_id', 'unknown'),
                permission,
            )
            return False
        raise HTTPException(status_code=502, detail='Could not verify platform authorization.')
    try:
        result = response.json()
    except (json.JSONDecodeError, ValueError, TypeError):
        raise HTTPException(status_code=403, detail='Platform authorization response is malformed.')
    if not isinstance(result, bool):
        logger.warning(
            'Platform permission response invalid: actor=%s permission=%s',
            identity.get('user_id', 'unknown'),
            permission,
        )
        raise HTTPException(status_code=403, detail='Platform authorization response is malformed.')
    if not result:
        logger.warning(
            'Platform permission denied: actor=%s permission=%s',
            identity.get('user_id', 'unknown'),
            permission,
        )
    return result


def require_platform_permission(permission: str, require_fresh: bool = False):
    async def dependency(
        identity: AuthenticatedIdentity = Depends(authenticated_identity),
    ) -> AuthenticatedIdentity:
        if not await has_platform_permission(permission, identity):
            raise HTTPException(status_code=403, detail='You do not have permission for this operation.')
        if require_fresh:
            max_age = fresh_auth_max_age_seconds()
            if not is_fresh_mfa_claim(identity['claims'], max_age):
                raise HTTPException(
                    status_code=403,
                    detail='A fresh MFA-authenticated session is required.',
                )
        return identity
    return dependency
````

### `helen-ai/backend/test_admin_auth.py`

````python
import os
import time
import unittest
from unittest.mock import AsyncMock, Mock, patch

import jwt
import httpx
from fastapi import HTTPException

from admin_auth import (
    aal2_claims,
    fresh_auth_max_age_seconds,
    has_platform_permission,
    is_fresh_mfa_claim,
    validate_jwt_claims,
)


class AdminAuthClaimTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        os.environ['SUPABASE_URL'] = 'https://example.supabase.co'
        os.environ['SUPABASE_JWT_ISSUER'] = 'https://example.supabase.co/auth/v1'
        os.environ['SUPABASE_JWT_AUDIENCE'] = 'authenticated'
        os.environ['SUPABASE_JWT_SECRET'] = 'a' * 64

    def token(self, secret=None, algorithm='HS256', **overrides):
        now = int(time.time())
        claims = {
            'sub': '11111111-1111-1111-1111-111111111111',
            'exp': now + 300,
            'iat': now - 30,
            'iss': 'https://example.supabase.co/auth/v1',
            'aud': 'authenticated',
            'aal': 'aal1',
            'amr': [{'method': 'password', 'timestamp': now - 30}],
        }
        claims.update(overrides)
        return jwt.encode(claims, secret or os.environ['SUPABASE_JWT_SECRET'], algorithm=algorithm)

    async def test_expired_token_rejected(self):
        with self.assertRaises(HTTPException) as caught:
            await validate_jwt_claims(self.token(exp=int(time.time()) - 1))
        self.assertEqual(caught.exception.status_code, 401)

    async def test_incorrect_issuer_and_audience_rejected(self):
        with self.assertRaises(HTTPException):
            await validate_jwt_claims(self.token(iss='https://attacker.example'))
        with self.assertRaises(HTTPException):
            await validate_jwt_claims(self.token(aud='service_role'))

    async def test_missing_subject_rejected(self):
        token = jwt.encode({
            'exp': int(time.time()) + 300,
            'iat': int(time.time()) - 30,
            'iss': 'https://example.supabase.co/auth/v1',
            'aud': 'authenticated',
        }, os.environ['SUPABASE_JWT_SECRET'], algorithm='HS256')
        with self.assertRaises(HTTPException):
            await validate_jwt_claims(token)

    async def test_malformed_and_unsigned_tokens_rejected(self):
        with self.assertRaises(HTTPException):
            await validate_jwt_claims('not-a-jwt')
        unsigned = jwt.encode({
            'sub': '11111111-1111-1111-1111-111111111111',
            'exp': int(time.time()) + 300,
            'iat': int(time.time()) - 30,
            'iss': 'https://example.supabase.co/auth/v1',
            'aud': 'authenticated',
        }, key='', algorithm='none')
        with self.assertRaises(HTTPException):
            await validate_jwt_claims(unsigned)

    async def test_unsupported_algorithm_rejected(self):
        token = self.token(algorithm='HS512')
        with self.assertRaises(HTTPException):
            await validate_jwt_claims(token)

    async def test_invalid_signature_rejected(self):
        token = self.token(secret='b' * 64)
        with self.assertRaises(HTTPException):
            await validate_jwt_claims(token)

    async def test_invalid_timestamp_types_rejected(self):
        for value in (True, '300', 0):
            with self.subTest(value=value):
                with self.assertRaises(HTTPException):
                    await validate_jwt_claims(self.token(exp=value))

    async def test_valid_signed_claims_accepted(self):
        claims = await validate_jwt_claims(self.token())
        self.assertEqual(claims['sub'], '11111111-1111-1111-1111-111111111111')

    def test_mfa_requirements(self):
        now = int(time.time())
        self.assertFalse(aal2_claims({'aal': 'aal1'}))
        self.assertFalse(aal2_claims({'aal': 'aal2', 'amr': [{'method': 'password'}]}))
        self.assertTrue(aal2_claims({
            'aal': 'aal2',
            'amr': [{'method': 'totp', 'timestamp': now}],
        }))

    def test_missing_stale_and_future_auth_time_rejected(self):
        now = int(time.time())
        base = {'aal': 'aal2', 'amr': [{'method': 'totp'}]}
        self.assertFalse(is_fresh_mfa_claim(base, 600))
        self.assertFalse(is_fresh_mfa_claim({**base, 'auth_time': now - 601}, 600))
        self.assertFalse(is_fresh_mfa_claim({**base, 'auth_time': now + 1}, 600))
        self.assertFalse(is_fresh_mfa_claim({**base, 'auth_time': True}, 600))
        self.assertFalse(is_fresh_mfa_claim({**base, 'auth_time': '123'}, 600))
        self.assertFalse(is_fresh_mfa_claim({**base, 'auth_time': float('inf')}, 600))
        self.assertTrue(is_fresh_mfa_claim({**base, 'auth_time': now - 30}, 600))

    def test_invalid_freshness_configuration_rejected(self):
        now = int(time.time())
        claims = {'aal': 'aal2', 'amr': [{'method': 'mfa'}], 'auth_time': now}
        for value in (0, 601, True):
            self.assertFalse(is_fresh_mfa_claim(claims, value))

    def test_configured_freshness_age_is_bounded_and_fail_closed(self):
        os.environ['PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS'] = '600'
        self.assertEqual(fresh_auth_max_age_seconds(), 600)
        for value in ('0', '601', 'not-an-integer'):
            with self.subTest(value=value):
                os.environ['PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS'] = value
                with self.assertRaises(HTTPException):
                    fresh_auth_max_age_seconds()


class AdminPermissionRpcTests(unittest.IsolatedAsyncioTestCase):
    async def test_permission_rpc_accepts_only_boolean_true(self):
        identity = {'access_token': 'token'}
        for result, expected in ((True, True), (False, False)):
            response = Mock()
            response.is_error = False
            response.status_code = 200
            response.json.return_value = result
            client = Mock()
            client.post = AsyncMock(return_value=response)
            client.__aenter__ = AsyncMock(return_value=client)
            client.__aexit__ = AsyncMock(return_value=None)
            with patch('admin_auth.httpx.AsyncClient', return_value=client):
                os.environ['SUPABASE_URL'] = 'https://example.supabase.co'
                os.environ['SUPABASE_ANON_KEY'] = 'anon'
                self.assertEqual(await has_platform_permission('platform.metrics.read', identity), expected)

    async def test_permission_rpc_rejects_malformed_and_http_failure(self):
        identity = {'access_token': 'token'}
        response = Mock()
        response.is_error = False
        response.status_code = 200
        response.json.return_value = 'true'
        client = Mock()
        client.post = AsyncMock(return_value=response)
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=None)
        with patch('admin_auth.httpx.AsyncClient', return_value=client):
            with self.assertRaises(HTTPException) as caught:
                await has_platform_permission('platform.metrics.read', identity)
        self.assertEqual(caught.exception.status_code, 403)

    async def test_permission_rpc_timeout_is_denied_closed(self):
        identity = {'access_token': 'token'}
        client = Mock()
        client.post = AsyncMock(side_effect=httpx.TimeoutException('timeout'))
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=None)
        with patch('admin_auth.httpx.AsyncClient', return_value=client):
            os.environ['SUPABASE_URL'] = 'https://example.supabase.co'
            os.environ['SUPABASE_ANON_KEY'] = 'anon'
            with self.assertRaises(HTTPException) as caught:
                await has_platform_permission('platform.metrics.read', identity)
        self.assertEqual(caught.exception.status_code, 403)

    async def test_permission_denial_is_false(self):
        response = Mock()
        response.is_error = True
        response.status_code = 403
        client = Mock()
        client.post = AsyncMock(return_value=response)
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=None)
        with patch('admin_auth.httpx.AsyncClient', return_value=client):
            os.environ['SUPABASE_URL'] = 'https://example.supabase.co'
            os.environ['SUPABASE_ANON_KEY'] = 'anon'
            self.assertFalse(await has_platform_permission(
                'platform.metrics.read',
                {'access_token': 'token'},
            ))

    async def test_permission_denial_logs_actor_without_access_token(self):
        response = Mock()
        response.is_error = False
        response.status_code = 200
        response.json.return_value = False
        client = Mock()
        client.post = AsyncMock(return_value=response)
        client.__aenter__ = AsyncMock(return_value=client)
        client.__aexit__ = AsyncMock(return_value=None)
        identity = {
            'access_token': 'sensitive-bearer-token',
            'user_id': '11111111-1111-1111-1111-111111111111',
        }

        with patch('admin_auth.httpx.AsyncClient', return_value=client):
            with patch('admin_auth.logger.warning') as warning:
                self.assertFalse(await has_platform_permission(
                    'platform.metrics.read',
                    identity,
                ))

        warning.assert_called_once()
        logged_values = repr(warning.call_args)
        self.assertIn(identity['user_id'], logged_values)
        self.assertIn('platform.metrics.read', logged_values)
        self.assertNotIn(identity['access_token'], logged_values)


if __name__ == '__main__':
    unittest.main()
````

### `helen-ai/supabase/ADMIN_SECURITY_FOUNDATION.md`

````markdown
# Admin Security Foundation

This is an implementation note for `migrations/0018_admin_security_foundation.sql`. The migration has not been applied to any database. Verify all database behavior in an isolated Supabase staging project before considering deployment.

## Migration and prerequisites

The migration filename is `0018_admin_security_foundation.sql`. Existing repository migrations include two different `0017` prefixes. Confirm the full filename is unused in the target migration ledger.

The migration intentionally fails unless run as the `postgres` superuser and unless a fresh `admin_security_owner` role can be created. It does not adopt an existing role because its grants and memberships cannot be presumed safe. The owner role is created `NOLOGIN NOINHERIT NOBYPASSRLS`; its temporary `CREATE` privilege on `public` is revoked after ownership is assigned.

## PostgreSQL-enforced protections

- Direct `authenticated` profile INSERT and DELETE are revoked. Profile updates are limited to a user's own `full_name`; role, student ID, and email changes are rejected by a trigger regardless of whether `auth.uid()` is null.
- The signup trigger remains `SECURITY DEFINER`, accepts only student, teacher, and parent metadata roles, and maps all other values to student. It is owned by `postgres`, has a fixed `pg_catalog, pg_temp` search path, and has no application-role EXECUTE grant. It runs only as the existing `auth.users` trigger.
- Admin grants, requests, approvals, audit, and bootstrap-state tables have RLS and FORCE RLS, are owned by `admin_security_owner`, and have no direct application-role table privileges.
- Admin permissions are allowlisted. Revoked grants cannot be updated or reactivated. Regranting creates another row.
- Change requests, approvals, grants/revocations, and successful audit rows are written transactionally. Row locks plus one transaction-scoped advisory lock serialize sensitive operations. The two distinct approvers must differ from the requester and target, and both must pass the approval permission and fresh-MFA checks. The second valid approval performs the change in the same transaction.
- Revocation is rolled back if fewer than three users would remain with the complete four-permission control set. Three is the minimum operational count needed for one requester and two distinct approvers while excluding a target; retaining only two would recreate the approval deadlock. To replace a control administrator, first use the normal workflow to grant all four control permissions to a separately approved successor, then revoke the old target with three other eligible administrators. Foreign keys prevent deleting accounts referenced by grants or request history.
- Successful audit records are append-only, including protection against UPDATE, DELETE, and TRUNCATE. Only the authorized audit-read function exposes them.
- `has_fresh_platform_permission` checks an active grant, AAL2, a supported MFA AMR method (`totp`, `phone`, or `webauthn`), and an integer `auth_time` no more than 600 seconds old and not in the future.
- Security-definer functions use `pg_catalog, pg_temp`; application objects are schema-qualified. Application execution grants are explicit.

`admin_security_owner` accesses its owned tables under explicit RLS policies and receives no `auth.users` table privileges. The bootstrap function is owned by the trusted `postgres` superuser and is separately restricted to a direct `postgres` database session. The signup trigger also uses the trusted `postgres` owner to create profile rows; no application role can execute that trigger function directly.

## Initial bootstrap: three-person out-of-band ceremony

The database cannot independently validate external approval documents or prove that a human operator completed MFA enrollment. Those controls are an operator procedure, not a database claim.

### Decision: Approach A - bootstrap three administrators

The selected design provisions exactly three independently verified initial control administrators through the trusted, out-of-band `postgres` bootstrap. The normal workflow remains unchanged: one requester plus two distinct approvers, with the target excluded from all three roles. For the first later appointment, the three initial administrators can fill the requester and two approver roles while the proposed target remains separate.

Approach B (retain two initial administrators and authorize a special first-additional-admin ceremony) could preserve normal approvals for subsequent changes, but adds a second privileged pathway, one-use state/ACL logic, and special recovery semantics. It is easier to misconfigure or accidentally expose to application callers. Approach A has the smaller and more uniform authorization surface: bootstrap is one trusted direct-database ceremony; every subsequent sensitive change uses the ordinary two-person workflow. Its operational cost is that three qualified people and independently recorded evidence must be ready before initial provisioning.

The database cannot independently validate external evidence or establish human identity/MFA. A separately authorized change-management process must verify each of the three named people and their accounts, role eligibility, independence/conflicts, identity proofing, and completed MFA enrollment before the operator runs SQL. The database verifies that all three account IDs exist and differ, but that is not proof of those external checks.

1. Inventory legacy `profiles.role = 'admin'` rows read-only. Do not promote accounts based on that role.
2. Select exactly three distinct user accounts. Obtain independently recorded approval and identity/role verification for each; require each person to enroll and verify MFA before provisioning. Retain the evidence in an access-controlled change-management system, including the three user IDs, verifiers/approvals, verification timestamps, MFA confirmation, operator, reason, and unique ticket/reference.
3. Connect directly to PostgreSQL as the trusted `postgres` database login, not through an application JWT, `service_role`, or a connection that merely does `SET ROLE postgres`.
4. Execute `public.provision_initial_platform_admin(first_user_uuid, second_user_uuid, third_user_uuid, approval_reference, reason)` once. The function checks `session_user = 'postgres'`, three distinct existing targets, an external evidence reference, no pre-existing control grants, and an uncompleted bootstrap state. It creates all four control grants for all three users atomically, verifies all twelve grants, records twelve audit rows and bootstrap state, and can succeed only once.
5. Verify all three users have all four control permissions. Retain the SQL execution record alongside the external approval evidence. Retire temporary operator access and credentials according to the organization’s procedure.

`provision_initial_platform_admin` is owned by `postgres` and is not executable by `PUBLIC`, `anon`, `authenticated`, or `service_role`; its only explicit EXECUTE grant is to `postgres`. Its `session_user` check is an additional guard, not a substitute for protecting the `postgres` credential. PostgreSQL superusers remain trusted operators.

The four initial permissions are `platform.control.grant`, `platform.control.revoke`, `platform.control.approve`, and `platform.audit.read`. `platform.metrics.read` is not included; grant it later through the two-person request workflow.

Three initial administrators resolve the bootstrap deadlock without weakening the two-approver requirement or adding a first-additional-admin bypass. Thereafter, each target must remain distinct from the requester and both approvers; only the ordinary two-person workflow may change permissions.

The database preserves at least three complete control administrators. With only three, all three must remain available and pass fresh MFA to complete a sensitive change. As an availability measure, use the normal approval workflow to appoint and fully provision a fourth control administrator while all three initial administrators are available. Do not treat this recommendation as a bootstrap bypass. If fewer than three eligible administrators remain available, the workflow intentionally fails closed; account/MFA recovery must follow the organization's independent identity-recovery process.

## MFA and authentication boundaries

- **FastAPI:** verifies JWT signatures, algorithm, issuer, audience, subject, issued-at, and expiry; calls Supabase `/auth/v1/user` for active-session validation; then checks AAL2, a supported MFA method, and `auth_time`. Freshness is limited to 600 seconds to match PostgreSQL. Permission RPCs use the caller JWT and anon key, never the service-role key.
- **PostgreSQL:** relies on Supabase/PostgREST to validate the caller JWT before exposing `auth.jwt()`. Sensitive request, approval, rejection, and change functions independently check active permission, AAL2, MFA AMR, and `auth_time` freshness (600 seconds). PostgreSQL does not independently verify JWT signatures or prove human MFA enrollment.
- **Bootstrap:** MFA enrollment and external approval evidence must be verified by the operator before executing the trusted direct SQL procedure. The database records the external reference but cannot validate it.

## Audit and denied operations

Successful requests, approvals, grants, revocations, and bootstrap grants are written to `admin_audit_log` in the same transaction as the corresponding operation.

An exception would roll back a denial row inserted into that same transaction. Therefore denied privileged calls use a structured PostgreSQL `RAISE LOG` event containing action, actor/target IDs where available, permission, a non-sensitive reason code, correlation ID, database session user, and timestamp. This event is emitted outside transactional table state and survives the rejected transaction; it is **not** an `admin_audit_log` row. Denied permission RPC checks at FastAPI are written to the application logger with actor and permission only. Do not include JWTs, secrets, or document contents in denial messages or operator-entered reasons. Staging must confirm PostgreSQL `LOG` events and application warnings are shipped to retained, access-controlled logging systems. If that cannot be confirmed, do not release the migration. Calls rejected before a function runs (for example, EXECUTE privilege denials) must be covered by platform PostgREST/database request logs.

## Staging-only validation

1. Confirm the staging migration ledger does not contain this full filename.
2. Apply only this migration to an isolated disposable Supabase project using the required trusted `postgres` connection.
3. Inspect `pg_roles`, `pg_auth_members`, `pg_class.relowner`, `pg_proc.proowner`, `pg_proc.proacl`, `pg_policies`, `relrowsecurity`, and `relforcerowsecurity`. Confirm owner attributes, no application-role memberships, intended ownership, explicit ACLs, RLS/FORCE RLS, and fixed function `search_path` values.
4. Verify the trigger owner and grants, `auth.uid()` / `auth.jwt()` execute access for `admin_security_owner`, and `auth.users.id` access only through the trusted `postgres` bootstrap function.
5. Test signup as student, teacher, and parent; try admin signup metadata; test profile INSERT/DELETE and protected-column updates with ordinary authenticated tokens.
6. With disposable users, test direct application access to admin tables and bootstrap function is denied; bootstrap requires a direct `postgres` session, only succeeds once for three distinct accounts, rejects duplicate or missing accounts, and yields all twelve expected control grants and audit rows.
7. Test requester/approver/target separation, fresh MFA for each operation, duplicate and concurrent approvals, final-state rejection, concurrent revocations, the three-control-admin invariant and rollback, replacement of an administrator through the ordinary workflow, regrant history, and auth-user deletion restrictions.
8. Cause privileged denials and verify their structured PostgreSQL log events survive transaction rollback and reach retained central logs.
9. Verify `/attention/admin/metrics` with a provisioned metrics grant, fresh MFA, and ordinary non-admin identities. Confirm the response remains aggregate-only.

The migration has been parsed locally with `pglast` for PostgreSQL statement grammar and PL/pgSQL function/DO-block grammar. No PostgreSQL server or disposable Supabase instance was available, so catalog, privilege, RLS, transaction, log-persistence, signup, and concurrency behavior remain unverified.

## Legacy administrator transition and rollback

Use a read-only legacy inventory and require explicit external approval for each proposed administrator. Do not automatically promote `profiles.role = 'admin'` accounts. Subsequent permission grants/revocations must go through the two-person workflow; do not invoke the bootstrap function again.

If staging validation fails, stop and preserve the database and logs for investigation. Roll back application code independently if needed; never restore direct profile INSERT/DELETE policies. Do not delete bootstrap state, audit history, grants, or denial logs as part of rollback. Any database rollback requires an explicitly approved recovery plan that preserves audit evidence and the profile restrictions.
````

### `helen-ai/backend/requirements.txt (unchanged context)`

````text
fastapi>=0.115,<1
uvicorn[standard]>=0.30,<1
httpx>=0.27,<1
python-multipart>=0.0.9
python-dotenv>=1.0
PyJWT[crypto]>=2.9,<3
pymupdf>=1.24
pillow>=10
pytesseract>=0.3.13
````
