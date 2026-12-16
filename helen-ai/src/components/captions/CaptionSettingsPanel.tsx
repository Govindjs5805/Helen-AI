import { Plus, RotateCcw, Settings2, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import {
  CAPTION_COLOUR_OPTIONS,
  MAX_KEYWORDS,
  MAX_KEYWORD_LENGTH,
  captionStyle,
  normalizeKeywords,
  presetContrast,
  type CaptionSettings,
} from '@/services/captionSettings'
import { HighlightedText } from './HighlightedText'

interface CaptionSettingsPanelProps {
  settings: CaptionSettings
  forcesOwnContrast: boolean
  onChange: (settings: CaptionSettings) => void
  onReset: () => void
}

export function CaptionSettingsPanel({
  settings,
  forcesOwnContrast,
  onChange,
  onReset,
}: CaptionSettingsPanelProps) {
  const [draft, setDraft] = useState('')
  const [keywordNote, setKeywordNote] = useState('')

  function update(patch: Partial<CaptionSettings>) {
    onChange({ ...settings, ...patch })
  }

  function addKeyword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const clean = draft.replace(/\s+/g, ' ').trim().slice(0, MAX_KEYWORD_LENGTH)
    if (!clean) return
    if (settings.keywords.length >= MAX_KEYWORDS) {
      setKeywordNote(`You can watch up to ${MAX_KEYWORDS} words or phrases. Remove one first.`)
      return
    }
    const next = normalizeKeywords([...settings.keywords, clean])
    if (next.length === settings.keywords.length) {
      setKeywordNote('That word is already on your list.')
      return
    }
    update({ keywords: next })
    setDraft('')
    setKeywordNote('')
  }

  function removeKeyword(keyword: string) {
    update({ keywords: settings.keywords.filter(item => item !== keyword) })
  }

  const style = captionStyle(settings, forcesOwnContrast)
  const activePreset = CAPTION_COLOUR_OPTIONS.find(option => option.value === settings.colourPreset)

  return (
    <details className="rounded-2xl border border-text/20 bg-surface p-4 sm:p-5">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        <Settings2 aria-hidden="true" className="h-5 w-5" />
        Caption display settings
      </summary>

      <div className="mt-4 space-y-5">
        <label htmlFor="caption-text-scale" className="block space-y-2 text-base font-semibold">
          <span className="flex flex-wrap items-center justify-between gap-2">
            Text size
            <span className="text-sm font-normal text-muted">{settings.textScale}%</span>
          </span>
          <input
            id="caption-text-scale"
            type="range"
            min={100}
            max={400}
            step={10}
            value={settings.textScale}
            onChange={event => update({ textScale: Number(event.target.value) })}
            className="h-11 w-full accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>

        <label htmlFor="caption-line-spacing" className="block space-y-2 text-base font-semibold">
          <span className="flex flex-wrap items-center justify-between gap-2">
            Line spacing
            <span className="text-sm font-normal text-muted">{settings.lineSpacing.toFixed(1)}</span>
          </span>
          <input
            id="caption-line-spacing"
            type="range"
            min={1.2}
            max={2.2}
            step={0.1}
            value={settings.lineSpacing}
            onChange={event => update({ lineSpacing: Number(event.target.value) })}
            className="h-11 w-full accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>

        <label htmlFor="caption-letter-spacing" className="block space-y-2 text-base font-semibold">
          <span className="flex flex-wrap items-center justify-between gap-2">
            Letter spacing
            <span className="text-sm font-normal text-muted">
              {settings.letterSpacing.toFixed(2)} em
            </span>
          </span>
          <input
            id="caption-letter-spacing"
            type="range"
            min={0}
            max={0.15}
            step={0.01}
            value={settings.letterSpacing}
            onChange={event => update({ letterSpacing: Number(event.target.value) })}
            className="h-11 w-full accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>

        <label htmlFor="caption-history-lines" className="block space-y-2 text-base font-semibold">
          <span className="flex flex-wrap items-center justify-between gap-2">
            Lines shown above the current caption
            <span className="text-sm font-normal text-muted">{settings.historyLines}</span>
          </span>
          <input
            id="caption-history-lines"
            type="range"
            min={1}
            max={10}
            step={1}
            value={settings.historyLines}
            onChange={event => update({ historyLines: Number(event.target.value) })}
            className="h-11 w-full accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </label>

        <label htmlFor="caption-colours" className="block space-y-2 text-base font-semibold">
          <span>Colours</span>
          <select
            id="caption-colours"
            value={settings.colourPreset}
            onChange={event =>
              update({ colourPreset: event.target.value as CaptionSettings['colourPreset'] })}
            className="min-h-12 w-full rounded-xl border border-text/25 bg-background px-3 py-2 font-normal text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            {CAPTION_COLOUR_OPTIONS.map(option => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
          <span className="block text-sm font-normal text-muted">
            {forcesOwnContrast
              ? 'Your theme forces its own colours, so the colour preset is turned off.'
              : activePreset?.value === 'theme'
                ? 'Colours come from your reading theme.'
                : `${activePreset?.label ?? 'Preset'}: contrast ${
                  presetContrast(settings.colourPreset)?.toFixed(1) ?? '7'
                }:1.`}
          </span>
        </label>

        <fieldset className="space-y-1">
          <legend className="mb-2 text-base font-semibold">Caption style</legend>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1">
            <input
              type="checkbox"
              checked={settings.bold}
              onChange={event => update({ bold: event.target.checked })}
              className="h-5 w-5 accent-primary"
            />
            Bold text
          </label>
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
              checked={settings.followLatest}
              onChange={event => update({ followLatest: event.target.checked })}
              className="h-5 w-5 accent-primary"
            />
            Follow the latest line automatically
          </label>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="mb-1 text-base font-semibold">Words and phrases to watch</legend>
          <p className="text-sm text-muted">
            Matches get a solid background and an underline. Up to {MAX_KEYWORDS} words.
          </p>
          <form onSubmit={addKeyword} className="flex flex-wrap gap-2">
            <label htmlFor="caption-keyword" className="sr-only">Add a word or phrase to watch</label>
            <input
              id="caption-keyword"
              value={draft}
              maxLength={MAX_KEYWORD_LENGTH}
              onChange={event => setDraft(event.target.value)}
              placeholder="For example, exam or Anjali"
              className="min-h-12 min-w-0 flex-1 rounded-xl border border-text/25 bg-background px-3 py-2 text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
            <button
              type="submit"
              className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Plus aria-hidden="true" className="h-4 w-4" />
              Add
            </button>
          </form>
          {keywordNote && <p role="alert" className="text-sm font-semibold">{keywordNote}</p>}
          {settings.keywords.length > 0 && (
            <ul className="flex flex-wrap gap-2">
              {settings.keywords.map(keyword => (
                <li key={keyword}>
                  <button
                    type="button"
                    onClick={() => removeKeyword(keyword)}
                    className="inline-flex min-h-11 items-center gap-2 rounded-full border border-text/30 bg-background px-3 text-sm font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    {keyword}
                    <X aria-hidden="true" className="h-4 w-4" />
                    <span className="sr-only">Remove</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 text-base font-semibold">
            <input
              type="checkbox"
              checked={settings.keywordAlert}
              onChange={event => update({ keywordAlert: event.target.checked })}
              className="h-5 w-5 accent-primary"
            />
            Show an alert banner when a watched word is heard
          </label>
        </fieldset>

        <div className="space-y-2">
          <p className="text-sm font-semibold">Preview</p>
          <p className="rounded-xl border border-text/20 p-3" style={style}>
            <HighlightedText
              text="The exam starts on Monday, so bring your notes."
              keywords={settings.keywords}
            />
          </p>
        </div>

        <button
          type="button"
          onClick={onReset}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <RotateCcw aria-hidden="true" className="h-4 w-4" />
          Reset display settings
        </button>
      </div>
    </details>
  )
}
