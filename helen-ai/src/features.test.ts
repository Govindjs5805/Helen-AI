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

  it('uses visual_impairment as the only registry gate', () => {
    for (const feature of STUDENT_FEATURES) {
      expect(feature.needs).toEqual(['visual_impairment'])
    }
  })

  it('resolves a feature from its path', () => {
    expect(featureForPath('/voice-reader')?.label).toBe('Voice reader')
    expect(featureForPath('/dashboard')).toBeUndefined()
  })
})
