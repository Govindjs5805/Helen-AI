import type { ReactNode } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { useAccessibilityProfile } from '@/hooks/useAccessibilityProfile'
import type { AccessibilityNeedType } from '@/types'

interface RequireNeedProps {
  need: AccessibilityNeedType | readonly AccessibilityNeedType[]
  children: ReactNode
}

/**
 * Route guard for need-gated student tools.
 *
 * The page is never rendered for a student who does not have the matching
 * need, or for a teacher, parent, or admin. A student with the required need
 * plus other needs still gets through.
 */
export function RequireNeed({ need, children }: RequireNeedProps) {
  const { profile, loading: authLoading } = useAuth()
  const studentId = profile?.role === 'student' ? profile.id : undefined
  const { needs, loading: needLoading } = useAccessibilityProfile(studentId)
  const required = Array.isArray(need) ? need : [need]

  if (authLoading || needLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background px-6 py-12 text-center">
        <p role="status" aria-live="polite" className="max-w-md text-base font-medium text-text">
          Checking your access…
        </p>
      </div>
    )
  }

  if (profile?.role !== 'student') return <Navigate to="/dashboard" replace />

  const allowed = required.some(requiredNeed =>
    needs.some(item => item.need_type === requiredNeed)
  )
  if (!allowed) return <Navigate to="/dashboard" replace />

  return <>{children}</>
}
