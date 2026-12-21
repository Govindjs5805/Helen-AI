import { useEffect, useState } from 'react'
import { useAuth } from '@/context/AuthContext'
import { supabase } from '@/services/supabase'

export function usePlatformDashboardPermission(): boolean {
  const { session } = useAuth()
  const userId = session?.user.id
  const accessToken = session?.access_token
  const [permission, setPermission] = useState<{ userId: string; allowed: boolean } | null>(null)

  useEffect(() => {
    let active = true
    if (!userId) return () => { active = false }

    void supabase.rpc('has_platform_permission', {
      p_permission: 'platform.dashboard.read',
    }).then(
      ({ data, error }) => {
        if (active) {
          if (error) {
            console.warn('[Helen AI] Could not verify platform dashboard navigation permission.', error)
          }
          setPermission({ userId, allowed: !error && data === true })
        }
      },
      (error: unknown) => {
        console.warn('[Helen AI] Could not verify platform dashboard navigation permission.', error)
        if (active) setPermission({ userId, allowed: false })
      },
    )

    return () => { active = false }
  }, [accessToken, userId])

  return Boolean(userId && permission?.userId === userId && permission.allowed)
}
