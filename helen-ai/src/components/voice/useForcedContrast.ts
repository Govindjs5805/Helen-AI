import { useEffect, useState } from 'react'

const ATTRIBUTE = 'data-forces-own-contrast'

function readForcedContrast(): boolean {
  return (
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute(ATTRIBUTE) === 'true'
  )
}

/** Watch the root contrast flag so the spotlight can follow forced colours. */
export function useForcedContrast(): boolean {
  const [forced, setForced] = useState(readForcedContrast)

  useEffect(() => {
    const root = document.documentElement
    const update = () => setForced(root.getAttribute(ATTRIBUTE) === 'true')
    update()
    const observer = new MutationObserver(update)
    observer.observe(root, { attributes: true, attributeFilter: [ATTRIBUTE] })
    return () => observer.disconnect()
  }, [])

  return forced
}
