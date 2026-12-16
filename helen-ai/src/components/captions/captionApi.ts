import { apiBaseUrl } from '@/services/api'
import { supabase } from '@/services/supabase'

export interface CaptionSummary {
  summary: string
  key_points: string[]
  tasks_or_dates: string[]
  unclear: string[]
}

function detailOf(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const detail = (payload as { detail?: unknown }).detail
  return typeof detail === 'string' ? detail : ''
}

export function isCaptionSummary(value: unknown): value is CaptionSummary {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (typeof record.summary !== 'string') return false
  const lists = [record.key_points, record.tasks_or_dates, record.unclear]
  return lists.every(list =>
    Array.isArray(list) && list.every(item => typeof item === 'string')
  )
}

export function captionSummaryError(status: number, payload: unknown): string {
  const detail = detailOf(payload)
  if (status === 401) return detail || 'Your session expired. Sign in again, then try the summary again.'
  if (status === 403) return 'This summary is available only to students with a hearing impairment need.'
  if (status === 422) return detail || 'The transcript is too short to summarise. Add a few more lines and try again.'
  if (status === 429) return detail || 'You have used 10 summaries in 10 minutes. Wait a few minutes, then try again.'
  if (status === 502 || status === 503) {
    return detail || 'The summary service is unavailable right now. Please try again shortly.'
  }
  return detail || 'The transcript could not be summarised. Please try again.'
}

/** One optional Gemini call. The transcript text is the only thing sent. */
export async function requestCaptionSummary(
  transcript: string,
  language: string,
): Promise<CaptionSummary> {
  const { data: { session }, error } = await supabase.auth.getSession()
  if (error || !session?.access_token) {
    throw new Error('Your sign-in expired. Sign in again, then try the summary again.')
  }
  let response: Response
  try {
    response = await fetch(`${apiBaseUrl}/ai/caption-summary`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ transcript, language }),
    })
  } catch {
    throw new Error(`Cannot reach the summary service at ${apiBaseUrl}. Start the backend, then try again.`)
  }
  const payload: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new Error(captionSummaryError(response.status, payload))
  if (!isCaptionSummary(payload)) {
    throw new Error('The summary came back in an unexpected format. Please try again.')
  }
  return payload
}
