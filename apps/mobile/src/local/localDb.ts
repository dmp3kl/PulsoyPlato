import AsyncStorage from '@react-native-async-storage/async-storage';
import { deleteStoredItem, getStoredItem, setStoredItem } from '../services/storage';
import type {
  ActivityLog,
  ChatMessage,
  DailyMealPlan,
  FavoriteMeal,
  InBodyScan,
  MealLog,
  MedicationEntry,
  Profile,
  Recipe,
  ScannedProduct,
  ScheduledWorkout,
  User,
  WeightLog,
  WorkoutPlan,
  WorkoutSession,
} from '../types/api';
import { calculateMacroTargets } from './localNutrition';
import { syncAndroidWidget } from '../widgets/syncWidget';

const DB_KEY = 'kairofit_local_db_v1';
const GEMINI_KEY_STORAGE = 'kairofit_gemini_api_key';
const GEMINI_MODEL_STORAGE = 'kairofit_gemini_model';
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export interface LocalDatabaseState {
  user: User | null;
  profile: Profile | null;
  meal_logs: MealLog[];
  favorite_meals: FavoriteMeal[];
  daily_meal_plans: Record<string, DailyMealPlan>;
  workout_plan: WorkoutPlan | null;
  workout_sessions: WorkoutSession[];
  activity_logs: ActivityLog[];
  weight_logs: WeightLog[];
  inbody_logs: InBodyScan[];
  medications: MedicationEntry[];
  recipes: Recipe[];
  chat_messages: ChatMessage[];
  water_logs: Record<string, number>;
  water_goal_ml: number | null;
  water_ml_per_glass: number | null;
  saved_products: Record<string, ScannedProduct>;
  scheduled_workouts: Record<string, ScheduledWorkout>;
}

export function createId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function createEmptyDb(): LocalDatabaseState {
  return {
    user: null,
    profile: null,
    meal_logs: [],
    favorite_meals: [],
    daily_meal_plans: {},
    workout_plan: null,
    workout_sessions: [],
    activity_logs: [],
    weight_logs: [],
    inbody_logs: [],
    medications: [],
    recipes: [],
    chat_messages: [],
    water_logs: {},
    water_goal_ml: null,
    water_ml_per_glass: null,
    saved_products: {},
    scheduled_workouts: {},
  };
}

let memoryCache: LocalDatabaseState | null = null;

export async function loadLocalDb(): Promise<LocalDatabaseState> {
  if (memoryCache) return memoryCache;
  try {
    const raw = await AsyncStorage.getItem(DB_KEY);
    if (!raw) {
      memoryCache = createEmptyDb();
      return memoryCache;
    }
    const parsed = JSON.parse(raw) as Partial<LocalDatabaseState>;
    memoryCache = {
      ...createEmptyDb(),
      ...parsed,
      meal_logs: Array.isArray(parsed.meal_logs) ? parsed.meal_logs : [],
      favorite_meals: Array.isArray(parsed.favorite_meals) ? parsed.favorite_meals : [],
      daily_meal_plans: parsed.daily_meal_plans ?? {},
      workout_sessions: Array.isArray(parsed.workout_sessions) ? parsed.workout_sessions : [],
      activity_logs: Array.isArray(parsed.activity_logs) ? parsed.activity_logs : [],
      weight_logs: Array.isArray(parsed.weight_logs) ? parsed.weight_logs : [],
      inbody_logs: Array.isArray(parsed.inbody_logs) ? parsed.inbody_logs : [],
      medications: Array.isArray(parsed.medications) ? parsed.medications : [],
      recipes: Array.isArray(parsed.recipes) ? parsed.recipes : [],
      chat_messages: Array.isArray(parsed.chat_messages) ? parsed.chat_messages : [],
      water_logs: parsed.water_logs && typeof parsed.water_logs === 'object' ? parsed.water_logs : {},
      water_goal_ml: typeof parsed.water_goal_ml === 'number' ? parsed.water_goal_ml : null,
      water_ml_per_glass: typeof parsed.water_ml_per_glass === 'number' ? parsed.water_ml_per_glass : null,
      saved_products:
        parsed.saved_products && typeof parsed.saved_products === 'object'
          ? parsed.saved_products
          : {},
      scheduled_workouts:
        parsed.scheduled_workouts && typeof parsed.scheduled_workouts === 'object'
          ? parsed.scheduled_workouts
          : {},
    };
    return memoryCache;
  } catch {
    memoryCache = createEmptyDb();
    return memoryCache;
  }
}

export async function saveLocalDb(next: LocalDatabaseState): Promise<void> {
  memoryCache = next;
  await AsyncStorage.setItem(DB_KEY, JSON.stringify(next));
  syncAndroidWidget().catch(() => {});
}

export function createDefaultProfile(userId: string): Profile {
  const defaults = calculateMacroTargets({
    age: 28,
    sex: 'male',
    height_cm: 175,
    weight_kg: 78,
    goal: 'lose_fat',
    activity_level: 'moderate',
  });

  return {
    user_id: userId,
    age: 28,
    sex: 'male',
    height_cm: 175,
    weight_kg: 78,
    target_weight_kg: 74,
    goal: 'lose_fat',
    goals: ['lose_fat'],
    activity_level: 'moderate',
    training_days_per_week: 4,
    equipment: 'gym',
    diet_preferences: 'Omnívora equilibrada',
    allergies: 'Ninguna',
    disliked_foods: '',
    digestive_rules: '',
    meal_schedule: 'Desayuno 07:30 · Almuerzo 14:00 · Once/Cena 19:30',
    weekly_activity_schedule: '',
    inbody_mme_kg: null,
    inbody_body_fat_kg: null,
    inbody_body_fat_pct: null,
    inbody_visceral_fat_level: null,
    inbody_bmr_kcal: null,
    daily_calories: defaults.daily_calories,
    protein_g: defaults.protein_g,
    carbs_g: defaults.carbs_g,
    fat_g: defaults.fat_g,
    onboarding_completed: 0,
    updated_at: new Date().toISOString(),
  };
}

export async function getGeminiCredentials(): Promise<{ apiKey: string; model: string }> {
  const storedKey = (await getStoredItem(GEMINI_KEY_STORAGE))?.trim() || '';
  const storedModel = (await getStoredItem(GEMINI_MODEL_STORAGE))?.trim() || DEFAULT_GEMINI_MODEL;
  return {
    apiKey: storedKey,
    model: storedModel,
  };
}

export async function saveGeminiCredentials(apiKey: string, model?: string): Promise<void> {
  const cleanedKey = apiKey.trim();
  if (cleanedKey) {
    await setStoredItem(GEMINI_KEY_STORAGE, cleanedKey);
  } else {
    await deleteStoredItem(GEMINI_KEY_STORAGE);
  }
  if (model && model.trim()) {
    await setStoredItem(GEMINI_MODEL_STORAGE, model.trim());
  }
}

export async function exportBackupJson(): Promise<string> {
  const db = await loadLocalDb();
  return JSON.stringify(
    {
      version: 1,
      exported_at: new Date().toISOString(),
      data: db,
    },
    null,
    2,
  );
}

export async function importBackupJson(rawJson: string): Promise<LocalDatabaseState> {
  const parsed = JSON.parse(rawJson) as { version?: number; data?: Partial<LocalDatabaseState> };
  const payload = parsed.data ?? (parsed as unknown as Partial<LocalDatabaseState>);
  if (!payload || typeof payload !== 'object' || !payload.profile) {
    throw new Error('El archivo de respaldo JSON no tiene un formato válido de Pulso & Plato.');
  }
  const next: LocalDatabaseState = {
    ...createEmptyDb(),
    ...payload,
    meal_logs: Array.isArray(payload.meal_logs) ? payload.meal_logs : [],
    favorite_meals: Array.isArray(payload.favorite_meals) ? payload.favorite_meals : [],
    daily_meal_plans: payload.daily_meal_plans ?? {},
    workout_sessions: Array.isArray(payload.workout_sessions) ? payload.workout_sessions : [],
    activity_logs: Array.isArray(payload.activity_logs) ? payload.activity_logs : [],
    weight_logs: Array.isArray(payload.weight_logs) ? payload.weight_logs : [],
    inbody_logs: Array.isArray(payload.inbody_logs) ? payload.inbody_logs : [],
    medications: Array.isArray(payload.medications) ? payload.medications : [],
    recipes: Array.isArray(payload.recipes) ? payload.recipes : [],
    chat_messages: Array.isArray(payload.chat_messages) ? payload.chat_messages : [],
    water_logs: payload.water_logs && typeof payload.water_logs === 'object' ? payload.water_logs : {},
    water_goal_ml: typeof payload.water_goal_ml === 'number' ? payload.water_goal_ml : null,
    water_ml_per_glass: typeof payload.water_ml_per_glass === 'number' ? payload.water_ml_per_glass : null,
    saved_products:
      payload.saved_products && typeof payload.saved_products === 'object'
        ? payload.saved_products
        : {},
  };
  await saveLocalDb(next);
  return next;
}
