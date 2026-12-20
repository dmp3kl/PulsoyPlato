import { Platform, type ViewStyle } from 'react-native';

export type ThemeMode = 'dark' | 'light';

export const DARK_COLORS = {
  bg: '#0B1117',
  surface: '#121B25',
  surfaceElevated: '#182432',
  surfaceSoft: '#1E2D3D',
  border: '#1F2F40',
  text: '#F8FAFC',
  textSecondary: '#94A3B8',
  textMuted: '#64748B',
  primary: '#10B981', // Emerald - main brand accent
  primarySoft: 'rgba(16, 185, 129, 0.13)',
  gemini: '#6366F1', // Secondary AI accent
  geminiLight: '#818CF8',
  geminiSoft: 'rgba(99, 102, 241, 0.14)',
  sky: '#38BDF8', // Protein / hydration
  amber: '#F59E0B', // Carbs / favorites / energy
  rose: '#F43F5E', // Fat / alert
  roseSoft: 'rgba(244, 63, 94, 0.13)',
  white: '#FFFFFF',
  // Semantic tinted surfaces & text
  accentCardBg: '#141B2D',
  accentCardText: '#E0E7FF',
  accentBodyText: '#CBD5E1',
  emeraldCardBg: '#101D24',
  amberCardBg: '#1D1A14',
  emeraldText: '#A7F3D0',
  warningText: '#FECDD3',
  amberCardText: '#FDE68A',
  skyCardText: '#BAE6FD',
  overlayCardBg: 'rgba(11, 17, 23, 0.5)',
  toastBg: '#0F2922',
  toastText: '#A7F3D0',
  webOuterBg: '#05080D',
};

export type ThemeColors = typeof DARK_COLORS;

export const LIGHT_COLORS: ThemeColors = {
  bg: '#F6F8FB',
  surface: '#FFFFFF',
  surfaceElevated: '#F4F7FA',
  surfaceSoft: '#E6ECF2',
  border: '#E2E8F0',
  text: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  primary: '#059669',
  primarySoft: 'rgba(5, 150, 105, 0.10)',
  gemini: '#4F46E5',
  geminiLight: '#4F46E5',
  geminiSoft: 'rgba(79, 70, 229, 0.08)',
  sky: '#0284C7',
  amber: '#D97706',
  rose: '#E11D48',
  roseSoft: 'rgba(225, 29, 72, 0.08)',
  white: '#FFFFFF',
  // High-contrast light-mode tinted surfaces & text
  accentCardBg: '#F4F6FF',
  accentCardText: '#312E81',
  accentBodyText: '#334155',
  emeraldCardBg: '#F0FDF8',
  amberCardBg: '#FFFBF0',
  emeraldText: '#065F46',
  warningText: '#9F1239',
  amberCardText: '#92400E',
  skyCardText: '#075985',
  overlayCardBg: 'rgba(255, 255, 255, 0.82)',
  toastBg: '#065F46',
  toastText: '#ECFDF5',
  webOuterBg: '#E2E8F0',
};

// Live mutable palette object updated whenever theme mode switches
export const colors: ThemeColors = { ...DARK_COLORS };

export let currentThemeMode: ThemeMode = 'dark';

export function applyThemePalette(mode: ThemeMode): ThemeColors {
  currentThemeMode = mode;
  Object.assign(colors, mode === 'light' ? LIGHT_COLORS : DARK_COLORS);
  return colors;
}

// Soft native card elevation (crisp subtle lift in Light Mode, clean flat depth in Dark Mode)
export function cardShadow(): ViewStyle {
  if (currentThemeMode === 'light') {
    return Platform.select<ViewStyle>({
      web: {
        boxShadow: '0 2px 10px rgba(15, 23, 42, 0.05)',
      } as ViewStyle,
      ios: {
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.06,
        shadowRadius: 8,
      },
      default: {
        elevation: 2,
      },
    }) ?? {};
  }
  return {};
}

export const spacing = {
  xs: 4,
  sm: 8,
  md: 14,
  lg: 20,
  xl: 28,
};

export const radius = {
  sm: 10,
  md: 16,
  lg: 20,
  full: 999,
};
