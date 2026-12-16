import { Captions } from 'lucide-react'
import type { SyntheticEvent } from 'react'

interface TranscriptPlayerProps {
  src: string
  isVideo: boolean
  currentText: string
  onTimeUpdate: (seconds: number) => void
  onEnded: () => void
  registerMedia: (element: HTMLMediaElement | null) => void
}

export function TranscriptPlayer({
  src,
  isVideo,
  currentText,
  onTimeUpdate,
  onEnded,
  registerMedia,
}: TranscriptPlayerProps) {
  function handleTimeUpdate(event: SyntheticEvent<HTMLMediaElement>) {
    onTimeUpdate(event.currentTarget.currentTime)
  }

  return (
    <section
      aria-labelledby="transcript-player-heading"
      className="space-y-3 rounded-2xl border border-text/20 bg-surface p-4 sm:p-5"
    >
      <h2 id="transcript-player-heading" className="font-heading text-xl font-bold">
        Recording
      </h2>
      {isVideo ? (
        <video
          ref={registerMedia}
          src={src}
          controls
          playsInline
          onTimeUpdate={handleTimeUpdate}
          onEnded={onEnded}
          className="max-h-[70vh] w-full rounded-xl border border-text/20 bg-black"
        >
          Your browser cannot play this video.
        </video>
      ) : (
        <audio
          ref={registerMedia}
          src={src}
          controls
          onTimeUpdate={handleTimeUpdate}
          onEnded={onEnded}
          className="w-full"
        >
          Your browser cannot play this audio.
        </audio>
      )}

      {isVideo && (
        <div className="rounded-xl border-2 border-primary bg-background p-3">
          <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-muted">
            <Captions aria-hidden="true" className="h-4 w-4" />
            Current line
          </p>
          <p
            aria-live="off"
            className="mt-1 text-xl font-semibold leading-snug sm:text-2xl"
            style={{ color: 'var(--reading-text)' }}
          >
            {currentText || 'No speech yet.'}
          </p>
        </div>
      )}
    </section>
  )
}
