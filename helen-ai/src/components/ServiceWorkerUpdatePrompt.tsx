import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { registerSW } from 'virtual:pwa-register'

export function ServiceWorkerUpdatePrompt() {
  const [updateSW, setUpdateSW] = useState<((reloadPage?: boolean) => Promise<void>) | null>(null)
  const [available, setAvailable] = useState(false)

  useEffect(() => {
    const update = registerSW({
      immediate: true,
      onNeedRefresh() { setAvailable(true) },
    })
    setUpdateSW(() => update)
  }, [])

  if (!available) return null
  return (
    <div role="status" aria-live="polite" className="fixed bottom-20 right-4 z-50 flex max-w-[calc(100vw-2rem)] items-center gap-3 rounded-md border border-text/30 bg-surface px-4 py-3 text-sm text-text shadow-lg md:bottom-4">
      <span>Update available</span>
      <button
        type="button"
        onClick={() => void updateSW?.(true)}
        className="inline-flex min-h-9 items-center gap-2 rounded-md border border-text/25 px-3 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <RefreshCw aria-hidden="true" size={15} />
        Reload
      </button>
    </div>
  )
}
