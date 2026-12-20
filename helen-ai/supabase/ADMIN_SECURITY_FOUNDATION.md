# Admin Security Foundation

This migration is for staging validation only until it is reviewed and approved. It does not modify the live Supabase project.

## Migration sequence

The migration filename is `0018_admin_security_foundation.sql`. Migration prefixes `0017` are already duplicated, so deployment tooling must use the full filename and verify that `0018` is not already present in the staging migration ledger.

## Staging migration

1. Confirm the database exposes `auth.users`, `auth.uid()`, `auth.jwt()`, and the `postgres` migration role.
2. Confirm `admin_security_owner` does not already exist or, if it exists, that it is `NOLOGIN`, `NOBYPASSRLS`, and not a superuser.
3. Apply only `0018_admin_security_foundation.sql` to the disposable/staging database.
4. Use PostgreSQL catalog queries to verify table ownership, RLS enforcement, function ownership, execute grants, and the fixed `search_path`.
5. Run the profile and privilege tests with disposable users only.

Do not apply this migration to production.

## First control administrators

No existing account is promoted by this migration.

The trusted database operator performs out-of-band provisioning:

1. Inventory legacy accounts that appear to be administrators.
2. Obtain approval for exactly two distinct control administrators.
3. Require MFA AAL2 enrollment and a fresh MFA session for each operator.
4. Execute `public.provision_initial_platform_admin` as the trusted database owner for all four control permissions on each of the two approved users.
5. Record the operator, target users, approval ticket, timestamp, and MFA evidence in the external change record.
6. Verify both users hold the complete control permission set through `public.has_platform_permission`.
7. Retire temporary credentials and bootstrap access after verification.

The bootstrap function is owned by `admin_security_owner` and is not executable by `public`, `anon`, or `authenticated`.

## Legacy administrator transition

1. Export a read-only inventory of legacy `profiles.role = 'admin'` accounts.
2. Require explicit approval for each account.
3. Provision control and metrics grants only through approved change requests.
4. Do not grant based on profile role or signup metadata.
5. Revoke legacy UI assumptions only after staging verification.

## Backend deployment

1. Set `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_JWT_ISSUER` in the backend environment.
2. Optionally set `SUPABASE_JWT_AUDIENCE` and `PLATFORM_FRESH_AUTH_MAX_AGE_SECONDS`.
3. Deploy the backend migration-compatible build.
4. Verify `/attention/admin/metrics` accepts only a valid AAL2, fresh-MFA, permission-bearing session.

## Rollback

Application rollback must not restore direct profile INSERT/DELETE policies or permissive profile grants. If the migration is rejected in staging, stop and preserve database state for review; only restore a previously approved migration snapshot if no privilege operations occurred.
