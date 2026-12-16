import type { MathCheckTone, MathCheckView } from '@/services/mathCheckResult'
import { toneLabel } from '@/services/mathCheckResult'

interface MathCheckPanelProps {
  view: MathCheckView
  canRead: boolean
  onRead: () => void
}

const TONE_BORDER: Record<MathCheckTone, string> = {
  correct: 'border-emerald-700',
  incorrect: 'border-amber-600',
  worked: 'border-primary',
  unsupported: 'border-text/30',
}

/**
 * The check card for the maths helper. The verdict is written out in words,
 * so colour is never the only signal, and the working can be read aloud.
 */
export function MathCheckPanel({ view, canRead, onRead }: MathCheckPanelProps) {
  return (
    <section
      id="math-check-result"
      aria-labelledby="math-check-heading"
      className="space-y-4 rounded-2xl border border-text/20 bg-surface p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="math-check-heading" className="font-heading text-2xl font-bold">
          Check result
        </h2>
        {canRead && (
          <button
            type="button"
            onClick={onRead}
            className="inline-flex min-h-12 items-center justify-center rounded-xl border border-primary px-4 py-2 font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Read the result aloud
          </button>
        )}
      </div>

      <div className={`rounded-xl border-2 bg-background p-4 ${TONE_BORDER[view.tone]}`}>
        <span className="inline-flex items-center rounded-full border border-current px-3 py-1 text-xs font-bold uppercase tracking-[0.12em]">
          {toneLabel(view.tone)}
        </span>
        <p className="mt-3 text-2xl font-bold leading-snug">{view.headline}</p>
        <p className="mt-1 text-base leading-relaxed">{view.summary}</p>
      </div>

      {view.steps.length > 0 && (
        <div>
          <h3 className="font-heading text-xl font-bold">Working</h3>
          <ol className="mt-2 space-y-2">
            {view.steps.map((step, index) => (
              <li
                key={`${index}-${step}`}
                className="flex gap-3 rounded-lg border border-text/15 bg-background px-3 py-2"
              >
                <span aria-hidden="true" className="font-bold">
                  {index + 1}.
                </span>
                <span className="text-lg leading-relaxed">{step}</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  )
}
