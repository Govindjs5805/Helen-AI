import { useEffect, useState } from 'react'

export interface DisplayPreferences {
  reducedMotion: boolean
  quietUi: boolean
  forcesOwnContrast: boolean
  largeTouchTargets: boolean
}

function readPreferences(): DisplayPreferences {
  if (typeof document === 'undefined') {
    return {
      reducedMotion: false,
      quietUi: false,
      forcesOwnContrast: false,
      largeTouchTargets: false,
    }
  }
  const root = document.documentElement
  const mediaReduced = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false
  return {
    reducedMotion: mediaReduced || root.dataset.reducedMotion === 'true',
    quietUi: root.dataset.quietUi === 'true',
    forcesOwnContrast: root.dataset.forcesOwnContrast === 'true',
    largeTouchTargets: root.dataset.largeTouchTargets === 'true',
  }
}

/**
 * Reads the app's accessibility flags from the document root. The theme
 * provider sets data-reduced-motion, data-quiet-ui, data-forces-own-contrast,
 * and data-large-touch-targets, so watching attributes keeps this in sync.
 */
export function useDisplayPreferences(): DisplayPreferences {
  const [preferences, setPreferences] = useState<DisplayPreferences>(readPreferences)

  useEffect(() => {
    const update = () => setPreferences(readPreferences())
    update()
    const observer = new MutationObserver(update)
    observer.observe(document.documentElement, { attributes: true })
    const media = typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null
    media?.addEventListener('change', update)
    return () => {
      observer.disconnect()
      media?.removeEventListener('change', update)
    }
  }, [])

  return preferences
}
