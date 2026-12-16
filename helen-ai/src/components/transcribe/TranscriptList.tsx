import { CircleAlert, Music2, Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { formatTime, type TranscriptSegment } from '@/services/subtitles'
import type { TranscriptDisplaySettings } from '@/components/transcribe/TranscriptSettings'

interface TranscriptListProps {
  segments: readonly TranscriptSegment[]
  settings: TranscriptDisplaySettings
  currentTime: number
  reducedMotion: boolean
  onSeek: (seconds: number) => void
}

function highlight(text: string, query: string): ReactNode {
  const needle = query.trim().toLowerCase()
  if (!needle) return text
  const lower = text.toLowerCase()
  const parts: ReactNode[] = []
  let start = 0
  let found = lower.indexOf(needle)
  let key = 0
  while (found !== -1) {
    if (found > start) parts.push(text.slice(start, found))
    parts.push(
      <mark key={key} className="rounded bg-primary/25 px-0.5 text-text underline decoration-2">
        {text.slice(found, found + needle.length)}
      </mark>,
    )
    key += 1
    start = found + needle.length
    found = lower.indexOf(needle, start)
  }
  if (start < text.length) parts.push(text.slice(start))
  return parts
}

function displayText(segment: TranscriptSegment): string {
  const trimmed = segment.text.trim()
  if (!segment.is_sound_cue) return trimmed
  return trimmed.startsWith('[') && trimmed.endsWith(']') ? trimmed : `[${trimmed}]`
}

export function TranscriptList({
  segments,
  settings,
  currentTime,
  reducedMotion,
  onSeek,
}: TranscriptListProps) {
  const [query, setQuery] = useState('')
  const activeRef = useRef<HTMLLIElement>(null)

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return segments.filter(segment => {
      if (!settings.showSoundCues && segment.is_sound_cue) return false
      if (!needle) return true
      return segment.text.toLowerCase().includes(needle)
        || (segment.speaker ?? '').toLowerCase().includes(needle)
    })
  }, [segments, query, settings.showSoundCues])

  const activeIndex = useMemo(() => {
    let index = -1
    segments.forEach((segment, position) => {
      if (segment.start_seconds <= currentTime + 0.15) index = position
    })
    return index
  }, [segments, currentTime])

  const activeSegment = activeIndex >= 0 ? segments[activeIndex] : null

  useEffect(() => {
    if (!settings.followAlong || !activeRef.current) return
    activeRef.current.scrollIntoView({
      behavior: reducedMotion ? 'auto' : 'smooth',
      block: 'center',
    })
  }, [activeIndex, settings.followAlong, reducedMotion, query])

  return (
    <section
      aria-labelledby="transcript-list-heading"
      className="space-y-3 rounded-2xl border border-text/20 bg-surface p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="transcript-list-heading" className="font-heading text-xl font-bold">
            Transcript
          </h2>
          <p className="text-sm text-muted">
            {visible.length} of {segments.length} lines shown
          </p>
        </div>
      </div>

      <label htmlFor="transcript-search" className="block space-y-1 text-sm font-semibold">
        <span className="flex items-center gap-2">
          <Search aria-hidden="true" className="h-4 w-4" />
          Search the transcript
        </span>
        <input
          id="transcript-search"
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="Type a word or name"
          className="min-h-12 w-full rounded-xl border border-text/25 bg-background px-3 py-2 text-base font-normal text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
      </label>

      {segments.length === 0 && (
        <p className="rounded-xl border border-text/20 bg-background p-4 text-base">
          No speech was found in this part. Try another section or check that the recording has sound.
        </p>
      )}

      {segments.length > 0 && visible.length === 0 && (
        <p className="rounded-xl border border-text/20 bg-background p-4 text-base">
          No lines match “{query}”. Clear the search to see the whole transcript.
        </p>
      )}

      {visible.length > 0 && (
        <ol
          className="space-y-2"
          style={{
            fontSize: `${settings.textScale}%`,
            lineHeight: settings.lineSpacing,
            fontFamily: 'var(--reading-font)',
            color: 'var(--reading-text)',
            backgroundColor: 'var(--reading-background, transparent)',
          }}
        >
          {visible.map(segment => {
            const position = segments.indexOf(segment)
            const isActive = activeSegment === segment
            const unclear = segment.text.toLowerCase().includes('[unclear]')
            return (
              <li
                key={`${segment.start_seconds}-${position}`}
                ref={isActive ? activeRef : undefined}
                className={`rounded-xl border p-3 transition-colors ${
                  isActive
                    ? 'border-primary bg-primary/20 outline outline-4 outline-primary'
                    : 'border-text/15 bg-background'
                }`}
              >
                <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                  {settings.showTimestamps && (
                    <button
                      type="button"
                      onClick={() => onSeek(segment.start_seconds)}
                      aria-label={`Play from ${formatTime(segment.start_seconds, 'txt')}`}
                      className="min-h-11 shrink-0 rounded-lg border border-primary px-3 py-1 font-mono text-sm font-bold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      {formatTime(segment.start_seconds, 'txt')}
                    </button>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {settings.showSpeakers && segment.speaker && (
                        <span className="text-sm font-bold uppercase tracking-wide text-muted">
                          {segment.speaker}
                        </span>
                      )}
                      {unclear && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-text/30 px-2 py-0.5 text-xs font-semibold">
                          <CircleAlert aria-hidden="true" className="h-3.5 w-3.5" />
                          Unclear speech
                        </span>
                      )}
                      {isActive && (
                        <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-bold text-white">
                          Now playing
                        </span>
                      )}
                    </div>
                    <p className={`mt-1 text-base leading-relaxed ${segment.is_sound_cue ? 'italic' : ''}`}>
                      {segment.is_sound_cue && (
                        <Music2 aria-hidden="true" className="mr-1 inline h-4 w-4 align-[-2px]" />
                      )}
                      {highlight(displayText(segment), query)}
                    </p>
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
