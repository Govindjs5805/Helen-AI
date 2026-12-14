import { useLocation } from 'react-router-dom'
import { useSpeechPlayer } from './SpeechPlayerContext'

/**
 * A small fixed player shown on every page except the read-along page itself, so
 * read-aloud keeps working and stays stoppable after navigating away.
 */
export function SpeechMiniPlayer() {
  const { isSpeaking, isPaused, activeSegment, session, pause, resume, stop } =
    useSpeechPlayer()
  const location = useLocation()

  if ((!isSpeaking && !isPaused) || location.pathname === '/voice-reader') return null

  const sentenceIndex =
    session && activeSegment >= 0 ? session.sentenceIndexes[activeSegment] : undefined
  const preview =
    sentenceIndex === undefined ? '' : session?.sentences[sentenceIndex] ?? ''

  return (
    <aside
      aria-label="Read-aloud player"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-3 right-3 z-40 rounded-2xl border-2 border-primary bg-surface p-3 shadow-lg md:bottom-6 md:left-1/2 md:right-auto md:w-[28rem] md:-translate-x-1/2"
    >
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-wide text-primary">
            {isPaused ? 'Read aloud paused' : 'Reading aloud'}
          </p>
          <p className="line-clamp-2 text-sm leading-snug text-text">
            {preview || 'The reader is still playing on this page.'}
          </p>
        </div>
        <button
          type="button"
          onClick={isPaused ? resume : pause}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-text/25 bg-background px-3 text-sm font-bold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {isPaused ? 'Resume' : 'Pause'}
        </button>
        <button
          type="button"
          onClick={stop}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-primary px-3 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          Stop
        </button>
      </div>
    </aside>
  )
}
