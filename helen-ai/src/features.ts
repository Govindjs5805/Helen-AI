import {
  AudioLines,
  Calculator,
  Captions,
  Image,
  MessagesSquare,
  Volume2,
  type LucideIcon,
} from 'lucide-react'
import type { AccessibilityNeedType } from '@/types'

export type StudentFeatureId =
  | 'describe-image'
  | 'voice-reader'
  | 'math-speech'
  | 'transcribe'
  | 'live-captions'
  | 'conversation'

export interface StudentFeature {
  id: StudentFeatureId
  path: string
  label: string
  shortLabel: string
  description: string
  needs: readonly AccessibilityNeedType[]
  icon: LucideIcon
}

/**
 * Student-only tools that are gated by an accessibility need. Keep this list
 * as the single source of truth for navigation and route guards.
 */
export const STUDENT_FEATURES: readonly StudentFeature[] = [
  {
    id: 'describe-image',
    path: '/describe-image',
    label: 'Describe an image',
    shortLabel: 'Describe',
    description: 'Hear a spoken description of a picture, chart, or diagram.',
    needs: ['visual_impairment'],
    icon: Image,
  },
  {
    id: 'voice-reader',
    path: '/voice-reader',
    label: 'Read along',
    shortLabel: 'Read',
    description: 'Listen to pasted text or a plain-text file with enlarged highlighted words.',
    needs: ['visual_impairment'],
    icon: Volume2,
  },
  {
    id: 'math-speech',
    path: '/math-speech',
    label: 'Maths helper',
    shortLabel: 'Maths',
    description: 'Check calculations, see the working, and hear maths read aloud.',
    needs: ['visual_impairment'],
    icon: Calculator,
  },
  {
    id: 'transcribe',
    path: '/transcribe',
    label: 'Audio and video to text',
    shortLabel: 'Transcribe',
    description: 'Turn a recording into a timestamped transcript, summary, and subtitle files.',
    needs: ['hearing_impairment'],
    icon: AudioLines,
  },
  {
    id: 'live-captions',
    path: '/live-captions',
    label: 'Live captions',
    shortLabel: 'Captions',
    description: 'Follow a speaker in real time with large captions, history, and keyword alerts.',
    needs: ['hearing_impairment'],
    icon: Captions,
  },
  {
    id: 'conversation',
    path: '/conversation',
    label: 'Conversation mode',
    shortLabel: 'Converse',
    description: 'Talk with a hearing person: their speech as captions, your reply as text and speech.',
    needs: ['hearing_impairment'],
    icon: MessagesSquare,
  },
]

/**
 * A student gets a feature when at least one of their needs matches. This
 * keeps visual-impairment tools available to students who also have another
 * need, while never exposing them to students without a visual need.
 */
export function featuresFor(needs: readonly AccessibilityNeedType[]): StudentFeature[] {
  if (needs.length === 0) return []
  const needSet = new Set(needs)
  return STUDENT_FEATURES.filter(feature => feature.needs.some(need => needSet.has(need)))
}

export function featureForPath(path: string): StudentFeature | undefined {
  return STUDENT_FEATURES.find(feature => feature.path === path)
}
