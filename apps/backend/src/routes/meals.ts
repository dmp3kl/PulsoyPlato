import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  getDb,
  queryAll,
  queryOne,
  type ActivityLogRecord,
  type DailyMealPlanRecord,
  type MealItem,
  type MealLogRecord,
  type PlannedMeal,
  type ProfileRecord,
} from '../db/database.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  analyzeMealWithGemini,
  generateEmergencyPostWorkoutWithGemini,
  generateNextDayRebalancePlan,
  recommendNextMealTodayWithGemini,
} from '../services/gemini.ts';
import { addDaysISO, getTodayISO, summarizeDailyMeals } from '../services/nutrition.ts';

export const mealsRouter = Router();
mealsRouter.use(requireAuth);

function serializeMeal(row: MealLogRecord) {
  return {
    ...row,
    items: JSON.parse(row.items_json) as MealItem[],
  };
}

function serializePlan(row: DailyMealPlanRecord | undefined) {
  if (!row) return null;
  return {
    ...row,
    meals: JSON.parse(row.meals_json) as PlannedMeal[],
  };
}

async function upsertTomorrowPlan(userId: string, profile: ProfileRecord, sourceDate: string) {
  const db = getDb();
  const targetDate = addDaysISO(sourceDate, 1);
  const sourceMeals = queryAll<MealLogRecord>(
    'SELECT * FROM meal_logs WHERE user_id = ? AND date = ? ORDER BY created_at ASC',
    userId,
    sourceDate,
  );

  const sourceTotals = summarizeDailyMeals(sourceMeals, {
    daily_calories: profile.daily_calories,
    protein_g: profile.protein_g,
    carbs_g: profile.carbs_g,
    fat_g: profile.fat_g,
  });

  const adaptive = await generateNextDayRebalancePlan(
    profile,
    sourceDate,
    targetDate,
    sourceMeals,
    sourceTotals,
  );

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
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
    id,
    userId,
    targetDate,
    adaptive.target_calories,
    adaptive.target_protein_g,
    adaptive.target_carbs_g,
    adaptive.target_fat_g,
    adaptive.adjustment_reason,
    adaptive.strategy_badge,
    JSON.stringify(adaptive.meals),
    sourceDate,
    now,
    now,
  );

  const saved = queryOne<DailyMealPlanRecord>(
    'SELECT * FROM daily_meal_plans WHERE user_id = ? AND date = ?',
    userId,
    targetDate,
  );

  return {
    plan: serializePlan(saved),
    aiMode: adaptive.ai_mode,
  };
}

mealsRouter.get('/', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
    ? req.query.date
    : getTodayISO();
  const tomorrow = addDaysISO(date, 1);

  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
  const meals = queryAll<MealLogRecord>(
    'SELECT * FROM meal_logs WHERE user_id = ? AND date = ? ORDER BY created_at DESC',
    userId,
    date,
  );

  const todayPlan = queryOne<DailyMealPlanRecord>(
    'SELECT * FROM daily_meal_plans WHERE user_id = ? AND date = ?',
    userId,
    date,
  );

  const tomorrowPlan = queryOne<DailyMealPlanRecord>(
    'SELECT * FROM daily_meal_plans WHERE user_id = ? AND date = ?',
    userId,
    tomorrow,
  );

  const activeTargets = todayPlan
    ? {
        daily_calories: todayPlan.target_calories,
        protein_g: todayPlan.target_protein_g,
        carbs_g: todayPlan.target_carbs_g,
        fat_g: todayPlan.target_fat_g,
      }
    : {
        daily_calories: profile.daily_calories,
        protein_g: profile.protein_g,
        carbs_g: profile.carbs_g,
        fat_g: profile.fat_g,
      };

  const totals = summarizeDailyMeals(meals, activeTargets);

  res.json({
    date,
    tomorrowDate: tomorrow,
    targets: activeTargets,
    baseTargets: {
      daily_calories: profile.daily_calories,
      protein_g: profile.protein_g,
      carbs_g: profile.carbs_g,
      fat_g: profile.fat_g,
    },
    totals,
    meals: meals.map(serializeMeal),
    todayPlan: serializePlan(todayPlan),
    tomorrowPlan: serializePlan(tomorrowPlan),
  });
});

const logAiMealSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    meal_type: z.enum(['breakfast', 'lunch', 'dinner', 'snack']).default('lunch'),
    raw_input: z.string().max(400).optional().default(''),
    image_base64: z.string().max(9_000_000).optional(),
    image_mime_type: z.string().max(60).optional(),
    auto_rebalance: z.boolean().default(true),
  })
  .refine((d) => d.raw_input.trim().length >= 2 || Boolean(d.image_base64), {
    message: 'Describe qué comiste o adjunta una foto del plato.',
  });

mealsRouter.post('/log-ai', async (req: AuthenticatedRequest, res) => {
  const parsed = logAiMealSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Describe qué comiste o adjunta una foto del plato.' });
    return;
  }

  const db = getDb();
  const userId = req.user!.id;
  const date = parsed.data.date ?? getTodayISO();
  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;

  const existingMeals = queryAll<MealLogRecord>(
    'SELECT * FROM meal_logs WHERE user_id = ? AND date = ?',
    userId,
    date,
  );

  const baseTargets = {
    daily_calories: profile.daily_calories,
    protein_g: profile.protein_g,
    carbs_g: profile.carbs_g,
    fat_g: profile.fat_g,
  };
  const totalsBefore = summarizeDailyMeals(existingMeals, baseTargets);

  const imageInput = parsed.data.image_base64
    ? {
        base64: parsed.data.image_base64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, ''),
        mimeType: parsed.data.image_mime_type || 'image/jpeg',
      }
    : undefined;

  const analyzed = await analyzeMealWithGemini(
    parsed.data.raw_input,
    parsed.data.meal_type,
    profile,
    totalsBefore,
    imageInput,
  );

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  db.prepare(
    `INSERT INTO meal_logs (
      id, user_id, date, meal_type, raw_input, title, items_json,
      calories, protein_g, carbs_g, fat_g, ai_notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    userId,
    date,
    parsed.data.meal_type,
    parsed.data.raw_input.trim() || '[Foto del plato]',
    analyzed.title,
    JSON.stringify(analyzed.items),
    analyzed.calories,
    analyzed.protein_g,
    analyzed.carbs_g,
    analyzed.fat_g,
    analyzed.ai_notes,
    now,
  );

  const savedMeal = queryOne<MealLogRecord>('SELECT * FROM meal_logs WHERE id = ?', id)!;
  const allTodayMeals = queryAll<MealLogRecord>(
    'SELECT * FROM meal_logs WHERE user_id = ? AND date = ? ORDER BY created_at DESC',
    userId,
    date,
  );
  const todayTotals = summarizeDailyMeals(allTodayMeals, baseTargets);

  let tomorrowPlan = null;
  if (parsed.data.auto_rebalance) {
    const rebalanced = await upsertTomorrowPlan(userId, profile, date);
    tomorrowPlan = rebalanced.plan;
  }

  res.status(201).json({
    meal: serializeMeal(savedMeal),
    todayTotals,
    tomorrowPlan,
    aiMode: analyzed.ai_mode,
  });
});

mealsRouter.post('/rebalance-tomorrow', async (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const sourceDate =
    typeof req.body?.source_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.source_date)
      ? req.body.source_date
      : getTodayISO();

  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
  const result = await upsertTomorrowPlan(userId, profile, sourceDate);

  res.json({
    tomorrowPlan: result.plan,
    aiMode: result.aiMode,
  });
});

mealsRouter.delete('/:id', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const mealId = String(req.params.id);
  const existing = queryOne<{ id: string; date: string }>(
    'SELECT id, date FROM meal_logs WHERE id = ? AND user_id = ?',
    mealId,
    userId,
  );

  if (!existing) {
    res.status(404).json({ error: 'Comida no encontrada.' });
    return;
  }

  db.prepare('DELETE FROM meal_logs WHERE id = ? AND user_id = ?').run(existing.id, userId);
  res.json({ ok: true, deletedId: existing.id, date: existing.date });
});

const recommendNextSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  next_meal_slot: z.string().min(2).max(60).default('Once / Cena'),
  trains_later_today: z.boolean().default(false),
});

mealsRouter.post('/recommend-next', async (req: AuthenticatedRequest, res) => {
  const parsed = recommendNextSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Parámetros inválidos para recomendación.' });
    return;
  }

  const userId = req.user!.id;
  const date = parsed.data.date ?? getTodayISO();
  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
  const todayMeals = queryAll<MealLogRecord>(
    'SELECT * FROM meal_logs WHERE user_id = ? AND date = ? ORDER BY created_at ASC',
    userId,
    date,
  );
  const recentActivities = queryAll<ActivityLogRecord>(
    'SELECT * FROM activity_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 5',
    userId,
  );

  const todayTotals = summarizeDailyMeals(todayMeals, {
    daily_calories: profile.daily_calories,
    protein_g: profile.protein_g,
    carbs_g: profile.carbs_g,
    fat_g: profile.fat_g,
  });

  const recommendation = await recommendNextMealTodayWithGemini(
    profile,
    todayMeals,
    todayTotals,
    parsed.data.next_meal_slot,
    parsed.data.trains_later_today,
    recentActivities,
  );

  res.json({ recommendation });
});

const emergencySnackSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  feeling: z.string().max(250).optional().default('Llegué muy agotado/a del entrenamiento y necesito comer algo rápido'),
});

mealsRouter.post('/emergency-snack', async (req: AuthenticatedRequest, res) => {
  const parsed = emergencySnackSchema.safeParse(req.body ?? {});
  const userId = req.user!.id;
  const date = parsed.success && parsed.data.date ? parsed.data.date : getTodayISO();
  const feeling = parsed.success ? parsed.data.feeling : 'Llegué agotado/a del gimnasio';

  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
  const todayMeals = queryAll<MealLogRecord>(
    'SELECT * FROM meal_logs WHERE user_id = ? AND date = ?',
    userId,
    date,
  );
  const todayTotals = summarizeDailyMeals(todayMeals, {
    daily_calories: profile.daily_calories,
    protein_g: profile.protein_g,
    carbs_g: profile.carbs_g,
    fat_g: profile.fat_g,
  });

  const protocol = await generateEmergencyPostWorkoutWithGemini(profile, todayTotals, feeling);
  res.json({ protocol });
});
