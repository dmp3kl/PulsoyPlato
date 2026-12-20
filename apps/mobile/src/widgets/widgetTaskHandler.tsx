import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import type { LocalDatabaseState } from '../local/localDb';
import { getTodayISO } from '../local/localNutrition';
import { PulsoPlatoWidget, type PulsoWidgetData } from './PulsoPlatoWidget';

export const WIDGET_NAME = 'PulsoPlatoMacros';
const DB_KEY = 'kairofit_local_db_v1';
const THEME_STORAGE_KEY = 'pulso_theme_mode_v1';

export async function readLiveWidgetData(): Promise<PulsoWidgetData> {
  const [rawDb, storedTheme] = await Promise.all([
    AsyncStorage.getItem(DB_KEY).catch(() => null),
    AsyncStorage.getItem(THEME_STORAGE_KEY).catch(() => null),
  ]);

  let db: Partial<LocalDatabaseState> = {};
  if (rawDb) {
    try {
      db = JSON.parse(rawDb) as Partial<LocalDatabaseState>;
    } catch {
      db = {};
    }
  }

  const today = getTodayISO();
  const profile = db.profile;
  const todayPlan = db.daily_meal_plans?.[today];
  const todayMeals = (db.meal_logs ?? []).filter((m) => m.date === today);

  const calories = Math.round(todayMeals.reduce((s, m) => s + (m.calories || 0), 0));
  const protein = Math.round(todayMeals.reduce((s, m) => s + (m.protein_g || 0), 0));
  const carbs = Math.round(todayMeals.reduce((s, m) => s + (m.carbs_g || 0), 0));
  const fat = Math.round(todayMeals.reduce((s, m) => s + (m.fat_g || 0), 0));

  return {
    calories,
    targetCalories: todayPlan?.target_calories ?? profile?.daily_calories ?? 2000,
    protein,
    targetProtein: todayPlan?.target_protein_g ?? profile?.protein_g ?? 130,
    carbs,
    targetCarbs: todayPlan?.target_carbs_g ?? profile?.carbs_g ?? 220,
    fat,
    targetFat: todayPlan?.target_fat_g ?? profile?.fat_g ?? 65,
    isLight: storedTheme === 'light',
  };
}

export async function renderPulsoWidgetElement(): Promise<React.JSX.Element> {
  const data = await readLiveWidgetData();
  return <PulsoPlatoWidget {...data} />;
}

export async function widgetTaskHandler(props: WidgetTaskHandlerProps): Promise<void> {
  if (props.widgetInfo.widgetName !== WIDGET_NAME) return;

  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED':
    case 'WIDGET_CLICK': {
      const widget = await renderPulsoWidgetElement();
      props.renderWidget(widget);
      break;
    }
    case 'WIDGET_DELETED':
    default:
      break;
  }
}
