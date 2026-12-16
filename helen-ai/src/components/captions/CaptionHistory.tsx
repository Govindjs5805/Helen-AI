import { Search } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { formatCaptionTime, type CaptionLine } from '@/services/captionBuffer'
import { HighlightedText } from './HighlightedText'

interface CaptionHistoryProps {
  lines: readonly CaptionLine[]
  keywords: readonly string[]
  showTimestamps: boolean
  followLatest: boolean
  reducedMotion: boolean
  onFollowLatestChange: (value: boolean) => void
}

export function CaptionHistory({
  lines,
  keywords,
  showTimestamps,
  followLatest,
  reducedMotion,
  onFollowLatestChange,
}: CaptionHistoryProps) {
  const [query, setQuery] = useState('')
  const [scrolledAway, setScrolledAway] = useState(false)
  const listRef = useRef<HTMLDivElement | null>(null)

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!needle) return lines
    return lines.filter(line => line.text.toLowerCase().includes(needle))
  }, [lines, query])

  useEffect(() => {
    const element = listRef.current
    if (!element || !followLatest || scrolledAway || query) return
    element.scrollTo({
      top: element.scrollHeight,
      behavior: reducedMotion ? 'auto' : 'smooth',
    })
  }, [lines.length, followLatest, scrolledAway, query, reducedMotion])

  function jumpToLatest() {
    setScrolledAway(false)
    const element = listRef.current
    if (element) element.scrollTo({ top: element.scrollHeight, behavior: 'auto' })
  }

  function handleScroll() {
    const element = listRef.current
    if (!element || !followLatest) return
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight
    setScrolledAway(distance > 80)
  }

  return (
    <section aria-labelledby="caption-history-heading" className="space-y-3 rounded-2xl border border-text/20 bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="caption-history-heading" className="font-heading text-xl font-bold">
          History
        </h2>
        <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-1 text-sm font-semibold">
          <input
            type="checkbox"
            checked={followLatest}
            onChange={event => onFollowLatestChange(event.target.checked)}
            className="h-5 w-5 accent-primary"
          />
          Follow latest
        </label>
      </div>

      <label htmlFor="caption-history-search" className="block space-y-1 text-sm font-semibold">
        <span className="flex items-center gap-2">
          <Search aria-hidden="true" className="h-4 w-4" />
          Search the transcript
        </span>
        <input
          id="caption-history-search"
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder="For example, homework"
          className="min-h-12 w-full rounded-xl border border-text/25 bg-background px-3 py-2 font-normal text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
      </label>

      {scrolledAway && (
        <button
          type="button"
          onClick={jumpToLatest}
          className="min-h-11 w-full rounded-xl border-2 border-text/30 bg-background px-3 py-2 text-sm font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          Jump to latest
        </button>
      )}

      <div
        ref={listRef}
        onScroll={handleScroll}
        tabIndex={0}
        role="region"
        aria-label="Caption history list"
        className="max-h-80 overflow-y-auto rounded-xl border border-text/15 bg-background p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        {filtered.length === 0 ? (
          <p className="p-3 text-sm text-muted">
            {lines.length === 0
              ? 'Finished lines will appear here.'
              : 'No lines match that search.'}
          </p>
        ) : (
          <ul className="space-y-1">
            {filtered.map(line => (
              <li key={line.id} className="rounded-lg px-2 py-2 text-base leading-relaxed">
                {showTimestamps && (
                  <span className="mr-2 font-mono text-sm font-semibold tabular-nums text-muted">
                    {formatCaptionTime(line.startSeconds)}
                  </span>
                )}
                <HighlightedText text={line.text} keywords={keywords} />
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="text-sm text-muted">
        {filtered.length} of {lines.length} lines shown.
      </p>
    </section>
  )
}
