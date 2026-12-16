import { ArrowDown, ArrowUp, Pencil, Plus, RotateCcw, Send, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'

export const DEFAULT_QUICK_REPLIES: readonly string[] = [
  'Please repeat that',
  'Please speak slower',
  'I am deaf, please face me when you talk',
  'Can you write that down?',
  'Yes',
  'No',
  'Thank you',
]

export const MAX_QUICK_REPLIES = 20
const MAX_REPLY_LENGTH = 80
const STORAGE_KEY = 'helen-ai:quick-replies'

export function loadQuickReplies(): string[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return [...DEFAULT_QUICK_REPLIES]
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return [...DEFAULT_QUICK_REPLIES]
    const cleaned = parsed
      .filter((item): item is string => typeof item === 'string')
      .map(item => item.replace(/\s+/g, ' ').trim().slice(0, MAX_REPLY_LENGTH))
      .filter(Boolean)
      .slice(0, MAX_QUICK_REPLIES)
    return cleaned.length > 0 ? cleaned : [...DEFAULT_QUICK_REPLIES]
  } catch {
    return [...DEFAULT_QUICK_REPLIES]
  }
}

export function saveQuickReplies(replies: readonly string[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(replies))
  } catch {
    // Private mode should not stop quick replies from working this session.
  }
}

interface QuickRepliesProps {
  replies: readonly string[]
  onChange: (replies: string[]) => void
  onSend: (text: string) => void
}

const smallButton =
  'inline-flex min-h-11 items-center gap-1 rounded-lg border border-text/25 bg-background px-3 py-2 text-sm font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50'

export function QuickReplies({ replies, onChange, onSend }: QuickRepliesProps) {
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState<number | null>(null)
  const [editText, setEditText] = useState('')
  const [note, setNote] = useState('')

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const clean = draft.replace(/\s+/g, ' ').trim().slice(0, MAX_REPLY_LENGTH)
    if (!clean) return
    if (replies.length >= MAX_QUICK_REPLIES) {
      setNote(`You can keep up to ${MAX_QUICK_REPLIES} quick replies. Delete one first.`)
      return
    }
    onChange([...replies, clean])
    setDraft('')
    setNote('')
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction
    if (target < 0 || target >= replies.length) return
    const next = [...replies]
    const [item] = next.splice(index, 1)
    next.splice(target, 0, item)
    onChange(next)
  }

  function saveEdit(index: number) {
    const clean = editText.replace(/\s+/g, ' ').trim().slice(0, MAX_REPLY_LENGTH)
    if (!clean) {
      setNote('A quick reply needs some words.')
      return
    }
    const next = [...replies]
    next[index] = clean
    onChange(next)
    setEditing(null)
    setEditText('')
    setNote('')
  }

  function remove(index: number) {
    onChange(replies.filter((_, position) => position !== index))
    if (editing === index) setEditing(null)
  }

  return (
    <section aria-labelledby="quick-replies-heading" className="space-y-3 rounded-2xl border border-text/20 bg-surface p-4 sm:p-5">
      <h2 id="quick-replies-heading" className="font-heading text-xl font-bold">Quick replies</h2>
      <p className="text-sm text-muted">
        One tap shows the words in large text and reads them aloud.
      </p>
      <ul className="flex flex-wrap gap-2">
        {replies.map(reply => (
          <li key={reply}>
            <button
              type="button"
              onClick={() => onSend(reply)}
              className="inline-flex min-h-12 items-center gap-2 rounded-full border-2 border-text/30 bg-background px-4 py-2 text-base font-semibold text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Send aria-hidden="true" className="h-4 w-4" />
              {reply}
            </button>
          </li>
        ))}
      </ul>

      <details className="rounded-xl border border-text/20 bg-background p-3">
        <summary className="min-h-11 cursor-pointer text-base font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          Edit quick replies
        </summary>
        <div className="mt-3 space-y-3">
          <form onSubmit={add} className="flex flex-wrap gap-2">
            <label htmlFor="quick-reply-new" className="sr-only">New quick reply</label>
            <input
              id="quick-reply-new"
              value={draft}
              maxLength={MAX_REPLY_LENGTH}
              onChange={event => setDraft(event.target.value)}
              placeholder="For example, Please write it down"
              className="min-h-12 min-w-0 flex-1 rounded-xl border border-text/25 bg-background px-3 py-2 text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            />
            <button type="submit" className={smallButton}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              Add
            </button>
          </form>

          {note && <p role="alert" className="text-sm font-semibold">{note}</p>}

          <ul className="space-y-2">
            {replies.map((reply, index) => (
              <li key={`${reply}-${index}`} className="rounded-lg border border-text/15 p-2">
                {editing === index ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <label htmlFor={`quick-reply-edit-${index}`} className="sr-only">
                      Edit quick reply {index + 1}
                    </label>
                    <input
                      id={`quick-reply-edit-${index}`}
                      value={editText}
                      maxLength={MAX_REPLY_LENGTH}
                      onChange={event => setEditText(event.target.value)}
                      className="min-h-11 min-w-0 flex-1 rounded-lg border border-text/25 bg-background px-3 py-2 text-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    />
                    <button type="button" onClick={() => saveEdit(index)} className={smallButton}>
                      Save
                    </button>
                    <button type="button" onClick={() => setEditing(null)} className={smallButton}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-base">{reply}</span>
                    <span className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => { setEditing(index); setEditText(reply) }}
                        className={smallButton}
                        aria-label={`Edit ${reply}`}
                      >
                        <Pencil aria-hidden="true" className="h-4 w-4" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => move(index, -1)}
                        disabled={index === 0}
                        className={smallButton}
                        aria-label={`Move ${reply} up`}
                      >
                        <ArrowUp aria-hidden="true" className="h-4 w-4" />
                        Up
                      </button>
                      <button
                        type="button"
                        onClick={() => move(index, 1)}
                        disabled={index === replies.length - 1}
                        className={smallButton}
                        aria-label={`Move ${reply} down`}
                      >
                        <ArrowDown aria-hidden="true" className="h-4 w-4" />
                        Down
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(index)}
                        className={smallButton}
                        aria-label={`Delete ${reply}`}
                      >
                        <Trash2 aria-hidden="true" className="h-4 w-4" />
                        Delete
                      </button>
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>

          <button
            type="button"
            onClick={() => { onChange([...DEFAULT_QUICK_REPLIES]); setEditing(null); setNote('') }}
            className={smallButton}
          >
            <RotateCcw aria-hidden="true" className="h-4 w-4" />
            Restore defaults
          </button>
        </div>
      </details>
    </section>
  )
}
