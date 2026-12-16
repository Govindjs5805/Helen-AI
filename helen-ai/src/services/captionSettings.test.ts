import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CAPTION_COLOUR_PRESETS,
  DEFAULT_CAPTION_SETTINGS,
  captionStyle,
  contrastRatio,
  loadCaptionSettings,
  normalizeCaptionSettings,
  normalizeKeywords,
  presetColours,
  presetContrast,
  resetCaptionSettings,
  saveCaptionSettings,
  type CaptionColourPreset,
} from './captionSettings'

function memoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear: () => map.clear(),
    getItem: key => map.get(key) ?? null,
    key: index => Array.from(map.keys())[index] ?? null,
    removeItem: key => {
      map.delete(key)
    },
    setItem: (key, value) => {
      map.set(key, value)
    },
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('caption settings normalisation', () => {
  it('starts from readable defaults', () => {
    expect(DEFAULT_CAPTION_SETTINGS.textScale).toBe(200)
    expect(DEFAULT_CAPTION_SETTINGS.historyLines).toBe(3)
    expect(DEFAULT_CAPTION_SETTINGS.colourPreset).toBe('theme')
  })

  it('clamps the text scale and history size', () => {
    const settings = normalizeCaptionSettings({ textScale: 900, historyLines: 99 })
    expect(settings.textScale).toBe(400)
    expect(settings.historyLines).toBe(10)
    const small = normalizeCaptionSettings({ textScale: 20, historyLines: 0 })
    expect(small.textScale).toBe(100)
    expect(small.historyLines).toBe(1)
  })

  it('rejects an unknown colour preset', () => {
    expect(normalizeCaptionSettings({ colourPreset: 'rainbow' }).colourPreset).toBe('theme')
    expect(normalizeCaptionSettings({ colourPreset: 'yellow-on-black' }).colourPreset)
      .toBe('yellow-on-black')
  })

  it('trims, de-duplicates, and caps keywords', () => {
    expect(normalizeKeywords(['Exam', 'exam', '  ', 'Deadline', 42])).toEqual([
      'Exam',
      'Deadline',
    ])
    const many = Array.from({ length: 25 }, (_, index) => `word ${index}`)
    expect(normalizeKeywords(many)).toHaveLength(20)
  })

  it('keeps booleans only when they are booleans', () => {
    const settings = normalizeCaptionSettings({ bold: 'yes', followLatest: false })
    expect(settings.bold).toBe(true)
    expect(settings.followLatest).toBe(false)
  })
})

describe('caption settings storage', () => {
  it('falls back to defaults when storage is empty', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    expect(loadCaptionSettings()).toEqual(DEFAULT_CAPTION_SETTINGS)
  })

  it('falls back to defaults when stored JSON is corrupt', () => {
    const storage = memoryStorage()
    storage.setItem('helen-ai:caption-settings', '{not json')
    vi.stubGlobal('localStorage', storage)
    expect(loadCaptionSettings()).toEqual(DEFAULT_CAPTION_SETTINGS)
  })

  it('round-trips saved settings', () => {
    vi.stubGlobal('localStorage', memoryStorage())
    const settings = normalizeCaptionSettings({
      textScale: 250,
      colourPreset: 'black-on-white',
      keywords: ['lecture'],
      keywordAlert: false,
    })
    saveCaptionSettings(settings)
    expect(loadCaptionSettings()).toEqual(settings)
  })

  it('resets stored settings', () => {
    const storage = memoryStorage()
    vi.stubGlobal('localStorage', storage)
    saveCaptionSettings(normalizeCaptionSettings({ textScale: 300 }))
    expect(resetCaptionSettings()).toEqual(DEFAULT_CAPTION_SETTINGS)
    expect(storage.getItem('helen-ai:caption-settings')).toBeNull()
  })

  it('survives storage that throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
      clear: () => undefined,
      key: () => null,
      length: 0,
    } satisfies Storage)
    expect(loadCaptionSettings()).toEqual(DEFAULT_CAPTION_SETTINGS)
    expect(() => saveCaptionSettings(DEFAULT_CAPTION_SETTINGS)).not.toThrow()
    expect(() => resetCaptionSettings()).not.toThrow()
  })
})

describe('caption contrast', () => {
  it('matches the WCAG ratio for black and white', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5)
  })

  it('keeps every colour preset at 7:1 or better', () => {
    const presets = Object.keys(CAPTION_COLOUR_PRESETS) as Exclude<CaptionColourPreset, 'theme'>[]
    expect(presets).toHaveLength(4)
    for (const preset of presets) {
      const ratio = presetContrast(preset)
      expect(ratio).not.toBeNull()
      expect(ratio ?? 0).toBeGreaterThanOrEqual(7)
    }
  })

  it('uses theme colours for the theme preset', () => {
    expect(presetColours('theme')).toBeNull()
    expect(presetContrast('theme')).toBeNull()
  })
})

describe('caption style', () => {
  it('applies the chosen preset colours', () => {
    const style = captionStyle(
      normalizeCaptionSettings({ colourPreset: 'yellow-on-black', textScale: 250, bold: true }),
      false,
    )
    expect(style.color).toBe('#ffd400')
    expect(style.backgroundColor).toBe('#000000')
    expect(style.fontSize).toBe('250%')
    expect(style.fontWeight).toBe(700)
  })

  it('always uses theme colours under forced contrast', () => {
    const style = captionStyle(
      normalizeCaptionSettings({ colourPreset: 'white-on-blue' }),
      true,
    )
    expect(style.color).toBe('var(--reading-text)')
    expect(style.backgroundColor).toBe('var(--reading-background, transparent)')
  })
})
