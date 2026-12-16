import { Copy, Download, Pause, Play, Save, Trash2 } from 'lucide-react'
import { useState } from 'react'

interface SessionToolsProps {
  transcript: string
  paused: boolean
  canPause: boolean
  noteSaving: boolean
  noteMessage: string
  onPause: () => void
  onResume: () => void
  onClear: () => void
  onSaveNotes: () => void
  onStatus: (message: string) => void
}

const buttonClass =
  'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-text/25 bg-background px-4 py-2 font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60'

export function SessionTools({
  transcript,
  paused,
  canPause,
  noteSaving,
  noteMessage,
  onPause,
  onResume,
  onClear,
  onSaveNotes,
  onStatus,
}: SessionToolsProps) {
  const [confirmClear, setConfirmClear] = useState(false)

  async function copyTranscript() {
    if (!transcript.trim()) {
      onStatus('There is nothing to copy yet.')
      return
    }
    try {
      await navigator.clipboard.writeText(transcript)
      onStatus('Transcript copied to the clipboard.')
    } catch {
      onStatus('Copying was blocked. Select the history text and copy it manually.')
    }
  }

  function downloadTranscript() {
    if (!transcript.trim()) {
      onStatus('There is nothing to download yet.')
      return
    }
    const blob = new Blob([transcript], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'live-captions.txt'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    onStatus('Downloaded the transcript as a text file.')
  }

  return (
    <section aria-labelledby="session-tools-heading" className="space-y-3 rounded-2xl border border-text/20 bg-surface p-4 sm:p-5">
      <h2 id="session-tools-heading" className="font-heading text-xl font-bold">Session tools</h2>
      <div className="flex flex-wrap gap-2">
        {paused ? (
          <button type="button" onClick={onResume} disabled={!canPause} className={buttonClass}>
            <Play aria-hidden="true" className="h-4 w-4" />
            Resume
          </button>
        ) : (
          <button type="button" onClick={onPause} disabled={!canPause} className={buttonClass}>
            <Pause aria-hidden="true" className="h-4 w-4" />
            Pause
          </button>
        )}
        <button type="button" onClick={() => void copyTranscript()} className={buttonClass}>
          <Copy aria-hidden="true" className="h-4 w-4" />
          Copy transcript
        </button>
        <button type="button" onClick={downloadTranscript} className={buttonClass}>
          <Download aria-hidden="true" className="h-4 w-4" />
          Download .txt
        </button>
        <button
          type="button"
          onClick={onSaveNotes}
          disabled={noteSaving || !transcript.trim()}
          className={buttonClass}
        >
          <Save aria-hidden="true" className="h-4 w-4" />
          {noteSaving ? 'Saving…' : 'Save to notes'}
        </button>
        {confirmClear ? (
          <>
            <button
              type="button"
              onClick={() => {
                setConfirmClear(false)
                onClear()
                onStatus('Cleared the captions.')
              }}
              className={buttonClass}
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" />
              Yes, clear everything
            </button>
            <button type="button" onClick={() => setConfirmClear(false)} className={buttonClass}>
              Keep captions
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirmClear(true)} className={buttonClass}>
            <Trash2 aria-hidden="true" className="h-4 w-4" />
            Clear
          </button>
        )}
      </div>
      {noteMessage && <p className="text-sm font-semibold">{noteMessage}</p>}
    </section>
  )
}
