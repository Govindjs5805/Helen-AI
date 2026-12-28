import { attentionRequest } from '@/services/attentionApi'

export interface AdminDashboardMetrics {
  total_users: number
  students: number
  teachers: number
  parents: number
  institution_admins: number
  active_accounts: number
  suspended_accounts: number
  total_institutions: number
  institutions_pending: number
  institutions_approved: number
  institutions_rejected: number
  institutions_suspended: number
  teacher_applications_pending: number
  teacher_applications_approved: number
  teacher_applications_rejected: number
  teachers_suspended: number
  pending_admin_actions: number
  active_students_7d: number
  active_students_30d: number
  focus_sessions_30d: number
  registration_growth: { month: string; registrations: number }[]
  focus_usage: { week: string; sessions: number }[]
  recent_registrations: {
    id: string
    full_name: string | null
    email: string
    role: string
    created_at: string
  }[]
}

export interface AdminActivityItem {
  actor_user_id: string | null
  action: string
  target_user_id: string | null
  permission: string | null
  reason: string | null
  created_at: string
}

export interface AdminUser {
  id: string
  full_name: string | null
  email: string
  role: 'student' | 'parent' | 'teacher' | 'admin'
  created_at: string
  status: 'active' | 'suspended'
  verification_status: string
  institution_admin: boolean
}

export interface AdminUsersPage {
  total: number
  items: AdminUser[]
}

export interface AdminUserRelationship {
  relationship_type: 'parent' | 'student' | 'teacher' | 'institution_admin'
  related_user_id: string | null
  full_name: string | null
  email: string | null
  institution_id: string | null
  institution_name: string | null
}

export interface AdminUserHistoryEntry {
  actor_user_id: string | null
  action: string
  reason: string | null
  created_at: string
  target_id: string | null
}

export interface AdminPlatformGrant {
  grant_id: string
  user_id: string
  full_name: string | null
  email: string | null
  permission: string
  status: string
  granted_at: string
  grant_reason: string
}

export interface AdminPermissionRequest {
  request_id: string
  requester_user_id: string
  target_user_id: string
  target_name: string | null
  target_email: string | null
  change_type: 'grant_permission' | 'revoke_permission' | 'appointment' | 'sensitive_permission_change'
  permission: string
  request_reason: string
  created_at: string
  approval_count: number
}

export interface AdminPlatformControlSnapshot {
  grants: AdminPlatformGrant[]
  requests: AdminPermissionRequest[]
}

export function getAdminDashboardMetrics(
  token: string,
  signal?: AbortSignal,
): Promise<AdminDashboardMetrics> {
  return attentionRequest<AdminDashboardMetrics>(
    '/admin/dashboard/summary',
    token,
    { signal },
  )
}

export function getAdminDashboardActivity(
  token: string,
  signal?: AbortSignal,
): Promise<AdminActivityItem[]> {
  return attentionRequest<{ activities: AdminActivityItem[] }>(
    '/admin/activity?limit=8',
    token,
    { signal },
  ).then(result => result.activities)
}

export function getAdminActivity(
  token: string,
  limit = 100,
  signal?: AbortSignal,
): Promise<{ activities: AdminActivityItem[] }> {
  return attentionRequest<{ activities: AdminActivityItem[] }>(
    `/admin/activity?limit=${limit}`,
    token,
    { signal },
  )
}

export function getAdminUsers(
  token: string,
  options: {
    search?: string
    role?: string
    status?: string
    sort?: 'newest' | 'oldest'
    limit?: number
    offset?: number
  },
  signal?: AbortSignal,
): Promise<AdminUsersPage> {
  const params = new URLSearchParams()
  if (options.search?.trim()) params.set('search', options.search.trim())
  if (options.role) params.set('role', options.role)
  if (options.status) params.set('status', options.status)
  if (options.sort) params.set('sort', options.sort)
  params.set('limit', String(options.limit ?? 25))
  params.set('offset', String(options.offset ?? 0))
  return attentionRequest<AdminUsersPage>(
    `/admin/users?${params.toString()}`,
    token,
    { signal },
  )
}

export function getAdminUserRelationships(token: string, userId: string, signal?: AbortSignal): Promise<{
  relationships: AdminUserRelationship[]
}> {
  return attentionRequest<{ relationships: AdminUserRelationship[] }>(
    `/admin/users/${encodeURIComponent(userId)}/relationships`,
    token,
    { signal },
  )
}

export function getAdminUserHistory(token: string, userId: string, signal?: AbortSignal): Promise<{
  history: AdminUserHistoryEntry[]
}> {
  return attentionRequest<{ history: AdminUserHistoryEntry[] }>(
    `/admin/users/${encodeURIComponent(userId)}/activity`,
    token,
    { signal },
  )
}

export function setAdminUserStatus(
  token: string,
  userId: string,
  suspended: boolean,
  reason: string,
): Promise<{ user_id: string; status: string }> {
  return attentionRequest<{ user_id: string; status: string }>(
    `/admin/users/${encodeURIComponent(userId)}/status`,
    token,
    { method: 'POST', body: JSON.stringify({ suspended, reason }) },
  )
}

export function getAdminPlatformControlSnapshot(
  token: string,
  signal?: AbortSignal,
): Promise<AdminPlatformControlSnapshot> {
  return attentionRequest<AdminPlatformControlSnapshot>(
    '/admin/permissions',
    token,
    { signal },
  )
}

export function requestAdminPlatformPermission(
  token: string,
  targetUserId: string,
  permission: string,
  changeType: 'grant_permission' | 'revoke_permission',
  reason: string,
): Promise<{ request_id: string; status: string }> {
  return attentionRequest<{ request_id: string; status: string }>(
    '/admin/permissions/requests',
    token,
    {
      method: 'POST',
      body: JSON.stringify({
        target_user_id: targetUserId,
        permission,
        change_type: changeType,
        reason,
      }),
    },
  )
}

export function decideAdminPlatformPermissionRequest(
  token: string,
  requestId: string,
  decision: 'approved' | 'rejected',
  reason: string,
): Promise<{ request_id: string; decision: string }> {
  return attentionRequest<{ request_id: string; decision: string }>(
    `/admin/permissions/requests/${encodeURIComponent(requestId)}/decision`,
    token,
    {
      method: 'POST',
      body: JSON.stringify({ decision, reason }),
    },
  )
}
