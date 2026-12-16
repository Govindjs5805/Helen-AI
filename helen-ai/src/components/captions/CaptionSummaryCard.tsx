import { Sparkles, TriangleAlert } from 'lucide-react'
import { useRef, useState } from 'react'
import { countWords } from '@/services/captionBuffer'
import {
  requestCaptionSummary,
  type CaptionSummary,
} from './captionApi'

interface CaptionSummaryCardProps {
  transcript: string
  language: string
  onStatus: (message: string) => void
}

const MIN_SUMMARY_WORDS = 50
const MAX_SUMMARY_CHARS = 20_000

function hashTranscript(transcript: string, language: string): string {
  let hash = 2166136261
  const text = `${language}\u0000${transcript}`
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `${hash >>> 0}:${text.length}`
}

/**
 * Optional AI summary. The transcript is cached in memory per transcript hash
 * for this session, so pressing the button twice never makes two API calls.
 */
export function CaptionSummaryCard({ transcript, language, onStatus }: CaptionSummaryCardProps) {
  const [summary, setSummary] = useState<CaptionSummary | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const cache = useRef(new Map<string, CaptionSummary>())

  const words = countWords(transcript)
  const ready = words >= MIN_SUMMARY_WORDS

  async function summarise() {
    if (!ready) {
      setError(`A summary needs at least ${MIN_SUMMARY_WORDS} words. Keep listening, then try again.`)
      return
    }
    const key = hashTranscript(transcript, language)
    const transcriptForRequest = transcript.length > MAX_SUMMARY_CHARS
      ? transcript.slice(-MAX_SUMMARY_CHARS)
      : transcript
    const cached = cache.current.get(key)
    if (cached) {
      setSummary(cached)
      setError('')
      onStatus('Showing the summary from earlier in this session. No new AI request was used.')
      return
    }
    setBusy(true)
    setError('')
    onStatus('Asking for one AI summary. This can take a few seconds…')
    try {
      const result = await requestCaptionSummary(transcriptForRequest, language)
      cache.current.set(key, result)
      setSummary(result)
      onStatus('The summary is ready.')
    } catch (caught) {
      const message = caught instanceof Error
        ? caught.message
        : 'The transcript could not be summarised. Please try again.'
      setError(message)
      onStatus('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section aria-labelledby="caption-summary-heading" className="space-y-3 rounded-2xl border border-text/20 bg-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="caption-summary-heading" className="font-heading text-xl font-bold">Session summary</h2>
        <span className="rounded-full border border-text/25 px-3 py-1 text-sm font-semibold">
          Uses one AI request
        </span>
      </div>
      <p className="text-sm text-muted">
        Summarising sends only the caption text, never audio. It needs at least {MIN_SUMMARY_WORDS} words
        ({words} so far).
      </p>

      <button
        type="button"
        onClick={() => void summarise()}
        disabled={!ready || busy}
        className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-5 py-3 font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
      >
        <Sparkles aria-hidden="true" className="h-5 w-5" />
        {busy ? 'Summarising…' : summary ? 'Show summary again' : 'Summarise this session'}
      </button>

      {error && (
        <div role="alert" className="rounded-xl border border-red-700/50 bg-background p-3 text-base">
          <p>{error}</p>
        </div>
      )}

      {summary && (
        <div className="space-y-3 rounded-xl border border-text/20 bg-background p-4">
          <p className="text-base leading-relaxed">{summary.summary}</p>
          {summary.key_points.length > 0 && (
            <div>
              <h3 className="font-semibold">Key points</h3>
              <ul className="list-disc space-y-1 pl-5 text-base">
                {summary.key_points.map((point, index) => (
                  <li key={`${index}-${point}`}>{point}</li>
                ))}
              </ul>
            </div>
          )}
          {summary.tasks_or_dates.length > 0 && (
            <div>
              <h3 className="font-semibold">Dates and tasks mentioned</h3>
              <ul className="list-disc space-y-1 pl-5 text-base">
                {summary.tasks_or_dates.map((item, index) => (
                  <li key={`${index}-${item}`}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          {summary.unclear.length > 0 && (
            <div>
              <h3 className="font-semibold">Parts the summary was unsure about</h3>
              <ul className="list-disc space-y-1 pl-5 text-base">
                {summary.unclear.map((item, index) => (
                  <li key={`${index}-${item}`}>{item}</li>
                ))}
              </ul>
            </div>
          )}
          <p className="flex items-start gap-2 text-sm font-semibold">
            <TriangleAlert aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
            AI summaries can make mistakes. Check important details against the captions.
          </p>
        </div>
      )}
    </section>
  )
}
