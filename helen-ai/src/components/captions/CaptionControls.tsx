import { Mic, MicOff, Pause, Play } from 'lucide-react'
import type { RecognitionError } from '@/services/speechRecognition'

export const SPEECH_LANGUAGES = [
  { value: 'en-IN', label: 'English (India)' },
  { value: 'en-US', label: 'English (United States)' },
  { value: 'en-GB', label: 'English (United Kingdom)' },
  { value: 'hi-IN', label: 'Hindi' },
  { value: 'ml-IN', label: 'Malayalam' },
  { value: 'ta-IN', label: 'Tamil' },
  { value: 'te-IN', label: 'Telugu' },
  { value: 'kn-IN', label: 'Kannada' },
]

interface CaptionControlsProps {
  idPrefix: string
  languageLabel: string
  language: string
  onLanguageChange: (language: string) => void
  supported: boolean
  active: boolean
  listening: boolean
  paused: boolean
  statusText: string
  error: RecognitionError | null
  startLabel: string
  stopLabel: string
  onToggle: () => void
  onPause: () => void
  onResume: () => void
}

const secondaryButton =
  'inline-flex min-h-12 items-center gap-2 rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60'

/**
 * Microphone controls shared by Live captions and Conversation mode: language,
 * one big start/stop button, a text listening indicator, and one polite status
 * region. Colour is never the only signal.
 */
export function CaptionControls({
  idPrefix,
  languageLabel,
  language,
  onLanguageChange,
  supported,
  active,
  listening,
  paused,
  statusText,
  error,
  startLabel,
  stopLabel,
  onToggle,
  onPause,
  onResume,
}: CaptionControlsProps) {
  const languageId = `${idPrefix}-language`

  return (
    <div className="space-y-4 rounded-2xl border border-text/20 bg-surface p-4 sm:p-5">
      {supported && (
        <>
          <label htmlFor={languageId} className="block space-y-2 text-base font-semibold">
            <span>{languageLabel}</span>
            <select
              id={languageId}
              value={language}
              onChange={event => onLanguageChange(event.target.value)}
              className="min-h-12 w-full rounded-xl border border-text/25 bg-background px-3 py-2 font-normal text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {SPEECH_LANGUAGES.map(option => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onToggle}
              className="inline-flex min-h-14 items-center gap-2 rounded-xl bg-primary px-6 py-3 text-lg font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {active
                ? <MicOff aria-hidden="true" className="h-6 w-6" />
                : <Mic aria-hidden="true" className="h-6 w-6" />}
              {active ? stopLabel : startLabel}
            </button>
            {paused ? (
              <button type="button" onClick={onResume} className={secondaryButton}>
                <Play aria-hidden="true" className="h-4 w-4" />
                Resume
              </button>
            ) : (
              <button
                type="button"
                onClick={onPause}
                disabled={!listening}
                className={secondaryButton}
              >
                <Pause aria-hidden="true" className="h-4 w-4" />
                Pause
              </button>
            )}
            <p className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-text/30 px-3 py-2 text-base font-bold">
              {paused
                ? <Pause aria-hidden="true" className="h-5 w-5" />
                : listening
                  ? <Mic aria-hidden="true" className="h-5 w-5" />
                  : <MicOff aria-hidden="true" className="h-5 w-5" />}
              {paused ? 'Paused' : listening ? 'Listening' : 'Not listening'}
            </p>
          </div>
        </>
      )}

      <p role="status" aria-live="polite" className="text-base font-medium">{statusText}</p>

      {error && (
        <div role="alert" className="space-y-2 rounded-xl border border-red-700/50 bg-background p-4">
          <p className="font-semibold">{error.message}</p>
          <p>{error.action}</p>
          <button type="button" onClick={onToggle} className={secondaryButton}>
            Try again
          </button>
        </div>
      )}
    </div>
  )
}
