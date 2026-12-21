import { attentionRequest } from '@/services/attentionApi'

export interface AdminDashboardMetrics {
  total_users: number
  students: number
  teachers: number
  parents: number
  verified_teachers: number | null
  pending_teachers: number | null
  teacher_verification_supported: boolean
  institutions_represented: number
}

export interface AdminActivityItem {
  action: string
  permission: string | null
  created_at: string
}

export function getAdminDashboardMetrics(
  token: string,
  signal?: AbortSignal,
): Promise<AdminDashboardMetrics> {
  return attentionRequest<AdminDashboardMetrics>(
    '/admin/dashboard',
    token,
    { signal },
  )
}

export function getAdminDashboardActivity(
  token: string,
  signal?: AbortSignal,
): Promise<AdminActivityItem[]> {
  return attentionRequest<AdminActivityItem[]>(
    '/admin/dashboard/activity',
    token,
    { signal },
  )
}
