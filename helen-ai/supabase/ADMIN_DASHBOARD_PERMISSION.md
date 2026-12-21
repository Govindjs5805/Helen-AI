# Platform dashboard permission extension

Phase 5 requires `platform.dashboard.read` as a separate permission from `platform.metrics.read`. The Phase 4 schema does not allow this permission in the grants or change-request constraints, and `request_platform_admin_change` rejects it. Without a schema extension, a backend check would deny every dashboard user and the Phase 4 two-person workflow could not grant the permission.

`migrations/0019_platform_dashboard_read_permission.sql` is a proposed additive migration. It extends those two allowlists and replaces the Phase 4 request function only to add the new allowlisted value. It preserves the same SECURITY DEFINER owner, fixed search path, requester permission and fresh-MFA checks, target exclusion, transactional request/audit writes, and authenticated-only EXECUTE grant. It grants the new permission to nobody. All assignments remain subject to the existing two-approval workflow.

The migration requires the Phase 4 tables, role, function owner, and ACL contract to exist. It deliberately aborts if these prerequisites are absent or unsafe. Do not apply it to any existing, staging, or production Supabase database as part of this Phase 5 work. Apply it only after the Phase 4 migration has passed separately approved disposable-database validation and the permission extension itself has been reviewed.

To initially enable the dashboard, an authorized control administrator must use the existing workflow to grant `platform.dashboard.read` and `platform.metrics.read` to a separate target account. The permission workflow does not allow self-targeting. Recent activity additionally requires `platform.audit.read`; it is not implicitly granted by either dashboard permission.

Teacher profiles currently have no verification status, so verified/pending teacher counts are shown as unavailable rather than inferred. Institution counts are derived from distinct, trimmed, case-insensitive `teacher_profiles.institute_name` values; there is no institution registry table.
