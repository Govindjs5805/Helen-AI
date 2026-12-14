import type { CSSProperties } from 'react'
import type { ReadingFont } from '@/types'
import type { GroupSize } from '@/services/readAlong'
import {
  COLOR_PRESETS,
  DEFAULT_SPOTLIGHT_SETTINGS,
  FONT_LABELS,
  GROUP_SIZE_LABELS,
  presetContrast,
  spotlightPanelPalette,
  type SpotlightSettings,
} from './spotlightSettings'

const GROUP_SIZES: readonly GroupSize[] = [1, 2, 3, 'phrase']

interface SpotlightSettingsPanelProps {
  settings: SpotlightSettings
  font: ReadingFont
  forcedContrast: boolean
  onChange: (settings: SpotlightSettings) => void
}

interface ToggleProps {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
}

function Toggle({ label, checked, onChange }: ToggleProps) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-text/20 bg-background px-4 py-2 text-base font-semibold text-text">
      <span>{label}</span>
      <input
        type="checkbox"
        checked={checked}
        onChange={event => onChange(event.target.checked)}
        className="h-6 w-6 shrink-0 accent-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      />
    </label>
  )
}

export function SpotlightSettingsPanel({
  settings,
  font,
  forcedContrast,
  onChange,
}: SpotlightSettingsPanelProps) {
  const palette = spotlightPanelPalette(settings, forcedContrast)
  const update = (patch: Partial<SpotlightSettings>) =>
    onChange({ ...settings, ...patch })

  return (
    <details className="rounded-2xl border border-text/20 bg-surface p-5 sm:p-6">
      <summary className="flex min-h-12 cursor-pointer items-center text-lg font-bold text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary">
        Spotlight settings
      </summary>
      <p className="mt-2 text-sm text-muted">
        Choose how the zoom panel and the words in the reading text appear while the reader is
        speaking.
      </p>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <Toggle
            label="Show the zoom panel"
            checked={settings.zoomEnabled}
            onChange={zoomEnabled => update({ zoomEnabled })}
          />
          <Toggle
            label="Highlight the current words in the text"
            checked={settings.inlineEnabled}
            onChange={inlineEnabled => update({ inlineEnabled })}
          />
          <Toggle
            label="Show a dimmed context line in the zoom panel"
            checked={settings.showContext}
            onChange={showContext => update({ showContext })}
          />
          <Toggle
            label="Bold spotlight text"
            checked={settings.bold}
            onChange={bold => update({ bold })}
          />
        </div>

        <div className="space-y-4">
          <fieldset>
            <legend className="text-base font-semibold text-text">Words in each zoom group</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {GROUP_SIZES.map(size => (
                <button
                  key={String(size)}
                  type="button"
                  aria-pressed={settings.groupSize === size}
                  onClick={() => update({ groupSize: size })}
                  className={`min-h-12 rounded-xl border px-4 py-2 text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                    settings.groupSize === size
                      ? 'border-primary bg-primary/15 text-text'
                      : 'border-text/25 bg-background text-text'
                  }`}
                >
                  {GROUP_SIZE_LABELS[size]}
                </button>
              ))}
            </div>
          </fieldset>

          <div>
            <p id="spotlight-zoom-label" className="text-base font-semibold text-text">
              Zoom size: {settings.zoomScale}×
            </p>
            <div className="mt-2 flex items-center gap-3" role="group" aria-labelledby="spotlight-zoom-label">
              <button
                type="button"
                onClick={() => update({ zoomScale: Math.max(2, settings.zoomScale - 1) })}
                disabled={settings.zoomScale <= 2}
                aria-label="Make spotlight text smaller"
                className="min-h-12 min-w-12 rounded-xl border border-text/25 bg-background px-4 py-2 text-xl font-bold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                −
              </button>
              <span className="min-w-12 text-center text-lg font-bold text-text">
                {settings.zoomScale}×
              </span>
              <button
                type="button"
                onClick={() => update({ zoomScale: Math.min(6, settings.zoomScale + 1) })}
                disabled={settings.zoomScale >= 6}
                aria-label="Make spotlight text larger"
                className="min-h-12 min-w-12 rounded-xl border border-text/25 bg-background px-4 py-2 text-xl font-bold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
              >
                +
              </button>
            </div>
          </div>

          <label htmlFor="spotlight-letter-spacing" className="block text-base font-semibold text-text">
            <span>Letter spacing: {settings.letterSpacing.toFixed(2)} em</span>
            <input
              id="spotlight-letter-spacing"
              type="range"
              min={0}
              max={0.3}
              step={0.01}
              value={settings.letterSpacing}
              onChange={event => update({ letterSpacing: Number(event.target.value) })}
              className="mt-2 min-h-11 w-full accent-primary"
            />
          </label>
        </div>
      </div>

      <fieldset className="mt-5">
        <legend className="text-base font-semibold text-text">Colour preset</legend>
        {forcedContrast && (
          <p role="note" className="mt-2 rounded-xl border border-text/25 bg-background p-3 text-sm text-text">
            Your theme forces its own contrast. The zoom panel uses high-contrast black text on a
            yellow background, and inline highlighting uses the theme colours, so the colour
            presets are turned off.
          </p>
        )}
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {COLOR_PRESETS.map(preset => {
            const ratio = presetContrast(preset)
            const selected = !forcedContrast && settings.colorId === preset.id
            return (
              <button
                key={preset.id}
                type="button"
                disabled={forcedContrast}
                aria-pressed={selected}
                aria-label={`${preset.name}, contrast ${ratio.toFixed(1)} to 1`}
                onClick={() => update({ colorId: preset.id })}
                className={`flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2 text-left text-base font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60 ${
                  selected ? 'border-primary ring-2 ring-primary' : 'border-text/25 bg-background'
                }`}
              >
                <span
                  aria-hidden="true"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border-2 text-sm font-bold"
                  style={{
                    backgroundColor: preset.background,
                    borderColor: preset.foreground,
                    color: preset.foreground,
                  }}
                >
                  Aa
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block">{preset.name}</span>
                  <span className="block text-xs font-normal text-muted">{ratio.toFixed(1)}:1 contrast</span>
                </span>
              </button>
            )
          })}
        </div>
      </fieldset>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <div>
          <p className="text-base font-semibold text-text">Preview</p>
          <div
            className="mt-2 rounded-xl border-2 p-4"
            style={{
              backgroundColor: palette.background,
              color: palette.foreground,
              borderColor: palette.foreground,
              '--color-text': palette.foreground,
              '--color-surface': palette.background,
            } as CSSProperties}
          >
            <p className="text-xs font-semibold uppercase tracking-wide opacity-75">
              {palette.name}
            </p>
            <p
              style={{
                fontFamily: 'var(--reading-font)',
                fontSize: `${Math.min(settings.zoomScale, 4)}rem`,
                fontWeight: settings.bold ? 800 : 500,
                letterSpacing: `${settings.letterSpacing}em`,
                lineHeight: 1.15,
                overflowWrap: 'anywhere',
              }}
            >
              The quick brown fox
            </p>
          </div>
        </div>

        <div className="space-y-3">
          <div>
            <p className="text-base font-semibold text-text">Reading font</p>
            <p className="text-sm text-muted">
              {FONT_LABELS[font]} — this is the font saved in your reading profile.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_SPOTLIGHT_SETTINGS })}
            className="inline-flex min-h-12 items-center justify-center rounded-xl border border-text/25 bg-background px-4 py-2 text-base font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Reset spotlight settings
          </button>
        </div>
      </div>

      <p className="mt-4 text-sm text-muted">
        Shortcut: press{' '}
        <kbd className="rounded border border-text/25 bg-background px-1.5 py-0.5 font-mono text-sm text-text">
          Z
        </kbd>{' '}
        to show or hide the zoom panel when you are not typing.
      </p>
    </details>
  )
}
