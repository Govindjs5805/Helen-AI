import { useEffect, useState } from 'react'
import { useAuth } from '@/context/AuthContext'
import { supabase } from '@/services/supabase'

export function usePlatformPermission(permissionName: string): boolean {
  const { session } = useAuth()
  const userId = session?.user.id
  const accessToken = session?.access_token
  const [result, setResult] = useState<{ userId: string; permission: string; allowed: boolean } | null>(null)

  useEffect(() => {
    let active = true
    if (!userId) return () => { active = false }

    void supabase.rpc('has_platform_permission', {
      p_permission: permissionName,
    }).then(
      ({ data, error }) => {
        if (error) {
          console.warn(`[Helen AI] Could not verify ${permissionName} navigation permission.`, error)
        }
        if (active) {
          setResult({
            userId,
            permission: permissionName,
            allowed: !error && data === true,
          })
        }
      },
      (error: unknown) => {
        console.warn(`[Helen AI] Could not verify ${permissionName} navigation permission.`, error)
        if (active) setResult({ userId, permission: permissionName, allowed: false })
      },
    )

    return () => { active = false }
  }, [accessToken, permissionName, userId])

  return Boolean(
    userId
    && result?.userId === userId
    && result.permission === permissionName
    && result.allowed,
  )
}
