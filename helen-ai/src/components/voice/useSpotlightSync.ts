import { useEffect, useMemo, useRef, useState } from 'react'
import {
  buildSpoken,
  charIndexToGroup,
  estimateTimings,
  groupAtElapsed,
  groupIndexForToken,
  groupTokens,
  tokenise,
} from '@/services/readAlong'
import type { GroupSize, SpokenToken, TokenGroup } from '@/services/readAlong'

export interface SentenceModel {
  index: number
  original: string
  spoken: string
  tokens: SpokenToken[]
  groups: TokenGroup[]
}

export interface SpotlightTarget {
  sentenceIndex: number
  groupIndex: number
  group: TokenGroup
}

export interface SpotlightSyncOptions {
  models: readonly SentenceModel[]
  segmentSentenceIndexes: readonly number[]
  segmentOffsets: readonly number[]
  activeSegment: number
  activeCharacter: number
  isSpeaking: boolean
  isPaused: boolean
  rate: number
}

/** Build one token/group model for every sentence the reader displays. */
export function buildSentenceModels(
  sentences: readonly string[],
  size: GroupSize
): SentenceModel[] {
  return sentences.map((original, index) => {
    const spoken = buildSpoken(tokenise(original))
    return {
      index,
      original,
      spoken: spoken.spoken,
      tokens: spoken.tokens,
      groups: groupTokens(spoken.tokens, size),
    }
  })
}

/**
 * Follow the real speech boundary events when the voice supplies them, and
 * fall back to estimated word timing after 1.5 seconds of silence. A later
 * boundary immediately replaces the estimate.
 */
export function useSpotlightSync(options: SpotlightSyncOptions): {
  active: SpotlightTarget | null
  approximate: boolean
} {
  const {
    models,
    segmentSentenceIndexes,
    segmentOffsets,
    activeSegment,
    activeCharacter,
    isSpeaking,
    isPaused,
    rate,
  } = options
  const [active, setActive] = useState<SpotlightTarget | null>(null)
  const [approximate, setApproximate] = useState(false)
  const activeRef = useRef<SpotlightTarget | null>(null)
  const activeKeyRef = useRef('')
  const segmentRef = useRef(-1)
  const segmentStartedRef = useRef(0)
  const lastBoundaryRef = useRef(0)
  const pausedAtRef = useRef<number | null>(null)
  const pausedTotalRef = useRef(0)

  const timingsBySentence = useMemo(
    () => models.map(model => estimateTimings(model.groups, rate)),
    [models, rate]
  )

  const publish = (target: SpotlightTarget, key: string) => {
    activeRef.current = target
    activeKeyRef.current = key
    setActive(target)
  }

  useEffect(() => {
    const segmentChanged = segmentRef.current !== activeSegment
    segmentRef.current = activeSegment
    if (segmentChanged || !isSpeaking) {
      segmentStartedRef.current = Date.now()
      lastBoundaryRef.current = Date.now()
      pausedAtRef.current = null
      pausedTotalRef.current = 0
    }
    setApproximate(false)

    if (activeSegment < 0 || !isSpeaking) {
      activeRef.current = null
      activeKeyRef.current = ''
      setActive(null)
      return
    }

    const sentenceIndex = segmentSentenceIndexes[activeSegment]
    if (sentenceIndex === undefined) return
    const model = models[sentenceIndex]
    if (!model || !model.groups.length) return

    const previous = activeRef.current
    const groupIndex =
      previous && previous.sentenceIndex === sentenceIndex
        ? groupIndexForToken(model.groups, previous.group.firstTokenIndex)
        : charIndexToGroup(model.groups, segmentOffsets[activeSegment] ?? 0)
    const group = model.groups[groupIndex]
    if (group) publish({ sentenceIndex, groupIndex, group }, `${sentenceIndex}:${groupIndex}`)
  }, [activeSegment, isSpeaking, models, segmentSentenceIndexes, segmentOffsets])

  useEffect(() => {
    if (activeSegment < 0 || activeCharacter < 0) return
    const sentenceIndex = segmentSentenceIndexes[activeSegment]
    if (sentenceIndex === undefined) return
    const model = models[sentenceIndex]
    if (!model || !model.groups.length) return
    const charIndex = (segmentOffsets[activeSegment] ?? 0) + activeCharacter
    const groupIndex = charIndexToGroup(model.groups, charIndex)
    const group = model.groups[groupIndex]
    if (!group) return

    lastBoundaryRef.current = Date.now()
    setApproximate(false)
    const key = `${sentenceIndex}:${groupIndex}`
    if (key !== activeKeyRef.current) publish({ sentenceIndex, groupIndex, group }, key)
  }, [activeCharacter, activeSegment, models, segmentOffsets, segmentSentenceIndexes])

  useEffect(() => {
    if (isPaused) {
      if (pausedAtRef.current === null) pausedAtRef.current = Date.now()
      return
    }
    if (pausedAtRef.current !== null) {
      pausedTotalRef.current += Date.now() - pausedAtRef.current
      pausedAtRef.current = null
      lastBoundaryRef.current = Date.now()
    }
  }, [isPaused])

  useEffect(() => {
    if (!isSpeaking || isPaused) return
    const timer = window.setInterval(() => {
      if (activeSegment < 0) return
      const sentenceIndex = segmentSentenceIndexes[activeSegment]
      if (sentenceIndex === undefined) return
      const model = models[sentenceIndex]
      const timings = timingsBySentence[sentenceIndex]
      if (!model || !timings) return
      const now = Date.now()
      if (now - lastBoundaryRef.current < 1500) return

      const paused = pausedAtRef.current === null ? 0 : now - pausedAtRef.current
      const elapsed = now - segmentStartedRef.current - pausedTotalRef.current - paused
      const startGroupIndex = charIndexToGroup(
        model.groups,
        segmentOffsets[activeSegment] ?? 0
      )
      const startMs = timings[startGroupIndex]?.startMs ?? 0
      const timing = groupAtElapsed(timings, startMs + elapsed)
      if (!timing) return
      const group = model.groups[timing.groupIndex]
      if (!group) return

      setApproximate(true)
      const key = `${sentenceIndex}:${timing.groupIndex}`
      if (key !== activeKeyRef.current) {
        publish({ sentenceIndex, groupIndex: timing.groupIndex, group }, key)
      }
    }, 250)
    return () => window.clearInterval(timer)
  }, [
    activeSegment,
    isSpeaking,
    isPaused,
    models,
    segmentOffsets,
    segmentSentenceIndexes,
    timingsBySentence,
  ])

  return { active, approximate }
}
