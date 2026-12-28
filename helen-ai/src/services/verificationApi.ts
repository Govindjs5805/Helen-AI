import { attentionRequest } from '@/services/attentionApi'
import { apiBaseUrl } from '@/services/api'

export type VerificationStatus = 'draft' | 'pending' | 'approved' | 'rejected' | 'suspended'
export type InstitutionReviewStatus = Exclude<VerificationStatus, 'draft'>

export interface TeacherApplication {
  id: string
  institution_id: string | null
  details: Record<string, unknown>
  status: VerificationStatus
  submitted_at: string | null
  reviewed_at: string | null
  decision_reason: string | null
}

export interface TeacherApplicationReview extends TeacherApplication {
  teacher_id: string
  teacher: { id?: string; full_name?: string; email?: string }
}

export interface Institution {
  id: string
  name: string
  institution_type: string
  location: string
  contact_name: string
  contact_email: string
  contact_phone: string
  status: VerificationStatus
  submitted_by?: string
  submitted_at?: string
  decided_at?: string | null
  decision_reason?: string | null
}

export interface VerificationDocument {
  id: string
  original_filename: string
  content_type: string
  byte_size: number
  created_at: string
}

export interface VerifiedTeacher {
  id: string
  institute_name: string
  place: string
  designation: string | null
  institution_id: string | null
  verification_status: string
  teacher: { full_name?: string; email?: string }
}

export interface InstitutionAdminAssignment {
  id: string
  user_id: string
  assigned_by: string
  assigned_at: string
}

export interface InstitutionAdminChangeRequest {
  request_id: string
  institution_id: string
  action: 'assign' | 'revoke'
  target_user_id: string
  requester_user_id: string
  request_reason: string
  approval_count: number
  created_at: string
}

export interface VerificationAuditEntry {
  actor_user_id: string | null
  target_type: string
  target_id: string | null
  action: string
  previous_status: string | null
  new_status: string | null
  reason: string
  correlation_id: string
  created_at: string
}

function jsonBody(value: unknown): RequestInit {
  return { method: 'POST', body: JSON.stringify(value) }
}

export const getTeacherApplication = (token: string, signal?: AbortSignal) =>
  attentionRequest<{ application: TeacherApplication | null }>(
    '/verification/teacher-application',
    token,
    { signal },
  )

export const submitTeacherApplication = (token: string, statement: string) =>
  attentionRequest<{ application_id: string }>(
    '/verification/teacher-application',
    token,
    jsonBody({ statement }),
  )

export const submitInstitution = (token: string, institution: Omit<Institution, 'id' | 'status'>) =>
  attentionRequest<{ institution_id: string }>(
    '/verification/institutions',
    token,
    jsonBody(institution),
  )

export const getInstitutions = (token: string, signal?: AbortSignal) =>
  attentionRequest<Institution[]>('/verification/institutions', token, { signal })

export const updateInstitution = (
  token: string,
  institutionId: string,
  institution: Omit<Institution, 'id' | 'status'>,
) =>
  attentionRequest<{ institution_id: string }>(
    `/verification/institutions/${institutionId}`,
    token,
    { method: 'PATCH', body: JSON.stringify(institution) },
  )

export const createTeacherInvitation = (token: string, institutionId: string, email: string) =>
  attentionRequest<{ token: string; expires_in_days: string }>(
    `/verification/institutions/${institutionId}/invitations`,
    token,
    jsonBody({ recipient_email: email }),
  )

export const redeemTeacherInvitation = (token: string, invitation: string) =>
  attentionRequest<{ application_id: string }>(
    '/verification/invitations/redeem',
    token,
    jsonBody({ token: invitation }),
  )

export async function uploadVerificationDocument(
  token: string,
  ownerType: 'teacher_application' | 'institution',
  ownerId: string,
  file: File,
): Promise<{ document_id: string; filename: string }> {
  const form = new FormData()
  form.append('owner_type', ownerType)
  form.append('owner_id', ownerId)
  form.append('file', file)
  const response = await fetch(`${apiBaseUrl}/verification/documents`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  })
  const payload = await response.json().catch(() => ({})) as { detail?: string; document_id?: string; filename?: string }
  if (!response.ok || !payload.document_id || !payload.filename) {
    throw new Error(payload.detail || 'The verification document could not be uploaded.')
  }
  return { document_id: payload.document_id, filename: payload.filename }
}

export const getTeacherApplicationsForReview = (
  token: string,
  signal?: AbortSignal,
  status: 'pending' | 'approved' | 'rejected' = 'pending',
) =>
  attentionRequest<TeacherApplicationReview[]>(
    `/admin/verification/teacher-applications?status=${status}`,
    token,
    { signal },
  )

export const getInstitutionApplicationsForReview = (
  token: string,
  signal?: AbortSignal,
  status: InstitutionReviewStatus = 'pending',
) =>
  attentionRequest<Institution[]>(
    `/admin/verification/institutions?status=${status}`,
    token,
    { signal },
  )

export const getVerifiedTeachers = (token: string, signal?: AbortSignal) =>
  attentionRequest<VerifiedTeacher[]>('/admin/verification/teachers', token, { signal })

export const getSuspendedTeachers = (token: string, signal?: AbortSignal) =>
  attentionRequest<VerifiedTeacher[]>('/admin/verification/teachers/suspended', token, { signal })

export const getManagedInstitutionsForReview = (token: string, signal?: AbortSignal) =>
  attentionRequest<Institution[]>('/admin/verification/institutions/managed', token, { signal })

export const getVerificationAudit = (token: string, signal?: AbortSignal) =>
  attentionRequest<VerificationAuditEntry[]>('/admin/verification/audit', token, { signal })

export const getAssignableInstitutions = (token: string, signal?: AbortSignal) =>
  attentionRequest<Institution[]>('/admin/verification/institutions/assignable', token, { signal })

export const getInstitutionAdmins = (token: string, institutionId: string) =>
  attentionRequest<InstitutionAdminAssignment[]>(
    `/admin/verification/institutions/${institutionId}/admins`,
    token,
  )

export const getInstitutionAdminChangeRequests = (token: string, signal?: AbortSignal) =>
  attentionRequest<InstitutionAdminChangeRequest[]>(
    '/admin/verification/institution-admin-requests',
    token,
    { signal },
  )

export const decideInstitutionAdminChangeRequest = (
  token: string,
  requestId: string,
  decision: 'approved' | 'rejected',
  reason: string,
) =>
  attentionRequest<{ request_id: string; decision: string }>(
    `/admin/verification/institution-admin-requests/${requestId}/decision`,
    token,
    jsonBody({ decision, reason }),
  )

export const getReviewDocuments = (
  token: string,
  ownerType: 'teacher_application' | 'institution',
  ownerId: string,
) =>
  attentionRequest<VerificationDocument[]>(
    `/admin/verification/documents?owner_type=${ownerType}&owner_id=${encodeURIComponent(ownerId)}`,
    token,
  )

export const getVerificationDocumentUrl = (token: string, documentId: string) =>
  attentionRequest<{ url: string }>(
    `/verification/documents/${documentId}/signed-url`,
    token,
  )

export const decideTeacherApplication = (
  token: string,
  applicationId: string,
  decision: 'approved' | 'rejected',
  reason: string,
) =>
  attentionRequest<{ application_id: string; status: string }>(
    `/admin/verification/teacher-applications/${applicationId}/decision`,
    token,
    jsonBody({ decision, reason }),
  )

export const suspendTeacher = (token: string, teacherId: string, reason: string) =>
  attentionRequest<{ teacher_id: string; status: string }>(
    `/admin/verification/teachers/${teacherId}/suspend`,
    token,
    jsonBody({ reason }),
  )

export const reactivateTeacher = (token: string, teacherId: string, reason: string) =>
  attentionRequest<{ teacher_id: string; status: string }>(
    `/admin/verification/teachers/${teacherId}/reactivate`,
    token,
    jsonBody({ reason }),
  )

export const decideInstitution = (
  token: string,
  institutionId: string,
  decision: 'approved' | 'rejected',
  reason: string,
) =>
  attentionRequest<{ institution_id: string; status: string }>(
    `/admin/verification/institutions/${institutionId}/decision`,
    token,
    jsonBody({ decision, reason }),
  )

export const changeInstitutionStatus = (
  token: string,
  institutionId: string,
  suspended: boolean,
  reason: string,
) =>
  attentionRequest<{ institution_id: string; status: string }>(
    `/admin/verification/institutions/${institutionId}/status`,
    token,
    jsonBody({ suspended, reason }),
  )

export const assignInstitutionAdmin = (
  token: string,
  institutionId: string,
  userId: string,
  reason: string,
) =>
  attentionRequest<{ request_id: string; status: string }>(
    `/admin/verification/institutions/${institutionId}/admins`,
    token,
    jsonBody({ user_id: userId, reason }),
  )

export const revokeInstitutionAdmin = (
  token: string,
  institutionId: string,
  userId: string,
  reason: string,
) =>
  attentionRequest<{ request_id: string; status: string }>(
    `/admin/verification/institutions/${institutionId}/admins/${userId}/revoke`,
    token,
    jsonBody({ reason }),
  )
