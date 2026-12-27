# Teacher Verification and Institution Management

## Migration and permission setup

The Phase 6 migration is `migrations/0020_teacher_verification_and_institutions.sql`. It depends on Phase 4 (`0018_admin_security_foundation.sql`) and the Phase 5 permission extension (`0019_platform_dashboard_read_permission.sql`). Apply and validate those migrations first, then apply `0020` only to a disposable database during development. Do not apply it to a live project without the staging checklist below.

The migration adds these allowlisted permissions but does not grant any of them:

- `platform.teacher_verification.review`
- `platform.institution.review`
- `platform.institution.admin.manage`

Grant them only through the existing Phase 4 platform-admin request and two-person approval workflow. This migration does not read or promote `profiles.role = 'admin'`.

## Implemented protections

- Every existing teacher profile is retained and receives `verification_status = 'pending'`. New public teacher registration remains available and creates a pending teacher profile plus a draft verification application. Signup metadata cannot mark a teacher verified.
- Teachers submit an application through the verification center. Only submitted (`pending`) applications appear in the review queue. Rejected or suspended teachers can submit a new application; previously approved applications and audit events remain.
- Teacher and institution review functions require their respective fresh-MFA platform permission, a non-empty reason, and a distinct reviewer. The decision, profile status change, and audit insert run in one transaction. Duplicate or final-state decisions are rejected.
- Verification history is available to fresh-MFA holders of a teacher-review, institution-review, or institution-admin-management permission. The API reads through the caller's JWT and database RLS; it returns only audit metadata and reasons.
- Institutions are independently submitted and reviewed. A submitter cannot review their own institution. Institution-admin assignment and revocation create requests in the Phase 4 `platform_admin_change_requests` table; they do not change assignments or grant a platform permission directly. The existing `approve_platform_admin_change_request` workflow serializes approvals, requires two distinct fresh-MFA `platform.control.approve` holders, excludes requester and target, rejects duplicates, and applies the institution-scoped change transactionally only after both approvals. The requester needs fresh `platform.institution.admin.manage` plus the Phase 4 grant/revoke permission. Approvers can review the Phase 6 queue; a direct Phase 4 request to grant the manager permission without a Phase 6 mapping is rejected.
- Institution-admin revocation is committed with the final approval and immediately removes the active assignment; RLS predicates require both an active assignment and an approved institution. Revoked assignments remain as history and a new appointment requires a new two-person request.
- Institution admins can act only for institutions with an active assignment and `approved` status. Institution profile updates and teacher invitations require fresh AAL2 MFA. Invitation tokens are hashed in the database, expire within seven days, and are returned once to the authenticated institution admin for secure manual delivery.
- Teacher classroom writes and teacher roster/progress functions require an approved teacher. Student assignment-read policies are left unchanged. Existing classroom, roster, assignment, and student records are not deleted or rewritten.
- Suspending a teacher or institution revokes active teacher attention shares and outstanding teacher invitations transactionally. A row-locking trigger serializes new teacher-share grants against suspension. Re-approval does not restore old shares. A later redemption requires a new invitation and passes the verified-teacher check for both inserts and updates.
- Verification documents are stored in the private `verification-documents` bucket. Uploads are limited to PDF/JPEG/PNG, 10 MB, and checked against file signatures. The backend first checks owner access with the caller's JWT/RLS, then SQL revalidates authorization when recording metadata. Reviewer downloads use short-lived signed URLs after permission, MFA, and row-authorization checks. Admin queue responses contain metadata, not file contents.
- Verification audit rows are protected by RLS/FORCE RLS, application roles have no direct write or TRUNCATE privilege, and append-only triggers reject UPDATE, DELETE, and TRUNCATE. Direct audit reads and reviewer document metadata reads also require fresh AAL2 MFA. Denials use the Phase 4 database-log mechanism with fixed reason codes rather than user-supplied text; audit entries omit document contents and JWTs.
- The `verification-documents` bucket is inserted or hardened on conflict: it is forced private, its existing smaller size cap is retained, and an existing MIME allowlist is intersected with the supported types rather than broadened.
- Teachers can read their own teacher-profile row but cannot directly INSERT, UPDATE, or DELETE it. Verification fields are changed only by trusted signup or administrative functions.
- SECURITY DEFINER functions use `pg_catalog, pg_temp`, explicit `public`/`auth` qualification, and the NOLOGIN `admin_security_owner`. The role is checked for safe attributes and application-role memberships.

## Application workflows

- Teachers and institution applicants use `/verification`. Existing teacher data such as institute name, place, designation, and subjects is carried into the application; existing records are not discarded.
- Institution administrators can edit their own approved institution, create seven-day teacher invitation tokens, and have access scoped to their institution. The token must be conveyed out of band; no email-delivery integration is included.
- Platform reviewers use `/admin/verification`. Teacher decisions require `platform.teacher_verification.review`; institution decisions and suspensions require `platform.institution.review`; institution-admin requests require `platform.institution.admin.manage` plus Phase 4 grant/revoke permission, while request approval/rejection uses `platform.control.approve`. FastAPI checks fresh MFA and the SQL functions independently repeat permission/MFA checks. The institution-admin approval queue calls the Phase 4 approve/reject RPCs; approval is not a new Phase 6 decision mechanism.
- Documents are not returned from list endpoints. The API returns a 120-second signed URL only after metadata row access is confirmed and the viewer is either the uploader or an authorized fresh-MFA reviewer/institution manager.

## Limits and remaining risks

- Migration 0020 has not been applied to PostgreSQL or Supabase in this work. RLS policies, SECURITY DEFINER behavior, signup-trigger compatibility, Storage policies, concurrency behavior, and catalog assertions remain unverified at database runtime.
- The backend validates document type signatures and size but does not perform malware scanning. Add scanning/quarantine before accepting real verification documents.
- Invitation tokens are displayed once and are not emailed. Operators/institution administrators must use an approved secure delivery channel and avoid placing tokens in public or logged channels.
- Institution-admin assignments and review actions have an append-only audit trail, but rejected database calls do not create a durable denial row; transactionally inserted denial rows would roll back with the rejected call. Use approved database/provider logs for failed-call monitoring.
- Platform admin queues use the service-role key only inside FastAPI and are protected by backend permission checks; deployment must keep that key out of frontend bundles, logs, and client responses.
- Student and teacher privacy still depends on validating the existing authentication, classroom, and attention-sharing migrations against a disposable Supabase-compatible environment.

## Required staging validation before any live migration

1. Restore a disposable Supabase project from a sanitized schema snapshot; do not use production or the existing development project.
2. Verify Phase 4 and Phase 5 migration state and permissions, then apply migrations `0018`, `0019`, and `0020` in order to the disposable project.
3. Inspect `pg_roles`, role memberships, function owners/configuration/ACLs, table grants, `relrowsecurity`, `relforcerowsecurity`, policies, and private Storage bucket configuration.
4. Exercise student, teacher, and parent signup; assert new teachers are pending and cannot create/manage classrooms before verification.
5. Test teacher draft/submission, document upload and signed access, institution registration/review, rejection/resubmission, invitations, institution-admin scoping, fresh-MFA audit reads, and direct REST/RPC denial for unauthorized callers.
6. Verify institution-admin assignment and revocation appear in the Phase 4 request ledger; test requester/target exclusion, two distinct current approvers, duplicate approval denial, concurrent approvals, transactional execution, and immediate loss of institution access after approved revocation.
7. Race teacher approval against institution suspension and race invitation redemption against suspension; verify every result preserves status and tenant boundaries.
8. Verify student access to existing authorized assignments remains intact after teacher suspension and that teacher attention shares/invitations are revoked without being restored by re-verification.
9. Test audit append-only behavior including TRUNCATE and ensure no application role can directly insert or mutate audit rows.
10. Run the backend suite, frontend suite, and production build against the final source; separately record SQL execution results and catalog evidence. Do not proceed to a live migration until the disposable results are reviewed.
