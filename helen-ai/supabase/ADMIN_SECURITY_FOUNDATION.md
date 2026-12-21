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
