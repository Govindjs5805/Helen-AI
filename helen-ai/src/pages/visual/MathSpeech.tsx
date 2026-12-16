import { useEffect, useMemo, useState } from 'react'
import { MathCheckPanel } from '@/components/maths/MathCheckPanel'
import { useReadingTheme } from '@/context/ReadingThemeContext'
import { useTextToSpeech } from '@/hooks/useTextToSpeech'
import { checkMath } from '@/services/mathCheck'
import { describeMathCheck } from '@/services/mathCheckResult'
import { hasMathSymbols, looksLikeMath, speakMath } from '@/services/mathSpeech'

const EXAMPLES = [
  '3/4 + 0.5 = 1.25',
  '12 × 8 =',
  '2^3 ≤ 10',
  '50% of 80',
  '5! = 120',
  'x² + y² = z²',
]

export function MathSpeech() {
  const { preferences } = useReadingTheme()
  const speech = useTextToSpeech({
    rate: preferences.tts.rate,
    voice: preferences.tts.voice,
    pauseSeconds: preferences.tts.pause_seconds,
  })
  const [input, setInput] = useState('')
  const [message, setMessage] = useState('')
  const spoken = useMemo(() => speakMath(input), [input])
  const check = useMemo(() => checkMath(input), [input])
  const view = useMemo(() => describeMathCheck(input, check), [input, check])
  const detected = looksLikeMath(input)
  const symbols = hasMathSymbols(input)
  const showCheck = view !== null && (check?.kind !== 'unsupported' || symbols)

  useEffect(() => () => speech.stop(), [speech.stop])

  function chooseExample(example: string) {
    speech.stop()
    setMessage('')
    setInput(example)
  }

  function readAloud() {
    if (!spoken) return
    speech.speakSegments([spoken], { rate: preferences.tts.rate, voice: preferences.tts.voice })
  }

  function readResult() {
    if (!view) return
    speech.speakSegments(view.speech, {
      rate: preferences.tts.rate,
      voice: preferences.tts.voice,
    })
  }

  async function copyWords() {
    if (!spoken) return
    try {
      await navigator.clipboard.writeText(spoken)
      setMessage('Words copied.')
    } catch {
      setMessage('Copying is not available in this browser. Select the words and copy them manually.')
    }
  }

  function clear() {
    speech.stop()
    setInput('')
    setMessage('')
  }

  const status = !input.trim()
    ? 'Type or paste a calculation to check the answer and hear it in words.'
    : detected
      ? 'Maths detected. The check result shows the answer and how it works out.'
      : 'No maths detected. Ordinary hyphens, dates, and phone numbers are kept as written.'

  return (
    <section className="mx-auto w-full max-w-4xl space-y-6 text-text">
      <header className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted">Visual support</p>
        <h1 className="font-heading text-3xl font-bold sm:text-4xl">Maths helper</h1>
        <p className="max-w-2xl text-base text-muted">
          Check a calculation, see the working, and hear it read aloud. It also turns symbols such
          as +, −, ×, ÷, fractions, powers, and brackets into clear spoken words. This works
          offline and does not use AI.
        </p>
      </header>

      <div className="space-y-5 rounded-2xl border border-text/20 bg-surface p-5 sm:p-6">
        <label htmlFor="math-speech-input" className="block space-y-2 text-base font-semibold">
          <span>Calculation or equation</span>
          <textarea
            id="math-speech-input"
            value={input}
            onChange={event => {
              setInput(event.target.value)
              setMessage('')
            }}
            rows={4}
            maxLength={4000}
            placeholder="For example: 12 × 8 =, or 3/4 + 0.5 = 1.25"
            className="w-full resize-y rounded-xl border border-text/25 bg-background p-4 text-lg font-normal leading-relaxed text-text placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-describedby="math-speech-status"
          />
        </label>

        <p id="math-speech-status" className="rounded-xl border border-text/20 bg-background p-3 text-sm">
          {status}
          {input.trim() && !symbols && detected && (
            <span> A short subtraction such as 3-2 is also treated as maths.</span>
          )}
        </p>

        <div>
          <p className="text-sm font-semibold">Try an example</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {EXAMPLES.map(example => (
              <button
                key={example}
                type="button"
                onClick={() => chooseExample(example)}
                className="min-h-11 rounded-xl border border-text/25 bg-background px-3 py-2 text-sm font-medium text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                {example}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={readAloud}
            disabled={!spoken || !speech.supported}
            className="inline-flex min-h-14 items-center justify-center rounded-xl bg-primary px-6 py-3 text-lg font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            Read the words aloud
          </button>
          <button
            type="button"
            onClick={() => void copyWords()}
            disabled={!spoken}
            className="inline-flex min-h-12 items-center justify-center rounded-xl border border-primary px-4 py-2 font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            Copy words
          </button>
          <button
            type="button"
            onClick={clear}
            disabled={!input}
            className="inline-flex min-h-12 items-center justify-center rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            Clear
          </button>
        </div>

        {!speech.supported && (
          <p role="status" className="rounded-xl border border-text/20 bg-background p-4 text-base">
            Read-aloud is not supported in this browser. The words are still shown below.
          </p>
        )}

        {message && (
          <p role="status" aria-live="polite" className="rounded-xl border border-text/20 bg-background p-4 text-base">
            {message}
          </p>
        )}
      </div>

      {showCheck && view && (
        <MathCheckPanel view={view} canRead={speech.supported} onRead={readResult} />
      )}

      <section aria-labelledby="math-speech-result" className="space-y-3 rounded-2xl border border-text/20 bg-surface p-5 sm:p-6">
        <h2 id="math-speech-result" className="font-heading text-2xl font-bold">
          In words
        </h2>
        <p
          className={`min-h-24 whitespace-pre-line rounded-xl border p-5 text-xl leading-relaxed ${
            spoken ? 'border-primary/40 bg-primary/10' : 'border-text/15 bg-background text-muted'
          }`}
        >
          {spoken || 'Your words will appear here.'}
        </p>
        <details className="rounded-xl border border-text/20 bg-background p-4">
          <summary className="min-h-11 cursor-pointer font-semibold">What this tool understands</summary>
          <ul className="mt-3 list-disc space-y-1 pl-6 text-sm">
            <li>Checks a full statement such as 3/4 + 0.5 = 1.25 and says if it is correct.</li>
            <li>Fills in a missing answer, such as 12 × 8 =, and shows the working.</li>
            <li>Numbers, decimals, negative numbers, percentages, and factorials.</li>
            <li>Plus, minus, times, divided by, powers, brackets, and comparisons.</li>
            <li>Fractions such as 3/4, and square or cube symbols such as x².</li>
            <li>Letters and variables are read aloud, but cannot be checked automatically.</li>
            <li>Dates, phone numbers, and ordinary hyphenated words are left alone.</li>
          </ul>
        </details>
      </section>
    </section>
  )
}
