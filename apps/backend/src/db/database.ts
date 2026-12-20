import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { config } from '../config.ts';

export interface UserRecord {
  id: string;
  google_sub: string;
  email: string;
  name: string;
  avatar_url: string | null;
  created_at: string;
}

export interface ProfileRecord {
  user_id: string;
  age: number;
  sex: 'male' | 'female' | 'other';
  height_cm: number;
  weight_kg: number;
  target_weight_kg: number;
  goal: 'lose_fat' | 'maintain' | 'gain_muscle' | 'recomp';
  activity_level: 'sedentary' | 'light' | 'moderate' | 'active' | 'athlete';
  training_days_per_week: number;
  equipment: 'gym' | 'home_dumbbells' | 'bodyweight';
  diet_preferences: string;
  allergies: string;
  digestive_rules: string;
  meal_schedule: string;
  weekly_activity_schedule: string;
  inbody_mme_kg: number | null;
  inbody_body_fat_pct: number | null;
  inbody_bmr_kcal: number | null;
  daily_calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  onboarding_completed: number;
  updated_at: string;
}

export interface ActivityLogRecord {
  id: string;
  user_id: string;
  date: string;
  activity_type: 'strength_1on1' | 'cycling' | 'running' | 'cardio' | 'other';
  title: string;
  duration_min: number;
  distance_km: number | null;
  effort_level: 'light' | 'moderate' | 'hard' | 'drained';
  feeling_notes: string;
  created_at: string;
}

export interface MealItem {
  name: string;
  portion: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface MealLogRecord {
  id: string;
  user_id: string;
  date: string;
  meal_type: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  raw_input: string;
  title: string;
  items_json: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  ai_notes: string;
  created_at: string;
}

export interface PlannedMeal {
  meal_type: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  label: string;
  title: string;
  description: string;
  ingredients: string[];
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  tip?: string;
}

export interface DailyMealPlanRecord {
  id: string;
  user_id: string;
  date: string;
  target_calories: number;
  target_protein_g: number;
  target_carbs_g: number;
  target_fat_g: number;
  adjustment_reason: string;
  strategy_badge: string;
  meals_json: string;
  source_date: string | null;
  created_at: string;
  updated_at: string;
}

export interface WorkoutExercisePlan {
  id: string;
  name: string;
  muscle_group: string;
  sets: number;
  reps: string;
  rest_sec: number;
  suggested_weight_kg?: number;
  notes?: string;
}

export interface WorkoutDayPlan {
  id: string;
  day_number: number;
  name: string;
  focus: string;
  estimated_minutes: number;
  exercises: WorkoutExercisePlan[];
}

export interface WorkoutPlanRecord {
  id: string;
  user_id: string;
  title: string;
  summary: string;
  days_json: string;
  active: number;
  created_at: string;
  updated_at: string;
}

export interface LoggedSet {
  set_number: number;
  reps: number;
  weight_kg: number;
  completed: boolean;
}

export interface LoggedExercise {
  exercise_id: string;
  name: string;
  sets: LoggedSet[];
}

export interface WorkoutSessionRecord {
  id: string;
  user_id: string;
  plan_id: string | null;
  day_id: string;
  day_name: string;
  date: string;
  duration_min: number;
  notes: string;
  exercises_json: string;
  total_volume_kg: number;
  completed_at: string;
}

export interface ChatMessageRecord {
  id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  suggested_action_json: string | null;
  created_at: string;
}

export interface WeightLogRecord {
  id: string;
  user_id: string;
  date: string;
  weight_kg: number;
  note: string;
  created_at: string;
}

let dbInstance: DatabaseSync | null = null;

export function initDatabase(customPath?: string): DatabaseSync {
  const dbPath = customPath ?? config.databasePath;
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      google_sub TEXT UNIQUE NOT NULL,
      email TEXT NOT NULL,
      name TEXT NOT NULL,
      avatar_url TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      age INTEGER NOT NULL DEFAULT 28,
      sex TEXT NOT NULL DEFAULT 'male',
      height_cm REAL NOT NULL DEFAULT 175,
      weight_kg REAL NOT NULL DEFAULT 78,
      target_weight_kg REAL NOT NULL DEFAULT 74,
      goal TEXT NOT NULL DEFAULT 'lose_fat',
      activity_level TEXT NOT NULL DEFAULT 'moderate',
      training_days_per_week INTEGER NOT NULL DEFAULT 4,
      equipment TEXT NOT NULL DEFAULT 'gym',
      diet_preferences TEXT NOT NULL DEFAULT 'Omnívora equilibrada',
      allergies TEXT NOT NULL DEFAULT 'Ninguna',
      digestive_rules TEXT NOT NULL DEFAULT '',
      meal_schedule TEXT NOT NULL DEFAULT 'Desayuno 07:30 · Almuerzo 14:00 · Once/Cena 19:30',
      weekly_activity_schedule TEXT NOT NULL DEFAULT '',
      inbody_mme_kg REAL,
      inbody_body_fat_pct REAL,
      inbody_bmr_kcal INTEGER,
      daily_calories INTEGER NOT NULL DEFAULT 2100,
      protein_g INTEGER NOT NULL DEFAULT 160,
      carbs_g INTEGER NOT NULL DEFAULT 210,
      fat_g INTEGER NOT NULL DEFAULT 68,
      onboarding_completed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS meal_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      meal_type TEXT NOT NULL,
      raw_input TEXT NOT NULL,
      title TEXT NOT NULL,
      items_json TEXT NOT NULL,
      calories INTEGER NOT NULL,
      protein_g INTEGER NOT NULL,
      carbs_g INTEGER NOT NULL,
      fat_g INTEGER NOT NULL,
      ai_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_meal_logs_user_date ON meal_logs(user_id, date);

    CREATE TABLE IF NOT EXISTS daily_meal_plans (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      target_calories INTEGER NOT NULL,
      target_protein_g INTEGER NOT NULL,
      target_carbs_g INTEGER NOT NULL,
      target_fat_g INTEGER NOT NULL,
      adjustment_reason TEXT NOT NULL,
      strategy_badge TEXT NOT NULL,
      meals_json TEXT NOT NULL,
      source_date TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, date)
    );

    CREATE TABLE IF NOT EXISTS workout_plans (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      days_json TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS workout_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      plan_id TEXT,
      day_id TEXT NOT NULL,
      day_name TEXT NOT NULL,
      date TEXT NOT NULL,
      duration_min INTEGER NOT NULL DEFAULT 45,
      notes TEXT NOT NULL DEFAULT '',
      exercises_json TEXT NOT NULL,
      total_volume_kg REAL NOT NULL DEFAULT 0,
      completed_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_workout_sessions_user_date ON workout_sessions(user_id, date);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      suggested_action_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_messages_user_created ON chat_messages(user_id, created_at);

    CREATE TABLE IF NOT EXISTS weight_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      weight_kg REAL NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_weight_logs_user_date ON weight_logs(user_id, date);

    CREATE TABLE IF NOT EXISTS activity_logs (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      activity_type TEXT NOT NULL,
      title TEXT NOT NULL,
      duration_min INTEGER NOT NULL DEFAULT 60,
      distance_km REAL,
      effort_level TEXT NOT NULL DEFAULT 'moderate',
      feeling_notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_activity_logs_user_date ON activity_logs(user_id, date);
  `);

  // Safe schema migration for existing SQLite databases created before these columns existed
  const profileCols = db.prepare('PRAGMA table_info(profiles)').all() as Array<{ name: string }>;
  const existingCols = new Set(profileCols.map((c) => c.name));
  const migrations: Array<[string, string]> = [
    ['digestive_rules', "ALTER TABLE profiles ADD COLUMN digestive_rules TEXT NOT NULL DEFAULT ''"],
    [
      'meal_schedule',
      "ALTER TABLE profiles ADD COLUMN meal_schedule TEXT NOT NULL DEFAULT 'Desayuno 07:30 · Almuerzo 14:00 · Once/Cena 19:30'",
    ],
    [
      'weekly_activity_schedule',
      "ALTER TABLE profiles ADD COLUMN weekly_activity_schedule TEXT NOT NULL DEFAULT ''",
    ],
    ['inbody_mme_kg', 'ALTER TABLE profiles ADD COLUMN inbody_mme_kg REAL'],
    ['inbody_body_fat_pct', 'ALTER TABLE profiles ADD COLUMN inbody_body_fat_pct REAL'],
    ['inbody_bmr_kcal', 'ALTER TABLE profiles ADD COLUMN inbody_bmr_kcal INTEGER'],
  ];
  for (const [col, sql] of migrations) {
    if (!existingCols.has(col)) {
      db.exec(sql);
    }
  }

  dbInstance = db;
  return db;
}

export function getDb(): DatabaseSync {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

export function closeDatabase(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

export function queryOne<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
  return getDb().prepare(sql).get(...params) as unknown as T | undefined;
}

export function queryAll<T>(sql: string, ...params: SQLInputValue[]): T[] {
  return getDb().prepare(sql).all(...params) as unknown as T[];
}
