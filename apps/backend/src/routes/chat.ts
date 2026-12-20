import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  getDb,
  queryAll,
  queryOne,
  type ActivityLogRecord,
  type ChatMessageRecord,
  type DailyMealPlanRecord,
  type MealLogRecord,
  type ProfileRecord,
  type WorkoutSessionRecord,
} from '../db/database.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import { chatWithGeminiCoach, generateNextDayRebalancePlan } from '../services/gemini.ts';
import {
  addDaysISO,
  calculateMacroTargets,
  getTodayISO,
  summarizeDailyMeals,
} from '../services/nutrition.ts';

export const chatRouter = Router();
chatRouter.use(requireAuth);

function serializeMessage(row: ChatMessageRecord) {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    suggested_action: row.suggested_action_json ? JSON.parse(row.suggested_action_json) : null,
    created_at: row.created_at,
  };
}

chatRouter.get('/messages', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;

  let rows = queryAll<ChatMessageRecord>(
    'SELECT * FROM chat_messages WHERE user_id = ? ORDER BY created_at ASC LIMIT 60',
    userId,
  );

  if (rows.length === 0) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const welcome = `¡Hola ${req.user!.name.split(' ')[0]}! Soy tu coach KairoFit impulsado por Gemini.\n\nRecuerdo tus metas, lo que comes cada día y tus entrenamientos. Cuéntame si comiste algo fuera del plan, si quieres cambiar un plato mañana o adaptar tu rutina de hoy.`;
    db.prepare(
      'INSERT INTO chat_messages (id, user_id, role, content, suggested_action_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, userId, 'assistant', welcome, null, now);

    rows = queryAll<ChatMessageRecord>(
      'SELECT * FROM chat_messages WHERE user_id = ? ORDER BY created_at ASC',
      userId,
    );
  }

  res.json({
    messages: rows.map(serializeMessage),
    quickReplies: [
      '¿Cómo voy con mis macros hoy?',
      'Me pasé con la comida, ajusta mañana',
      'Solo tengo 30 min para entrenar hoy',
    ],
  });
});

const sendChatSchema = z.object({
  message: z.string().min(1).max(1000),
});

chatRouter.post('/send', async (req: AuthenticatedRequest, res) => {
  const parsed = sendChatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Escribe un mensaje para tu coach.' });
    return;
  }

  const db = getDb();
  const userId = req.user!.id;
  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;

  const todayDate = getTodayISO();
  const tomorrowDate = addDaysISO(todayDate, 1);

  const todayMeals = queryAll<MealLogRecord>(
    'SELECT * FROM meal_logs WHERE user_id = ? AND date = ? ORDER BY created_at ASC',
    userId,
    todayDate,
  );

  const todayTotals = summarizeDailyMeals(todayMeals, {
    daily_calories: profile.daily_calories,
    protein_g: profile.protein_g,
    carbs_g: profile.carbs_g,
    fat_g: profile.fat_g,
  });

  const tomorrowPlan = queryOne<DailyMealPlanRecord>(
    'SELECT * FROM daily_meal_plans WHERE user_id = ? AND date = ?',
    userId,
    tomorrowDate,
  );

  const tomorrowPlanSummary = tomorrowPlan
    ? `${tomorrowPlan.strategy_badge} (${tomorrowPlan.target_calories} kcal, ${tomorrowPlan.target_protein_g}g P): ${tomorrowPlan.adjustment_reason}`
    : 'Aún sin plan adaptado generado para mañana.';

  const recentSessions = queryAll<WorkoutSessionRecord>(
    'SELECT * FROM workout_sessions WHERE user_id = ? ORDER BY completed_at DESC LIMIT 3',
    userId,
  );

  const recentActivities = queryAll<ActivityLogRecord>(
    'SELECT * FROM activity_logs WHERE user_id = ? ORDER BY date DESC, created_at DESC LIMIT 4',
    userId,
  );

  const workoutsParts: string[] = [];
  if (recentSessions.length > 0) {
    workoutsParts.push(
      ...recentSessions.map(
        (s) => `${s.date}: ${s.day_name} (${s.duration_min}m, ${Math.round(s.total_volume_kg)} kg vol)`,
      ),
    );
  }
  if (recentActivities.length > 0) {
    workoutsParts.push(
      ...recentActivities.map(
        (a) =>
          `${a.date}: ${a.title}${a.distance_km ? ` ${a.distance_km}km` : ''} (${a.duration_min}m, esfuerzo: ${a.effort_level}${a.feeling_notes ? `, "${a.feeling_notes}"` : ''})`,
      ),
    );
  }

  const recentWorkoutsSummary =
    workoutsParts.length > 0 ? workoutsParts.join(' | ') : 'Sin sesiones registradas aún';

  const history = queryAll<ChatMessageRecord>(
    'SELECT * FROM chat_messages WHERE user_id = ? ORDER BY created_at ASC LIMIT 20',
    userId,
  );

  const userMsgId = crypto.randomUUID();
  const userTime = new Date().toISOString();
  db.prepare(
    'INSERT INTO chat_messages (id, user_id, role, content, suggested_action_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(userMsgId, userId, 'user', parsed.data.message.trim(), null, userTime);

  const aiReply = await chatWithGeminiCoach(
    profile,
    {
      todayDate,
      tomorrowDate,
      todayMeals,
      todayTotals,
      tomorrowPlanSummary,
      recentWorkoutsSummary,
    },
    history,
    parsed.data.message.trim(),
  );

  // Persist any meals, weight, or digestive rules automatically extracted by Coach Gemini!
  const autoLoggedMeals: Array<{
    id: string;
    meal_type: MealLogRecord['meal_type'];
    title: string;
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
  }> = [];

  if (aiReply.logged_meals && aiReply.logged_meals.length > 0) {
    const nowIso = new Date().toISOString();
    for (const m of aiReply.logged_meals) {
      const mealId = crypto.randomUUID();
      db.prepare(
        `INSERT INTO meal_logs (
          id, user_id, date, meal_type, raw_input, title, items_json,
          calories, protein_g, carbs_g, fat_g, ai_notes, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        mealId,
        userId,
        todayDate,
        m.meal_type,
        parsed.data.message.trim(),
        m.title,
        JSON.stringify(m.items),
        m.calories,
        m.protein_g,
        m.carbs_g,
        m.fat_g,
        m.ai_notes,
        nowIso,
      );
      autoLoggedMeals.push({
        id: mealId,
        meal_type: m.meal_type,
        title: m.title,
        calories: m.calories,
        protein_g: m.protein_g,
        carbs_g: m.carbs_g,
        fat_g: m.fat_g,
      });
    }

    // Also keep tomorrow's adaptive plan in sync with the newly logged meals
    const allTodayMeals = queryAll<MealLogRecord>(
      'SELECT * FROM meal_logs WHERE user_id = ? AND date = ? ORDER BY created_at ASC',
      userId,
      todayDate,
    );
    const updatedTotals = summarizeDailyMeals(allTodayMeals, {
      daily_calories: profile.daily_calories,
      protein_g: profile.protein_g,
      carbs_g: profile.carbs_g,
      fat_g: profile.fat_g,
    });
    const adaptive = await generateNextDayRebalancePlan(
      profile,
      todayDate,
      tomorrowDate,
      allTodayMeals,
      updatedTotals,
    );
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
      crypto.randomUUID(),
      userId,
      tomorrowDate,
      adaptive.target_calories,
      adaptive.target_protein_g,
      adaptive.target_carbs_g,
      adaptive.target_fat_g,
      adaptive.adjustment_reason,
      adaptive.strategy_badge,
      JSON.stringify(adaptive.meals),
      todayDate,
      nowIso,
      nowIso,
    );
  }

  let autoLoggedWeightKg: number | null = null;
  if (aiReply.logged_weight_kg) {
    const nowIso = new Date().toISOString();
    autoLoggedWeightKg = aiReply.logged_weight_kg;
    db.prepare(
      'INSERT INTO weight_logs (id, user_id, date, weight_kg, note, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(crypto.randomUUID(), userId, todayDate, autoLoggedWeightKg, 'Registrado desde Coach AI', nowIso);

    const updatedMacros = calculateMacroTargets({
      age: profile.age,
      sex: profile.sex,
      height_cm: profile.height_cm,
      weight_kg: autoLoggedWeightKg,
      goal: profile.goal,
      activity_level: profile.activity_level,
      inbody_mme_kg: profile.inbody_mme_kg,
      inbody_body_fat_pct: profile.inbody_body_fat_pct,
      inbody_bmr_kcal: profile.inbody_bmr_kcal,
    });
    db.prepare(
      `UPDATE profiles SET weight_kg = ?, daily_calories = ?, protein_g = ?, carbs_g = ?, fat_g = ?, updated_at = ?
       WHERE user_id = ?`,
    ).run(
      autoLoggedWeightKg,
      updatedMacros.daily_calories,
      updatedMacros.protein_g,
      updatedMacros.carbs_g,
      updatedMacros.fat_g,
      nowIso,
      userId,
    );
  }

  let autoAddedRule: string | null = null;
  if (aiReply.new_allergy_or_rule) {
    autoAddedRule = aiReply.new_allergy_or_rule;
    const existingRules = profile.digestive_rules ? `${profile.digestive_rules} · ` : '';
    if (!existingRules.toLowerCase().includes(autoAddedRule.toLowerCase())) {
      db.prepare('UPDATE profiles SET digestive_rules = ?, updated_at = ? WHERE user_id = ?').run(
        `${existingRules}${autoAddedRule}`.slice(0, 390),
        new Date().toISOString(),
        userId,
      );
    }
  }

  const assistantMsgId = crypto.randomUUID();
  const assistantTime = new Date(Date.now() + 5).toISOString();
  const hasAutoLogged =
    autoLoggedMeals.length > 0 || autoLoggedWeightKg !== null || autoAddedRule !== null;
  const actionPayload =
    (aiReply.suggested_action && aiReply.suggested_action.type !== 'none') || hasAutoLogged
      ? {
          type: aiReply.suggested_action?.type ?? 'none',
          label: aiReply.suggested_action?.label,
          auto_logged: hasAutoLogged
            ? {
                meals: autoLoggedMeals,
                weight_kg: autoLoggedWeightKg,
                rule: autoAddedRule,
              }
            : undefined,
        }
      : null;

  db.prepare(
    'INSERT INTO chat_messages (id, user_id, role, content, suggested_action_json, created_at) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    assistantMsgId,
    userId,
    'assistant',
    aiReply.reply,
    actionPayload ? JSON.stringify(actionPayload) : null,
    assistantTime,
  );

  const savedUserMsg = queryOne<ChatMessageRecord>(
    'SELECT * FROM chat_messages WHERE id = ?',
    userMsgId,
  )!;
  const savedAssistantMsg = queryOne<ChatMessageRecord>(
    'SELECT * FROM chat_messages WHERE id = ?',
    assistantMsgId,
  )!;

  res.status(201).json({
    userMessage: serializeMessage(savedUserMsg),
    assistantMessage: serializeMessage(savedAssistantMsg),
    quickReplies: aiReply.quick_replies,
    suggestedAction: actionPayload,
    autoLogged: hasAutoLogged
      ? {
          meals: autoLoggedMeals,
          weight_kg: autoLoggedWeightKg,
          rule: autoAddedRule,
        }
      : null,
    aiMode: aiReply.ai_mode,
  });
});

chatRouter.delete('/messages', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  db.prepare('DELETE FROM chat_messages WHERE user_id = ?').run(req.user!.id);
  res.json({ ok: true });
});
