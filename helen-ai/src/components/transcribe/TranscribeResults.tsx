import { TranscriptActions } from '@/components/transcribe/TranscriptActions'
import { TranscriptList } from '@/components/transcribe/TranscriptList'
import { TranscriptPlayer } from '@/components/transcribe/TranscriptPlayer'
import { TranscriptSettingsPanel, type TranscriptDisplaySettings } from '@/components/transcribe/TranscriptSettings'
import { TranscriptSummaryCard } from '@/components/transcribe/TranscriptSummaryCard'
import type { AudioSection } from '@/services/audioPrep'
import { cueText, type TranscriptResult, type TranscriptSegment } from '@/services/subtitles'

export interface TranscriptEntry {
  section: AudioSection
  result: TranscriptResult
}

interface TranscribeResultsProps {
  file: File
  objectUrl: string
  isVideo: boolean
  entries: TranscriptEntry[]
  segments: TranscriptSegment[]
  text: string
  currentTime: number
  settings: TranscriptDisplaySettings
  reducedMotion: boolean
  moreRemaining: boolean
  busy: boolean
  savingNote: boolean
  noteMessage: string
  onTimeUpdate: (seconds: number) => void
  onSettingsChange: (settings: TranscriptDisplaySettings) => void
  onSeek: (seconds: number) => void
  onTranscribeNext: () => void
  onSaveToNotes: () => void
  onStatus: (message: string) => void
  registerMedia: (element: HTMLMediaElement | null) => void
}

export function TranscribeResults({
  file,
  objectUrl,
  isVideo,
  entries,
  segments,
  text,
  currentTime,
  settings,
  reducedMotion,
  moreRemaining,
  busy,
  savingNote,
  noteMessage,
  onTimeUpdate,
  onSettingsChange,
  onSeek,
  onTranscribeNext,
  onSaveToNotes,
  onStatus,
  registerMedia,
}: TranscribeResultsProps) {
  let activeSegment: TranscriptSegment | null = null
  for (const segment of segments) {
    if (segment.start_seconds <= currentTime + 0.15) activeSegment = segment
  }

  return (
    <>
      <TranscriptPlayer
        src={objectUrl}
        isVideo={isVideo}
        currentText={activeSegment ? cueText(activeSegment) : ''}
        onTimeUpdate={onTimeUpdate}
        onEnded={() => undefined}
        registerMedia={registerMedia}
      />
      <TranscriptSettingsPanel settings={settings} onChange={onSettingsChange} />
      {entries.length > 0 && (
        <>
          <TranscriptList
            segments={segments}
            settings={settings}
            currentTime={currentTime}
            reducedMotion={reducedMotion}
            onSeek={onSeek}
          />
          {entries.map((entry, index) => (
            <TranscriptSummaryCard
              key={`${entry.section.startSeconds}-${index}`}
              result={entry.result}
              partNumber={index + 1}
              startSeconds={entry.section.startSeconds}
            />
          ))}
          <TranscriptActions
            segments={segments}
            text={text}
            fileBaseName={file.name}
            savingNote={savingNote}
            noteMessage={noteMessage}
            onSaveToNotes={onSaveToNotes}
            onStatus={onStatus}
          />
        </>
      )}
      {moreRemaining && (
        <button
          type="button"
          onClick={onTranscribeNext}
          disabled={busy}
          className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-6 py-3 font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-60"
        >
          Transcribe next 5 minutes
        </button>
      )}
    </>
  )
}
