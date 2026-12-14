import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { useReadingTheme } from '@/context/ReadingThemeContext'
import { useTextToSpeech } from '@/hooks/useTextToSpeech'
import { apiFetch } from '@/services/api'

type DescriptionMode = 'overview' | 'detailed' | 'text'
type DescriptionDetail = 'brief' | 'standard' | 'detailed'

interface DescriptionResult {
  summary: string
  details: string
  visible_text: string
  uncertainty: string
}

const MAX_IMAGE_BYTES = 4 * 1024 * 1024
const ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const MODE_OPTIONS: Array<{ value: DescriptionMode; label: string; hint: string }> = [
  { value: 'overview', label: 'Quick overview', hint: 'The main subject and layout.' },
  { value: 'detailed', label: 'Detailed description', hint: 'Objects, colours, positions, and relationships.' },
  { value: 'text', label: 'Read the text', hint: 'Focus on words, labels, and numbers in the image.' },
]

function splitSentences(text: string): string[] {
  return text.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g)?.map(part => part.trim()).filter(Boolean) ?? []
}

function isDescriptionResult(value: unknown): value is DescriptionResult {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return ['summary', 'details', 'visible_text', 'uncertainty'].every(
    key => typeof record[key] === 'string'
  )
}

function errorDetail(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const detail = (payload as { detail?: unknown }).detail
  return typeof detail === 'string' ? detail : ''
}

function messageForStatus(status: number, payload: unknown): string {
  const detail = errorDetail(payload)
  if (status === 401) return detail || 'Your session expired. Sign in again, then retry.'
  if (status === 403) return 'This tool is available only to students with a visual impairment need.'
  if (status === 413) return 'That image is larger than 4 MB. Choose a smaller image and try again.'
  if (status === 422) return detail || 'Choose a PNG, JPEG, or WebP image, then try again.'
  if (status === 502 || status === 503) {
    return 'The image describer is unavailable right now. Please try again shortly.'
  }
  return detail || 'The image could not be described. Please try again.'
}

export function DescribeImage() {
  const { preferences } = useReadingTheme()
  const speech = useTextToSpeech({
    rate: preferences.tts.rate,
    voice: preferences.tts.voice,
    pauseSeconds: preferences.tts.pause_seconds,
  })
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')
  const [mode, setMode] = useState<DescriptionMode>('overview')
  const [detail, setDetail] = useState<DescriptionDetail>('standard')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState<DescriptionResult | null>(null)
  const resultHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    }
  }, [previewUrl])

  useEffect(() => () => speech.stop(), [speech.stop])

  useEffect(() => {
    if (result) resultHeading.current?.focus()
  }, [result])

  function chooseFile(event: ChangeEvent<HTMLInputElement>) {
    const selected = event.target.files?.[0]
    setError('')
    setResult(null)
    speech.stop()
    if (!selected) {
      setFile(null)
      setPreviewUrl('')
      return
    }
    const hasAllowedExtension = /\.(png|jpe?g|webp)$/i.test(selected.name)
    const hasAllowedType = ACCEPTED_TYPES.includes(selected.type) || selected.type === 'image/jpg'
    if (!hasAllowedType && !(selected.type === '' && hasAllowedExtension)) {
      setFile(null)
      setPreviewUrl('')
      setError('Choose a PNG, JPEG, or WebP image.')
      return
    }
    if (selected.size > MAX_IMAGE_BYTES) {
      setFile(null)
      setPreviewUrl('')
      setError('That image is larger than 4 MB. Choose a smaller image.')
      return
    }
    setFile(selected)
    setPreviewUrl(URL.createObjectURL(selected))
  }

  async function describe(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file) {
      setError('Choose an image first.')
      return
    }
    setBusy(true)
    setError('')
    setResult(null)
    speech.stop()

    const body = new FormData()
    body.set('file', file)
    body.set('mode', mode)
    body.set('detail', detail)

    try {
      const response = await apiFetch('/ai/describe-image', { method: 'POST', body })
      const payload: unknown = await response.json().catch(() => null)
      if (!response.ok) {
        setError(messageForStatus(response.status, payload))
        return
      }
      if (!isDescriptionResult(payload)) {
        setError('The description came back in an unexpected format. Please try again.')
        return
      }
      setResult(payload)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The image could not be described.')
    } finally {
      setBusy(false)
    }
  }

  function read(label: string, text: string) {
    const sentences = splitSentences(text)
    if (!sentences.length) return
    speech.speakSegments([`${label}.`, ...sentences])
  }

  function readEverything() {
    if (!result) return
    const segments: string[] = []
    if (result.summary.trim()) segments.push('Summary.', ...splitSentences(result.summary))
    if (result.details.trim()) segments.push('Details.', ...splitSentences(result.details))
    if (result.visible_text.trim()) segments.push('Visible text.', ...splitSentences(result.visible_text))
    if (result.uncertainty.trim()) segments.push('Uncertainty.', ...splitSentences(result.uncertainty))
    if (segments.length) speech.speakSegments(segments)
  }

  function clearAll() {
    speech.stop()
    setFile(null)
    setPreviewUrl('')
    setResult(null)
    setError('')
  }

  return (
    <section className="mx-auto w-full max-w-4xl space-y-6 text-text">
      <header className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.16em] text-muted">Visual support</p>
        <h1 className="font-heading text-3xl font-bold sm:text-4xl">Describe an image</h1>
        <p className="max-w-2xl text-base text-muted">
          Choose a picture, chart, or diagram and hear what it shows. The image is sent for this
          description only and is not saved.
        </p>
      </header>

      <form onSubmit={describe} className="space-y-5 rounded-2xl border border-text/20 bg-surface p-5 sm:p-6">
        <label htmlFor="describe-image-file" className="block space-y-2 text-base font-semibold">
          <span>Image file</span>
          <input
            id="describe-image-file"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={chooseFile}
            className="block min-h-12 w-full cursor-pointer rounded-xl border border-text/25 bg-background px-3 py-2 text-sm font-normal text-text file:mr-4 file:min-h-10 file:cursor-pointer file:rounded-lg file:border-0 file:bg-primary file:px-4 file:py-2 file:font-semibold file:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            aria-describedby="describe-image-help"
          />
          <span id="describe-image-help" className="block text-sm font-normal text-muted">
            PNG, JPEG, or WebP. Maximum 4 MB.
          </span>
        </label>

        {previewUrl && (
          <div className="space-y-2">
            <img
              src={previewUrl}
              alt={file ? `Preview of ${file.name}` : 'Selected image preview'}
              className="max-h-72 w-auto max-w-full rounded-xl border border-text/20 object-contain"
            />
            {file && <p className="break-all text-sm text-muted">{file.name}</p>}
          </div>
        )}

        <fieldset className="space-y-3">
          <legend className="text-base font-semibold">What do you need?</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {MODE_OPTIONS.map(option => (
              <label
                key={option.value}
                className={`flex min-h-24 cursor-pointer flex-col gap-1 rounded-xl border p-4 focus-within:ring-2 focus-within:ring-primary ${
                  mode === option.value ? 'border-primary bg-primary/10' : 'border-text/20 bg-background'
                }`}
              >
                <span className="flex items-center gap-2 font-semibold">
                  <input
                    type="radio"
                    name="description-mode"
                    value={option.value}
                    checked={mode === option.value}
                    onChange={() => setMode(option.value)}
                    className="h-5 w-5 accent-primary"
                  />
                  {option.label}
                </span>
                <span className="text-sm text-muted">{option.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <label htmlFor="description-detail" className="block space-y-2 text-base font-semibold">
          <span>How much detail?</span>
          <select
            id="description-detail"
            value={detail}
            onChange={event => setDetail(event.target.value as DescriptionDetail)}
            className="min-h-12 w-full rounded-xl border border-text/25 bg-background px-3 py-2 font-normal text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <option value="brief">Brief</option>
            <option value="standard">Standard</option>
            <option value="detailed">Detailed</option>
          </select>
        </label>

        {error && (
          <p role="alert" className="rounded-xl border border-red-700/50 bg-background p-4 text-base text-text">
            {error}
          </p>
        )}

        <div className="flex flex-wrap gap-3">
          <button
            type="submit"
            disabled={busy || !file}
            className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy ? 'Describing…' : 'Describe this image'}
          </button>
          {(file || result) && (
            <button
              type="button"
              onClick={clearAll}
              className="inline-flex min-h-12 items-center justify-center rounded-xl border border-text/25 bg-background px-6 py-3 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Clear
            </button>
          )}
        </div>

        {busy && (
          <p role="status" aria-live="polite" className="text-base text-muted">
            Sending the image and preparing a description…
          </p>
        )}
      </form>

      {result && (
        <section aria-labelledby="description-result-heading" className="space-y-5 rounded-2xl border border-text/20 bg-surface p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <h2
              id="description-result-heading"
              ref={resultHeading}
              tabIndex={-1}
              className="font-heading text-2xl font-bold focus:outline-none"
            >
              Image description
            </h2>
            {speech.supported && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => read('Summary', result.summary)}
                  className="min-h-12 rounded-xl border border-primary px-4 py-2 font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Read summary
                </button>
                <button
                  type="button"
                  onClick={readEverything}
                  className="min-h-12 rounded-xl bg-primary px-4 py-2 font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  Read everything
                </button>
                {speech.isSpeaking && (
                  <button
                    type="button"
                    onClick={speech.stop}
                    className="min-h-12 rounded-xl border border-text/25 px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Stop reading
                  </button>
                )}
              </div>
            )}
          </div>

          {!speech.supported && (
            <p role="status" className="rounded-xl border border-text/20 bg-background p-4 text-base">
              Read-aloud is not supported in this browser. You can still read the description below.
            </p>
          )}

          <div className="space-y-2">
            <h3 className="font-heading text-xl font-bold">Summary</h3>
            <p className="text-lg leading-relaxed">{result.summary}</p>
          </div>

          {result.details.trim() && (
            <div className="space-y-2">
              <h3 className="font-heading text-xl font-bold">Details</h3>
              <p className="whitespace-pre-line text-base leading-relaxed">{result.details}</p>
            </div>
          )}

          {result.visible_text.trim() && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-heading text-xl font-bold">Visible text</h3>
                {speech.supported && (
                  <button
                    type="button"
                    onClick={() => read('Visible text', result.visible_text)}
                    className="min-h-11 rounded-xl border border-primary px-3 py-2 text-sm font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    Read text
                  </button>
                )}
              </div>
              <p className="whitespace-pre-line text-base leading-relaxed">{result.visible_text}</p>
            </div>
          )}

          {result.uncertainty.trim() && (
            <div className="space-y-2 rounded-xl border border-text/25 bg-background p-4">
              <h3 className="font-heading text-lg font-bold">What is uncertain</h3>
              <p className="text-base leading-relaxed">{result.uncertainty}</p>
            </div>
          )}
        </section>
      )}
    </section>
  )
}
