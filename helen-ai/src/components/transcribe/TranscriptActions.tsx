import { ClipboardCopy, Download, NotebookPen } from 'lucide-react'
import { toSrt, toTxt, toVtt, type TranscriptSegment } from '@/services/subtitles'

interface TranscriptActionsProps {
  segments: readonly TranscriptSegment[]
  text: string
  fileBaseName: string
  savingNote: boolean
  noteMessage: string
  onSaveToNotes: () => void
  onStatus: (message: string) => void
}

function safeBaseName(name: string): string {
  return name.replace(/\.[^.]+$/, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'transcript'
}

export function TranscriptActions({
  segments,
  text,
  fileBaseName,
  savingNote,
  noteMessage,
  onSaveToNotes,
  onStatus,
}: TranscriptActionsProps) {
  function download(extension: string, content: string, mimeType: string) {
    const filename = `${safeBaseName(fileBaseName)}.${extension}`
    const blob = new Blob([content], { type: mimeType })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    onStatus(`Downloaded ${filename}.`)
  }

  async function copyTranscript() {
    try {
      if (!navigator.clipboard) throw new Error('Clipboard is unavailable.')
      await navigator.clipboard.writeText(text)
      onStatus('Transcript copied to the clipboard.')
    } catch {
      onStatus('Copy did not work in this browser. Select the transcript text and copy it manually.')
    }
  }

  return (
    <section
      aria-labelledby="transcript-actions-heading"
      className="space-y-3 rounded-2xl border border-text/20 bg-surface p-4 sm:p-5"
    >
      <h2 id="transcript-actions-heading" className="font-heading text-xl font-bold">
        Save or share this transcript
      </h2>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => download('srt', toSrt(segments), 'application/x-subrip')}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-primary px-4 py-2 font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Download aria-hidden="true" className="h-5 w-5" />
          Subtitles (.srt)
        </button>
        <button
          type="button"
          onClick={() => download('vtt', toVtt(segments), 'text/vtt')}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-primary px-4 py-2 font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Download aria-hidden="true" className="h-5 w-5" />
          Subtitles (.vtt)
        </button>
        <button
          type="button"
          onClick={() => download('txt', toTxt(segments), 'text/plain')}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Download aria-hidden="true" className="h-5 w-5" />
          Text (.txt)
        </button>
        <button
          type="button"
          onClick={() => void copyTranscript()}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <ClipboardCopy aria-hidden="true" className="h-5 w-5" />
          Copy transcript
        </button>
        <button
          type="button"
          onClick={onSaveToNotes}
          disabled={savingNote}
          className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-primary px-4 py-2 font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          <NotebookPen aria-hidden="true" className="h-5 w-5" />
          {savingNote ? 'Saving…' : 'Save to notes'}
        </button>
      </div>
      {noteMessage && <p className="text-sm text-muted">{noteMessage}</p>}
    </section>
  )
}
