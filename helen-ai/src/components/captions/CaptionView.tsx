import { Captions } from 'lucide-react'
import type { CaptionLine } from '@/services/captionBuffer'
import { formatCaptionTime } from '@/services/captionBuffer'
import { captionStyle, type CaptionSettings } from '@/services/captionSettings'
import { HighlightedText } from './HighlightedText'

interface CaptionViewProps {
  lines: readonly CaptionLine[]
  interim: string
  settings: CaptionSettings
  keywords: readonly string[]
  forcesOwnContrast: boolean
  emptyHint: string
  label?: string
}

function historyOpacity(index: number, total: number, forced: boolean): number {
  if (forced) return 1
  if (total <= 1) return 0.9
  return Math.max(0.45, 0.88 - (total - 1 - index) * 0.12)
}

/**
 * The large, high-contrast caption area. Interim speech is deliberately
 * lighter weight and marked with an ellipsis so it reads as still changing.
 */
export function CaptionView({
  lines,
  interim,
  settings,
  keywords,
  forcesOwnContrast,
  emptyHint,
  label = 'Live captions',
}: CaptionViewProps) {
  const visible = lines.slice(-settings.historyLines)
  const style = captionStyle(settings, forcesOwnContrast)
  const interimSize = `${Math.round(settings.textScale * 1.1)}%`

  const isEmpty = visible.length === 0 && !interim

  return (
    <section
      aria-label={label}
      className="h-full rounded-2xl border-2 border-text/25 p-4 sm:p-6"
      style={style}
    >
      {isEmpty ? (
        <p className="flex items-center gap-2 text-base font-normal opacity-80">
          <Captions aria-hidden="true" className="h-5 w-5" />
          {emptyHint}
        </p>
      ) : (
        <ol className="space-y-2">
          {visible.map((line, index) => (
            <li
              key={line.id}
              className="break-words"
              style={{
                opacity: historyOpacity(index, visible.length, forcesOwnContrast),
                fontSize: `${Math.max(100, Math.round(settings.textScale * 0.65))}%`,
                fontWeight: settings.bold ? 600 : 400,
              }}
            >
              {settings.showTimestamps && (
                <span className="mr-2 font-normal tabular-nums opacity-80">
                  {formatCaptionTime(line.startSeconds)}
                </span>
              )}
              <HighlightedText text={line.text} keywords={keywords} />
            </li>
          ))}
        </ol>
      )}

      {interim && (
        <p
          className="mt-3 break-words border-t-2 border-current pt-3"
          style={{ fontSize: interimSize, fontWeight: settings.bold ? 500 : 400 }}
        >
          <span aria-hidden="true" className="mr-2 opacity-70">…</span>
          <span className="sr-only">Still changing: </span>
          <HighlightedText text={interim} keywords={keywords} />
        </p>
      )}
    </section>
  )
}
