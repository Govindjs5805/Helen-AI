import type { GroupSize } from '@/services/readAlong'
import type { ReadingFont } from '@/types'

export interface SpotlightColorPreset {
  id: string
  name: string
  foreground: string
  background: string
}

export interface SpotlightSettings {
  zoomEnabled: boolean
  inlineEnabled: boolean
  groupSize: GroupSize
  zoomScale: number
  showContext: boolean
  bold: boolean
  letterSpacing: number
  colorId: string
}

export interface SpotlightPalette {
  name: string
  foreground: string
  background: string
}

export const SPOTLIGHT_STORAGE_KEY = 'helen-ai:voice-spotlight'

export const COLOR_PRESETS: readonly SpotlightColorPreset[] = [
  { id: 'yellow-on-black', name: 'Yellow on black', foreground: '#FFEB3B', background: '#000000' },
  { id: 'white-on-black', name: 'White on black', foreground: '#FFFFFF', background: '#000000' },
  { id: 'black-on-yellow', name: 'Black on yellow', foreground: '#000000', background: '#FFEB3B' },
  { id: 'black-on-white', name: 'Black on white', foreground: '#000000', background: '#FFFFFF' },
  { id: 'white-on-navy', name: 'White on navy', foreground: '#FFFFFF', background: '#0B1F3A' },
  {
    id: 'pale-yellow-on-green',
    name: 'Pale yellow on dark green',
    foreground: '#F3F7C8',
    background: '#102A1E',
  },
]

export const DEFAULT_SPOTLIGHT_SETTINGS: SpotlightSettings = {
  zoomEnabled: true,
  inlineEnabled: true,
  groupSize: 2,
  zoomScale: 3,
  showContext: true,
  bold: true,
  letterSpacing: 0.04,
  colorId: 'yellow-on-black',
}

export const FONT_LABELS: Record<ReadingFont, string> = {
  lexend: 'Lexend',
  atkinson: 'Atkinson Hyperlegible',
  opendyslexic: 'OpenDyslexic',
  verdana: 'Verdana',
  system: 'System font',
}

export const GROUP_SIZE_LABELS: Record<GroupSize, string> = {
  1: '1 word',
  2: '2 words',
  3: '3 words',
  phrase: 'Phrase',
}

function channel(value: number): number {
  const normalised = value / 255
  return normalised <= 0.03928
    ? normalised / 12.92
    : Math.pow((normalised + 0.055) / 1.055, 2.4)
}

function luminance(hex: string): number | null {
  const match = /^#([\da-f]{6})$/i.exec(hex)
  if (!match) return null
  const value = Number.parseInt(match[1], 16)
  const red = (value >> 16) & 0xff
  const green = (value >> 8) & 0xff
  const blue = value & 0xff
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)
}

/** WCAG 2.x contrast ratio for two hex colours. */
export function contrastRatio(foreground: string, background: string): number {
  const first = luminance(foreground)
  const second = luminance(background)
  if (first === null || second === null) return 21
  const lighter = Math.max(first, second)
  const darker = Math.min(first, second)
  return (lighter + 0.05) / (darker + 0.05)
}

export function presetContrast(preset: SpotlightColorPreset): number {
  return contrastRatio(preset.foreground, preset.background)
}

export function paletteFor(
  settings: SpotlightSettings,
  forcedContrast: boolean
): SpotlightPalette {
  if (forcedContrast) {
    return {
      name: 'Theme colours',
      foreground: 'var(--color-text)',
      background: 'var(--color-surface)',
    }
  }
  const preset =
    COLOR_PRESETS.find(item => item.id === settings.colorId) ?? COLOR_PRESETS[0]
  return {
    name: preset.name,
    foreground: preset.foreground,
    background: preset.background,
  }
}

/**
 * The zoom panel is a dedicated reading surface. When the theme forces its own
 * contrast, the rest of the page keeps theme colours, but the panel switches
 * to a fixed black-on-yellow pair so enlarged words stay clearly legible.
 */
export function spotlightPanelPalette(
  settings: SpotlightSettings,
  forcedContrast: boolean
): SpotlightPalette {
  if (forcedContrast) {
    return {
      name: 'Black on yellow (high contrast)',
      foreground: '#000000',
      background: '#FFEB3B',
    }
  }
  return paletteFor(settings, false)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function normalise(raw: unknown): SpotlightSettings {
  if (!isRecord(raw)) return { ...DEFAULT_SPOTLIGHT_SETTINGS }
  const groupSize =
    raw.groupSize === 1 ||
    raw.groupSize === 2 ||
    raw.groupSize === 3 ||
    raw.groupSize === 'phrase'
      ? raw.groupSize
      : DEFAULT_SPOTLIGHT_SETTINGS.groupSize
  const colorId =
    typeof raw.colorId === 'string' &&
    COLOR_PRESETS.some(preset => preset.id === raw.colorId)
      ? raw.colorId
      : DEFAULT_SPOTLIGHT_SETTINGS.colorId
  const zoomScale =
    typeof raw.zoomScale === 'number' && Number.isFinite(raw.zoomScale)
      ? Math.min(6, Math.max(2, Math.round(raw.zoomScale)))
      : DEFAULT_SPOTLIGHT_SETTINGS.zoomScale
  const letterSpacing =
    typeof raw.letterSpacing === 'number' && Number.isFinite(raw.letterSpacing)
      ? Math.min(0.3, Math.max(0, raw.letterSpacing))
      : DEFAULT_SPOTLIGHT_SETTINGS.letterSpacing

  return {
    zoomEnabled:
      typeof raw.zoomEnabled === 'boolean'
        ? raw.zoomEnabled
        : DEFAULT_SPOTLIGHT_SETTINGS.zoomEnabled,
    inlineEnabled:
      typeof raw.inlineEnabled === 'boolean'
        ? raw.inlineEnabled
        : DEFAULT_SPOTLIGHT_SETTINGS.inlineEnabled,
    groupSize,
    zoomScale,
    showContext:
      typeof raw.showContext === 'boolean'
        ? raw.showContext
        : DEFAULT_SPOTLIGHT_SETTINGS.showContext,
    bold: typeof raw.bold === 'boolean' ? raw.bold : DEFAULT_SPOTLIGHT_SETTINGS.bold,
    letterSpacing,
    colorId,
  }
}

export function loadSpotlightSettings(): SpotlightSettings {
  try {
    if (typeof window === 'undefined') return { ...DEFAULT_SPOTLIGHT_SETTINGS }
    const stored = window.localStorage.getItem(SPOTLIGHT_STORAGE_KEY)
    if (!stored) return { ...DEFAULT_SPOTLIGHT_SETTINGS }
    return normalise(JSON.parse(stored) as unknown)
  } catch {
    return { ...DEFAULT_SPOTLIGHT_SETTINGS }
  }
}

export function saveSpotlightSettings(settings: SpotlightSettings): void {
  try {
    if (typeof window === 'undefined') return
    window.localStorage.setItem(SPOTLIGHT_STORAGE_KEY, JSON.stringify(settings))
  } catch {
    // Storage can be unavailable in private mode; the reader still works.
  }
}
