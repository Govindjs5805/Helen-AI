import { useEffect, useState } from 'react'
import { useAuth } from '@/context/AuthContext'
import { supabase } from '@/services/supabase'

export function usePlatformVerificationAccess(): boolean {
  const { session } = useAuth()
  const userId = session?.user.id
  const accessToken = session?.access_token
  const [hasAccess, setHasAccess] = useState<{ userId: string; allowed: boolean } | null>(null)

  useEffect(() => {
    let active = true
    if (!userId) return () => { active = false }

    void Promise.all([
      'platform.teacher_verification.review',
      'platform.institution.review',
      'platform.institution.admin.manage',
    ].map(permission => supabase.rpc('has_platform_permission', { p_permission: permission }))).then(
      results => {
        const allowed = results.some(({ data, error }) => !error && data === true)
        if (active) setHasAccess({ userId, allowed })
      },
      error => {
        console.warn('[Helen AI] Could not verify platform verification navigation permissions.', error)
        if (active) setHasAccess({ userId, allowed: false })
      },
    )

    return () => { active = false }
  }, [accessToken, userId])

  return Boolean(userId && hasAccess?.userId === userId && hasAccess.allowed)
}
