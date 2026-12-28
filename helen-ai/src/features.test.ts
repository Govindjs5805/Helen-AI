import { describe, expect, it } from 'vitest'
import { STUDENT_FEATURES, featureForPath, featuresFor } from './features'

describe('student feature registry', () => {
  it('offers all three visual tools to a visual-impairment student', () => {
    const features = featuresFor(['visual_impairment'])
    expect(features.map(feature => feature.path)).toEqual([
      '/describe-image',
      '/voice-reader',
      '/math-speech',
    ])
  })

  it('keeps the tools when another need is present too', () => {
    expect(featuresFor(['adhd', 'visual_impairment', 'dyslexia'])).toHaveLength(3)
  })

  it('does not offer the tools to a student without a visual need', () => {
    expect(featuresFor(['adhd', 'dyslexia'])).toEqual([])
  })

  it('does not offer the tools when there are no needs', () => {
    expect(featuresFor([])).toEqual([])
  })

  it('offers the hearing tools to a hearing-impairment student', () => {
    const features = featuresFor(['hearing_impairment'])
    expect(features.map(feature => feature.path)).toEqual([
      '/transcribe',
      '/live-captions',
      '/conversation',
    ])
  })

  it('keeps the hearing tools when another need is present too', () => {
    expect(featuresFor(['adhd', 'hearing_impairment'])).toHaveLength(3)
  })

  it('does not offer the hearing tools without a hearing need', () => {
    const paths = featuresFor(['visual_impairment', 'dyslexia']).map(feature => feature.path)
    expect(paths).not.toContain('/transcribe')
    expect(paths).not.toContain('/live-captions')
    expect(paths).not.toContain('/conversation')
  })

  it('offers all six tools when both hearing and visual needs are present', () => {
    const features = featuresFor(['hearing_impairment', 'visual_impairment'])
    expect(features.map(feature => feature.path)).toEqual([
      '/describe-image',
      '/voice-reader',
      '/math-speech',
      '/transcribe',
      '/live-captions',
      '/conversation',
    ])
  })

  it('gates each feature by its own accessibility need', () => {
    const needsByPath = new Map(STUDENT_FEATURES.map(feature => [feature.path, feature.needs]))
    expect(needsByPath.get('/describe-image')).toEqual(['visual_impairment'])
    expect(needsByPath.get('/voice-reader')).toEqual(['visual_impairment'])
    expect(needsByPath.get('/math-speech')).toEqual(['visual_impairment'])
    expect(needsByPath.get('/transcribe')).toEqual(['hearing_impairment'])
    expect(needsByPath.get('/live-captions')).toEqual(['hearing_impairment'])
    expect(needsByPath.get('/conversation')).toEqual(['hearing_impairment'])
  })

  it('resolves a feature from its path', () => {
    expect(featureForPath('/voice-reader')?.label).toBe('Read along')
    expect(featureForPath('/transcribe')?.label).toBe('Audio and video to text')
    expect(featureForPath('/live-captions')?.label).toBe('Live captions')
    expect(featureForPath('/conversation')?.label).toBe('Conversation mode')
    expect(featureForPath('/dashboard')).toBeUndefined()
  })
})
