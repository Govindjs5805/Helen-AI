import type { CSSProperties } from 'react'
import { spotlightPanelPalette, type SpotlightSettings } from './spotlightSettings'
import type { SpotlightTarget } from './useSpotlightSync'

interface SpotlightPanelProps {
  active: SpotlightTarget | null
  sentenceText: string
  settings: SpotlightSettings
  forcedContrast: boolean
  approximate: boolean
  isPaused: boolean
  onPause: () => void
  onResume: () => void
  onStop: () => void
}

function fitScale(text: string, zoom: number): number {
  if (text.length > 80) return Math.max(2, zoom - 1.5)
  if (text.length > 50) return Math.max(2, zoom - 0.75)
  return zoom
}

/** A sticky, visual-only magnifier for the group being spoken. */
export function SpotlightPanel({
  active,
  sentenceText,
  settings,
  forcedContrast,
  approximate,
  isPaused,
  onPause,
  onResume,
  onStop,
}: SpotlightPanelProps) {
  if (!settings.zoomEnabled) return null
  const palette = spotlightPanelPalette(settings, forcedContrast)
  const groupText = active?.group.text ?? ''
  const scale = fitScale(groupText, settings.zoomScale)
  const panelStyle = {
    backgroundColor: palette.background,
    color: palette.foreground,
    borderColor: palette.foreground,
    // Forced-contrast CSS sets `color: var(--color-text) !important` on every
    // element. Scoping the variable to the panel keeps the panel text readable
    // on its own high-contrast background.
    '--color-text': palette.foreground,
    '--color-surface': palette.background,
  } as CSSProperties
  const groupStyle: CSSProperties = {
    fontFamily: 'var(--reading-font)',
    fontSize: `${scale}rem`,
    fontWeight: settings.bold ? 800 : 500,
    letterSpacing: `${settings.letterSpacing}em`,
    lineHeight: 1.15,
    overflowWrap: 'anywhere',
  }
  const buttonStyle: CSSProperties = {
    backgroundColor: 'transparent',
    color: palette.foreground,
    borderColor: palette.foreground,
    outlineColor: palette.foreground,
  }

  return (
    <section
      aria-label="Zoom spotlight"
      className="sticky top-16 z-20 flex max-h-[45vh] flex-col rounded-2xl border-2 p-4 shadow-sm sm:max-h-none sm:p-5"
      style={panelStyle}
    >
      <div aria-hidden="true" className="min-h-0 flex-1 overflow-y-auto">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold opacity-80">
          <span>Zoom spotlight</span>
          <span>{approximate ? 'Estimated timing' : 'Live timing'}</span>
        </div>
        {settings.showContext && sentenceText && (
          <p className="mb-3 line-clamp-2 text-sm leading-snug opacity-60">{sentenceText}</p>
        )}
        {groupText ? (
          <p style={groupStyle}>{groupText}</p>
        ) : (
          <p className="text-base opacity-75">Press Read aloud to see the current words here.</p>
        )}
      </div>
      <div
        className="mt-3 flex shrink-0 flex-wrap gap-2 border-t pt-3"
        style={{ borderColor: palette.foreground }}
      >
        <button
          type="button"
          onClick={isPaused ? onResume : onPause}
          className="inline-flex min-h-11 items-center justify-center rounded-xl border-2 px-4 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          style={buttonStyle}
        >
          {isPaused ? 'Resume' : 'Pause'}
        </button>
        <button
          type="button"
          onClick={onStop}
          className="inline-flex min-h-11 items-center justify-center rounded-xl border-2 px-4 text-sm font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          style={buttonStyle}
        >
          Stop
        </button>
      </div>
    </section>
  )
}
