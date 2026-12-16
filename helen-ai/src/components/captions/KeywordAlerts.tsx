import { TriangleAlert, X } from 'lucide-react'
import { formatCaptionTime, type CaptionLine } from '@/services/captionBuffer'
import type { KeywordAlert } from './useCaptionSession'

interface KeywordAlertsProps {
  activeAlert: KeywordAlert | null
  alerts: readonly KeywordAlert[]
  lines: readonly CaptionLine[]
  onDismiss: () => void
}

function timeForLine(lineId: string, lines: readonly CaptionLine[]): number {
  return lines.find(line => line.id === lineId)?.startSeconds ?? 0
}

/**
 * A static, high-contrast banner for keyword hits. There is no flashing and no
 * sound-only signal; every alert is visible text and stays in a small list.
 */
export function KeywordAlerts({ activeAlert, alerts, lines, onDismiss }: KeywordAlertsProps) {
  return (
    <div className="space-y-3">
      {activeAlert && (
        <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border-4 border-yellow-400 bg-yellow-100 p-4 text-black">
          <p className="flex items-start gap-2 text-lg font-bold">
            <TriangleAlert aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0" />
            <span>
              Heard: {activeAlert.keyword}
              <span className="mt-1 block text-base font-normal">{activeAlert.text}</span>
            </span>
          </p>
          <button
            type="button"
            onClick={onDismiss}
            className="inline-flex min-h-11 items-center gap-1 rounded-xl border-2 border-black/40 bg-yellow-100 px-3 py-2 text-sm font-bold text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black"
          >
            <X aria-hidden="true" className="h-4 w-4" />
            Dismiss
          </button>
        </div>
      )}

      {alerts.length > 0 && (
        <details className="rounded-2xl border border-text/20 bg-surface p-4">
          <summary className="min-h-11 cursor-pointer text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
            Recent keyword alerts ({alerts.length})
          </summary>
          <ul className="mt-3 space-y-2">
            {alerts.map(alert => (
              <li key={alert.id} className="rounded-lg border border-text/15 bg-background p-2 text-sm">
                <span className="font-semibold">Heard {alert.keyword}</span>
                <span className="ml-2 font-mono text-xs text-muted">
                  {formatCaptionTime(timeForLine(alert.text, lines))}
                </span>
                <span className="mt-1 block">{alert.text}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
