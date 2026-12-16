import { FileAudio, Film } from 'lucide-react'
import type { ChangeEvent, DragEvent } from 'react'
import { sectionCount, type PreparedAudio } from '@/services/audioPrep'

const LANGUAGE_OPTIONS = [
  { value: 'auto', label: 'Detect the language automatically' },
  { value: 'en', label: 'English' },
  { value: 'hi', label: 'Hindi' },
  { value: 'ml', label: 'Malayalam' },
  { value: 'ta', label: 'Tamil' },
  { value: 'te', label: 'Telugu' },
  { value: 'kn', label: 'Kannada' },
]

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return 'Unknown'
  return `${Math.floor(seconds / 60)}m ${String(Math.round(seconds % 60)).padStart(2, '0')}s`
}

interface TranscribeSourcePanelProps {
  file: File | null
  prepared: PreparedAudio | null
  preparing: boolean
  busy: boolean
  language: string
  startMinute: string
  entriesCount: number
  requestsUsed: number
  progress: number
  status: string
  error: string
  canRetry: boolean
  onChooseFile: (event: ChangeEvent<HTMLInputElement>) => void
  onDrop: (event: DragEvent<HTMLDivElement>) => void
  onSubmit: () => void
  onLanguageChange: (value: string) => void
  onStartMinuteChange: (value: string) => void
  onCancel: () => void
  onClear: () => void
  onRetry: () => void
}

export function TranscribeSourcePanel({
  file,
  prepared,
  preparing,
  busy,
  language,
  startMinute,
  entriesCount,
  requestsUsed,
  progress,
  status,
  error,
  canRetry,
  onChooseFile,
  onDrop,
  onSubmit,
  onLanguageChange,
  onStartMinuteChange,
  onCancel,
  onClear,
  onRetry,
}: TranscribeSourcePanelProps) {
  const startDisabled = !prepared || prepared.isFallback || busy

  return (
    <form
      onSubmit={event => { event.preventDefault(); onSubmit() }}
      className="space-y-5 rounded-2xl border border-text/20 bg-surface p-5 sm:p-6"
    >
      <div
        onDragOver={event => event.preventDefault()}
        onDrop={onDrop}
        className="rounded-xl border-2 border-dashed border-text/30 bg-background p-4"
      >
        <label htmlFor="transcribe-file" className="block space-y-2 text-base font-semibold">
          <span className="flex items-center gap-2">
            <FileAudio aria-hidden="true" className="h-5 w-5" />
            Audio or video file
          </span>
          <input
            id="transcribe-file"
            type="file"
            accept="audio/*,video/*,.wav,.mp3,.m4a,.aac,.ogg,.oga,.webm,.flac,.mp4,.mov"
            onChange={onChooseFile}
            disabled={busy || preparing}
            className="block min-h-12 w-full cursor-pointer rounded-xl border border-text/25 bg-background px-3 py-2 text-sm font-normal text-text file:mr-4 file:min-h-10 file:cursor-pointer file:rounded-lg file:border-0 file:bg-primary file:px-4 file:py-2 file:font-semibold file:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
            aria-describedby="transcribe-file-help"
          />
          <span id="transcribe-file-help" className="block text-sm font-normal text-muted">
            WAV, MP3, M4A, AAC, OGG, WebM, FLAC, MP4, or MOV. You can also drop a file here.
            Videos up to 300 MB are converted in your browser.
          </span>
        </label>
      </div>

      {file && (
        <dl className="grid gap-2 rounded-xl border border-text/20 bg-background p-3 text-sm sm:grid-cols-2">
          <div><dt className="font-semibold">File</dt><dd className="break-all">{file.name}</dd></div>
          <div><dt className="font-semibold">Size</dt><dd>{formatBytes(file.size)}</dd></div>
          <div>
            <dt className="font-semibold">Duration</dt>
            <dd>{prepared ? formatDuration(prepared.durationSeconds) : 'Checking…'}</dd>
          </div>
          <div>
            <dt className="font-semibold">Parts</dt>
            <dd>{prepared ? (prepared.isFallback ? '1 (sent whole)' : sectionCount(prepared.durationSeconds) || 1) : '…'}</dd>
          </div>
        </dl>
      )}

      <label htmlFor="transcribe-language" className="block space-y-2 text-base font-semibold">
        <span>Spoken language</span>
        <select
          id="transcribe-language"
          value={language}
          onChange={event => onLanguageChange(event.target.value)}
          className="min-h-12 w-full rounded-xl border border-text/25 bg-background px-3 py-2 font-normal text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          {LANGUAGE_OPTIONS.map(option => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <span className="block text-sm font-normal text-muted">
          Speech is transcribed in the spoken language. It is never translated.
        </span>
      </label>

      <label htmlFor="transcribe-start" className="block space-y-2 text-base font-semibold">
        <span>Start at minute</span>
        <input
          id="transcribe-start"
          type="number"
          min={0}
          step={1}
          inputMode="numeric"
          value={startMinute}
          onChange={event => onStartMinuteChange(event.target.value)}
          disabled={startDisabled}
          className="min-h-12 w-full rounded-xl border border-text/25 bg-background px-3 py-2 font-normal text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
        />
        <span className="block text-sm font-normal text-muted">
          Each request covers up to 5 minutes. Use 0 to start at the beginning.
        </span>
      </label>

      {prepared && (
        <p className="rounded-xl border border-text/20 bg-background p-3 text-sm">
          <Film aria-hidden="true" className="mr-2 inline h-4 w-4 align-[-2px]" />
          {prepared.isVideo ? 'Video' : 'Audio'} ready. Only the selected part is sent, and it is
          held in memory for this request only.
        </p>
      )}

      {error && (
        <div role="alert" className="space-y-3 rounded-xl border border-red-700/50 bg-background p-4 text-base">
          <p>{error}</p>
          {canRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex min-h-12 items-center rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Try again
            </button>
          )}
        </div>
      )}

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3 text-sm font-semibold">
          <span>Progress</span>
          <span>{progress}%</span>
        </div>
        <progress
          id="transcribe-progress"
          aria-label="Transcription progress"
          max={100}
          value={progress}
          className="h-3 w-full overflow-hidden rounded-full accent-primary"
        >
          {progress}%
        </progress>
        <p role="status" aria-live="polite" className="text-base text-muted">
          {status || 'Ready when you are.'}
        </p>
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          type="submit"
          disabled={busy || preparing || !file || !prepared || (prepared.isFallback && entriesCount > 0)}
          className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          {busy ? 'Creating transcript…' : 'Create transcript'}
        </button>
        {busy && (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex min-h-12 items-center justify-center rounded-xl border border-text/25 bg-background px-6 py-3 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Cancel
          </button>
        )}
        {(file || entriesCount > 0) && !busy && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex min-h-12 items-center justify-center rounded-xl border border-text/25 bg-background px-6 py-3 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            Clear
          </button>
        )}
      </div>

      <p className="text-sm text-muted">
        Requests used in this session: {requestsUsed}. The limit is 10 every 10 minutes.
      </p>
    </form>
  )
}
