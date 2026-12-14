import { useState } from 'react'
import { ReadAlongText } from './ReadAlongText'
import type { SpotlightSettings } from './spotlightSettings'
import type { SentenceModel, SpotlightTarget } from './useSpotlightSync'

interface ReadAlongSectionProps {
  models: readonly SentenceModel[]
  active: SpotlightTarget | null
  settings: SpotlightSettings
  forcedContrast: boolean
  onStartFromWord?: (sentenceIndex: number, tokenIndex: number) => void
}

/** The inline copy of the passage with the active spoken group highlighted. */
export function ReadAlongSection({
  models,
  active,
  settings,
  forcedContrast,
  onStartFromWord,
}: ReadAlongSectionProps) {
  const [clickToStart, setClickToStart] = useState(false)

  return (
    <section
      aria-labelledby="voice-reader-readalong"
      className="space-y-3 rounded-2xl border border-text/20 bg-surface p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="voice-reader-readalong" className="font-heading text-2xl font-bold">
          Read-along text
        </h2>
        {onStartFromWord && (
          <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-text/25 bg-background px-4 py-2 text-base font-semibold text-text">
            <input
              type="checkbox"
              checked={clickToStart}
              onChange={event => setClickToStart(event.target.checked)}
              className="h-5 w-5 shrink-0 accent-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            />
            <span>Click a word to start reading from it</span>
          </label>
        )}
      </div>
      <p className="text-sm text-muted">
        The current words are highlighted while the reader speaks. Press Z to show or hide the
        zoom panel when you are not typing.
        {!settings.inlineEnabled && ' Inline highlighting is turned off in spotlight settings.'}
      </p>
      <ReadAlongText
        models={models}
        active={active}
        settings={settings}
        forcedContrast={forcedContrast}
        onClickWord={clickToStart ? onStartFromWord : undefined}
      />
    </section>
  )
}
