import { Copy, Download, Save, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { formatCaptionTime } from '@/services/captionBuffer'

export interface ConversationEntry {
  id: string
  who: 'them' | 'you'
  text: string
  seconds: number
}

export function formatConversationLog(entries: readonly ConversationEntry[]): string {
  return entries
    .map(entry => `${formatCaptionTime(entry.seconds)} ${entry.who === 'them' ? 'They said' : 'You said'}: ${entry.text}`)
    .join('\n')
}

interface ConversationLogProps {
  entries: readonly ConversationEntry[]
  noteSaving: boolean
  noteMessage: string
  onClear: () => void
  onClearSpeaker: (who: ConversationEntry['who']) => void
  onSaveNotes: () => void
  onStatus: (message: string) => void
}

const buttonClass =
  'inline-flex min-h-11 items-center gap-2 rounded-xl border border-text/25 bg-background px-3 py-2 text-sm font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60'

export function ConversationLog({
  entries,
  noteSaving,
  noteMessage,
  onClear,
  onClearSpeaker,
  onSaveNotes,
  onStatus,
}: ConversationLogProps) {
  const [confirmClear, setConfirmClear] = useState(false)
  const transcript = formatConversationLog(entries)
  const theirCount = entries.filter(entry => entry.who === 'them').length
  const yourCount = entries.filter(entry => entry.who === 'you').length

  async function copyLog() {
    if (!transcript.trim()) {
      onStatus('The conversation log is empty.')
      return
    }
    try {
      await navigator.clipboard.writeText(transcript)
      onStatus('Conversation log copied to the clipboard.')
    } catch {
      onStatus('Copying was blocked. Open the log and select the text instead.')
    }
  }

  function downloadLog() {
    if (!transcript.trim()) {
      onStatus('The conversation log is empty.')
      return
    }
    const blob = new Blob([transcript], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'conversation.txt'
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
    onStatus('Downloaded the conversation as a text file.')
  }

  return (
    <details className="rounded-2xl border border-text/20 bg-surface p-4 sm:p-5">
      <summary className="min-h-11 cursor-pointer text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
        Conversation log ({entries.length})
      </summary>

      <div className="mt-3 space-y-3">
        {entries.length === 0 ? (
          <p className="text-sm text-muted">Both sides of the conversation will appear here.</p>
        ) : (
          <ul className="max-h-80 space-y-2 overflow-y-auto rounded-xl border border-text/15 bg-background p-2">
            {entries.map(entry => (
              <li key={entry.id} className="rounded-lg px-2 py-1">
                <span className="mr-2 font-mono text-xs font-semibold text-muted">
                  {formatCaptionTime(entry.seconds)}
                </span>
                <span className="text-sm font-bold uppercase tracking-wide">
                  {entry.who === 'them' ? 'They said' : 'You said'}
                </span>
                <span className="mt-1 block text-base">{entry.text}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => void copyLog()} className={buttonClass}>
            <Copy aria-hidden="true" className="h-4 w-4" />
            Copy
          </button>
          <button type="button" onClick={downloadLog} className={buttonClass}>
            <Download aria-hidden="true" className="h-4 w-4" />
            Download .txt
          </button>
          <button
            type="button"
            onClick={onSaveNotes}
            disabled={noteSaving || entries.length === 0}
            className={buttonClass}
          >
            <Save aria-hidden="true" className="h-4 w-4" />
            {noteSaving ? 'Saving…' : 'Save to notes'}
          </button>
          <button
            type="button"
            onClick={() => {
              onClearSpeaker('them')
              onStatus('Removed their lines from the conversation log.')
            }}
            disabled={theirCount === 0}
            className={buttonClass}
          >
            <Trash2 aria-hidden="true" className="h-4 w-4" />
            Clear their lines
          </button>
          <button
            type="button"
            onClick={() => {
              onClearSpeaker('you')
              onStatus('Removed your lines from the conversation log.')
            }}
            disabled={yourCount === 0}
            className={buttonClass}
          >
            <Trash2 aria-hidden="true" className="h-4 w-4" />
            Clear my lines
          </button>
          {confirmClear ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setConfirmClear(false)
                  onClear()
                  onStatus('Conversation log cleared.')
                }}
                className={buttonClass}
              >
                <Trash2 aria-hidden="true" className="h-4 w-4" />
                Yes, clear the log
              </button>
              <button type="button" onClick={() => setConfirmClear(false)} className={buttonClass}>
                Keep the log
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              disabled={entries.length === 0}
              className={buttonClass}
            >
              <Trash2 aria-hidden="true" className="h-4 w-4" />
              Clear
            </button>
          )}
        </div>

        {noteMessage && <p className="text-sm font-semibold">{noteMessage}</p>}
      </div>
    </details>
  )
}
