import { Settings2 } from 'lucide-react'

export interface TranscriptDisplaySettings {
  textScale: number
  lineSpacing: number
  showTimestamps: boolean
  showSpeakers: boolean
  showSoundCues: boolean
  followAlong: boolean
}

export const DEFAULT_TRANSCRIPT_SETTINGS: TranscriptDisplaySettings = {
  textScale: 130,
  lineSpacing: 1.8,
  showTimestamps: true,
  showSpeakers: true,
  showSoundCues: true,
  followAlong: true,
}

const STORAGE_KEY = 'helen-ai:transcribe-settings'

export function normalizeTranscriptSettings(value: unknown): TranscriptDisplaySettings {
  const input = value && typeof value === 'object'
    ? value as Partial<TranscriptDisplaySettings>
    : {}
  const scale = typeof input.textScale === 'number'
    ? Math.min(250, Math.max(100, Math.round(input.textScale)))
    : DEFAULT_TRANSCRIPT_SETTINGS.textScale
  const spacing = typeof input.lineSpacing === 'number'
    ? Math.min(2.4, Math.max(1.2, input.lineSpacing))
    : DEFAULT_TRANSCRIPT_SETTINGS.lineSpacing
  return {
    textScale: scale,
    lineSpacing: spacing,
    showTimestamps: typeof input.showTimestamps === 'boolean'
      ? input.showTimestamps
      : DEFAULT_TRANSCRIPT_SETTINGS.showTimestamps,
    showSpeakers: typeof input.showSpeakers === 'boolean'
      ? input.showSpeakers
      : DEFAULT_TRANSCRIPT_SETTINGS.showSpeakers,
    showSoundCues: typeof input.showSoundCues === 'boolean'
      ? input.showSoundCues
      : DEFAULT_TRANSCRIPT_SETTINGS.showSoundCues,
    followAlong: typeof input.followAlong === 'boolean'
      ? input.followAlong
      : DEFAULT_TRANSCRIPT_SETTINGS.followAlong,
  }
}

export function loadTranscriptSettings(): TranscriptDisplaySettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_TRANSCRIPT_SETTINGS
    return normalizeTranscriptSettings(JSON.parse(raw))
  } catch {
    return DEFAULT_TRANSCRIPT_SETTINGS
  }
}

export function saveTranscriptSettings(settings: TranscriptDisplaySettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Private mode or a full disk should not stop the transcript from working.
  }
}

interface TranscriptSettingsPanelProps {
  settings: TranscriptDisplaySettings
  onChange: (settings: TranscriptDisplaySettings) => void
}

export function TranscriptSettingsPanel({ settings, onChange }: TranscriptSettingsPanelProps) {
  function update(patch: Partial<TranscriptDisplaySettings>) {
    onChange({ ...settings, ...patch })
  }

  return (
    <details className="rounded-2xl border border-text/20 bg-surface p-4">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        <Settings2 aria-hidden="true" className="h-5 w-5" />
        Reading and display settings
      </summary>
      <div className="mt-4 space-y-5">
        <label htmlFor="transcript-text-size" className="block space-y-2 text-base font-semibold">
          <span className="flex flex-wrap items-center justify-between gap-2">
            Text size
            <span className="text-sm font-normal text-muted">{settings.textScale}%</span>
          </span>
          <input
            id="transcript-text-size"
            type="range"
            min={100}
            max={250}
            step={10}
            value={settings.textScale}
            onChange={event => update({ textScale: Number(event.target.value) })}
            className="h-11 w-full accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>

        <label htmlFor="transcript-line-spacing" className="block space-y-2 text-base font-semibold">
          <span className="flex flex-wrap items-center justify-between gap-2">
            Line spacing
            <span className="text-sm font-normal text-muted">{settings.lineSpacing.toFixed(1)}</span>
          </span>
          <input
            id="transcript-line-spacing"
            type="range"
            min={1.2}
            max={2.4}
            step={0.1}
            value={settings.lineSpacing}
            onChange={event => update({ lineSpacing: Number(event.target.value) })}
            className="h-11 w-full accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>

        <fieldset className="space-y-1">
          <legend className="mb-2 text-base font-semibold">Show in the transcript</legend>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1">
            <input
              type="checkbox"
              checked={settings.showTimestamps}
              onChange={event => update({ showTimestamps: event.target.checked })}
              className="h-5 w-5 accent-primary"
            />
            Timestamps
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1">
            <input
              type="checkbox"
              checked={settings.showSpeakers}
              onChange={event => update({ showSpeakers: event.target.checked })}
              className="h-5 w-5 accent-primary"
            />
            Speaker labels
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1">
            <input
              type="checkbox"
              checked={settings.showSoundCues}
              onChange={event => update({ showSoundCues: event.target.checked })}
              className="h-5 w-5 accent-primary"
            />
            Sound cues such as [music] or [applause]
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1">
            <input
              type="checkbox"
              checked={settings.followAlong}
              onChange={event => update({ followAlong: event.target.checked })}
              className="h-5 w-5 accent-primary"
            />
            Follow along while the recording plays
          </label>
        </fieldset>
      </div>
    </details>
  )
}
