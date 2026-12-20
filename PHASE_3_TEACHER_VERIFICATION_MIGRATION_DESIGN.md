# Phase 3 — Teacher Verification SQL Migration Design

**Status:** Design proposal only; SQL below was not executed, saved, or applied to Supabase. It was not syntax-validated against a live database.

## A. Existing schema findings confirmed from source

The migration directory contains 18 files, with two distinct files using version prefix `0017`. The latest existing prefix is therefore `0017`; the next unique proposal is **`0018_teacher_verification_authorization.sql`**. Confirm that no out-of-repository migration has claimed that version before implementation.

- `profiles.role` uses `public.user_role` with values `student`, `teacher`, `parent`, `admin`. The final `handle_new_user()` implementation in [0014_restrict_signup_roles.sql](helen-ai/supabase/migrations/0014_restrict_signup_roles.sql) accepts the first three from metadata and maps other values to student. Teacher registration creates a `teacher_profiles` row from metadata; it does not verify the teacher.
- [0005_student_ids_and_classrooms.sql](helen-ai/supabase/migrations/0005_student_ids_and_classrooms.sql) defines:
  - `classrooms(id, teacher_id, name, subject, created_at)`.
  - `classroom_students(id, classroom_id, student_id, joined_at)`, unique on `(classroom_id, student_id)`.
  - Classroom policies check role and ownership, not verification.
  - Roster RPCs check ownership or membership, not verification.
  - The student membership SELECT policy is separate and must remain.
- [0017_classroom_assignments.sql](helen-ai/supabase/migrations/0017_classroom_assignments.sql) defines `classroom_assignments` and separates teacher management from student reads. Student assignment reads must be preserved.
- [0012_attention_sharing.sql](helen-ai/supabase/migrations/0012_attention_sharing.sql) defines `attention_share_invites` and `attention_shares`. The recipient SELECT policy currently allows recipients without a teacher verification condition.
- [0013_atomic_attention_invite_redemption.sql](helen-ai/supabase/migrations/0013_atomic_attention_invite_redemption.sql) defines `redeem_attention_share_invite(text, uuid, text, text)` as `SECURITY DEFINER`; execution is revoked from `public`, `anon`, and `authenticated`, and granted to `service_role`.
- [backend/main.py](helen-ai/backend/main.py) validates a bearer token through `/auth/v1/user`, then uses service-role REST requests. `authenticated_user()` reads Auth `id` and `email`, but does not check an email-confirmation field. Service-role requests bypass RLS.
- No Storage bucket or Storage policy definitions were found in the repository migrations.

The source files specify function definitions, `SECURITY DEFINER`, and some grants, but **do not establish the live owner of each function**. Exact function owners, deployed grants, out-of-band policies, and production schema state cannot be verified without database catalog access; no such access was used.

## B. Proposed migration filename

**`0018_teacher_verification_authorization.sql`**

The two existing `0017` files make prefix-only assumptions unsafe. The full filename is unique in the inspected repository. Confirm the deployment migration ledger before implementation.

## C. Complete proposed SQL migration — NOT EXECUTED

This proposal intentionally does not insert active grants for existing teachers. It uses a single current grant row per teacher; historical actions belong in `admin_audit_logs`. Application/request status is workflow history, not an access grant.

The proposal assumes a standard Supabase installation with `auth.users`, `auth.uid()`, `auth.jwt()`, `storage.buckets`, `storage.objects`, and the `anon`, `authenticated`, and `service_role` roles. It also assumes migration execution by a trusted owner capable of assigning function ownership to `postgres`. These assumptions need validation before implementation.

```sql
BEGIN;

-- Current admin membership is separate from profiles.role and user metadata.
CREATE TABLE public.platform_admins (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CHECK (
    (status = 'active' AND revoked_at IS NULL AND revoked_by IS NULL)
    OR (status = 'revoked' AND revoked_at IS NOT NULL)
  )
);

CREATE TABLE public.institutions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(trim(name)) > 0),
  legal_name text NOT NULL CHECK (length(trim(legal_name)) > 0),
  location text,
  contact_name text,
  contact_email text,
  official_email_domain text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'verified', 'rejected', 'suspended')),
  submitted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  rejection_reason text,
  verified_at timestamptz,
  suspended_at timestamptz,
  suspended_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  suspension_reason text,
  CHECK (status <> 'rejected' OR rejection_reason IS NOT NULL),
  CHECK (status <> 'suspended' OR
    (suspended_at IS NOT NULL AND suspended_by IS NOT NULL AND suspension_reason IS NOT NULL))
);

CREATE INDEX institutions_status_idx ON public.institutions (status);
CREATE INDEX institutions_submitted_by_idx ON public.institutions (submitted_by);

CREATE TABLE public.institution_admins (
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  active boolean NOT NULL DEFAULT true,
  appointed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  appointed_at timestamptz NOT NULL DEFAULT now(),
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  PRIMARY KEY (institution_id, user_id),
  CHECK (
    (active AND revoked_at IS NULL AND revoked_by IS NULL)
    OR (NOT active AND revoked_at IS NOT NULL)
  )
);

CREATE INDEX institution_admins_user_active_idx
  ON public.institution_admins (user_id, active);

CREATE TABLE public.teacher_verification_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  institution_id uuid REFERENCES public.institutions(id) ON DELETE SET NULL,
  professional_name text NOT NULL CHECK (length(trim(professional_name)) > 0),
  institution_name text NOT NULL CHECK (length(trim(institution_name)) > 0),
  institution_location text,
  designation text,
  subjects_taught text[] NOT NULL DEFAULT '{}',
  verification_method text NOT NULL DEFAULT 'platform_admin'
    CHECK (verification_method = 'platform_admin'),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  rejection_reason text,
  withdrawn_at timestamptz,
  CHECK (
    (status IN ('pending', 'withdrawn') AND reviewed_at IS NULL)
    OR (status IN ('approved', 'rejected') AND reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL)
  ),
  CHECK (status <> 'rejected' OR rejection_reason IS NOT NULL),
  CHECK (status <> 'withdrawn' OR withdrawn_at IS NOT NULL)
);

CREATE INDEX teacher_requests_status_submitted_idx
  ON public.teacher_verification_requests (status, submitted_at);
CREATE INDEX teacher_requests_teacher_submitted_idx
  ON public.teacher_verification_requests (teacher_id, submitted_at DESC);
CREATE UNIQUE INDEX teacher_requests_one_pending_per_teacher_idx
  ON public.teacher_verification_requests (teacher_id)
  WHERE status = 'pending';

CREATE TABLE public.verification_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  teacher_request_id uuid REFERENCES public.teacher_verification_requests(id) ON DELETE CASCADE,
  institution_id uuid REFERENCES public.institutions(id) ON DELETE CASCADE,
  storage_path text NOT NULL UNIQUE,
  file_name text NOT NULL,
  content_type text NOT NULL
    CHECK (content_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 15728640),
  sha256_hex text CHECK (sha256_hex IS NULL OR sha256_hex ~ '^[0-9a-f]{64}$'),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (teacher_request_id IS NOT NULL AND institution_id IS NULL)
    OR (teacher_request_id IS NULL AND institution_id IS NOT NULL)
  )
);

CREATE INDEX verification_documents_owner_idx
  ON public.verification_documents (owner_user_id);
CREATE INDEX verification_documents_request_idx
  ON public.verification_documents (teacher_request_id);
CREATE INDEX verification_documents_institution_idx
  ON public.verification_documents (institution_id);

CREATE TABLE public.teacher_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id uuid NOT NULL REFERENCES public.institutions(id) ON DELETE RESTRICT,
  intended_email text NOT NULL CHECK (intended_email = lower(trim(intended_email))),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  redeemed_at timestamptz,
  redeemed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  CHECK (expires_at > created_at),
  CHECK ((redeemed_at IS NULL) = (redeemed_by IS NULL)),
  CHECK (redeemed_at IS NULL OR revoked_at IS NULL),
  CHECK (revoked_at IS NULL OR revoked_by IS NOT NULL)
);

CREATE INDEX teacher_invitations_institution_expiry_idx
  ON public.teacher_invitations (institution_id, expires_at);
CREATE INDEX teacher_invitations_email_idx
  ON public.teacher_invitations (intended_email);
CREATE UNIQUE INDEX teacher_invitations_one_open_email_idx
  ON public.teacher_invitations (institution_id, intended_email)
  WHERE redeemed_at IS NULL AND revoked_at IS NULL;

-- This is the only table consulted to authorize teacher access.
-- A teacher has at most one current grant; changes replace its current source
-- and are preserved as events in admin_audit_logs.
CREATE TABLE public.teacher_verifications (
  teacher_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  source_type text NOT NULL
    CHECK (source_type IN ('admin_request', 'institution_invitation')),
  source_request_id uuid REFERENCES public.teacher_verification_requests(id) ON DELETE RESTRICT,
  source_invitation_id uuid REFERENCES public.teacher_invitations(id) ON DELETE RESTRICT,
  institution_id uuid REFERENCES public.institutions(id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('active', 'revoked', 'suspended')),
  approved_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  revocation_reason text,
  suspended_at timestamptz,
  suspended_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  suspension_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (source_type = 'admin_request'
      AND source_request_id IS NOT NULL AND source_invitation_id IS NULL)
    OR
    (source_type = 'institution_invitation'
      AND source_invitation_id IS NOT NULL AND source_request_id IS NULL
      AND institution_id IS NOT NULL)
  ),
  CHECK (
    (status = 'active' AND revoked_at IS NULL AND revoked_by IS NULL
      AND revocation_reason IS NULL AND suspended_at IS NULL
      AND suspended_by IS NULL AND suspension_reason IS NULL)
    OR
    (status = 'revoked' AND revoked_at IS NOT NULL AND revoked_by IS NOT NULL
      AND revocation_reason IS NOT NULL AND suspended_at IS NULL)
    OR
    (status = 'suspended' AND suspended_at IS NOT NULL AND suspended_by IS NOT NULL
      AND suspension_reason IS NOT NULL AND revoked_at IS NULL)
  )
);

CREATE UNIQUE INDEX teacher_verifications_request_source_idx
  ON public.teacher_verifications (source_request_id)
  WHERE source_request_id IS NOT NULL;
CREATE UNIQUE INDEX teacher_verifications_invitation_source_idx
  ON public.teacher_verifications (source_invitation_id)
  WHERE source_invitation_id IS NOT NULL;
CREATE INDEX teacher_verifications_status_institution_idx
  ON public.teacher_verifications (status, institution_id);

CREATE TABLE public.admin_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_kind text NOT NULL CHECK (actor_kind IN ('platform_admin', 'institution_admin', 'system')),
  action text NOT NULL,
  target_type text NOT NULL,
  target_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  reason text,
  request_id text,
  details jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX admin_audit_target_time_idx
  ON public.admin_audit_logs (target_type, target_id, occurred_at DESC);
CREATE INDEX admin_audit_actor_time_idx
  ON public.admin_audit_logs (actor_user_id, occurred_at DESC);

-- No direct client access to privileged state.
ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institutions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.institution_admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_verification_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teacher_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.platform_admins, public.institution_admins,
  public.teacher_invitations, public.teacher_verifications, public.admin_audit_logs
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.institutions, public.teacher_verification_requests,
  public.verification_documents
  FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT ON public.institutions TO authenticated;
GRANT SELECT, INSERT ON public.teacher_verification_requests TO authenticated;
GRANT SELECT, INSERT ON public.verification_documents TO authenticated;

-- Backend service-role reads are still subject to explicit FastAPI authorization.
GRANT SELECT ON public.platform_admins, public.institutions, public.institution_admins,
  public.teacher_verification_requests, public.verification_documents,
  public.teacher_invitations, public.teacher_verifications, public.admin_audit_logs
  TO service_role;

CREATE POLICY institutions_read_own_submission
  ON public.institutions FOR SELECT TO authenticated
  USING (submitted_by = auth.uid());

CREATE POLICY institutions_submit_pending
  ON public.institutions FOR INSERT TO authenticated
  WITH CHECK (
    submitted_by = auth.uid()
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND suspended_at IS NULL
  );

CREATE POLICY teacher_requests_read_own
  ON public.teacher_verification_requests FOR SELECT TO authenticated
  USING (teacher_id = auth.uid());

CREATE POLICY teacher_requests_submit_own_pending
  ON public.teacher_verification_requests FOR INSERT TO authenticated
  WITH CHECK (
    teacher_id = auth.uid()
    AND status = 'pending'
    AND reviewed_by IS NULL
    AND reviewed_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'teacher'
    )
  );

CREATE POLICY verification_documents_read_own_metadata
  ON public.verification_documents FOR SELECT TO authenticated
  USING (owner_user_id = auth.uid());

CREATE POLICY verification_documents_insert_own_metadata
  ON public.verification_documents FOR INSERT TO authenticated
  WITH CHECK (
    owner_user_id = auth.uid()
    AND (
      EXISTS (
        SELECT 1 FROM public.teacher_verification_requests r
        WHERE r.id = teacher_request_id
          AND r.teacher_id = auth.uid()
          AND r.status = 'pending'
      )
      OR EXISTS (
        SELECT 1 FROM public.institutions i
        WHERE i.id = institution_id
          AND i.submitted_by = auth.uid()
          AND i.status = 'pending'
      )
    )
  );

-- Stable, current-identity helpers. No user ID parameter is accepted.
CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.platform_admins a
    WHERE a.user_id = auth.uid() AND a.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_institution_admin(p_institution_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.institution_admins a
    JOIN public.institutions i ON i.id = a.institution_id
    WHERE a.institution_id = p_institution_id
      AND a.user_id = auth.uid()
      AND a.active
      AND i.status = 'verified'
      AND i.suspended_at IS NULL
  );
$$;

CREATE OR REPLACE FUNCTION public.is_approved_teacher()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT auth.uid() IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid() AND p.role = 'teacher'
    )
    AND EXISTS (
      SELECT 1
      FROM public.teacher_verifications v
      LEFT JOIN public.institutions i ON i.id = v.institution_id
      WHERE v.teacher_id = auth.uid()
        AND v.status = 'active'
        AND (v.institution_id IS NULL OR i.status = 'verified')
    );
$$;

CREATE OR REPLACE FUNCTION public.get_my_teacher_verification()
RETURNS TABLE (status text, source_type text, approved_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT v.status, v.source_type, v.approved_at
  FROM public.teacher_verifications v
  WHERE v.teacher_id = auth.uid();
$$;

REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_institution_admin(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_approved_teacher() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_teacher_verification() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_institution_admin(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_approved_teacher() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_my_teacher_verification() TO authenticated;

-- Updated teacher protections. Student membership and assignment-read policies
-- are deliberately not removed.
DROP POLICY IF EXISTS "teachers_manage_own_classrooms" ON public.classrooms;
CREATE POLICY teachers_manage_verified_own_classrooms
  ON public.classrooms FOR ALL TO authenticated
  USING (auth.uid() = teacher_id AND public.is_approved_teacher())
  WITH CHECK (auth.uid() = teacher_id AND public.is_approved_teacher());

DROP POLICY IF EXISTS "teachers_read_own_classroom_students" ON public.classroom_students;
CREATE POLICY teachers_read_verified_own_classroom_students
  ON public.classroom_students FOR SELECT TO authenticated
  USING (
    public.is_approved_teacher()
    AND EXISTS (
      SELECT 1 FROM public.classrooms c
      WHERE c.id = classroom_id AND c.teacher_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "teachers_add_students_to_own_classrooms" ON public.classroom_students;
CREATE POLICY teachers_add_verified_students_to_own_classrooms
  ON public.classroom_students FOR INSERT TO authenticated
  WITH CHECK (
    public.is_approved_teacher()
    AND EXISTS (
      SELECT 1 FROM public.classrooms c
      WHERE c.id = classroom_id AND c.teacher_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "teachers_remove_students_from_own_classrooms" ON public.classroom_students;
CREATE POLICY teachers_remove_verified_students_from_own_classrooms
  ON public.classroom_students FOR DELETE TO authenticated
  USING (
    public.is_approved_teacher()
    AND EXISTS (
      SELECT 1 FROM public.classrooms c
      WHERE c.id = classroom_id AND c.teacher_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "teachers_manage_assignments_for_own_classes"
  ON public.classroom_assignments;
CREATE POLICY teachers_manage_verified_assignments_for_own_classes
  ON public.classroom_assignments FOR ALL TO authenticated
  USING (
    public.is_approved_teacher()
    AND auth.uid() = teacher_id
    AND EXISTS (
      SELECT 1 FROM public.classrooms c
      WHERE c.id = classroom_id AND c.teacher_id = auth.uid()
    )
  )
  WITH CHECK (
    public.is_approved_teacher()
    AND auth.uid() = teacher_id
    AND EXISTS (
      SELECT 1 FROM public.classrooms c
      WHERE c.id = classroom_id AND c.teacher_id = auth.uid()
    )
  );

-- The existing students_read_assignments_for_their_classes policy is retained.

CREATE OR REPLACE FUNCTION public.lookup_student_by_id(p_student_id text)
RETURNS TABLE (id uuid, student_id text, full_name text)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF NOT public.is_approved_teacher() THEN
    RAISE EXCEPTION 'verified teacher access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.id, p.student_id, coalesce(p.full_name, '')
  FROM public.profiles p
  WHERE p.student_id = p_student_id AND p.role = 'student';
END;
$$;

CREATE OR REPLACE FUNCTION public.get_classroom_roster(p_classroom_id uuid)
RETURNS TABLE (id uuid, student_id text, full_name text, joined_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF NOT public.is_approved_teacher() OR NOT EXISTS (
    SELECT 1 FROM public.classrooms c
    WHERE c.id = p_classroom_id AND c.teacher_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'verified classroom access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT cs.id, p.student_id, coalesce(p.full_name, ''), cs.joined_at
  FROM public.classroom_students cs
  JOIN public.profiles p ON p.student_id = cs.student_id AND p.role = 'student'
  WHERE cs.classroom_id = p_classroom_id
  ORDER BY p.full_name, p.student_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_rostered_student_progress(p_student_id text)
RETURNS TABLE (
  student_id text,
  full_name text,
  xp_total integer,
  current_streak integer,
  last_active_date date
)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF NOT public.is_approved_teacher() OR NOT EXISTS (
    SELECT 1
    FROM public.classroom_students cs
    JOIN public.classrooms c ON c.id = cs.classroom_id
    WHERE cs.student_id = p_student_id AND c.teacher_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'verified roster access required' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT p.student_id, coalesce(p.full_name, ''),
         coalesce(sa.xp_total, 0), coalesce(sa.current_streak, 0), sa.last_active_date
  FROM public.profiles p
  LEFT JOIN public.student_activity sa ON sa.student_id = p.id
  WHERE p.student_id = p_student_id AND p.role = 'student';
END;
$$;

CREATE OR REPLACE FUNCTION public.is_teacher_rostered_student(p_auth_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
  SELECT public.is_approved_teacher() AND EXISTS (
    SELECT 1
    FROM public.profiles p
    JOIN public.classroom_students cs ON cs.student_id = p.student_id
    JOIN public.classrooms c ON c.id = cs.classroom_id
    WHERE p.id = p_auth_user_id AND p.role = 'student'
      AND c.teacher_id = auth.uid()
  );
$$;

DROP POLICY IF EXISTS "teachers_read_rostered_student_activity"
  ON public.student_activity;
CREATE POLICY teachers_read_verified_rostered_student_activity
  ON public.student_activity FOR SELECT TO authenticated
  USING (public.is_teacher_rostered_student(student_id));

REVOKE ALL ON FUNCTION public.lookup_student_by_id(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_classroom_roster(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_rostered_student_progress(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_teacher_rostered_student(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.lookup_student_by_id(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_classroom_roster(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_rostered_student_progress(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_teacher_rostered_student(uuid) TO authenticated;

-- Private bucket. If an existing bucket has different settings, stop and review;
-- do not silently make it private or overwrite its limits.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'verification-documents',
  'verification-documents',
  false,
  15728640,
  ARRAY['application/pdf', 'image/jpeg', 'image/png']::text[]
)
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'verification-documents' AND public = false
  ) THEN
    RAISE EXCEPTION 'verification-documents bucket must exist and be private';
  END IF;
END;
$$;

-- Object names use: <owner UUID>/<document UUID>/<filename>.
-- Metadata must be inserted first. Applicants can access only their own objects.
CREATE POLICY verification_objects_insert_owner
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'verification-documents'
    AND split_part(name, '/', 1) = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.verification_documents d
      WHERE d.owner_user_id = auth.uid()
        AND d.storage_path = name
    )
  );

CREATE POLICY verification_objects_select_owner
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'verification-documents'
    AND split_part(name, '/', 1) = auth.uid()::text
    AND EXISTS (
      SELECT 1 FROM public.verification_documents d
      WHERE d.owner_user_id = auth.uid()
        AND d.storage_path = name
    )
  );

-- Restrictive guards ensure other permissive Storage policies cannot widen
-- access to this bucket. Review pre-existing policies before rollout.
CREATE POLICY verification_objects_select_guard
  ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
  USING (
    bucket_id <> 'verification-documents'
    OR (
      split_part(name, '/', 1) = auth.uid()::text
      AND EXISTS (
        SELECT 1 FROM public.verification_documents d
        WHERE d.owner_user_id = auth.uid() AND d.storage_path = name
      )
    )
  );

CREATE POLICY verification_objects_insert_guard
  ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id <> 'verification-documents'
    OR (
      split_part(name, '/', 1) = auth.uid()::text
      AND EXISTS (
        SELECT 1 FROM public.verification_documents d
        WHERE d.owner_user_id = auth.uid() AND d.storage_path = name
      )
    )
  );

-- Authenticated users get no direct invitation/grant write path. These
-- SECURITY DEFINER operations derive the actor from auth.uid().
CREATE OR REPLACE FUNCTION public.admin_decide_teacher_request(
  p_request_id uuid,
  p_decision text,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  r public.teacher_verification_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin()
     OR coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' THEN
    RAISE EXCEPTION 'platform admin MFA required' USING ERRCODE = '42501';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected')
     OR (p_decision = 'rejected' AND nullif(trim(p_reason), '') IS NULL) THEN
    RAISE EXCEPTION 'invalid decision or missing rejection reason';
  END IF;

  SELECT * INTO r
  FROM public.teacher_verification_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND OR r.status <> 'pending' THEN
    RAISE EXCEPTION 'pending request not found';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.teacher_profiles tp ON tp.id = p.id
    WHERE p.id = r.teacher_id AND p.role = 'teacher'
  ) THEN
    RAISE EXCEPTION 'request owner is not a teacher account';
  END IF;
  IF p_decision = 'approved' AND r.institution_id IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM public.institutions i
       WHERE i.id = r.institution_id AND i.status = 'verified'
     ) THEN
    RAISE EXCEPTION 'associated institution is not verified';
  END IF;

  UPDATE public.teacher_verification_requests
  SET status = p_decision,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      rejection_reason = CASE WHEN p_decision = 'rejected' THEN trim(p_reason) ELSE NULL END
  WHERE id = r.id;

  IF p_decision = 'approved' THEN
    INSERT INTO public.teacher_verifications (
      teacher_id, source_type, source_request_id, institution_id, status
    ) VALUES (
      r.teacher_id, 'admin_request', r.id, r.institution_id, 'active'
    )
    ON CONFLICT (teacher_id) DO UPDATE
      SET source_type = 'admin_request',
          source_request_id = EXCLUDED.source_request_id,
          source_invitation_id = NULL,
          institution_id = EXCLUDED.institution_id,
          status = 'active',
          approved_at = now(),
          revoked_at = NULL, revoked_by = NULL, revocation_reason = NULL,
          suspended_at = NULL, suspended_by = NULL, suspension_reason = NULL,
          updated_at = now()
      WHERE public.teacher_verifications.status <> 'active';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'teacher already has an active verification';
    END IF;
  END IF;

  INSERT INTO public.admin_audit_logs (
    actor_user_id, actor_kind, action, target_type, target_id, reason, details
  ) VALUES (
    auth.uid(), 'platform_admin', 'teacher_request_' || p_decision,
    'teacher_verification_request', r.id, p_reason,
    jsonb_build_object('teacher_id', r.teacher_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_institution_status(
  p_institution_id uuid,
  p_status text,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  old_status text;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin()
     OR coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' THEN
    RAISE EXCEPTION 'platform admin MFA required' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('verified', 'rejected', 'suspended')
     OR (p_status IN ('rejected', 'suspended') AND nullif(trim(p_reason), '') IS NULL) THEN
    RAISE EXCEPTION 'invalid institution decision or missing reason';
  END IF;

  SELECT status INTO old_status
  FROM public.institutions
  WHERE id = p_institution_id
  FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'institution not found'; END IF;
  IF (p_status = 'verified' AND old_status NOT IN ('pending', 'suspended'))
     OR (p_status = 'rejected' AND old_status <> 'pending')
     OR (p_status = 'suspended' AND old_status <> 'verified') THEN
    RAISE EXCEPTION 'invalid institution status transition';
  END IF;

  UPDATE public.institutions
  SET status = p_status,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      rejection_reason = CASE WHEN p_status = 'rejected' THEN trim(p_reason) ELSE NULL END,
      verified_at = CASE WHEN p_status = 'verified' THEN now() ELSE verified_at END,
      suspended_at = CASE WHEN p_status = 'suspended' THEN now() ELSE NULL END,
      suspended_by = CASE WHEN p_status = 'suspended' THEN auth.uid() ELSE NULL END,
      suspension_reason = CASE WHEN p_status = 'suspended' THEN trim(p_reason) ELSE NULL END
  WHERE id = p_institution_id;

  INSERT INTO public.admin_audit_logs (
    actor_user_id, actor_kind, action, target_type, target_id, reason
  ) VALUES (
    auth.uid(), 'platform_admin', 'institution_' || p_status,
    'institution', p_institution_id, p_reason
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_institution_admin(
  p_institution_id uuid,
  p_user_id uuid,
  p_active boolean,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin()
     OR coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' THEN
    RAISE EXCEPTION 'platform admin MFA required' USING ERRCODE = '42501';
  END IF;
  IF p_user_id = auth.uid() THEN
    RAISE EXCEPTION 'self-appointment is not permitted';
  END IF;
  IF p_active AND NOT EXISTS (
    SELECT 1 FROM public.institutions
    WHERE id = p_institution_id AND status = 'verified'
  ) THEN
    RAISE EXCEPTION 'institution must be verified before appointment';
  END IF;

  INSERT INTO public.institution_admins (
    institution_id, user_id, active, appointed_by, appointed_at
  ) VALUES (
    p_institution_id, p_user_id, p_active,
    CASE WHEN p_active THEN auth.uid() ELSE NULL END, now()
  )
  ON CONFLICT (institution_id, user_id) DO UPDATE
  SET active = EXCLUDED.active,
      appointed_by = CASE WHEN EXCLUDED.active THEN auth.uid()
                          ELSE public.institution_admins.appointed_by END,
      appointed_at = CASE WHEN EXCLUDED.active THEN now()
                          ELSE public.institution_admins.appointed_at END,
      revoked_by = CASE WHEN NOT EXCLUDED.active THEN auth.uid() ELSE NULL END,
      revoked_at = CASE WHEN NOT EXCLUDED.active THEN now() ELSE NULL END;

  INSERT INTO public.admin_audit_logs (
    actor_user_id, actor_kind, action, target_type, target_id, reason, details
  ) VALUES (
    auth.uid(), 'platform_admin',
    CASE WHEN p_active THEN 'institution_admin_appointed' ELSE 'institution_admin_revoked' END,
    'institution', p_institution_id, p_reason,
    jsonb_build_object('user_id', p_user_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_teacher_invitation(
  p_institution_id uuid,
  p_intended_email text,
  p_token_hash text,
  p_expires_at timestamptz
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  new_id uuid;
  expired_row record;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_institution_admin(p_institution_id)
     OR coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' THEN
    RAISE EXCEPTION 'verified institution-admin MFA required' USING ERRCODE = '42501';
  END IF;
  IF p_intended_email <> lower(trim(p_intended_email))
     OR p_intended_email !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$'
     OR p_token_hash !~ '^[0-9a-f]{64}$'
     OR p_expires_at <= now()
     OR p_expires_at > now() + interval '30 days' THEN
    RAISE EXCEPTION 'invalid invitation fields';
  END IF;

  -- Close expired invitations before creating a replacement for the same address.
  FOR expired_row IN
    UPDATE public.teacher_invitations
    SET revoked_at = now(), revoked_by = auth.uid()
    WHERE institution_id = p_institution_id
      AND intended_email = p_intended_email
      AND redeemed_at IS NULL AND revoked_at IS NULL AND expires_at <= now()
    RETURNING id
  LOOP
    INSERT INTO public.admin_audit_logs (
      actor_user_id, actor_kind, action, target_type, target_id, reason
    ) VALUES (
      auth.uid(), 'institution_admin', 'expired_invitation_closed',
      'teacher_invitation', expired_row.id, 'Expired before replacement'
    );
  END LOOP;

  INSERT INTO public.teacher_invitations (
    institution_id, intended_email, token_hash, created_by, expires_at
  ) VALUES (
    p_institution_id, p_intended_email, p_token_hash, auth.uid(), p_expires_at
  )
  RETURNING id INTO new_id;

  INSERT INTO public.admin_audit_logs (
    actor_user_id, actor_kind, action, target_type, target_id, details
  ) VALUES (
    auth.uid(), 'institution_admin', 'teacher_invitation_created',
    'teacher_invitation', new_id,
    jsonb_build_object('institution_id', p_institution_id, 'email', p_intended_email)
  );

  RETURN new_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.redeem_teacher_invitation(p_token_hash text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  current_email text;
  confirmation_time timestamptz;
  invite public.teacher_invitations%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL OR p_token_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'authenticated invitation redemption required' USING ERRCODE = '42501';
  END IF;

  SELECT lower(u.email), u.email_confirmed_at
  INTO current_email, confirmation_time
  FROM auth.users u
  WHERE u.id = auth.uid();

  IF current_email IS NULL OR confirmation_time IS NULL THEN
    RAISE EXCEPTION 'confirmed email required' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles p
    JOIN public.teacher_profiles tp ON tp.id = p.id
    WHERE p.id = auth.uid() AND p.role = 'teacher'
  ) THEN
    RAISE EXCEPTION 'invitation cannot convert a non-teacher account' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO invite
  FROM public.teacher_invitations
  WHERE token_hash = p_token_hash
    AND intended_email = current_email
    AND redeemed_at IS NULL AND revoked_at IS NULL
    AND expires_at > now()
  FOR UPDATE;

  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.institutions i
    WHERE i.id = invite.institution_id AND i.status = 'verified'
  ) THEN
    RAISE EXCEPTION 'invitation invalid, expired, used, or institution unavailable';
  END IF;

  UPDATE public.teacher_invitations
  SET redeemed_at = now(), redeemed_by = auth.uid()
  WHERE id = invite.id AND redeemed_at IS NULL AND revoked_at IS NULL;

  IF NOT FOUND THEN RAISE EXCEPTION 'invitation already consumed'; END IF;

  INSERT INTO public.teacher_verifications (
    teacher_id, source_type, source_invitation_id, institution_id, status
  ) VALUES (
    auth.uid(), 'institution_invitation', invite.id, invite.institution_id, 'active'
  )
  ON CONFLICT (teacher_id) DO UPDATE
    SET source_type = 'institution_invitation',
        source_request_id = NULL,
        source_invitation_id = EXCLUDED.source_invitation_id,
        institution_id = EXCLUDED.institution_id,
        status = 'active',
        approved_at = now(),
        revoked_at = NULL, revoked_by = NULL, revocation_reason = NULL,
        suspended_at = NULL, suspended_by = NULL, suspension_reason = NULL,
        updated_at = now()
    WHERE public.teacher_verifications.status <> 'active';

  IF NOT FOUND THEN RAISE EXCEPTION 'teacher already has an active verification'; END IF;

  INSERT INTO public.admin_audit_logs (
    actor_user_id, actor_kind, action, target_type, target_id, details
  ) VALUES (
    auth.uid(), 'system', 'teacher_invitation_redeemed',
    'teacher_invitation', invite.id,
    jsonb_build_object('teacher_id', auth.uid(), 'institution_id', invite.institution_id)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_teacher_verification_status(
  p_teacher_id uuid,
  p_status text,
  p_reason text
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_platform_admin()
     OR coalesce(auth.jwt() ->> 'aal', '') <> 'aal2' THEN
    RAISE EXCEPTION 'platform admin MFA required' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('revoked', 'suspended') OR nullif(trim(p_reason), '') IS NULL THEN
    RAISE EXCEPTION 'revocation or suspension reason required';
  END IF;

  UPDATE public.teacher_verifications
  SET status = p_status,
      revoked_at = CASE WHEN p_status = 'revoked' THEN now() ELSE NULL END,
      revoked_by = CASE WHEN p_status = 'revoked' THEN auth.uid() ELSE NULL END,
      revocation_reason = CASE WHEN p_status = 'revoked' THEN trim(p_reason) ELSE NULL END,
      suspended_at = CASE WHEN p_status = 'suspended' THEN now() ELSE NULL END,
      suspended_by = CASE WHEN p_status = 'suspended' THEN auth.uid() ELSE NULL END,
      suspension_reason = CASE WHEN p_status = 'suspended' THEN trim(p_reason) ELSE NULL END,
      updated_at = now()
  WHERE teacher_id = p_teacher_id AND status = 'active';

  IF NOT FOUND THEN RAISE EXCEPTION 'active teacher verification not found'; END IF;

  INSERT INTO public.admin_audit_logs (
    actor_user_id, actor_kind, action, target_type, target_id, reason
  ) VALUES (
    auth.uid(), 'platform_admin', 'teacher_verification_' || p_status,
    'teacher_verification', p_teacher_id, p_reason
  );
END;
$$;

-- Any loss of active teacher verification revokes old teacher-specific sharing.
CREATE OR REPLACE FUNCTION public.revoke_teacher_shares_on_verification_loss()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  teacher_email text;
  affected record;
BEGIN
  IF OLD.status = 'active' AND NEW.status IN ('revoked', 'suspended') THEN
    SELECT lower(email) INTO teacher_email
    FROM auth.users WHERE id = NEW.teacher_id;

    FOR affected IN
      UPDATE public.attention_shares
      SET revoked_at = now()
      WHERE recipient_user_id = NEW.teacher_id
        AND recipient_role = 'teacher' AND revoked_at IS NULL
      RETURNING id
    LOOP
      INSERT INTO public.admin_audit_logs (
        actor_user_id, actor_kind, action, target_type, target_id, details
      ) VALUES (
        coalesce(NEW.revoked_by, NEW.suspended_by), 'system',
        'teacher_share_revoked_with_verification',
        'attention_share', affected.id,
        jsonb_build_object('teacher_id', NEW.teacher_id)
      );
    END LOOP;

    FOR affected IN
      UPDATE public.attention_share_invites
      SET revoked_at = now()
      WHERE lower(recipient_email) = teacher_email
        AND redeemed_at IS NULL AND revoked_at IS NULL
      RETURNING id
    LOOP
      INSERT INTO public.admin_audit_logs (
        actor_user_id, actor_kind, action, target_type, target_id, details
      ) VALUES (
        coalesce(NEW.revoked_by, NEW.suspended_by), 'system',
        'teacher_share_invite_revoked_with_verification',
        'attention_share_invite', affected.id,
        jsonb_build_object('teacher_id', NEW.teacher_id)
      );
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER teacher_verification_revoke_shares
AFTER UPDATE OF status ON public.teacher_verifications
FOR EACH ROW EXECUTE FUNCTION public.revoke_teacher_shares_on_verification_loss();

-- Institution suspension suspends sourced grants and closes unused invitations.
CREATE OR REPLACE FUNCTION public.suspend_institution_teacher_access()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  affected record;
BEGIN
  IF OLD.status <> 'suspended' AND NEW.status = 'suspended' THEN
    UPDATE public.teacher_verifications
    SET status = 'suspended',
        suspended_at = now(),
        suspended_by = NEW.suspended_by,
        suspension_reason = NEW.suspension_reason,
        updated_at = now()
    WHERE institution_id = NEW.id AND status = 'active';

    FOR affected IN
      UPDATE public.teacher_invitations
      SET revoked_at = now(), revoked_by = NEW.suspended_by
      WHERE institution_id = NEW.id
        AND redeemed_at IS NULL AND revoked_at IS NULL
      RETURNING id
    LOOP
      INSERT INTO public.admin_audit_logs (
        actor_user_id, actor_kind, action, target_type, target_id, reason
      ) VALUES (
        NEW.suspended_by, 'system', 'invitation_revoked_institution_suspended',
        'teacher_invitation', affected.id, NEW.suspension_reason
      );
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER institution_suspend_teacher_access
AFTER UPDATE OF status ON public.institutions
FOR EACH ROW EXECUTE FUNCTION public.suspend_institution_teacher_access();

-- Audit rows are append-only for application roles.
CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $$
BEGIN
  RAISE EXCEPTION 'admin audit logs are append-only';
END;
$$;

CREATE TRIGGER admin_audit_logs_no_update_delete
BEFORE UPDATE OR DELETE ON public.admin_audit_logs
FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

REVOKE ALL ON FUNCTION public.admin_decide_teacher_request(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_institution_status(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_institution_admin(uuid, uuid, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_teacher_invitation(uuid, text, text, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.redeem_teacher_invitation(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_set_teacher_verification_status(uuid, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_decide_teacher_request(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_institution_status(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_institution_admin(uuid, uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_teacher_invitation(uuid, text, text, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.redeem_teacher_invitation(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_set_teacher_verification_status(uuid, text, text) TO authenticated;

-- Replace the service-role-only attention RPC with an auth.uid()-bound overload.
-- The old signature is made unavailable; backend rollout must be coordinated.
REVOKE ALL ON FUNCTION public.redeem_attention_share_invite(text, uuid, text, text)
  FROM PUBLIC, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.redeem_attention_share_invite(p_token_hash text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $$
DECLARE
  current_email text;
  current_role text;
  email_confirmed timestamptz;
  invite public.attention_share_invites%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RETURN false; END IF;

  SELECT lower(u.email), u.email_confirmed_at, p.role::text
  INTO current_email, email_confirmed, current_role
  FROM auth.users u
  JOIN public.profiles p ON p.id = u.id
  WHERE u.id = auth.uid();

  IF current_email IS NULL OR current_role NOT IN ('parent', 'teacher') THEN
    RETURN false;
  END IF;
  IF current_role = 'teacher'
     AND (email_confirmed IS NULL OR NOT public.is_approved_teacher()) THEN
    RETURN false;
  END IF;

  SELECT * INTO invite
  FROM public.attention_share_invites
  WHERE token_hash = p_token_hash
    AND lower(recipient_email) = current_email
    AND redeemed_at IS NULL AND revoked_at IS NULL
    AND expires_at > now()
  FOR UPDATE;

  IF NOT FOUND THEN RETURN false; END IF;

  IF current_role = 'teacher' AND NOT EXISTS (
    SELECT 1
    FROM public.profiles student_profile
    JOIN public.classroom_students membership
      ON membership.student_id = student_profile.student_id
    JOIN public.classrooms classroom
      ON classroom.id = membership.classroom_id
    WHERE student_profile.id = invite.student_id
      AND classroom.teacher_id = auth.uid()
  ) THEN
    RETURN false;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attention_shares
    WHERE student_id = invite.student_id
      AND recipient_user_id = auth.uid()
      AND revoked_at IS NULL
  ) THEN
    RETURN false;
  END IF;

  UPDATE public.attention_share_invites
  SET redeemed_by = auth.uid(), redeemed_at = now()
  WHERE id = invite.id AND redeemed_at IS NULL AND revoked_at IS NULL;

  IF NOT FOUND THEN RETURN false; END IF;

  INSERT INTO public.attention_shares (
    student_id, recipient_user_id, recipient_role,
    share_focus_summary, share_task_progress, share_accommodations
  ) VALUES (
    invite.student_id, auth.uid(), current_role,
    invite.share_focus_summary, invite.share_task_progress,
    invite.share_accommodations
  )
  ON CONFLICT (student_id, recipient_user_id) DO UPDATE
    SET recipient_role = EXCLUDED.recipient_role,
        share_focus_summary = EXCLUDED.share_focus_summary,
        share_task_progress = EXCLUDED.share_task_progress,
        share_accommodations = EXCLUDED.share_accommodations,
        created_at = now(),
        revoked_at = NULL;

  INSERT INTO public.admin_audit_logs (
    actor_user_id, actor_kind, action, target_type, target_id
  ) VALUES (
    auth.uid(), 'system', 'attention_share_invite_redeemed',
    'attention_share_invite', invite.id
  );

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.redeem_attention_share_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_attention_share_invite(text) TO authenticated;

DROP POLICY IF EXISTS attention_shares_recipient_select ON public.attention_shares;
CREATE POLICY attention_shares_verified_recipient_select
  ON public.attention_shares FOR SELECT TO authenticated
  USING (
    auth.uid() = recipient_user_id
    AND (
      recipient_role = 'parent'
      OR (recipient_role = 'teacher' AND public.is_approved_teacher())
    )
  );

-- Parent sharing remains available; revoked teacher shares are additionally
-- marked revoked by the trigger above. Existing student-owner SELECT policy stays.

COMMIT;
```

### Important SQL review caveats

- The migration must use a trusted owner and set the owner of all `SECURITY DEFINER` functions to a trusted database owner such as `postgres`. The existing function owners cannot be derived from migration source alone.
- The `admin_audit_logs` table intentionally has no client grants. The service role can read it only through backend routes that first verify current admin membership. Mutating functions insert audit records internally.
- New admin and invitation mutation functions are callable with the user’s JWT, not the service-role JWT. They derive the actor from `auth.uid()` and require MFA assurance (`aal2`). FastAPI must forward the validated user bearer token for those RPC calls.
- The existing attention-redemption backend call uses the old four-argument RPC. This migration revokes that RPC, so the backend change must be coordinated with migration deployment. Do not deploy the migration alone while the old endpoint remains active.
- The private Storage bucket policy needs review against any dashboard-created `storage.objects` policies. The restrictive policies are intended to prevent broader permissive policies from widening access, but actual existing policies were not inspected.
- Invitation hashes are assumed to be SHA-256 hex digests of high-entropy tokens generated by the trusted backend. The token must never be logged or returned after creation, except once to the email-delivery flow.

## D. RLS policy changes

| Operation | Existing behavior | Proposed behavior |
|---|---|---|
| Classroom management | Teacher role plus classroom ownership. | Active verification plus teacher role and ownership. |
| Roster read/add/remove | Classroom ownership; role is not consistently checked by each path. | Active verification plus ownership. Student read-own-membership policy remains unchanged. |
| Assignment management | Teacher owns assignment and classroom. | Add active verification; retain classroom ownership. |
| Student assignment reads | Students in the classroom can read assignments. | **Unchanged**, including for historical assignments whose teacher is pending. |
| Student activity/progress | Teacher roster check; no verification check. | `is_teacher_rostered_student()` also requires active verification. |
| Attention-share recipient read | Recipient can read their share. | Parent behavior remains; teacher recipient reads require active verification. Revocation also marks old teacher shares revoked. |
| Application documents | No verification-document storage policies found in migrations. | Private bucket; applicant may access only their own uploaded object. Admin inspection is through an authorized backend-issued short-lived URL. |

RLS changes do not cover service-role requests. All backend paths that use service-role credentials need explicit checks.

## E. RPC/function changes

The proposal replaces the authorization conditions in:

- `lookup_student_by_id(text)`
- `get_classroom_roster(uuid)`
- `get_rostered_student_progress(text)`
- `is_teacher_rostered_student(uuid)`

All require the current user to be an active verified teacher as well as meeting the existing ownership/roster condition. Authenticated users retain execution rights; `PUBLIC` and `anon` do not.

The proposal adds user-identity-bound authorization and mutation functions for admin review, institution decisions, institution-admin appointments, invitations, and teacher grant revocation. These derive actor identity from `auth.uid()` rather than a caller-supplied actor ID.

### Function execution context

- **Authenticated user:** `auth.uid()` identifies the caller. Helpers return false for non-members/non-verified teachers. Mutating functions apply their role, status, ownership, and MFA checks.
- **Anonymous caller:** execution is revoked; the caller receives a permission error rather than an authorization result.
- **Service-role caller:** service-role calls generally have no end-user `auth.uid()` and bypass RLS. The user-bound RPCs should not be called with the service-role JWT. Backend reads made with service role must independently validate the authenticated user and current verification/ownership/consent before returning data.

Existing migration grants show the four classroom RPCs granted to `authenticated` and revoked from `public`/`anon`. The attention redemption function is granted only to `service_role`. Migration source does **not** show exact function owners; those require catalog inspection, which was not performed.

## F. Storage security design

- Bucket: `verification-documents`, private, 15 MiB maximum, PDF/JPEG/PNG allow-list.
- Object naming: `<owner UUID>/<document UUID>/<filename>`.
- Metadata rows are created before upload, enabling Storage policies to verify the associated request/institution and owner.
- Applicants can read their own document metadata and objects only. No public object URLs, broad admin client policy, or public bucket access.
- Admin review uses a backend route that checks platform-admin membership and MFA, records document access in the audit log, and issues a short-lived signed URL through the service role.
- Backend upload processing must inspect actual content, enforce limits, and consider malware scanning. MIME metadata alone is not trustworthy.
- Storage policies and bucket configuration must be checked against the live project before implementation; this proposal is based on repository source only.

## G. Invitation redemption security

The proposed `redeem_teacher_invitation(text)`:

1. Requires an authenticated JWT and derives the user from `auth.uid()`.
2. Reads the email and `email_confirmed_at` directly from `auth.users`; it does not trust a submitted email address.
3. Requires an existing teacher-role profile and teacher profile. It does not convert a student or parent account.
4. Locks the matching invitation row with `FOR UPDATE`, matches the normalized confirmed email, and checks expiry, prior redemption, revocation, and verified institution status.
5. Marks the invitation redeemed and creates/updates the one current verification grant in the same transaction.
6. Rejects an already-active grant rather than creating duplicate active verification.
7. Records the redemption in the audit log.

The current FastAPI implementation calls `/auth/v1/user` and extracts `id` and `email`; it does **not** currently inspect email confirmation. The new SQL function checks `auth.users.email_confirmed_at` directly. The backend must still validate the user bearer token and call the RPC with that user’s JWT, never the service-role JWT.

## H. Existing teacher migration plan

No backfill creates verification grants. Therefore all existing teachers without separately approved evidence remain unverified, regardless of `profiles.role`, `teacher_profiles` content, institution name, classroom ownership, roster, or assignments.

This preserves existing profile and classroom-related records. The new policies deny pending teachers protected teacher operations. The existing student assignment-read policy is intentionally retained, so students continue to read assignments they are authorized to access.

Existing teachers can submit a new `teacher_verification_requests` row if they have a teacher profile. Their existing teacher profile remains intact.

## I. FastAPI changes required later

`rest_request()` uses service-role credentials, so RLS is bypassed. The following code paths need review/change before rollout:

- `authenticated_user()` in [main.py](helen-ai/backend/main.py): continue validating bearer tokens; preserve the access token for user-JWT RPC calls, and expose confirmed-email status if needed. It currently uses Auth `id` and `email` but does not check confirmation.
- `teacher_has_student_on_roster()`: remains a membership helper, not an authorization decision. Callers must also require active verification.
- `POST /attention/shares/redeem`: for teacher recipients, require active verification and preserve roster and email checks; call the new auth-bound RPC. Parent redemption must remain available.
- `GET /attention/shares/teacher/{student_code}`: require active verification, roster membership, and an unrevoked explicit sharing grant before fetching student summaries.
- `POST /attention/shares/invites`: remains student-only; avoid treating invitation creation as teacher verification. It may reject unverified teacher recipients for clearer UX.
- `GET /attention/admin/metrics`: currently checks `profiles.role == admin`; replace that with current platform-admin membership and MFA authorization.
- New admin/institution endpoints for application review, institution decisions, administrator appointments, invitations, revocation, and signed document access must perform identity/role/MFA checks. High-impact mutations should call the user-JWT-bound RPCs.
- Any route that reads student names, progress, accessibility information, or teacher sharing data with a service-role request must check current verification, classroom ownership/roster, and sharing consent itself.

No classroom-management FastAPI endpoints were identified in the inspected backend; the frontend accesses Supabase directly, so the database policies/RPCs are essential.

## J. Pre- and post-migration validation queries

These are **proposed queries only; not executed**.

**Before migration:** confirm migration numbering and relevant tables.

```sql
SELECT version
FROM supabase_migrations.schema_migrations
ORDER BY version;

SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN (
    'profiles', 'teacher_profiles', 'classrooms', 'classroom_students',
    'classroom_assignments', 'attention_shares', 'attention_share_invites'
  )
ORDER BY table_name;
```

**Before migration:** record counts to compare, without exposing personal data.

```sql
SELECT
  (SELECT count(*) FROM public.profiles WHERE role = 'teacher') AS teachers,
  (SELECT count(*) FROM public.teacher_profiles) AS teacher_profiles,
  (SELECT count(*) FROM public.classrooms) AS classrooms,
  (SELECT count(*) FROM public.classroom_students) AS memberships,
  (SELECT count(*) FROM public.classroom_assignments) AS assignments;
```

**Before migration:** inspect policy and function grants/owners in the target database. The owner query is necessary because migration files do not establish the deployed owner.

```sql
SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
  AND tablename IN (
    'classrooms', 'classroom_students', 'classroom_assignments',
    'student_activity', 'attention_shares', 'attention_share_invites', 'objects'
  )
ORDER BY schemaname, tablename, policyname;

SELECT
  n.nspname AS schema_name,
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS arguments,
  pg_get_userbyid(p.proowner) AS owner,
  p.prosecdef AS security_definer,
  p.proconfig AS function_settings
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'lookup_student_by_id', 'get_classroom_roster',
    'get_rostered_student_progress', 'is_teacher_rostered_student',
    'redeem_attention_share_invite'
  )
ORDER BY p.proname;

SELECT routine_name, specific_name, grantee, privilege_type
FROM information_schema.routine_privileges
WHERE specific_schema = 'public'
  AND routine_name IN (
    'lookup_student_by_id', 'get_classroom_roster',
    'get_rostered_student_progress', 'is_teacher_rostered_student',
    'redeem_attention_share_invite'
  )
ORDER BY routine_name, grantee;
```

**After migration:** every teacher without a current active grant should be unverified; this is expected for existing teachers until reviewed.

```sql
SELECT count(*) AS existing_teachers_without_active_grant
FROM public.profiles p
LEFT JOIN public.teacher_verifications v ON v.teacher_id = p.id
WHERE p.role = 'teacher'
  AND (v.teacher_id IS NULL OR v.status <> 'active');
```

**After migration:** check for invalid source references and duplicate/missing status conditions.

```sql
SELECT v.teacher_id
FROM public.teacher_verifications v
LEFT JOIN public.teacher_verification_requests r ON r.id = v.source_request_id
LEFT JOIN public.teacher_invitations i ON i.id = v.source_invitation_id
WHERE (v.source_type = 'admin_request' AND r.id IS NULL)
   OR (v.source_type = 'institution_invitation' AND i.id IS NULL);

SELECT count(*) AS active_grants_for_suspended_institutions
FROM public.teacher_verifications v
JOIN public.institutions i ON i.id = v.institution_id
WHERE v.status = 'active' AND i.status <> 'verified';

SELECT id, name, public, file_size_limit
FROM storage.buckets
WHERE id = 'verification-documents';

SELECT schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies
WHERE (schemaname = 'public' AND tablename IN (
    'classrooms', 'classroom_students', 'classroom_assignments',
    'student_activity', 'attention_shares'
  ))
   OR (schemaname = 'storage' AND tablename = 'objects')
ORDER BY schemaname, tablename, policyname;
```

Also compare pre/post counts for classrooms, memberships, and assignments. All should remain unchanged. Validate with test accounts that pending/revoked teachers fail protected RPCs while enrolled students still read authorized assignments.

## K. Rollback and migration safety

- The proposal does not drop existing tables or delete existing classroom, roster, or assignment data.
- No existing teacher is promoted by backfill. This makes the initial authorization change deny-by-default.
- Function and policy replacement should be deployed in a coordinated release with the updated backend. In particular, the current attention redemption endpoint uses the old four-argument RPC; the proposed migration revokes it.
- A rollback must **not** restore the old permissive teacher policies. Doing so would let unverified teachers regain access. Prefer forward fixes or a temporary deny-access policy while resolving issues.
- Revoked sharing rows are intentionally not restored on re-verification. Reinstatement must require new student/guardian consent, per the approved decision.
- Institution suspension leaves sourced teacher grants suspended; verifying the institution again does not automatically reactivate grants. Reinstatement should be a separate audited platform-admin decision.
- Some operations cannot be safely reversed: invitation redemption is one-time, audit history is append-only, and revoked consent must not be silently restored. Corrective actions should use new invitations, decisions, or consent records.

## L. Security risks and unresolved questions

1. **Service-role boundary:** service-role endpoints remain capable of bypassing RLS. The backend changes listed above are mandatory, not optional.
2. **Existing out-of-band configuration:** Storage policies, function ownership, grants, and dashboard-created policies were not accessible from repository source.
3. **Email confirmation:** the Auth endpoint response is not currently checked for confirmation by the backend. The proposed teacher-invitation redemption checks `auth.users.email_confirmed_at`; the institution/admin registration UX must also define whether confirmed email is mandatory.
4. **Function-owner precondition:** the SQL uses `SECURITY DEFINER`; implementation must explicitly verify/set a trusted owner and review all function search paths and grants.
5. **MFA availability:** the proposal requires `aal2` for platform-admin and institution-admin mutation operations. Confirm that MFA is enabled and required for those accounts in the deployed Supabase Auth configuration.
6. **Storage policies:** restrictive policies need to be tested against the project’s actual Storage policies and Supabase Storage version before production use.
7. **Invitation delivery:** secure token creation and email delivery are backend responsibilities. Tokens must not appear in logs, analytics, or ordinary invitation-list responses.

## M. Assumptions requiring approval

The Phase 3 brief establishes the major architecture decisions. Please also approve or revise these implementation-level assumptions:

- Admin and institution-admin mutations require Supabase MFA assurance `aal2`.
- Teacher invitation expiry is capped at 30 days.
- Verification documents are limited to PDF/JPEG/PNG and 15 MiB pending legal/compliance review.
- Platform-approved teacher grants may be institution-independent; any grant tied to an institution is suspended if that institution is suspended.
- Institution restoration does not automatically restore suspended teacher grants.
- Existing student assignment reads remain unchanged, while unverified teachers lose protected teacher operations.
- The migration is deployed only with a coordinated backend release that switches attention-share redemption to the new authenticated-user RPC.

**Audit boundary:** This file contains design text and proposed SQL only. No SQL was executed, no database was accessed, and no deployment configuration was changed.
