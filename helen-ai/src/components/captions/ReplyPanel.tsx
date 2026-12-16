import { Trash2 } from 'lucide-react'

export interface SpeechPreferences {
  voice: string
  rate: number
}

export const DEFAULT_SPEECH_PREFERENCES: SpeechPreferences = { voice: '', rate: 1 }

const SPEECH_STORAGE_KEY = 'helen-ai:conversation-speech'

export function loadSpeechPreferences(): SpeechPreferences {
  try {
    const raw = localStorage.getItem(SPEECH_STORAGE_KEY)
    if (!raw) return DEFAULT_SPEECH_PREFERENCES
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return DEFAULT_SPEECH_PREFERENCES
    const input = parsed as Partial<SpeechPreferences>
    return {
      voice: typeof input.voice === 'string' ? input.voice : '',
      rate: typeof input.rate === 'number' && Number.isFinite(input.rate)
        ? Math.min(1.4, Math.max(0.6, input.rate))
        : DEFAULT_SPEECH_PREFERENCES.rate,
    }
  } catch {
    return DEFAULT_SPEECH_PREFERENCES
  }
}

export function saveSpeechPreferences(preferences: SpeechPreferences): void {
  try {
    localStorage.setItem(SPEECH_STORAGE_KEY, JSON.stringify(preferences))
  } catch {
    // Private mode should not stop text-to-speech from working.
  }
}

interface ReplyPanelProps {
  text: string
  onTextChange: (text: string) => void
  voices: readonly SpeechSynthesisVoice[]
  preferences: SpeechPreferences
  onPreferencesChange: (preferences: SpeechPreferences) => void
  onSpeak: () => void
  onStop: () => void
  onClear: () => void
  speaking: boolean
  ttsSupported: boolean
  showAsText: boolean
  onShowAsTextChange: (value: boolean) => void
}

const buttonClass =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60'

export function ReplyPanel({
  text,
  onTextChange,
  voices,
  preferences,
  onPreferencesChange,
  onSpeak,
  onStop,
  onClear,
  speaking,
  ttsSupported,
  showAsText,
  onShowAsTextChange,
}: ReplyPanelProps) {
  return (
    <div className="space-y-3">
      <label htmlFor="conversation-reply" className="block space-y-1 text-base font-semibold">
        <span>Your reply</span>
        <textarea
          id="conversation-reply"
          value={text}
          maxLength={600}
          rows={4}
          onChange={event => onTextChange(event.target.value)}
          placeholder="Type what you want to say, then press Speak."
          className="w-full rounded-xl border border-text/25 bg-background px-3 py-2 font-normal text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
      </label>

      {ttsSupported ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label htmlFor="reply-voice" className="block space-y-1 text-sm font-semibold">
            <span>Voice</span>
            <select
              id="reply-voice"
              value={preferences.voice}
              onChange={event =>
                onPreferencesChange({ ...preferences, voice: event.target.value })}
              className="min-h-12 w-full rounded-xl border border-text/25 bg-background px-3 py-2 font-normal text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <option value="">Browser default voice</option>
              {voices.map(voice => (
                <option key={voice.name} value={voice.name}>{voice.name} ({voice.lang})</option>
              ))}
            </select>
          </label>
          <label htmlFor="reply-rate" className="block space-y-1 text-sm font-semibold">
            <span className="flex items-center justify-between gap-2">
              Speaking speed
              <span className="font-normal text-muted">{preferences.rate.toFixed(1)}×</span>
            </span>
            <input
              id="reply-rate"
              type="range"
              min={0.6}
              max={1.4}
              step={0.1}
              value={preferences.rate}
              onChange={event =>
                onPreferencesChange({ ...preferences, rate: Number(event.target.value) })}
              className="h-11 w-full accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
          </label>
        </div>
      ) : (
        <p role="alert" className="rounded-xl border border-text/25 bg-background p-3 text-sm">
          This browser cannot read text aloud. Your typed reply and the large text view still work.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onSpeak}
          disabled={!ttsSupported || !text.trim() || speaking}
          className="inline-flex min-h-14 items-center justify-center gap-2 rounded-xl bg-primary px-6 py-3 text-lg font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          {speaking ? 'Speaking…' : 'Speak'}
        </button>
        {speaking && (
          <button type="button" onClick={onStop} className={buttonClass}>
            Stop speaking
          </button>
        )}
        <button
          type="button"
          onClick={onClear}
          disabled={!text.trim() && !showAsText}
          className={buttonClass}
        >
          <Trash2 aria-hidden="true" className="h-4 w-4" />
          Clear my words
        </button>
        <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg px-1 text-sm font-semibold">
          <input
            type="checkbox"
            checked={showAsText}
            onChange={event => onShowAsTextChange(event.target.checked)}
            className="h-5 w-5 accent-primary"
          />
          Show my words in very large text
        </label>
      </div>

      {speaking && (
        <p className="text-sm font-semibold">Speaking… The microphone is paused so captions do not repeat your own voice.</p>
      )}
    </div>
  )
}
