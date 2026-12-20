import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  getDb,
  queryAll,
  queryOne,
  type ProfileRecord,
  type WeightLogRecord,
  type WorkoutSessionRecord,
} from '../db/database.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  extractInBodyFromPhotoWithGemini,
  generateNextDayRebalancePlan,
  generateProgressInsightWithGemini,
  generateWorkoutPlanWithGemini,
} from '../services/gemini.ts';
import { computeUserProgressAnalytics } from '../services/progressAnalytics.ts';
import {
  addDaysISO,
  calculateMacroTargets,
  getTodayISO,
  summarizeDailyMeals,
} from '../services/nutrition.ts';

export const profileRouter = Router();
profileRouter.use(requireAuth);

const updateProfileSchema = z.object({
  age: z.number().int().min(14).max(95),
  sex: z.enum(['male', 'female', 'other']),
  height_cm: z.number().min(120).max(230),
  weight_kg: z.number().min(35).max(250),
  target_weight_kg: z.number().min(35).max(250),
  goal: z.enum(['lose_fat', 'maintain', 'gain_muscle', 'recomp']),
  activity_level: z.enum(['sedentary', 'light', 'moderate', 'active', 'athlete']),
  training_days_per_week: z.number().int().min(2).max(6),
  equipment: z.enum(['gym', 'home_dumbbells', 'bodyweight']),
  diet_preferences: z.string().min(1).max(240).default('Omnívora equilibrada'),
  allergies: z.string().max(240).default('Ninguna'),
  digestive_rules: z.string().max(400).optional(),
  meal_schedule: z.string().max(240).optional(),
  weekly_activity_schedule: z.string().max(320).optional(),
  inbody_mme_kg: z.number().min(10).max(90).nullable().optional(),
  inbody_body_fat_pct: z.number().min(3).max(65).nullable().optional(),
  inbody_bmr_kcal: z.number().int().min(800).max(3800).nullable().optional(),
});

profileRouter.get('/', (req: AuthenticatedRequest, res) => {
  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', req.user!.id)!;
  res.json({ profile });
});

profileRouter.put('/', (req: AuthenticatedRequest, res) => {
  const parsed = updateProfileSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos de perfil inválidos.', details: parsed.error.flatten() });
    return;
  }

  const data = parsed.data;
  const current = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', req.user!.id)!;
  const nextMme = data.inbody_mme_kg !== undefined ? data.inbody_mme_kg : current.inbody_mme_kg;
  const nextBodyFat =
    data.inbody_body_fat_pct !== undefined ? data.inbody_body_fat_pct : current.inbody_body_fat_pct;
  const nextBmr =
    data.inbody_bmr_kcal !== undefined ? data.inbody_bmr_kcal : current.inbody_bmr_kcal;

  const macros = calculateMacroTargets({
    ...data,
    inbody_mme_kg: nextMme,
    inbody_body_fat_pct: nextBodyFat,
    inbody_bmr_kcal: nextBmr,
  });
  const now = new Date().toISOString();
  const db = getDb();

  db.prepare(
    `UPDATE profiles SET
      age = ?, sex = ?, height_cm = ?, weight_kg = ?, target_weight_kg = ?,
      goal = ?, activity_level = ?, training_days_per_week = ?, equipment = ?,
      diet_preferences = ?, allergies = ?,
      digestive_rules = ?, meal_schedule = ?, weekly_activity_schedule = ?,
      inbody_mme_kg = ?, inbody_body_fat_pct = ?, inbody_bmr_kcal = ?,
      daily_calories = ?, protein_g = ?, carbs_g = ?, fat_g = ?,
      onboarding_completed = 1, updated_at = ?
     WHERE user_id = ?`,
  ).run(
    data.age,
    data.sex,
    data.height_cm,
    data.weight_kg,
    data.target_weight_kg,
    data.goal,
    data.activity_level,
    data.training_days_per_week,
    data.equipment,
    data.diet_preferences.trim() || 'Omnívora equilibrada',
    data.allergies.trim() || 'Ninguna',
    data.digestive_rules !== undefined ? data.digestive_rules.trim() : current.digestive_rules,
    data.meal_schedule !== undefined ? data.meal_schedule.trim() : current.meal_schedule,
    data.weekly_activity_schedule !== undefined
      ? data.weekly_activity_schedule.trim()
      : current.weekly_activity_schedule,
    nextMme,
    nextBodyFat,
    nextBmr,
    macros.daily_calories,
    macros.protein_g,
    macros.carbs_g,
    macros.fat_g,
    now,
    req.user!.id,
  );

  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', req.user!.id)!;

  // Ensure initial weight log exists when onboarding completes
  const existingWeightCount = queryOne<{ cnt: number }>(
    'SELECT COUNT(*) as cnt FROM weight_logs WHERE user_id = ?',
    req.user!.id,
  );
  if (!existingWeightCount || existingWeightCount.cnt === 0) {
    db.prepare(
      'INSERT INTO weight_logs (id, user_id, date, weight_kg, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(crypto.randomUUID(), req.user!.id, getTodayISO(), data.weight_kg, 'Peso inicial', now);
  }

  res.json({ profile });
});

profileRouter.get('/weights', (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
  const logs = queryAll<WeightLogRecord>(
    'SELECT * FROM weight_logs WHERE user_id = ? ORDER BY date ASC, created_at ASC LIMIT 60',
    userId,
  );

  const startKg = logs.length > 0 ? logs[0].weight_kg : profile.weight_kg;
  const currentKg = logs.length > 0 ? logs[logs.length - 1].weight_kg : profile.weight_kg;
  const changeKg = Number((currentKg - startKg).toFixed(1));
  const remainingKg = Number((currentKg - profile.target_weight_kg).toFixed(1));

  res.json({
    logs,
    summary: {
      start_kg: startKg,
      current_kg: currentKg,
      target_kg: profile.target_weight_kg,
      change_kg: changeKg,
      remaining_kg: remainingKg,
    },
  });
});

const createWeightSchema = z.object({
  weight_kg: z.number().min(35).max(250),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  note: z.string().max(140).optional().default(''),
});

profileRouter.post('/weights', (req: AuthenticatedRequest, res) => {
  const parsed = createWeightSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Ingresa un peso válido entre 35 y 250 kg.' });
    return;
  }

  const db = getDb();
  const userId = req.user!.id;
  const date = parsed.data.date ?? getTodayISO();
  const now = new Date().toISOString();
  const id = crypto.randomUUID();

  db.prepare(
    'INSERT INTO weight_logs (id, user_id, date, weight_kg, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, userId, date, parsed.data.weight_kg, parsed.data.note.trim(), now);

  // Update profile weight & recalculate daily macros smoothly
  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
  const updatedMacros = calculateMacroTargets({
    age: profile.age,
    sex: profile.sex,
    height_cm: profile.height_cm,
    weight_kg: parsed.data.weight_kg,
    goal: profile.goal,
    activity_level: profile.activity_level,
  });

  db.prepare(
    `UPDATE profiles SET weight_kg = ?, daily_calories = ?, protein_g = ?, carbs_g = ?, fat_g = ?, updated_at = ?
     WHERE user_id = ?`,
  ).run(
    parsed.data.weight_kg,
    updatedMacros.daily_calories,
    updatedMacros.protein_g,
    updatedMacros.carbs_g,
    updatedMacros.fat_g,
    now,
    userId,
  );

  const savedLog = queryOne<WeightLogRecord>('SELECT * FROM weight_logs WHERE id = ?', id)!;
  const updatedProfile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;

  res.status(201).json({ log: savedLog, profile: updatedProfile });
});

profileRouter.delete('/weights/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const logId = String(req.params.id);
  const existing = queryOne<{ id: string }>(
    'SELECT id FROM weight_logs WHERE id = ? AND user_id = ?',
    logId,
    userId,
  );
  if (!existing) {
    res.status(404).json({ error: 'Registro de peso no encontrado.' });
    return;
  }
  db.prepare('DELETE FROM weight_logs WHERE id = ? AND user_id = ?').run(logId, userId);
  res.json({ ok: true, deletedId: logId });
});

const inbodyScanSchema = z.object({
  image_base64: z.string().min(10).max(9_000_000),
  image_mime_type: z.string().max(60).optional(),
});

profileRouter.post('/inbody-scan', async (req: AuthenticatedRequest, res) => {
  const parsed = inbodyScanSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Adjunta una imagen válida de tu hoja InBody.' });
    return;
  }

  const extracted = await extractInBodyFromPhotoWithGemini({
    base64: parsed.data.image_base64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, ''),
    mimeType: parsed.data.image_mime_type || 'image/jpeg',
  });

  const db = getDb();
  const userId = req.user!.id;
  const current = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
  const now = new Date().toISOString();

  const weightKg = extracted.weight_kg ?? current.weight_kg;
  const mmeKg = extracted.inbody_mme_kg ?? current.inbody_mme_kg;
  const bodyFatPct = extracted.inbody_body_fat_pct ?? current.inbody_body_fat_pct;
  const bmrKcal = extracted.inbody_bmr_kcal ?? current.inbody_bmr_kcal;

  const updatedMacros = calculateMacroTargets({
    age: current.age,
    sex: current.sex,
    height_cm: current.height_cm,
    weight_kg: weightKg,
    goal: current.goal,
    activity_level: current.activity_level,
    inbody_mme_kg: mmeKg,
    inbody_body_fat_pct: bodyFatPct,
    inbody_bmr_kcal: bmrKcal,
  });

  db.prepare(
    `UPDATE profiles SET
      weight_kg = ?, inbody_mme_kg = ?, inbody_body_fat_pct = ?, inbody_bmr_kcal = ?,
      daily_calories = ?, protein_g = ?, carbs_g = ?, fat_g = ?, updated_at = ?
     WHERE user_id = ?`,
  ).run(
    weightKg,
    mmeKg,
    bodyFatPct,
    bmrKcal,
    updatedMacros.daily_calories,
    updatedMacros.protein_g,
    updatedMacros.carbs_g,
    updatedMacros.fat_g,
    now,
    userId,
  );

  if (extracted.weight_kg) {
    db.prepare(
      'INSERT INTO weight_logs (id, user_id, date, weight_kg, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(crypto.randomUUID(), userId, getTodayISO(), extracted.weight_kg, 'Escaneo InBody', now);
  }

  const updatedProfile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
  res.json({ extracted, profile: updatedProfile });
});

profileRouter.get('/analytics', (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
  const analytics = computeUserProgressAnalytics(userId, profile);
  res.json({ analytics });
});

profileRouter.post('/progress-insight', async (req: AuthenticatedRequest, res) => {
  const userId = req.user!.id;
  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
  const analytics = computeUserProgressAnalytics(userId, profile);
  const insight = await generateProgressInsightWithGemini(
    profile,
    analytics.summary,
    analytics.weight_summary,
  );
  res.json({ insight, analytics });
});

profileRouter.post('/bootstrap', async (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;

  const today = getTodayISO();
  const tomorrow = addDaysISO(today, 1);
  const emptyTotals = summarizeDailyMeals([], {
    daily_calories: profile.daily_calories,
    protein_g: profile.protein_g,
    carbs_g: profile.carbs_g,
    fat_g: profile.fat_g,
  });

  const recentSessions = queryAll<WorkoutSessionRecord>(
    'SELECT * FROM workout_sessions WHERE user_id = ? ORDER BY completed_at DESC LIMIT 5',
    userId,
  );

  const [tomorrowPlanAI, workoutPlanAI] = await Promise.all([
    generateNextDayRebalancePlan(profile, today, tomorrow, [], emptyTotals),
    generateWorkoutPlanWithGemini(profile, recentSessions),
  ]);

  const now = new Date().toISOString();
  const planId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO daily_meal_plans (
      id, user_id, date, target_calories, target_protein_g, target_carbs_g, target_fat_g,
      adjustment_reason, strategy_badge, meals_json, source_date, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id, date) DO UPDATE SET
      target_calories = excluded.target_calories,
      target_protein_g = excluded.target_protein_g,
      target_carbs_g = excluded.target_carbs_g,
      target_fat_g = excluded.target_fat_g,
      adjustment_reason = excluded.adjustment_reason,
      strategy_badge = excluded.strategy_badge,
      meals_json = excluded.meals_json,
      source_date = excluded.source_date,
      updated_at = excluded.updated_at`,
  ).run(
    planId,
    userId,
    tomorrow,
    tomorrowPlanAI.target_calories,
    tomorrowPlanAI.target_protein_g,
    tomorrowPlanAI.target_carbs_g,
    tomorrowPlanAI.target_fat_g,
    tomorrowPlanAI.adjustment_reason,
    tomorrowPlanAI.strategy_badge,
    JSON.stringify(tomorrowPlanAI.meals),
    today,
    now,
    now,
  );

  db.prepare('UPDATE workout_plans SET active = 0 WHERE user_id = ?').run(userId);
  const workoutId = crypto.randomUUID();
  db.prepare(
    `INSERT INTO workout_plans (id, user_id, title, summary, days_json, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run(
    workoutId,
    userId,
    workoutPlanAI.title,
    workoutPlanAI.summary,
    JSON.stringify(workoutPlanAI.days),
    now,
    now,
  );

  res.json({
    ok: true,
    aiMode: tomorrowPlanAI.ai_mode,
    tomorrowPlan: {
      date: tomorrow,
      ...tomorrowPlanAI,
    },
    workoutPlan: {
      id: workoutId,
      ...workoutPlanAI,
    },
  });
});
