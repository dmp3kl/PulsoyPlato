import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  applyThemePalette,
  DARK_COLORS,
  LIGHT_COLORS,
  type ThemeColors,
  type ThemeMode,
} from '../theme/theme';
import { syncAndroidWidget } from '../widgets/syncWidget';

const THEME_STORAGE_KEY = 'pulso_theme_mode_v1';

interface ThemeContextValue {
  mode: ThemeMode;
  isLight: boolean;
  palette: ThemeColors;
  setThemeMode: (next: ThemeMode) => Promise<void>;
  toggleThemeMode: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export const ThemeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [mode, setMode] = useState<ThemeMode>('dark');

  useEffect(() => {
    AsyncStorage.getItem(THEME_STORAGE_KEY)
      .then((stored) => {
        if (stored === 'light' || stored === 'dark') {
          applyThemePalette(stored);
          setMode(stored);
        }
      })
      .catch(() => {});
  }, []);

  const setThemeMode = useCallback(async (next: ThemeMode) => {
    applyThemePalette(next);
    setMode(next);
    await AsyncStorage.setItem(THEME_STORAGE_KEY, next).catch(() => {});
    syncAndroidWidget().catch(() => {});
  }, []);

  const toggleThemeMode = useCallback(async () => {
    const next: ThemeMode = mode === 'dark' ? 'light' : 'dark';
    await setThemeMode(next);
  }, [mode, setThemeMode]);

  const palette = useMemo(() => (mode === 'light' ? LIGHT_COLORS : DARK_COLORS), [mode]);

  // Keep global colors object synchronously in sync on every render
  applyThemePalette(mode);

  const value = useMemo<ThemeContextValue>(
    () => ({
      mode,
      isLight: mode === 'light',
      palette,
      setThemeMode,
      toggleThemeMode,
    }),
    [mode, palette, setThemeMode, toggleThemeMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
};

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme debe usarse dentro de ThemeProvider');
  }
  return ctx;
}

export function useThemedStyles<T>(factory: () => T): T {
  const { mode } = useTheme();
  return useMemo(() => {
    applyThemePalette(mode);
    return factory();
  }, [mode, factory]);
}
