import type { AccessibilityNeedType } from "../types";

export type ThemePresetName =
  | "dyslexia"
  | "adhd"
  | "visual_impairment"
  | "hearing_impairment"
  | "learning_disability";

export interface ThemeTokens {
  colors: {
    background: string;
    surface: string;
    text: string;
    primary: string;
    accent: string;
  };
  font: {
    family: string;
    sizeMultiplier: number;
    letterSpacing: string;
    lineHeight: string;
  };
  layout: {
    reducedMotion: boolean;
    singleFocusLayout: boolean;
    largeTouchTargets: boolean;
    captionsAlwaysOn: boolean;
    visualNotifications: boolean;
    forcesOwnContrast: boolean;
  };
}

interface ThemePreset extends ThemeTokens {
  darkColors: ThemeTokens["colors"];
}

const BASE_TOKENS: Record<"light" | "dark", ThemeTokens["colors"]> = {
  light: {
    background: "#FAFAF7",
    surface: "#FFFFFF",
    text: "#16261E",
    primary: "#1B5E3F",
    accent: "#7ED957",
  },
  dark: {
    background: "#0B120D",
    surface: "#131B15",
    text: "#E7F5EC",
    primary: "#4ADE80",
    accent: "#7ED957",
  },
};

const DEFAULT_FONT = "'Lexend', system-ui, sans-serif";

function layoutFlags(
  overrides: Partial<ThemeTokens["layout"]> = {},
): ThemeTokens["layout"] {
  return {
    reducedMotion: false,
    singleFocusLayout: false,
    largeTouchTargets: false,
    captionsAlwaysOn: false,
    visualNotifications: false,
    forcesOwnContrast: false,
    ...overrides,
  };
}

export const THEME_PRESETS: Record<ThemePresetName, ThemePreset> = {
  dyslexia: {
    colors: {
      background: "#EAF3FA",
      surface: "#FFFFFF",
      text: "#263746",
      primary: "#23466B",
      accent: "#C9DFF0",
    },

    darkColors: {
      background: "#2C2418",
      surface: "#3A3025",
      text: "#F0E6D3",
      primary: "#8FE3A4",
      accent: "#7ED957",
    },
    font: {
      family: "'Atkinson Hyperlegible', Inter, system-ui, sans-serif",
      sizeMultiplier: 1,
      letterSpacing: "0.04em",
      lineHeight: "1.75",
    },
    layout: layoutFlags(),
  },
  adhd: {
    colors: {
      background: '#EEF4FC',
      surface: '#FFFFFF',
      text: '#0F172A',
      primary: '#2563EB',
      accent: '#05FF85',
    },
    darkColors: {
      background: '#070D24',
      surface: '#0E1A3C',
      text: '#F4F8FF',
      primary: '#05FF85',
      accent: '#00E5FF',
    },
    font: {
      family: "'Lexend', system-ui, sans-serif",
      sizeMultiplier: 1,
      letterSpacing: "0em",
      lineHeight: "1.5",
    },
    layout: layoutFlags({ singleFocusLayout: true }),
  },
  visual_impairment: {
    colors: {
      background: "#F7F5EF",
      surface: "#FFFFFF",
      text: "#16181C",
      primary: "#E3B341",
      accent: "#D9A62E",
    },
    darkColors: {
      background: "#12151A",
      surface: "#1B1F26",
      text: "#F1F0EB",
      primary: "#F0C24B",
      accent: "#F0C24B",
    },
    font: {
      family: "'Atkinson Hyperlegible', Verdana, sans-serif",
      sizeMultiplier: 1.2,
      letterSpacing: "0.01em",
      lineHeight: "1.65",
    },
    layout: layoutFlags({ largeTouchTargets: true, forcesOwnContrast: true }),
  },
  hearing_impairment: {
    colors: BASE_TOKENS.light,
    darkColors: BASE_TOKENS.dark,
    font: {
      family: DEFAULT_FONT,
      sizeMultiplier: 1,
      letterSpacing: "0em",
      lineHeight: "1.5",
    },
    layout: layoutFlags({ captionsAlwaysOn: true, visualNotifications: true }),
  },
  learning_disability: {
    colors: {
      ...BASE_TOKENS.light,
      background: "#EAF4EC",
    },
    darkColors: {
      background: "#1A2B21",
      surface: "#253530",
      text: "#E7F5EC",
      primary: "#4ADE80",
      accent: "#7ED957",
    },
    font: {
      family: DEFAULT_FONT,
      sizeMultiplier: 1.1,
      letterSpacing: "0.02em",
      lineHeight: "1.5",
    },
    layout: layoutFlags(),
  },
};

export function getPresetName(
  needType: AccessibilityNeedType | null,
): ThemePresetName | null {
  if (
    needType &&
    Object.prototype.hasOwnProperty.call(THEME_PRESETS, needType)
  ) {
    return needType as ThemePresetName;
  }
  return null;
}

export function getThemeTokens(
  presetName: ThemePresetName | null,
  lightDark: "light" | "dark",
): ThemeTokens {
  const preset = presetName ? THEME_PRESETS[presetName] : null;
  const colors = preset
    ? lightDark === "dark"
      ? preset.darkColors
      : preset.colors
    : BASE_TOKENS[lightDark];

  return {
    colors,
    font: preset?.font ?? {
      family: DEFAULT_FONT,
      sizeMultiplier: 1,
      letterSpacing: "0em",
      lineHeight: "1.5",
    },
    layout: preset?.layout ?? layoutFlags(),
  };
}

export function getThemeSlug(presetName: ThemePresetName | null): string {
  return presetName ?? "default";
}

export function shouldHideThemeToggle(_tokens: ThemeTokens): boolean {
  // Every profile can switch between light and dark; the visual preset
  // provides a dedicated high-contrast palette for each mode.
  return false;
}
