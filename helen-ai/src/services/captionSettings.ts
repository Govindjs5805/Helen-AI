/**
 * Display settings for live captions and conversation mode, stored locally
 * in one localStorage key. Storage failures never break the page.
 */

export type CaptionColourPreset =
  | 'theme'
  | 'white-on-black'
  | 'yellow-on-black'
  | 'black-on-white'
  | 'white-on-blue'

export interface CaptionColours {
  background: string
  text: string
}

export interface CaptionSettings {
  textScale: number
  lineSpacing: number
  letterSpacing: number
  bold: boolean
  colourPreset: CaptionColourPreset
  historyLines: number
  showTimestamps: boolean
  keywords: string[]
  keywordAlert: boolean
  followLatest: boolean
}

/** Every preset below is checked by tests to be at least 7:1 contrast. */
export const CAPTION_COLOUR_PRESETS: Record<Exclude<CaptionColourPreset, 'theme'>, CaptionColours> = {
  'white-on-black': { background: '#000000', text: '#ffffff' },
  'yellow-on-black': { background: '#000000', text: '#ffd400' },
  'black-on-white': { background: '#ffffff', text: '#000000' },
  'white-on-blue': { background: '#00308f', text: '#ffffff' },
}

export const CAPTION_COLOUR_OPTIONS: ReadonlyArray<{
  value: CaptionColourPreset
  label: string
}> = [
  { value: 'theme', label: 'Theme default' },
  { value: 'white-on-black', label: 'White on black' },
  { value: 'yellow-on-black', label: 'Yellow on black' },
  { value: 'black-on-white', label: 'Black on white' },
  { value: 'white-on-blue', label: 'White on blue' },
]

export const DEFAULT_CAPTION_SETTINGS: CaptionSettings = {
  textScale: 200,
  lineSpacing: 1.5,
  letterSpacing: 0.02,
  bold: true,
  colourPreset: 'theme',
  historyLines: 3,
  showTimestamps: false,
  keywords: [],
  keywordAlert: true,
  followLatest: true,
}

export const MAX_KEYWORDS = 20
export const MAX_KEYWORD_LENGTH = 40

const STORAGE_KEY = 'helen-ai:caption-settings'

export function presetColours(preset: CaptionColourPreset): CaptionColours | null {
  if (preset === 'theme') return null
  return CAPTION_COLOUR_PRESETS[preset]
}

function channels(hex: string): [number, number, number] | null {
  const value = hex.trim().replace(/^#/, '')
  const expanded = value.length === 3
    ? value.split('').map(character => character + character).join('')
    : value
  if (!/^[\da-f]{6}$/i.test(expanded)) return null
  return [
    Number.parseInt(expanded.slice(0, 2), 16) / 255,
    Number.parseInt(expanded.slice(2, 4), 16) / 255,
    Number.parseInt(expanded.slice(4, 6), 16) / 255,
  ]
}

export function relativeLuminance(hex: string): number {
  const rgb = channels(hex)
  if (!rgb) return 0
  const [red, green, blue] = rgb.map(channel =>
    channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4,
  )
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** WCAG 2.x contrast ratio, from 1 (identical) to 21 (black on white). */
export function contrastRatio(foreground: string, background: string): number {
  const first = relativeLuminance(foreground)
  const second = relativeLuminance(background)
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)
  return (lighter + 0.05) / (darker + 0.05)
}

export function presetContrast(preset: CaptionColourPreset): number | null {
  const colours = presetColours(preset)
  if (!colours) return null
  return contrastRatio(colours.text, colours.background)
}

function bounded(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback
}

export function normalizeKeywords(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const keywords: string[] = []
  for (const item of value) {
    if (typeof item !== 'string') continue
    const clean = item.replace(/\s+/g, ' ').trim().slice(0, MAX_KEYWORD_LENGTH)
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    keywords.push(clean)
    if (keywords.length >= MAX_KEYWORDS) break
  }
  return keywords
}

export function normalizeCaptionSettings(value: unknown): CaptionSettings {
  const input = value && typeof value === 'object' ? value as Partial<CaptionSettings> : {}
  const preset = CAPTION_COLOUR_OPTIONS.some(option => option.value === input.colourPreset)
    ? input.colourPreset as CaptionColourPreset
    : DEFAULT_CAPTION_SETTINGS.colourPreset
  return {
    textScale: Math.round(bounded(input.textScale, DEFAULT_CAPTION_SETTINGS.textScale, 100, 400)),
    lineSpacing: bounded(input.lineSpacing, DEFAULT_CAPTION_SETTINGS.lineSpacing, 1.2, 2.2),
    letterSpacing: bounded(input.letterSpacing, DEFAULT_CAPTION_SETTINGS.letterSpacing, 0, 0.15),
    bold: typeof input.bold === 'boolean' ? input.bold : DEFAULT_CAPTION_SETTINGS.bold,
    colourPreset: preset,
    historyLines: Math.round(bounded(input.historyLines, DEFAULT_CAPTION_SETTINGS.historyLines, 1, 10)),
    showTimestamps: typeof input.showTimestamps === 'boolean'
      ? input.showTimestamps
      : DEFAULT_CAPTION_SETTINGS.showTimestamps,
    keywords: normalizeKeywords(input.keywords),
    keywordAlert: typeof input.keywordAlert === 'boolean'
      ? input.keywordAlert
      : DEFAULT_CAPTION_SETTINGS.keywordAlert,
    followLatest: typeof input.followLatest === 'boolean'
      ? input.followLatest
      : DEFAULT_CAPTION_SETTINGS.followLatest,
  }
}

export function loadCaptionSettings(): CaptionSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_CAPTION_SETTINGS
    return normalizeCaptionSettings(JSON.parse(raw))
  } catch {
    return DEFAULT_CAPTION_SETTINGS
  }
}

export function saveCaptionSettings(settings: CaptionSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Private browsing or a full disk should not stop captions working.
  }
}

export function resetCaptionSettings(): CaptionSettings {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing to clear.
  }
  return DEFAULT_CAPTION_SETTINGS
}

/** Inline styles for a caption area, honouring the forced-contrast profile. */
export function captionStyle(
  settings: CaptionSettings,
  ownContrast: boolean,
): {
  fontSize: string
  lineHeight: number
  letterSpacing: string
  fontWeight: number
  color?: string
  backgroundColor?: string
} {
  const colours = ownContrast ? null : presetColours(settings.colourPreset)
  return {
    fontSize: `${settings.textScale}%`,
    lineHeight: settings.lineSpacing,
    letterSpacing: `${settings.letterSpacing}em`,
    fontWeight: settings.bold ? 700 : 400,
    ...(colours
      ? { color: colours.text, backgroundColor: colours.background }
      : { color: 'var(--reading-text)', backgroundColor: 'var(--reading-background, transparent)' }),
  }
}
