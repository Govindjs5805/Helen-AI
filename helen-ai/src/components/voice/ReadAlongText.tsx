import { useEffect, useRef, type CSSProperties } from 'react'
import type { SentenceModel } from './useSpotlightSync'
import type { SpotlightTarget } from './useSpotlightSync'
import { paletteFor, type SpotlightSettings } from './spotlightSettings'

interface ReadAlongTextProps {
  models: readonly SentenceModel[]
  active: SpotlightTarget | null
  settings: SpotlightSettings
  forcedContrast: boolean
  onClickWord?: (sentenceIndex: number, tokenIndex: number) => void
}

function prefersReducedMotion(): boolean {
  return (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.getAttribute('data-reduced-motion') === 'true'
  )
}

export function ReadAlongText({
  models,
  active,
  settings,
  forcedContrast,
  onClickWord,
}: ReadAlongTextProps) {
  const activeRef = useRef<HTMLElement | null>(null)
  const palette = paletteFor(settings, forcedContrast)
  const activeKey = active
    ? `${active.sentenceIndex}:${active.group.firstTokenIndex}`
    : ''

  useEffect(() => {
    if (!settings.inlineEnabled || !active || !activeRef.current) return
    activeRef.current.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'center',
      inline: 'nearest',
    })
  }, [active, activeKey, settings.inlineEnabled])

  const highlightStyle: CSSProperties = {
    backgroundColor: palette.background,
    color: palette.foreground,
    outline: `3px solid ${palette.foreground}`,
    outlineOffset: '2px',
    borderRadius: '0.35rem',
    padding: '0.05em 0.12em',
    boxDecorationBreak: 'clone',
    fontWeight: settings.bold ? 700 : undefined,
  }

  return (
    <div
      className="space-y-3 text-base leading-relaxed"
      style={{ letterSpacing: `${settings.letterSpacing}em` }}
    >
      {models.map(model => {
        let cursor = 0
        return (
          <p key={model.index} className="text-text">
            {model.tokens.map(token => {
              const gap = model.original.slice(cursor, token.start)
              cursor = token.end
              const isActive =
                settings.inlineEnabled &&
                active !== null &&
                active.sentenceIndex === model.index &&
                token.tokenIndex >= active.group.firstTokenIndex &&
                token.tokenIndex <= active.group.lastTokenIndex
              const isFirstActive =
                isActive && token.tokenIndex === active?.group.firstTokenIndex

              return (
                <span key={token.tokenIndex}>
                  {gap}
                  {onClickWord ? (
                    <button
                      type="button"
                      onClick={() => onClickWord(model.index, token.tokenIndex)}
                      aria-label={`Start reading from ${token.text}`}
                      title="Start reading from this word"
                      ref={isFirstActive ? node => { activeRef.current = node } : undefined}
                      style={isActive ? highlightStyle : undefined}
                      className="rounded-sm px-0.5 text-left underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary hover:underline"
                    >
                      {token.text}
                    </button>
                  ) : (
                    <span
                      ref={isFirstActive ? node => { activeRef.current = node } : undefined}
                      style={isActive ? highlightStyle : undefined}
                    >
                      {token.text}
                    </span>
                  )}
                </span>
              )
            })}
            {model.original.slice(cursor)}
          </p>
        )
      })}
    </div>
  )
}
