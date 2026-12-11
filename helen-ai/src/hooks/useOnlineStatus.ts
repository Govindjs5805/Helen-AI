import { useEffect, useState } from 'react'

type SyncState = 'idle' | 'syncing' | 'online' | 'offline' | 'failed'

export function reportConnectionResult(success: boolean, error?: string) {
  window.dispatchEvent(new CustomEvent('helen:sync-state', {
    detail: { state: success ? 'online' : 'failed', error },
  }))
}

export function useOnlineStatus() {
  const [browserOnline, setBrowserOnline] = useState(() => navigator.onLine)
  const [syncState, setSyncState] = useState<SyncState>('idle')
  const [syncError, setSyncError] = useState('')

  useEffect(() => {
    const online = () => {
      setBrowserOnline(true)
      setSyncState('idle')
      setSyncError('')
    }
    const offline = () => setBrowserOnline(false)
    const sync = (event: Event) => {
      const detail = (event as CustomEvent<{ state: SyncState; error?: string }>).detail
      setSyncState(detail.state)
      setSyncError(detail.error ?? '')
    }
    window.addEventListener('online', online)
    window.addEventListener('offline', offline)
    window.addEventListener('helen:sync-state', sync)
    return () => {
      window.removeEventListener('online', online)
      window.removeEventListener('offline', offline)
      window.removeEventListener('helen:sync-state', sync)
    }
  }, [])

  const online = browserOnline && syncState !== 'offline' && syncState !== 'failed'
  return { online, browserOnline, syncing: syncState === 'syncing', failed: syncState === 'failed', syncError }
}
