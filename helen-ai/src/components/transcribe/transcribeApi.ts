import { apiBaseUrl } from '@/services/api'
import { supabase } from '@/services/supabase'
import type { TranscriptResult } from '@/services/subtitles'

function errorDetail(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return ''
  const detail = (payload as { detail?: unknown }).detail
  return typeof detail === 'string' ? detail : ''
}

export function messageForStatus(status: number, payload: unknown): string {
  const detail = errorDetail(payload)
  if (status === 401) return detail || 'Your session expired. Sign in again, then retry.'
  if (status === 403) return 'This tool is available only to students with a hearing impairment need.'
  if (status === 404) {
    return 'The running API does not have the transcription route yet. Restart the backend server so it loads the latest code, then try again.'
  }
  if (status === 422) return detail || 'That file cannot be transcribed. Choose a supported audio file and try again.'
  if (status === 429) {
    return detail || 'You have created 10 transcripts in 10 minutes. Wait a few minutes, then try again.'
  }
  if (status === 502 || status === 503) {
    return detail || 'The transcription service is unavailable right now. Please try again shortly.'
  }
  return detail || 'The recording could not be transcribed. Please try again.'
}

export function isTranscriptResult(value: unknown): value is TranscriptResult {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (typeof record.language !== 'string' || typeof record.summary !== 'string') return false
  if (!Array.isArray(record.segments) || !Array.isArray(record.key_points) || !Array.isArray(record.uncertain)) {
    return false
  }
  const segmentsOk = record.segments.every(segment => {
    if (!segment || typeof segment !== 'object') return false
    const item = segment as Record<string, unknown>
    return typeof item.start_seconds === 'number'
      && typeof item.text === 'string'
      && typeof item.is_sound_cue === 'boolean'
      && (item.speaker === null || item.speaker === undefined || typeof item.speaker === 'string')
  })
  return segmentsOk
    && record.key_points.every(point => typeof point === 'string')
    && record.uncertain.every(item => typeof item === 'string')
}

/** Send one section with an AbortController so Cancel really stops the request. */
export async function transcribeRequest(body: FormData, signal: AbortSignal): Promise<Response> {
  const { data: { session }, error } = await supabase.auth.getSession()
  if (error || !session?.access_token) {
    throw new Error('Your sign-in expired. Sign in again, then retry.')
  }
  try {
    return await fetch(`${apiBaseUrl}/ai/transcribe`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session.access_token}` },
      body,
      signal,
    })
  } catch (caught) {
    if (signal.aborted) throw caught
    throw new Error(`Cannot reach the transcription service at ${apiBaseUrl}. Start the backend, then retry.`)
  }
}
