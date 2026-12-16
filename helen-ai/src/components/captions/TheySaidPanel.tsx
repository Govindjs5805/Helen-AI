import { Mic, MicOff, RotateCcw, Trash2 } from 'lucide-react'
import { CaptionView } from './CaptionView'
import type { CaptionLine } from '@/services/captionBuffer'
import type { CaptionSettings } from '@/services/captionSettings'

interface TheySaidPanelProps {
  lines: readonly CaptionLine[]
  interim: string
  settings: CaptionSettings
  keywords: readonly string[]
  forcesOwnContrast: boolean
  supported: boolean
  listening: boolean
  active: boolean
  flipped: boolean
  canClear: boolean
  onFlip: () => void
  onToggleListening: () => void
  onClear: () => void
}

const secondaryButton =
  'inline-flex min-h-12 items-center gap-2 rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50'

export function TheySaidPanel({
  lines,
  interim,
  settings,
  keywords,
  forcesOwnContrast,
  supported,
  listening,
  active,
  flipped,
  canClear,
  onFlip,
  onToggleListening,
  onClear,
}: TheySaidPanelProps) {
  return (
    <section
      aria-labelledby="they-said-heading"
      className="flex flex-col gap-3 rounded-2xl border border-text/20 bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="they-said-heading" className="font-heading text-2xl font-bold">They said</h2>
        <button
          type="button"
          onClick={onFlip}
          aria-pressed={flipped}
          className={secondaryButton}
        >
          <RotateCcw aria-hidden="true" className="h-4 w-4" />
          {flipped ? 'Turn back' : 'Turn this side around'}
        </button>
      </div>

      {!supported && (
        <p role="alert" className="rounded-xl border border-text/25 bg-background p-3 text-sm">
          Microphone captions are not available in this browser. You can still type replies,
          use quick replies, and have your words read aloud.
        </p>
      )}

      <div style={{ transform: flipped ? 'rotate(180deg)' : undefined }}>
        <CaptionView
          lines={lines}
          interim={interim}
          settings={{ ...settings, historyLines: Math.min(settings.historyLines, 3) }}
          keywords={keywords}
          forcesOwnContrast={forcesOwnContrast}
          emptyHint={supported
            ? 'Press the microphone button below, then ask the other person to speak.'
            : 'Microphone captions are not available in this browser.'}
          label="They said"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {supported && (
          <button
            type="button"
            onClick={onToggleListening}
            className="inline-flex min-h-14 items-center gap-2 rounded-xl bg-primary px-5 py-3 text-base font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {active
              ? <MicOff aria-hidden="true" className="h-5 w-5" />
              : <Mic aria-hidden="true" className="h-5 w-5" />}
            {active ? 'Stop microphone' : 'Start microphone'}
          </button>
        )}
        <button
          type="button"
          onClick={onClear}
          disabled={!canClear}
          className={secondaryButton}
        >
          <Trash2 aria-hidden="true" className="h-4 w-4" />
          Clear their words
        </button>
        {supported && (
          <p className="inline-flex min-h-12 items-center gap-2 rounded-xl border-2 border-text/30 px-3 py-2 text-sm font-bold">
            {active ? 'Microphone on' : 'Microphone off'}
          </p>
        )}
        {listening && <span className="sr-only">Listening to the other person.</span>}
      </div>

      <p className="text-sm text-muted">
        “Turn this side around” turns only the caption text to face the person across from you.
        Buttons stay upright. Clearing their words does not clear the conversation log.
      </p>
    </section>
  )
}
