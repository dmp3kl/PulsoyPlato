import {
  cacheProductUnderBarcode,
  detectAllergenWarnings,
  lookupBarcodeProduct,
  scanNutritionLabelAndCache,
  searchProductsByNameChile,
} from '../local/barcodeService';
import {
  createDefaultProfile,
  createId,
  DEFAULT_GEMINI_MODEL,
  exportBackupJson,
  getGeminiCredentials,
  importBackupJson,
  loadLocalDb,
  saveGeminiCredentials,
  saveLocalDb,
} from '../local/localDb';
import {
  adaptWorkoutDayDirect,
  analyzeMealDirect,
  analyzeMedicationDirect,
  calculateRecipeDirect,
  chatCoachDirect,
  emergencyPostWorkoutDirect,
  extractCyclingPhotoDirect,
  extractInBodyDirect,
  extractWorkoutPhotoDirect,
  generateNextDayRebalanceDirect,
  generateProgressInsightDirect,
  generateWorkoutPlanDirect,
  recommendNextMealTodayDirect,
  testGeminiConnection,
  type HolisticNutritionContext,
} from '../local/localGemini';
import {
  addDaysISO,
  calculateMacroTargets,
  computeLocalProgressAnalytics,
  getTodayISO,
  normalizeGoals,
  summarizeDailyMeals,
} from '../local/localNutrition';
import type {
  ActivityLog,
  CalendarOverview,
  ChatMessage,
  ChatSuggestedAction,
  DailyMealPlan,
  EmergencyProtocol,
  ExtractedCyclingPhoto,
  ExtractedWorkoutPhoto,
  FavoriteMeal,
  GoalType,
  InBodyComparison,
  InBodyHistoryResponse,
  InBodyMetricDelta,
  InBodyScan,
  LoggedExercise,
  MealHistoryDay,
  MealItem,
  MealLog,
  MealType,
  MealsDayResponse,
  MedicationEntry,
  NextMealRecommendation,
  PlannedMeal,
  Profile,
  ProgressAnalytics,
  ProgressInsight,
  QuickMealOption,
  Recipe,
  RecipeIngredientInput,
  ScannedProduct,
  ScheduledWorkout,
  ScheduledWorkoutType,
  User,
  WeightLog,
  WeightsResponse,
  WorkoutPlan,
  WorkoutSession,
} from '../types/api';

// Compatibility helpers (no external server needed in autonomous phone mode)
export function setApiAuthToken(_token: string | null): void {}
export async function initApiUrl(): Promise<string> {
  return 'local://device';
}
export function getApiUrl(): string {
  return 'Modo Autónomo (en tu teléfono)';
}
export async function saveCustomApiUrl(_url: string): Promise<void> {}

async function ensureUserAndProfile() {
  const db = await loadLocalDb();
  if (!db.user || !db.profile) {
    throw new Error('Primero inicia tu perfil personal.');
  }
  return { db, user: db.user, profile: db.profile };
}

const MEAL_ORDER: Record<MealType, number> = {
  breakfast: 0,
  snack: 1,
  lunch: 2,
  snack2: 3,
  dinner: 4,
  post_workout: 5,
};

function ensureMealItems(meal: MealLog): MealItem[] {
  if (Array.isArray(meal.items) && meal.items.length > 0) {
    return meal.items;
  }
  return [
    {
      name: meal.title,
      portion: '1 porción',
      calories: meal.calories,
      protein_g: meal.protein_g,
      carbs_g: meal.carbs_g,
      fat_g: meal.fat_g,
    },
  ];
}

function upsertMergedMealLog(
  db: Awaited<ReturnType<typeof loadLocalDb>>,
  incoming: MealLog,
): { meal: MealLog; merged: boolean } {
  const existingIdx = db.meal_logs.findIndex(
    (m) => m.date === incoming.date && m.meal_type === incoming.meal_type,
  );
  const incomingItems = ensureMealItems(incoming);

  if (existingIdx < 0) {
    const clean: MealLog = { ...incoming, items: incomingItems };
    db.meal_logs.push(clean);
    return { meal: clean, merged: false };
  }

  const existing = db.meal_logs[existingIdx];
  const existingItems = ensureMealItems(existing);
  const mergedItems = [...existingItems, ...incomingItems];

  const existingLower = existing.title.toLowerCase();
  const incomingTitleClean = incoming.title.trim();
  const mergedTitle = existingLower.includes(incomingTitleClean.toLowerCase())
    ? existing.title
    : `${existing.title} + ${incomingTitleClean}`.slice(0, 110);

  const mergedMeal: MealLog = {
    ...existing,
    raw_input: `${existing.raw_input} · ${incoming.raw_input}`.slice(0, 300),
    title: mergedTitle,
    items: mergedItems,
    calories: existing.calories + incoming.calories,
    protein_g: existing.protein_g + incoming.protein_g,
    carbs_g: existing.carbs_g + incoming.carbs_g,
    fat_g: existing.fat_g + incoming.fat_g,
    ai_notes: incoming.ai_notes || existing.ai_notes,
    created_at: incoming.created_at,
  };

  db.meal_logs[existingIdx] = mergedMeal;
  return { meal: mergedMeal, merged: true };
}

const SPANISH_WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

function getSpanishWeekday(dateISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  return `${SPANISH_WEEKDAYS[dt.getUTCDay()] ?? ''} (${dateISO})`;
}

function buildHolisticContext(
  db: Awaited<ReturnType<typeof loadLocalDb>>,
  targetDate: string,
  sourceDate: string,
): HolisticNutritionContext {
  const profile = db.profile!;
  const inbodyHist = buildInBodyHistory(db.inbody_logs);
  const latest = inbodyHist.latest;
  const cmp = inbodyHist.comparison;

  let inbodySummary = 'Sin examen InBody cargado aún.';
  if (latest) {
    const parts: string[] = [`Fecha ${latest.date}`];
    if (latest.weight_kg !== null) {
      const pct = cmp?.weight_kg.pct_change;
      parts.push(`Peso ${latest.weight_kg} kg${pct !== null && pct !== undefined ? ` (${pct > 0 ? '+' : ''}${pct}%)` : ''}`);
    }
    if (latest.mme_kg !== null) {
      const pct = cmp?.mme_kg.pct_change;
      parts.push(`MME ${latest.mme_kg} kg${pct !== null && pct !== undefined ? ` (${pct > 0 ? '+' : ''}${pct}%)` : ''}`);
    }
    if (latest.body_fat_kg !== null) {
      const pct = cmp?.body_fat_kg.pct_change;
      parts.push(`Masa Grasa ${latest.body_fat_kg} kg${latest.body_fat_pct ? ` (${latest.body_fat_pct}%)` : ''}${pct !== null && pct !== undefined ? ` [${pct > 0 ? '+' : ''}${pct}% vs anterior]` : ''}`);
    }
    if (latest.visceral_fat_level !== null) {
      const pct = cmp?.visceral_fat_level.pct_change;
      const lvlTag = latest.visceral_fat_level <= 9 ? 'Óptimo' : latest.visceral_fat_level <= 12 ? 'Límite' : 'Alto';
      parts.push(`Grasa Visceral Nivel ${latest.visceral_fat_level} (${lvlTag})${pct !== null && pct !== undefined ? ` [${pct > 0 ? '+' : ''}${pct}%]` : ''}`);
    }
    if (latest.bmr_kcal !== null) parts.push(`TMB ${latest.bmr_kcal} kcal`);
    inbodySummary = parts.join(' | ');
  } else if (profile.inbody_mme_kg || profile.inbody_body_fat_pct || profile.inbody_visceral_fat_level) {
    inbodySummary = [
      profile.inbody_mme_kg ? `MME ${profile.inbody_mme_kg} kg` : null,
      profile.inbody_body_fat_kg ? `Masa Grasa ${profile.inbody_body_fat_kg} kg` : null,
      profile.inbody_body_fat_pct ? `PGC ${profile.inbody_body_fat_pct}%` : null,
      profile.inbody_visceral_fat_level ? `Grasa Visceral Nivel ${profile.inbody_visceral_fat_level}` : null,
      profile.inbody_bmr_kcal ? `TMB ${profile.inbody_bmr_kcal} kcal` : null,
    ]
      .filter(Boolean)
      .join(' | ');
  }

  const cutoffISO = addDaysISO(targetDate, -5);
  const recentGym = db.workout_sessions
    .filter((s) => s.date >= cutoffISO)
    .slice(-4)
    .map((s) => {
      const exNames = (s.exercises ?? []).slice(0, 5).map((e) => e.name).join(', ');
      const bits = [`${s.duration_min} min`];
      if (s.total_volume_kg) bits.push(`vol ${s.total_volume_kg} kg`);
      if (s.calories_burned) bits.push(`${s.calories_burned} kcal`);
      if (s.avg_hr_bpm) bits.push(`FC ${s.avg_hr_bpm}/${s.max_hr_bpm ?? '?'} ppm`);
      if (s.cardio_load) bits.push(`carga ${s.cardio_load}`);
      return `[Gym ${s.date}] ${s.day_name} (${bits.join(', ')})${exNames ? `: ${exNames}` : ''}`;
    });

  const recentActs = db.activity_logs
    .filter((a) => a.date >= cutoffISO)
    .slice(-4)
    .map((a) => {
      const bits: string[] = [`${a.duration_min} min`];
      if (a.distance_km) bits.push(`${a.distance_km} km`);
      if (a.calories_burned) bits.push(`${a.calories_burned} kcal`);
      if (a.avg_speed_kmh) bits.push(`${a.avg_speed_kmh} km/h`);
      if (a.avg_hr_bpm) bits.push(`FC ${a.avg_hr_bpm}/${a.max_hr_bpm ?? '?'} ppm`);
      if (a.cardio_load) bits.push(`carga ${a.cardio_load}`);
      if (a.zone_minutes) bits.push(`${a.zone_minutes} min zona`);
      return `[Bici/Cardio ${a.date}] ${a.title} (${bits.join(', ')}) [${a.effort_level}]`;
    });

  const burnForDate = (d: string) =>
    db.workout_sessions
      .filter((s) => s.date === d)
      .reduce((sum, s) => sum + (s.calories_burned ?? Math.round(s.duration_min * 5)), 0) +
    db.activity_logs
      .filter((a) => a.date === d)
      .reduce((sum, a) => sum + (a.calories_burned ?? Math.round(a.duration_min * 7)), 0);

  const medicationsSummary =
    db.medications.length > 0
      ? db.medications
          .map((m) => {
            const meta = [m.dose, m.schedule].filter(Boolean).join(' · ');
            return `${m.name}${meta ? ` (${meta})` : ''} — Nutrición: ${m.nutrition_guidance} | Entreno: ${m.training_guidance}`;
          })
          .join(' || ')
      : 'Ninguna registrada.';

  const scheduledToday = db.scheduled_workouts[targetDate] ?? null;
  const upcomingScheduled: string[] = [];
  for (let offset = 1; offset <= 6; offset++) {
    const d = addDaysISO(targetDate, offset);
    const sw = db.scheduled_workouts[d];
    if (sw) {
      const label = sw.type === 'gym' ? 'Gimnasio' : sw.type === 'cycling' ? 'Bicicleta' : 'Ejercicio';
      upcomingScheduled.push(`${getSpanishWeekday(d)}: ${label} ${sw.time}`);
    }
  }

  return {
    dayOfWeek: getSpanishWeekday(targetDate),
    inbodySummary,
    visceralFatLevel: latest?.visceral_fat_level ?? profile.inbody_visceral_fat_level ?? null,
    mmePctChange: cmp?.mme_kg.pct_change ?? null,
    fatKgPctChange: cmp?.body_fat_kg.pct_change ?? null,
    recentWorkoutsSummary: [...recentGym, ...recentActs].join(' | ') || 'Sin entrenamientos registrados en los últimos 5 días.',
    exerciseBurnYesterdayKcal: burnForDate(sourceDate),
    exerciseBurnTodayKcal: burnForDate(targetDate),
    medicationsSummary,
    scheduledWorkoutToday: scheduledToday,
    upcomingScheduledWorkoutsSummary:
      upcomingScheduled.length > 0 ? upcomingScheduled.join(' | ') : undefined,
  };
}

async function upsertPlanForTargetDate(sourceDate: string, targetDate: string) {
  const { db, profile } = await ensureUserAndProfile();
  const sourceMeals = db.meal_logs.filter((m) => m.date === sourceDate);
  const consumedTargetMeals = db.meal_logs.filter((m) => m.date === targetDate);
  const previousPlan = db.daily_meal_plans[targetDate];
  const avoidTitles = previousPlan ? previousPlan.meals.map((m) => m.title) : [];

  const sourceTotals = summarizeDailyMeals(sourceMeals, {
    daily_calories: profile.daily_calories,
    protein_g: profile.protein_g,
    carbs_g: profile.carbs_g,
    fat_g: profile.fat_g,
  });

  const holistic = buildHolisticContext(db, targetDate, sourceDate);

  const adaptive = await generateNextDayRebalanceDirect(
    profile,
    sourceDate,
    targetDate,
    sourceMeals,
    sourceTotals,
    { consumedTargetMeals, avoidTitles, holistic },
  );

  const now = new Date().toISOString();
  const plan: DailyMealPlan = {
    id: previousPlan?.id ?? createId(),
    date: targetDate,
    target_calories: adaptive.target_calories,
    target_protein_g: adaptive.target_protein_g,
    target_carbs_g: adaptive.target_carbs_g,
    target_fat_g: adaptive.target_fat_g,
    adjustment_reason: adaptive.adjustment_reason,
    strategy_badge: adaptive.strategy_badge,
    meals: adaptive.meals,
    source_date: sourceDate,
    updated_at: now,
  };

  db.daily_meal_plans[targetDate] = plan;
  await saveLocalDb(db);
  return { plan, aiMode: adaptive.ai_mode };
}

async function upsertTomorrowPlanLocal(sourceDate: string) {
  return upsertPlanForTargetDate(sourceDate, addDaysISO(sourceDate, 1));
}

function sortInBodyScansDesc(scans: InBodyScan[]): InBodyScan[] {
  return [...scans].sort((a, b) => {
    const keyA = `${a.date}T${a.time || '00:00'}|${a.created_at}`;
    const keyB = `${b.date}T${b.time || '00:00'}|${b.created_at}`;
    return keyB.localeCompare(keyA);
  });
}

function buildInBodyDelta(
  current: number | null,
  previous: number | null,
  decimals = 1,
): InBodyMetricDelta {
  if (current === null || previous === null) {
    return { current, previous, diff: null, pct_change: null, direction: 'none' };
  }
  const rawDiff = current - previous;
  const diff = decimals === 0 ? Math.round(rawDiff) : Number(rawDiff.toFixed(decimals));
  const pct_change = previous > 0 ? Number(((rawDiff / previous) * 100).toFixed(1)) : null;
  const direction: InBodyMetricDelta['direction'] =
    Math.abs(diff) < 0.001 ? 'same' : diff > 0 ? 'up' : 'down';
  return { current, previous, diff, pct_change, direction };
}

function buildInBodyComparison(latest: InBodyScan | null, previous: InBodyScan | null): InBodyComparison | null {
  if (!latest || !previous) return null;
  return {
    previous_date: previous.date,
    weight_kg: buildInBodyDelta(latest.weight_kg, previous.weight_kg, 1),
    mme_kg: buildInBodyDelta(latest.mme_kg, previous.mme_kg, 1),
    body_fat_kg: buildInBodyDelta(latest.body_fat_kg, previous.body_fat_kg, 1),
    visceral_fat_level: buildInBodyDelta(latest.visceral_fat_level, previous.visceral_fat_level, 0),
  };
}

function buildInBodyHistory(scans: InBodyScan[]): InBodyHistoryResponse {
  const ordered = sortInBodyScansDesc(scans);
  const latest = ordered[0] ?? null;
  const previous = ordered[1] ?? null;
  return {
    scans: ordered,
    latest,
    previous,
    comparison: buildInBodyComparison(latest, previous),
  };
}

export const api = {
  // Gemini API Key management right on the phone
  getGeminiConfig: () => getGeminiCredentials(),

  saveGeminiConfig: async (apiKey: string, model = DEFAULT_GEMINI_MODEL) => {
    await saveGeminiCredentials(apiKey, model);
    return getGeminiCredentials();
  },

  testGeminiConfig: (apiKey: string, model = DEFAULT_GEMINI_MODEL) =>
    testGeminiConnection(apiKey, model),

  exportBackup: () => exportBackupJson(),

  importBackup: async (rawJson: string) => {
    const next = await importBackupJson(rawJson);
    return { user: next.user, profile: next.profile };
  },

  // Autonomous local profile login (optionally validating Gemini API key)
  authLocalSetup: async (payload: { name: string; email?: string; geminiApiKey?: string; geminiModel?: string }) => {
    const db = await loadLocalDb();
    const cleanedName = payload.name.trim() || 'Mi Perfil';
    const cleanedEmail = payload.email?.trim() || 'cuenta.local@kairofit.app';

    if (payload.geminiApiKey !== undefined) {
      await saveGeminiCredentials(payload.geminiApiKey, payload.geminiModel || DEFAULT_GEMINI_MODEL);
    }

    const now = new Date().toISOString();
    if (!db.user) {
      const userId = createId();
      db.user = {
        id: userId,
        google_sub: `local:${userId}`,
        email: cleanedEmail,
        name: cleanedName,
        avatar_url: null,
        created_at: now,
      };
      db.profile = createDefaultProfile(userId);
    } else {
      db.user = { ...db.user, name: cleanedName, email: cleanedEmail };
      if (!db.profile) {
        db.profile = createDefaultProfile(db.user.id);
      }
    }

    await saveLocalDb(db);
    const creds = await getGeminiCredentials();
    return {
      token: 'local-session',
      user: db.user,
      profile: db.profile!,
      aiConfigured: creds.apiKey.length > 0,
      geminiModel: creds.model,
    };
  },

  authDemo: async (payload?: { email?: string; name?: string }) => {
    const res = await api.authLocalSetup({
      name: payload?.name || 'Mi Perfil',
      email: payload?.email || 'cuenta.personal@kairofit.app',
    });
    return { ...res, isDemo: !res.aiConfigured };
  },

  authMe: async () => {
    const db = await loadLocalDb();
    const creds = await getGeminiCredentials();
    if (!db.user || !db.profile) {
      throw new Error('No hay sesión local activa.');
    }
    return {
      user: db.user,
      profile: db.profile,
      aiConfigured: creds.apiKey.length > 0,
      geminiModel: creds.model,
    };
  },

  updateProfile: async (payload: {
    age: number;
    sex: Profile['sex'];
    height_cm: number;
    weight_kg: number;
    target_weight_kg: number;
    goal: Profile['goal'];
    goals?: GoalType[];
    activity_level: Profile['activity_level'];
    training_days_per_week: number;
    equipment: Profile['equipment'];
    diet_preferences: string;
    allergies: string;
    disliked_foods?: string;
    digestive_rules?: string;
    meal_schedule?: string;
    weekly_activity_schedule?: string;
    inbody_mme_kg?: number | null;
    inbody_body_fat_pct?: number | null;
    inbody_bmr_kcal?: number | null;
  }) => {
    const { db, profile } = await ensureUserAndProfile();
    const nextMme = payload.inbody_mme_kg !== undefined ? payload.inbody_mme_kg : profile.inbody_mme_kg;
    const nextFat =
      payload.inbody_body_fat_pct !== undefined
        ? payload.inbody_body_fat_pct
        : profile.inbody_body_fat_pct;
    const nextBmr =
      payload.inbody_bmr_kcal !== undefined ? payload.inbody_bmr_kcal : profile.inbody_bmr_kcal;
    const normalizedGoals = normalizeGoals(payload.goal, payload.goals);

    const macros = calculateMacroTargets({
      ...payload,
      goal: normalizedGoals[0],
      goals: normalizedGoals,
      inbody_mme_kg: nextMme,
      inbody_body_fat_pct: nextFat,
      inbody_bmr_kcal: nextBmr,
    });

    const now = new Date().toISOString();
    const updated: Profile = {
      ...profile,
      ...payload,
      goal: normalizedGoals[0],
      goals: normalizedGoals,
      diet_preferences: payload.diet_preferences.trim() || 'Omnívora equilibrada',
      allergies: payload.allergies.trim() || 'Ninguna',
      disliked_foods:
        payload.disliked_foods !== undefined
          ? payload.disliked_foods.trim()
          : profile.disliked_foods || '',
      digestive_rules:
        payload.digestive_rules !== undefined ? payload.digestive_rules.trim() : profile.digestive_rules,
      meal_schedule:
        payload.meal_schedule !== undefined ? payload.meal_schedule.trim() : profile.meal_schedule,
      weekly_activity_schedule:
        payload.weekly_activity_schedule !== undefined
          ? payload.weekly_activity_schedule.trim()
          : profile.weekly_activity_schedule,
      inbody_mme_kg: nextMme ?? null,
      inbody_body_fat_pct: nextFat ?? null,
      inbody_bmr_kcal: nextBmr ?? null,
      daily_calories: macros.daily_calories,
      protein_g: macros.protein_g,
      carbs_g: macros.carbs_g,
      fat_g: macros.fat_g,
      onboarding_completed: 1,
      updated_at: now,
    };

    db.profile = updated;
    if (db.weight_logs.length === 0) {
      db.weight_logs.push({
        id: createId(),
        date: getTodayISO(),
        weight_kg: payload.weight_kg,
        note: 'Peso inicial',
        created_at: now,
      });
    }
    await saveLocalDb(db);
    return { profile: updated };
  },

  updateFoodRestrictions: async (payload: {
    allergies: string[];
    disliked_foods: string[];
    digestive_rules: string;
  }) => {
    const { db, profile } = await ensureUserAndProfile();
    const allergiesText =
      payload.allergies.map((s) => s.trim()).filter(Boolean).join(', ') || 'Ninguna';
    const dislikedText = payload.disliked_foods.map((s) => s.trim()).filter(Boolean).join(', ');
    const updated: Profile = {
      ...profile,
      allergies: allergiesText,
      disliked_foods: dislikedText,
      digestive_rules: payload.digestive_rules.trim(),
      updated_at: new Date().toISOString(),
    };
    db.profile = updated;
    await saveLocalDb(db);
    return { profile: updated };
  },

  bootstrapPlans: async () => {
    const today = getTodayISO();
    const yesterday = addDaysISO(today, -1);
    const { aiMode } = await upsertPlanForTargetDate(yesterday, today);
    return { ok: true, aiMode };
  },

  getInBodyHistory: async (): Promise<InBodyHistoryResponse> => {
    const { db } = await ensureUserAndProfile();
    return buildInBodyHistory(db.inbody_logs);
  },

  deleteInBodyScan: async (id: string): Promise<{ history: InBodyHistoryResponse; profile: Profile }> => {
    const { db, profile } = await ensureUserAndProfile();
    db.inbody_logs = db.inbody_logs.filter((s) => s.id !== id);
    const history = buildInBodyHistory(db.inbody_logs);
    const latest = history.latest;
    if (latest) {
      db.profile = {
        ...profile,
        inbody_mme_kg: latest.mme_kg ?? profile.inbody_mme_kg ?? null,
        inbody_body_fat_kg: latest.body_fat_kg ?? null,
        inbody_body_fat_pct: latest.body_fat_pct ?? profile.inbody_body_fat_pct ?? null,
        inbody_visceral_fat_level: latest.visceral_fat_level ?? null,
        inbody_bmr_kcal: latest.bmr_kcal ?? profile.inbody_bmr_kcal ?? null,
        updated_at: new Date().toISOString(),
      };
    } else {
      db.profile = {
        ...profile,
        inbody_mme_kg: null,
        inbody_body_fat_kg: null,
        inbody_body_fat_pct: null,
        inbody_visceral_fat_level: null,
        inbody_bmr_kcal: null,
        updated_at: new Date().toISOString(),
      };
    }
    await saveLocalDb(db);
    return { history, profile: db.profile };
  },

  scanInBodyPhoto: async (payload: { image_base64: string; image_mime_type?: string }) => {
    const { db, profile } = await ensureUserAndProfile();
    // Image is sent only for live extraction and NEVER persisted on device
    const extracted = await extractInBodyDirect({
      base64: payload.image_base64,
      mimeType: payload.image_mime_type || 'image/jpeg',
    });

    const hasAnyData =
      extracted.weight_kg !== null ||
      extracted.inbody_mme_kg !== null ||
      extracted.inbody_body_fat_kg !== null ||
      extracted.inbody_visceral_fat_level !== null ||
      extracted.inbody_bmr_kcal !== null;

    if (!hasAnyData) {
      throw new Error(extracted.summary || 'No se pudieron leer los valores del InBody.');
    }

    const now = new Date().toISOString();
    const scanDate = extracted.date || getTodayISO();
    const newScan: InBodyScan = {
      id: createId(),
      date: scanDate,
      time: extracted.time,
      model: extracted.model,
      weight_kg: extracted.weight_kg,
      mme_kg: extracted.inbody_mme_kg,
      body_fat_kg: extracted.inbody_body_fat_kg,
      body_fat_pct: extracted.inbody_body_fat_pct,
      visceral_fat_level: extracted.inbody_visceral_fat_level,
      bmr_kcal: extracted.inbody_bmr_kcal,
      inbody_score: extracted.inbody_score,
      summary: extracted.summary,
      created_at: now,
    };

    db.inbody_logs.push(newScan);
    const history = buildInBodyHistory(db.inbody_logs);
    const latest = history.latest ?? newScan;

    // Always sync profile targets to the most recent chronological InBody scan
    const weightKg = latest.weight_kg ?? profile.weight_kg;
    const mmeKg = latest.mme_kg ?? profile.inbody_mme_kg ?? null;
    const bodyFatKg = latest.body_fat_kg ?? profile.inbody_body_fat_kg ?? null;
    const bodyFatPct = latest.body_fat_pct ?? profile.inbody_body_fat_pct ?? null;
    const visceralLevel = latest.visceral_fat_level ?? profile.inbody_visceral_fat_level ?? null;
    const bmrKcal = latest.bmr_kcal ?? profile.inbody_bmr_kcal ?? null;

    const macros = calculateMacroTargets({
      age: profile.age,
      sex: profile.sex,
      height_cm: profile.height_cm,
      weight_kg: weightKg,
      goal: profile.goal,
      goals: profile.goals,
      activity_level: profile.activity_level,
      inbody_mme_kg: mmeKg,
      inbody_body_fat_pct: bodyFatPct,
      inbody_bmr_kcal: bmrKcal,
    });

    db.profile = {
      ...profile,
      weight_kg: weightKg,
      inbody_mme_kg: mmeKg,
      inbody_body_fat_kg: bodyFatKg,
      inbody_body_fat_pct: bodyFatPct,
      inbody_visceral_fat_level: visceralLevel,
      inbody_bmr_kcal: bmrKcal,
      daily_calories: macros.daily_calories,
      protein_g: macros.protein_g,
      carbs_g: macros.carbs_g,
      fat_g: macros.fat_g,
      updated_at: now,
    };

    if (extracted.weight_kg) {
      db.weight_logs.push({
        id: createId(),
        date: scanDate,
        weight_kg: extracted.weight_kg,
        note: `InBody${extracted.model ? ` (${extracted.model})` : ''}`,
        created_at: now,
      });
    }

    await saveLocalDb(db);
    return { extracted, scan: newScan, history, profile: db.profile };
  },

  getMealsDay: async (date?: string): Promise<MealsDayResponse> => {
    const { db, profile } = await ensureUserAndProfile();
    const activeDate = date || getTodayISO();
    const tomorrow = addDaysISO(activeDate, 1);

    const meals = db.meal_logs
      .filter((m) => m.date === activeDate)
      .sort((a, b) => {
        const ord = (MEAL_ORDER[a.meal_type] ?? 9) - (MEAL_ORDER[b.meal_type] ?? 9);
        return ord !== 0 ? ord : a.created_at.localeCompare(b.created_at);
      });
    const todayPlan = db.daily_meal_plans[activeDate] ?? null;
    const tomorrowPlan = db.daily_meal_plans[tomorrow] ?? null;

    const targets = todayPlan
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

    const mlPerGlass = db.water_ml_per_glass ?? 250;
    const defaultGoalMl = Math.max(
      1500,
      Math.min(4500, Math.round((profile.weight_kg * 35) / 50) * 50),
    );
    const goalMl = db.water_goal_ml ?? defaultGoalMl;
    const goalGlasses = Math.max(2, Math.round(goalMl / mlPerGlass));
    const currentGlasses = db.water_logs[activeDate] ?? 0;

    return {
      date: activeDate,
      tomorrowDate: tomorrow,
      targets,
      baseTargets: {
        daily_calories: profile.daily_calories,
        protein_g: profile.protein_g,
        carbs_g: profile.carbs_g,
        fat_g: profile.fat_g,
      },
      totals: summarizeDailyMeals(meals, targets),
      meals,
      todayPlan,
      tomorrowPlan,
      water: {
        glasses: currentGlasses,
        goal_glasses: goalGlasses,
        ml_per_glass: mlPerGlass,
        goal_ml: goalMl,
      },
    };
  },

  setWaterGlasses: async (glasses: number, date?: string) => {
    const { db, profile } = await ensureUserAndProfile();
    const activeDate = date || getTodayISO();
    const clamped = Math.max(0, Math.min(24, Math.round(glasses)));
    db.water_logs[activeDate] = clamped;
    await saveLocalDb(db);
    const mlPerGlass = db.water_ml_per_glass ?? 250;
    const defaultGoalMl = Math.max(
      1500,
      Math.min(4500, Math.round((profile.weight_kg * 35) / 50) * 50),
    );
    const goalMl = db.water_goal_ml ?? defaultGoalMl;
    const goalGlasses = Math.max(2, Math.round(goalMl / mlPerGlass));
    return {
      glasses: clamped,
      goal_glasses: goalGlasses,
      ml_per_glass: mlPerGlass,
      goal_ml: goalMl,
    };
  },

  setWaterSettings: async (payload: { ml_per_glass: number; goal_ml: number }) => {
    const { db } = await ensureUserAndProfile();
    const ml = Math.max(100, Math.min(1500, Math.round(payload.ml_per_glass)));
    const goalMl = Math.max(1000, Math.min(6000, Math.round(payload.goal_ml)));
    const goalGlasses = Math.max(2, Math.round(goalMl / ml));
    db.water_ml_per_glass = ml;
    db.water_goal_ml = goalMl;
    await saveLocalDb(db);
    return { ml_per_glass: ml, goal_ml: goalMl, goal_glasses: goalGlasses };
  },

  getMealHistory: async (): Promise<{ days: MealHistoryDay[] }> => {
    const { db } = await ensureUserAndProfile();
    const mlPerGlass = db.water_ml_per_glass ?? 250;
    const byDate = new Map<string, MealLog[]>();

    for (const meal of db.meal_logs) {
      const list = byDate.get(meal.date) ?? [];
      list.push(meal);
      byDate.set(meal.date, list);
    }

    const dates = Array.from(byDate.keys()).sort((a, b) => b.localeCompare(a));
    const days: MealHistoryDay[] = dates.map((date) => {
      const meals = (byDate.get(date) ?? []).sort((a, b) =>
        b.created_at.localeCompare(a.created_at),
      );
      const waterGlasses = db.water_logs[date] ?? 0;
      return {
        date,
        total_calories: meals.reduce((s, m) => s + m.calories, 0),
        total_protein_g: meals.reduce((s, m) => s + m.protein_g, 0),
        total_carbs_g: meals.reduce((s, m) => s + m.carbs_g, 0),
        total_fat_g: meals.reduce((s, m) => s + m.fat_g, 0),
        water_glasses: waterGlasses,
        water_ml: waterGlasses * mlPerGlass,
        meals,
      };
    });

    return { days };
  },

  lookupBarcode: async (barcode: string) => {
    const { profile } = await ensureUserAndProfile();
    const product = await lookupBarcodeProduct(barcode);
    const warnings = product ? detectAllergenWarnings(product, profile) : [];
    return { product, warnings };
  },

  searchProductsByName: async (query: string) => {
    const results = await searchProductsByNameChile(query);
    return { results };
  },

  selectSearchedProduct: async (product: ScannedProduct, bindToBarcode?: string | null) => {
    const { profile } = await ensureUserAndProfile();
    const finalProduct = bindToBarcode
      ? await cacheProductUnderBarcode(bindToBarcode, product)
      : product;
    const warnings = detectAllergenWarnings(finalProduct, profile);
    return { product: finalProduct, warnings };
  },

  scanNutritionLabel: async (payload: {
    barcode: string;
    image_base64: string;
    image_mime_type?: string;
  }) => {
    const { profile } = await ensureUserAndProfile();
    const product = await scanNutritionLabelAndCache(payload.barcode, {
      base64: payload.image_base64,
      mimeType: payload.image_mime_type || 'image/jpeg',
    });
    const warnings = detectAllergenWarnings(product, profile);
    return { product, warnings };
  },

  logScannedProduct: async (payload: {
    product: ScannedProduct;
    grams: number;
    meal_type: MealType;
    date?: string;
  }) => {
    const { db, profile } = await ensureUserAndProfile();
    const date = payload.date || getTodayISO();
    const factor = Math.max(0.05, payload.grams / 100);
    const calories = Math.round(payload.product.kcal_per_100g * factor);
    const protein_g = Math.round(payload.product.protein_per_100g * factor);
    const carbs_g = Math.round(payload.product.carbs_per_100g * factor);
    const fat_g = Math.round(payload.product.fat_per_100g * factor);

    const labelTitle = payload.product.brand
      ? `${payload.product.name} (${payload.product.brand})`
      : payload.product.name;

    const meal: MealLog = {
      id: createId(),
      date,
      meal_type: payload.meal_type,
      raw_input: `[Código ${payload.product.barcode}] ${labelTitle} — ${payload.grams} g`,
      title: `${labelTitle} (${payload.grams} g)`,
      items: [
        {
          name: labelTitle,
          portion: `${payload.grams} g`,
          calories,
          protein_g,
          carbs_g,
          fat_g,
        },
      ],
      calories,
      protein_g,
      carbs_g,
      fat_g,
      ai_notes: '',
      created_at: new Date().toISOString(),
    };

    const { meal: savedMeal } = upsertMergedMealLog(db, meal);
    await saveLocalDb(db);

    const baseTargets = {
      daily_calories: profile.daily_calories,
      protein_g: profile.protein_g,
      carbs_g: profile.carbs_g,
      fat_g: profile.fat_g,
    };
    const allToday = db.meal_logs.filter((m) => m.date === date);
    const todayTotals = summarizeDailyMeals(allToday, baseTargets);

    return {
      meal: savedMeal,
      todayTotals,
      tomorrowPlan: null,
    };
  },

  logMealAI: async (payload: {
    raw_input?: string;
    meal_type: MealType;
    date?: string;
    image_base64?: string;
    image_mime_type?: string;
    auto_rebalance?: boolean;
  }) => {
    const { db, profile } = await ensureUserAndProfile();
    const date = payload.date || getTodayISO();
    const existing = db.meal_logs.filter((m) => m.date === date);
    const baseTargets = {
      daily_calories: profile.daily_calories,
      protein_g: profile.protein_g,
      carbs_g: profile.carbs_g,
      fat_g: profile.fat_g,
    };
    const totalsBefore = summarizeDailyMeals(existing, baseTargets);

    const analyzed = await analyzeMealDirect(
      payload.raw_input || '',
      payload.meal_type,
      profile,
      totalsBefore,
      payload.image_base64
        ? { base64: payload.image_base64, mimeType: payload.image_mime_type || 'image/jpeg' }
        : undefined,
    );

    const meal: MealLog = {
      id: createId(),
      date,
      meal_type: payload.meal_type,
      raw_input: (payload.raw_input || '').trim() || '[Foto del plato]',
      title: analyzed.title,
      items: analyzed.items,
      calories: analyzed.calories,
      protein_g: analyzed.protein_g,
      carbs_g: analyzed.carbs_g,
      fat_g: analyzed.fat_g,
      ai_notes: analyzed.ai_notes,
      created_at: new Date().toISOString(),
    };

    const { meal: savedMeal } = upsertMergedMealLog(db, meal);
    await saveLocalDb(db);

    const allToday = db.meal_logs.filter((m) => m.date === date);
    const todayTotals = summarizeDailyMeals(allToday, baseTargets);

    let tomorrowPlan: DailyMealPlan | null = null;
    if (payload.auto_rebalance !== false) {
      const rebalanced = await upsertTomorrowPlanLocal(date);
      tomorrowPlan = rebalanced.plan;
    }

    return { meal: savedMeal, todayTotals, tomorrowPlan, aiMode: analyzed.ai_mode };
  },

  rebalanceTomorrow: async (sourceDate?: string) => {
    const res = await upsertTomorrowPlanLocal(sourceDate || getTodayISO());
    return { tomorrowPlan: res.plan, aiMode: res.aiMode };
  },

  rebalanceTodayFromYesterday: async () => {
    const today = getTodayISO();
    const yesterday = addDaysISO(today, -1);
    const res = await upsertPlanForTargetDate(yesterday, today);
    return { todayPlan: res.plan, sourceDate: yesterday, aiMode: res.aiMode };
  },

  logPlannedMealToToday: async (planned: PlannedMeal) => {
    const { db } = await ensureUserAndProfile();
    const today = getTodayISO();
    const meal: MealLog = {
      id: createId(),
      date: today,
      meal_type: planned.meal_type,
      raw_input: `[Plan sugerido] ${planned.title}`,
      title: planned.title,
      items: planned.ingredients.map((ing) => ({
        name: ing,
        portion: '1 porción',
        calories: Math.round(planned.calories / Math.max(1, planned.ingredients.length)),
        protein_g: Math.round(planned.protein_g / Math.max(1, planned.ingredients.length)),
        carbs_g: Math.round(planned.carbs_g / Math.max(1, planned.ingredients.length)),
        fat_g: Math.round(planned.fat_g / Math.max(1, planned.ingredients.length)),
      })),
      calories: planned.calories,
      protein_g: planned.protein_g,
      carbs_g: planned.carbs_g,
      fat_g: planned.fat_g,
      ai_notes: planned.tip || '',
      created_at: new Date().toISOString(),
    };
    const { meal: savedMeal } = upsertMergedMealLog(db, meal);
    await saveLocalDb(db);
    return { meal: savedMeal };
  },

  logQuickMealOption: async (payload: {
    option: QuickMealOption;
    meal_type: MealType;
    date?: string;
  }): Promise<{ meal: MealLog }> => {
    const { db } = await ensureUserAndProfile();
    const targetDate = payload.date || getTodayISO();
    const opt = payload.option;
    const ingCount = Math.max(1, opt.ingredients.length);
    const meal: MealLog = {
      id: createId(),
      date: targetDate,
      meal_type: payload.meal_type,
      raw_input: `[${payload.meal_type === 'post_workout' ? 'SOS Post-Entreno' : 'Sugerido'}] ${opt.title}`,
      title: opt.title,
      items:
        opt.ingredients.length > 0
          ? opt.ingredients.map((ing) => ({
              name: ing,
              portion: '1 porción',
              calories: Math.round(opt.calories / ingCount),
              protein_g: Math.round(opt.protein_g / ingCount),
              carbs_g: Math.round(opt.carbs_g / ingCount),
              fat_g: Math.round(opt.fat_g / ingCount),
            }))
          : [
              {
                name: opt.title,
                portion: '1 porción',
                calories: opt.calories,
                protein_g: opt.protein_g,
                carbs_g: opt.carbs_g,
                fat_g: opt.fat_g,
              },
            ],
      calories: Math.round(opt.calories),
      protein_g: Math.round(opt.protein_g),
      carbs_g: Math.round(opt.carbs_g),
      fat_g: Math.round(opt.fat_g),
      ai_notes: opt.why_it_fits || '',
      created_at: new Date().toISOString(),
    };
    const { meal: savedMeal } = upsertMergedMealLog(db, meal);
    await saveLocalDb(db);
    return { meal: savedMeal };
  },

  getFavoriteMeals: async (): Promise<{ favorites: FavoriteMeal[] }> => {
    const { db } = await ensureUserAndProfile();
    return { favorites: [...db.favorite_meals].reverse() };
  },

  toggleFavoriteMeal: async (
    meal: Pick<MealLog, 'meal_type' | 'title' | 'items' | 'calories' | 'protein_g' | 'carbs_g' | 'fat_g' | 'ai_notes'>,
  ): Promise<{ isFavorite: boolean; favorites: FavoriteMeal[] }> => {
    const { db } = await ensureUserAndProfile();
    const normTitle = meal.title.trim().toLowerCase();
    const existingIdx = db.favorite_meals.findIndex(
      (f) => f.title.trim().toLowerCase() === normTitle && f.calories === meal.calories,
    );

    if (existingIdx >= 0) {
      db.favorite_meals.splice(existingIdx, 1);
      await saveLocalDb(db);
      return { isFavorite: false, favorites: [...db.favorite_meals].reverse() };
    }

    const fav: FavoriteMeal = {
      id: createId(),
      meal_type: meal.meal_type,
      title: meal.title.trim(),
      items: meal.items ?? [],
      calories: meal.calories,
      protein_g: meal.protein_g,
      carbs_g: meal.carbs_g,
      fat_g: meal.fat_g,
      notes: meal.ai_notes || '',
      created_at: new Date().toISOString(),
    };
    db.favorite_meals.push(fav);
    await saveLocalDb(db);
    return { isFavorite: true, favorites: [...db.favorite_meals].reverse() };
  },

  deleteFavoriteMeal: async (id: string): Promise<{ favorites: FavoriteMeal[] }> => {
    const { db } = await ensureUserAndProfile();
    db.favorite_meals = db.favorite_meals.filter((f) => f.id !== id);
    await saveLocalDb(db);
    return { favorites: [...db.favorite_meals].reverse() };
  },

  logFavoriteMealToDate: async (payload: {
    favorite: FavoriteMeal;
    meal_type?: MealType;
    date?: string;
  }): Promise<{ meal: MealLog }> => {
    const { db } = await ensureUserAndProfile();
    const targetDate = payload.date || getTodayISO();
    const fav = payload.favorite;
    const meal: MealLog = {
      id: createId(),
      date: targetDate,
      meal_type: payload.meal_type ?? fav.meal_type,
      raw_input: `[Favorita] ${fav.title}`,
      title: fav.title,
      items: fav.items ?? [],
      calories: fav.calories,
      protein_g: fav.protein_g,
      carbs_g: fav.carbs_g,
      fat_g: fav.fat_g,
      ai_notes: fav.notes && !/tokens/i.test(fav.notes) ? fav.notes : '',
      created_at: new Date().toISOString(),
    };
    const { meal: savedMeal } = upsertMergedMealLog(db, meal);
    await saveLocalDb(db);
    return { meal: savedMeal };
  },

  copyMealToToday: async (meal: MealLog, overrideMealType?: MealType): Promise<{ meal: MealLog }> => {
    const { db } = await ensureUserAndProfile();
    const today = getTodayISO();
    const copied: MealLog = {
      id: createId(),
      date: today,
      meal_type: overrideMealType ?? meal.meal_type,
      raw_input: `[Copiado de ${meal.date}] ${meal.title}`,
      title: meal.title,
      items: meal.items ?? [],
      calories: meal.calories,
      protein_g: meal.protein_g,
      carbs_g: meal.carbs_g,
      fat_g: meal.fat_g,
      ai_notes: '',
      created_at: new Date().toISOString(),
    };
    const { meal: savedMeal } = upsertMergedMealLog(db, copied);
    await saveLocalDb(db);
    return { meal: savedMeal };
  },

  importSharedMealToDate: async (payload: {
    title: string;
    meal_type: MealType;
    items: MealItem[];
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
    from?: string;
    date?: string;
    alsoSaveFavorite?: boolean;
  }): Promise<{ meal: MealLog }> => {
    const { db } = await ensureUserAndProfile();
    const targetDate = payload.date || getTodayISO();
    const incoming: MealLog = {
      id: createId(),
      date: targetDate,
      meal_type: payload.meal_type,
      raw_input: `[Compartido${payload.from ? ` por ${payload.from}` : ''}] ${payload.title}`,
      title: payload.title.trim(),
      items: payload.items,
      calories: Math.max(0, Math.round(payload.calories)),
      protein_g: Math.max(0, Math.round(payload.protein_g)),
      carbs_g: Math.max(0, Math.round(payload.carbs_g)),
      fat_g: Math.max(0, Math.round(payload.fat_g)),
      ai_notes: payload.from ? `Compartido por ${payload.from}.` : '',
      created_at: new Date().toISOString(),
    };
    const { meal: savedMeal } = upsertMergedMealLog(db, incoming);

    if (payload.alsoSaveFavorite) {
      const norm = incoming.title.toLowerCase();
      const exists = db.favorite_meals.some(
        (f) => f.title.toLowerCase() === norm && f.calories === incoming.calories,
      );
      if (!exists) {
        db.favorite_meals.push({
          id: createId(),
          meal_type: incoming.meal_type,
          title: incoming.title,
          items: incoming.items,
          calories: incoming.calories,
          protein_g: incoming.protein_g,
          carbs_g: incoming.carbs_g,
          fat_g: incoming.fat_g,
          notes: incoming.ai_notes,
          created_at: new Date().toISOString(),
        });
      }
    }

    await saveLocalDb(db);
    return { meal: savedMeal };
  },

  analyzeAddedFoodAI: async (payload: {
    text: string;
    meal_type: MealType;
  }): Promise<{ items: MealItem[]; aiMode: 'gemini' | 'fallback' }> => {
    const { profile } = await ensureUserAndProfile();
    const analyzed = await analyzeMealDirect(
      payload.text.trim(),
      payload.meal_type,
      profile,
      {
        calories: 0,
        protein_g: 0,
        carbs_g: 0,
        fat_g: 0,
        delta_calories: 0,
        delta_protein_g: 0,
        delta_carbs_g: 0,
        delta_fat_g: 0,
        status: 'on_track',
      },
    );
    const items: MealItem[] =
      analyzed.items && analyzed.items.length > 0
        ? analyzed.items
        : [
            {
              name: analyzed.title || payload.text.trim(),
              portion: '1 porción',
              calories: analyzed.calories,
              protein_g: analyzed.protein_g,
              carbs_g: analyzed.carbs_g,
              fat_g: analyzed.fat_g,
            },
          ];
    return { items, aiMode: analyzed.ai_mode };
  },

  updateMeal: async (
    id: string,
    payload: {
      title: string;
      meal_type: MealType;
      items: MealItem[];
      calories: number;
      protein_g: number;
      carbs_g: number;
      fat_g: number;
    },
  ): Promise<{ meal: MealLog }> => {
    const { db } = await ensureUserAndProfile();
    const idx = db.meal_logs.findIndex((m) => m.id === id);
    if (idx < 0) {
      throw new Error('No se encontró la comida a editar.');
    }
    const existing = db.meal_logs[idx];
    const updated: MealLog = {
      ...existing,
      title: payload.title.trim() || existing.title,
      meal_type: payload.meal_type,
      items: payload.items,
      calories: Math.max(0, Math.round(payload.calories)),
      protein_g: Math.max(0, Math.round(payload.protein_g)),
      carbs_g: Math.max(0, Math.round(payload.carbs_g)),
      fat_g: Math.max(0, Math.round(payload.fat_g)),
    };
    db.meal_logs[idx] = updated;
    await saveLocalDb(db);
    return { meal: updated };
  },

  deleteMeal: async (id: string) => {
    const { db } = await ensureUserAndProfile();
    db.meal_logs = db.meal_logs.filter((m) => m.id !== id);
    await saveLocalDb(db);
    return { ok: true, deletedId: id };
  },

  recommendNextMealToday: async (payload: {
    next_meal_slot: string;
    trains_later_today: boolean;
  }): Promise<{ recommendation: NextMealRecommendation }> => {
    const { db, profile } = await ensureUserAndProfile();
    const today = getTodayISO();
    const todayMeals = db.meal_logs.filter((m) => m.date === today);
    const totals = summarizeDailyMeals(todayMeals, {
      daily_calories: profile.daily_calories,
      protein_g: profile.protein_g,
      carbs_g: profile.carbs_g,
      fat_g: profile.fat_g,
    });
    const holistic = buildHolisticContext(db, today, addDaysISO(today, -1));
    const recommendation = await recommendNextMealTodayDirect(
      profile,
      todayMeals,
      totals,
      payload.next_meal_slot,
      payload.trains_later_today,
      db.activity_logs.slice(-5).reverse(),
      holistic,
    );
    return { recommendation };
  },

  getEmergencyPostWorkout: async (feeling?: string): Promise<{ protocol: EmergencyProtocol }> => {
    const { db, profile } = await ensureUserAndProfile();
    const today = getTodayISO();
    const todayMeals = db.meal_logs.filter((m) => m.date === today);
    const totals = summarizeDailyMeals(todayMeals, {
      daily_calories: profile.daily_calories,
      protein_g: profile.protein_g,
      carbs_g: profile.carbs_g,
      fat_g: profile.fat_g,
    });
    const holistic = buildHolisticContext(db, today, addDaysISO(today, -1));
    const sw = db.scheduled_workouts[today] ?? null;
    const defaultFeeling = sw
      ? `Entrenamiento programado de ${sw.type === 'cycling' ? 'bicicleta' : sw.type === 'other' ? 'ejercicio' : 'gimnasio'} a las ${sw.time} — necesito mi comida final SOS Post-Entreno acorde a lo que comí hoy`
      : 'Llegué agotado/a del entrenamiento y necesito una comida rápida post-entreno';
    const protocol = await emergencyPostWorkoutDirect(
      profile,
      todayMeals,
      totals,
      feeling || defaultFeeling,
      holistic,
    );
    return {
      protocol: {
        ...protocol,
        scheduled_time: sw?.time ?? null,
        scheduled_type: sw?.type ?? null,
      },
    };
  },

  getWeights: async (): Promise<WeightsResponse> => {
    const { db, profile } = await ensureUserAndProfile();
    const logs = [...db.weight_logs].sort((a, b) => a.date.localeCompare(b.date));
    const startKg = logs.length > 0 ? logs[0].weight_kg : profile.weight_kg;
    const currentKg = logs.length > 0 ? logs[logs.length - 1].weight_kg : profile.weight_kg;
    return {
      logs,
      summary: {
        start_kg: startKg,
        current_kg: currentKg,
        target_kg: profile.target_weight_kg,
        change_kg: Number((currentKg - startKg).toFixed(1)),
        remaining_kg: Number((currentKg - profile.target_weight_kg).toFixed(1)),
      },
    };
  },

  logWeight: async (payload: { weight_kg: number; date?: string; note?: string }) => {
    const { db, profile } = await ensureUserAndProfile();
    const now = new Date().toISOString();
    const log: WeightLog = {
      id: createId(),
      date: payload.date || getTodayISO(),
      weight_kg: payload.weight_kg,
      note: (payload.note || '').trim(),
      created_at: now,
    };
    db.weight_logs.push(log);

    const macros = calculateMacroTargets({
      age: profile.age,
      sex: profile.sex,
      height_cm: profile.height_cm,
      weight_kg: payload.weight_kg,
      goal: profile.goal,
      goals: profile.goals,
      activity_level: profile.activity_level,
      inbody_mme_kg: profile.inbody_mme_kg,
      inbody_body_fat_pct: profile.inbody_body_fat_pct,
      inbody_bmr_kcal: profile.inbody_bmr_kcal,
    });
    db.profile = {
      ...profile,
      weight_kg: payload.weight_kg,
      daily_calories: macros.daily_calories,
      protein_g: macros.protein_g,
      carbs_g: macros.carbs_g,
      fat_g: macros.fat_g,
      updated_at: now,
    };

    await saveLocalDb(db);
    return { log, profile: db.profile };
  },

  deleteWeight: async (id: string) => {
    const { db } = await ensureUserAndProfile();
    db.weight_logs = db.weight_logs.filter((w) => w.id !== id);
    await saveLocalDb(db);
    return { ok: true, deletedId: id };
  },

  getProgressAnalytics: async (): Promise<{ analytics: ProgressAnalytics }> => {
    const { db, profile } = await ensureUserAndProfile();
    const analytics = computeLocalProgressAnalytics(
      profile,
      db.meal_logs,
      db.workout_sessions,
      db.activity_logs,
      db.weight_logs,
    );
    return { analytics };
  },

  getProgressInsight: async (): Promise<{
    insight: ProgressInsight;
    analytics: ProgressAnalytics;
  }> => {
    const { db, profile } = await ensureUserAndProfile();
    const analytics = computeLocalProgressAnalytics(
      profile,
      db.meal_logs,
      db.workout_sessions,
      db.activity_logs,
      db.weight_logs,
    );
    const today = getTodayISO();
    const holistic = buildHolisticContext(db, today, addDaysISO(today, -1));
    const insight = await generateProgressInsightDirect(profile, analytics, holistic);
    return { insight, analytics };
  },

  getMedications: async (): Promise<{ medications: MedicationEntry[] }> => {
    const { db } = await ensureUserAndProfile();
    return { medications: [...db.medications].reverse() };
  },

  addMedication: async (payload: {
    name: string;
    dose?: string;
    schedule?: string;
  }): Promise<{ medication: MedicationEntry; medications: MedicationEntry[] }> => {
    const { db, profile } = await ensureUserAndProfile();
    const cleaned = payload.name.trim();
    if (!cleaned) {
      throw new Error('Escribe el nombre de la pastilla o medicamento (ej. Metformina).');
    }
    const analyzed = await analyzeMedicationDirect(profile, cleaned, payload.dose, payload.schedule);
    const entry: MedicationEntry = {
      id: createId(),
      ...analyzed,
      created_at: new Date().toISOString(),
    };
    db.medications.push(entry);
    await saveLocalDb(db);
    return { medication: entry, medications: [...db.medications].reverse() };
  },

  deleteMedication: async (id: string): Promise<{ medications: MedicationEntry[] }> => {
    const { db } = await ensureUserAndProfile();
    db.medications = db.medications.filter((m) => m.id !== id);
    await saveLocalDb(db);
    return { medications: [...db.medications].reverse() };
  },

  getRecipes: async (): Promise<{ recipes: Recipe[] }> => {
    const { db } = await ensureUserAndProfile();
    return { recipes: [...db.recipes].reverse() };
  },

  createRecipeAI: async (payload: {
    title: string;
    servings?: number;
    ingredients: RecipeIngredientInput[];
  }): Promise<{ recipe: Recipe; recipes: Recipe[] }> => {
    const { db, profile } = await ensureUserAndProfile();
    const cleanedTitle = payload.title.trim();
    const validIngredients = payload.ingredients.filter(
      (i) => i.name.trim().length > 0 && Number.isFinite(i.amount) && i.amount > 0,
    );
    if (!cleanedTitle) {
      throw new Error('Ingresa un título para tu receta.');
    }
    if (validIngredients.length === 0) {
      throw new Error('Agrega al menos 1 ingrediente con su cantidad.');
    }
    const servings = Math.max(1, Math.min(20, Math.round(payload.servings || 1)));
    const calc = await calculateRecipeDirect(profile, cleanedTitle, servings, validIngredients);

    const recipe: Recipe = {
      id: createId(),
      title: cleanedTitle,
      servings,
      total_weight_g: calc.total_weight_g,
      ingredients: calc.ingredients,
      total_calories: calc.total_calories,
      total_protein_g: calc.total_protein_g,
      total_carbs_g: calc.total_carbs_g,
      total_fat_g: calc.total_fat_g,
      ai_notes: calc.ai_notes,
      is_favorite: false,
      ai_mode: calc.ai_mode,
      created_at: new Date().toISOString(),
    };
    db.recipes.push(recipe);
    await saveLocalDb(db);
    return { recipe, recipes: [...db.recipes].reverse() };
  },

  toggleRecipeFavorite: async (id: string): Promise<{ recipes: Recipe[] }> => {
    const { db } = await ensureUserAndProfile();
    const found = db.recipes.find((r) => r.id === id);
    if (found) {
      found.is_favorite = !found.is_favorite;
      await saveLocalDb(db);
    }
    return { recipes: [...db.recipes].reverse() };
  },

  deleteRecipe: async (id: string): Promise<{ recipes: Recipe[] }> => {
    const { db } = await ensureUserAndProfile();
    db.recipes = db.recipes.filter((r) => r.id !== id);
    await saveLocalDb(db);
    return { recipes: [...db.recipes].reverse() };
  },

  importSharedRecipe: async (payload: {
    title: string;
    servings?: number;
    total_weight_g?: number;
    ingredients: Recipe['ingredients'];
    total_calories: number;
    total_protein_g: number;
    total_carbs_g: number;
    total_fat_g: number;
    ai_notes?: string;
    from?: string;
    is_favorite?: boolean;
  }): Promise<{ recipe: Recipe; recipes: Recipe[] }> => {
    const { db } = await ensureUserAndProfile();
    const sharedTag = payload.from ? `Receta compartida por ${payload.from}.` : 'Receta importada.';
    const combinedNotes = payload.ai_notes
      ? payload.ai_notes.includes('compartida')
        ? payload.ai_notes
        : `${sharedTag} ${payload.ai_notes}`
      : sharedTag;

    const recipe: Recipe = {
      id: createId(),
      title: payload.title.trim() || 'Receta compartida',
      servings: Math.max(1, Math.min(20, Math.round(payload.servings || 1))),
      total_weight_g:
        payload.total_weight_g && payload.total_weight_g >= 20
          ? Math.round(payload.total_weight_g)
          : undefined,
      ingredients: payload.ingredients,
      total_calories: Math.max(0, Math.round(payload.total_calories)),
      total_protein_g: Math.max(0, Number(payload.total_protein_g.toFixed(1))),
      total_carbs_g: Math.max(0, Number(payload.total_carbs_g.toFixed(1))),
      total_fat_g: Math.max(0, Number(payload.total_fat_g.toFixed(1))),
      ai_notes: combinedNotes,
      is_favorite: Boolean(payload.is_favorite),
      ai_mode: 'gemini',
      created_at: new Date().toISOString(),
    };
    db.recipes.push(recipe);
    await saveLocalDb(db);
    return { recipe, recipes: [...db.recipes].reverse() };
  },

  logRecipeToToday: async (payload: {
    recipe: Recipe;
    meal_type: MealType;
    servings_eaten?: number;
    grams_eaten?: number;
    total_weight_g_override?: number;
  }): Promise<{ meal: MealLog; recipes: Recipe[] }> => {
    const { db } = await ensureUserAndProfile();
    const today = getTodayISO();
    const r = payload.recipe;

    // Persist calibrated total recipe weight if user adjusted it (e.g. weighed finished Pan de Pascua)
    if (
      payload.total_weight_g_override &&
      payload.total_weight_g_override >= 20 &&
      payload.total_weight_g_override <= 15000
    ) {
      const savedRef = db.recipes.find((rec) => rec.id === r.id);
      if (savedRef) {
        savedRef.total_weight_g = Math.round(payload.total_weight_g_override);
      }
    }

    const effectiveTotalWeight = Math.max(
      20,
      payload.total_weight_g_override || r.total_weight_g || 400,
    );

    let ratio: number;
    let portionLabel: string;
    if (payload.grams_eaten && payload.grams_eaten > 0) {
      ratio = Math.max(0.01, Math.min(3, payload.grams_eaten / effectiveTotalWeight));
      portionLabel = `${Math.round(payload.grams_eaten)} g`;
    } else {
      const eaten = Math.max(0.25, payload.servings_eaten || 1);
      ratio = eaten / Math.max(1, r.servings);
      portionLabel = r.servings > 1 ? `${eaten}/${r.servings} porc.` : 'receta completa';
    }

    const calories = Math.round(r.total_calories * ratio);
    const protein_g = Math.round(r.total_protein_g * ratio);
    const carbs_g = Math.round(r.total_carbs_g * ratio);
    const fat_g = Math.round(r.total_fat_g * ratio);

    const incoming: MealLog = {
      id: createId(),
      date: today,
      meal_type: payload.meal_type,
      raw_input: `[Receta] ${r.title} (${portionLabel})`,
      title: `${r.title} (${portionLabel})`,
      items: [
        {
          name: r.title,
          portion: portionLabel,
          calories,
          protein_g,
          carbs_g,
          fat_g,
        },
      ],
      calories,
      protein_g,
      carbs_g,
      fat_g,
      ai_notes: r.ai_notes || 'Agregado desde tu recetario.',
      created_at: new Date().toISOString(),
    };
    const { meal: savedMeal } = upsertMergedMealLog(db, incoming);
    await saveLocalDb(db);
    return { meal: savedMeal, recipes: [...db.recipes].reverse() };
  },

  getWorkoutSessions: async (): Promise<{ recentSessions: WorkoutSession[] }> => {
    const { db } = await ensureUserAndProfile();
    const recentSessions = [...db.workout_sessions].sort((a, b) =>
      b.completed_at.localeCompare(a.completed_at),
    );
    return { recentSessions };
  },

  deleteWorkoutSession: async (id: string) => {
    const { db } = await ensureUserAndProfile();
    db.workout_sessions = db.workout_sessions.filter((s) => s.id !== id);
    await saveLocalDb(db);
    return { ok: true, deletedId: id };
  },

  deleteActivity: async (id: string) => {
    const { db } = await ensureUserAndProfile();
    db.activity_logs = db.activity_logs.filter((a) => a.id !== id);
    await saveLocalDb(db);
    return { ok: true, deletedId: id };
  },

  getWorkoutPlan: async (): Promise<{ plan: WorkoutPlan; recentSessions: WorkoutSession[] }> => {
    const { db, profile } = await ensureUserAndProfile();
    if (!db.workout_plan) {
      const generated = await generateWorkoutPlanDirect(profile, db.workout_sessions);
      db.workout_plan = {
        id: createId(),
        title: generated.title,
        summary: generated.summary,
        days: generated.days,
        updated_at: new Date().toISOString(),
      };
      await saveLocalDb(db);
    }
    const recentSessions = [...db.workout_sessions].sort((a, b) =>
      b.completed_at.localeCompare(a.completed_at),
    );
    return { plan: db.workout_plan, recentSessions };
  },

  generateWorkoutPlan: async () => {
    const { db, profile } = await ensureUserAndProfile();
    const generated = await generateWorkoutPlanDirect(profile, db.workout_sessions);
    db.workout_plan = {
      id: createId(),
      title: generated.title,
      summary: generated.summary,
      days: generated.days,
      updated_at: new Date().toISOString(),
    };
    await saveLocalDb(db);
    return { plan: db.workout_plan, aiMode: generated.ai_mode };
  },

  adaptWorkoutDay: async (dayId: string, requestText: string) => {
    const { db, profile } = await ensureUserAndProfile();
    if (!db.workout_plan) throw new Error('No hay plan activo.');
    const idx = db.workout_plan.days.findIndex((d) => d.id === dayId);
    if (idx === -1) throw new Error('Día no encontrado.');
    const adapted = await adaptWorkoutDayDirect(profile, db.workout_plan.days[idx], requestText);
    db.workout_plan.days[idx] = adapted.day;
    db.workout_plan.updated_at = new Date().toISOString();
    await saveLocalDb(db);
    return { plan: db.workout_plan, note: adapted.note, aiMode: adapted.ai_mode };
  },

  logWorkoutSession: async (payload: {
    plan_id?: string | null;
    day_id: string;
    day_name: string;
    duration_min: number;
    notes: string;
    exercises: LoggedExercise[];
  }) => {
    const { db } = await ensureUserAndProfile();
    let vol = 0;
    for (const ex of payload.exercises) {
      for (const s of ex.sets) {
        if (s.completed) vol += s.reps * Math.max(1, s.weight_kg);
      }
    }
    const session: WorkoutSession = {
      id: createId(),
      plan_id: payload.plan_id ?? null,
      day_id: payload.day_id,
      day_name: payload.day_name,
      date: getTodayISO(),
      duration_min: payload.duration_min,
      notes: payload.notes,
      exercises: payload.exercises,
      total_volume_kg: Math.round(vol),
      completed_at: new Date().toISOString(),
    };
    db.workout_sessions.push(session);
    await saveLocalDb(db);
    return { session };
  },

  getActivities: async (): Promise<{ activities: ActivityLog[] }> => {
    const { db } = await ensureUserAndProfile();
    const activities = [...db.activity_logs].sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
    return { activities };
  },

  logActivity: async (payload: {
    activity_type: ActivityLog['activity_type'];
    title: string;
    duration_min: number;
    distance_km?: number | null;
    effort_level: ActivityLog['effort_level'];
    feeling_notes?: string;
  }) => {
    const { db } = await ensureUserAndProfile();
    const activity: ActivityLog = {
      id: createId(),
      date: getTodayISO(),
      activity_type: payload.activity_type,
      title: payload.title.trim(),
      duration_min: payload.duration_min,
      distance_km: payload.distance_km ?? null,
      effort_level: payload.effort_level,
      feeling_notes: (payload.feeling_notes || '').trim(),
      created_at: new Date().toISOString(),
    };
    db.activity_logs.push(activity);
    await saveLocalDb(db);
    return { activity };
  },

  logCyclingFromPhoto: async (payload: {
    image_base64: string;
    image_mime_type?: string;
    effort_level: ActivityLog['effort_level'];
    feeling_notes?: string;
  }): Promise<{
    activity: ActivityLog;
    extracted: ExtractedCyclingPhoto;
    aiMode: 'gemini' | 'fallback';
  }> => {
    const { db, profile } = await ensureUserAndProfile();
    const extracted = await extractCyclingPhotoDirect(
      profile,
      { base64: payload.image_base64, mimeType: payload.image_mime_type || 'image/jpeg' },
      payload.feeling_notes || '',
      payload.effort_level,
    );

    const now = new Date().toISOString();
    const activity: ActivityLog = {
      id: createId(),
      date: extracted.date ?? getTodayISO(),
      activity_type: 'cycling',
      title: extracted.title,
      duration_min: extracted.duration_min,
      duration_label: extracted.duration_label,
      distance_km: extracted.distance_km,
      calories_burned: extracted.calories_burned,
      avg_speed_kmh: extracted.avg_speed_kmh,
      avg_hr_bpm: extracted.avg_hr_bpm,
      max_hr_bpm: extracted.max_hr_bpm,
      cardio_load: extracted.cardio_load,
      zone_minutes: extracted.zone_minutes,
      zones_summary: extracted.zones_summary,
      effort_level: payload.effort_level,
      feeling_notes: (payload.feeling_notes || '').trim(),
      created_at: now,
    };

    db.activity_logs.push(activity);
    await saveLocalDb(db);
    return { activity, extracted, aiMode: extracted.ai_mode };
  },

  logWorkoutFromPhotos: async (payload: {
    images: Array<{ base64: string; mimeType: string }>;
    effort_level: ActivityLog['effort_level'];
    feeling_notes?: string;
  }): Promise<{
    session: WorkoutSession;
    extracted: ExtractedWorkoutPhoto;
    aiMode: 'gemini' | 'fallback';
  }> => {
    const { db, profile } = await ensureUserAndProfile();
    const extracted = await extractWorkoutPhotoDirect(
      profile,
      payload.images,
      payload.feeling_notes || '',
      payload.effort_level,
    );

    const loggedExercises: LoggedExercise[] = extracted.exercises.map((ex, idx) => ({
      exercise_id: `photo-ex-${idx + 1}`,
      name: ex.notes ? `${ex.name} (${ex.notes})` : ex.name,
      sets:
        ex.set_details && ex.set_details.length > 0
          ? ex.set_details.map((sd, i) => ({
              set_number: sd.set_number || i + 1,
              reps: sd.reps,
              weight_kg: sd.weight_kg,
              completed: true,
            }))
          : Array.from({ length: ex.sets }, (_, i) => ({
              set_number: i + 1,
              reps: ex.reps,
              weight_kg: ex.weight_kg,
              completed: true,
            })),
    }));

    const now = new Date().toISOString();
    const sessionDate = extracted.date ?? getTodayISO();
    const kcalLabel =
      extracted.calories_source === 'watch_screenshot'
        ? `${extracted.estimated_calories_burned} kcal (Google Health)`
        : `~${extracted.estimated_calories_burned} kcal`;
    const notesSummary = [
      `${extracted.exercises.length} ejercicios`,
      `${extracted.total_volume_kg} kg volumen`,
      kcalLabel,
      payload.feeling_notes || '',
    ]
      .filter(Boolean)
      .join(' • ');

    // Only structured exercise & telemetry data is saved — NO images are persisted!
    const session: WorkoutSession = {
      id: createId(),
      plan_id: null,
      day_id: 'photo-import',
      day_name: extracted.day_name,
      date: sessionDate,
      duration_min: extracted.duration_min,
      notes: notesSummary,
      exercises: loggedExercises,
      total_volume_kg: extracted.total_volume_kg,
      calories_burned: extracted.estimated_calories_burned,
      calories_source: extracted.calories_source,
      avg_hr_bpm: extracted.avg_hr_bpm,
      max_hr_bpm: extracted.max_hr_bpm,
      cardio_load: extracted.cardio_load,
      zone_minutes: extracted.zone_minutes,
      zones_summary: extracted.zones_summary,
      completed_at: now,
    };

    db.workout_sessions.push(session);
    await saveLocalDb(db);
    return { session, extracted, aiMode: extracted.ai_mode };
  },

  getChatMessages: async (): Promise<{ messages: ChatMessage[]; quickReplies: string[] }> => {
    const { db, user } = await ensureUserAndProfile();
    if (db.chat_messages.length === 0) {
      db.chat_messages.push({
        id: createId(),
        role: 'assistant',
        content: `¡Hola ${user.name.split(' ')[0]}! Soy tu coach de Pulso & Plato en modo 100% autónomo con Gemini.\n\nCuéntame qué comiste (¡lo registro automáticamente en Hoy!), pregúntame qué comer ahora o revisemos tus entrenos.`,
        suggested_action: null,
        created_at: new Date().toISOString(),
      });
      await saveLocalDb(db);
    }
    return {
      messages: db.chat_messages.slice(-60),
      quickReplies: [
        '¿Cómo voy con mis macros hoy?',
        'En la mañana comí 2 panes con palta y huevo',
        'Me pasé con la comida, ajusta mañana',
      ],
    };
  },

  sendChatMessage: async (message: string) => {
    const { db, profile } = await ensureUserAndProfile();
    const todayDate = getTodayISO();
    const tomorrowDate = addDaysISO(todayDate, 1);
    const todayMeals = db.meal_logs.filter((m) => m.date === todayDate);
    const todayTotals = summarizeDailyMeals(todayMeals, {
      daily_calories: profile.daily_calories,
      protein_g: profile.protein_g,
      carbs_g: profile.carbs_g,
      fat_g: profile.fat_g,
    });

    const tomorrowPlan = db.daily_meal_plans[tomorrowDate];
    const tomorrowPlanSummary = tomorrowPlan
      ? `${tomorrowPlan.strategy_badge} (${tomorrowPlan.target_calories} kcal): ${tomorrowPlan.adjustment_reason}`
      : 'Sin plan adaptado aún';

    const recentWorkoutsSummary =
      [
        ...db.workout_sessions.slice(-3).map((s) => `${s.date}: ${s.day_name} (${s.duration_min}m)`),
        ...db.activity_logs.slice(-3).map((a) => {
          const extras: string[] = [];
          if (a.distance_km) extras.push(`${a.distance_km}km`);
          if (a.calories_burned) extras.push(`${a.calories_burned}kcal`);
          if (a.avg_speed_kmh) extras.push(`${a.avg_speed_kmh}km/h`);
          if (a.avg_hr_bpm) extras.push(`FC ${a.avg_hr_bpm}/${a.max_hr_bpm ?? '?'}ppm`);
          if (a.cardio_load) extras.push(`carga ${a.cardio_load}`);
          if (a.zone_minutes) extras.push(`${a.zone_minutes} min zona`);
          return `${a.date}: ${a.title}${extras.length ? ` (${extras.join(', ')})` : ''} [${a.effort_level}]`;
        }),
      ].join(' | ') || 'Sin sesiones aún';

    const userMessage: ChatMessage = {
      id: createId(),
      role: 'user',
      content: message.trim(),
      suggested_action: null,
      created_at: new Date().toISOString(),
    };
    db.chat_messages.push(userMessage);

    const holistic = buildHolisticContext(db, todayDate, addDaysISO(todayDate, -1));
    const aiReply = await chatCoachDirect(
      profile,
      {
        todayDate,
        tomorrowDate,
        todayMeals,
        todayTotals,
        tomorrowPlanSummary,
        recentWorkoutsSummary,
        holistic,
      },
      db.chat_messages.slice(-20),
      message.trim(),
    );

    const autoLoggedMeals: NonNullable<NonNullable<ChatSuggestedAction['auto_logged']>['meals']> = [];
    const nowIso = new Date().toISOString();

    if (aiReply.logged_meals && aiReply.logged_meals.length > 0) {
      for (const m of aiReply.logged_meals) {
        const mealId = createId();
        const { meal: savedMeal } = upsertMergedMealLog(db, {
          id: mealId,
          date: todayDate,
          meal_type: m.meal_type,
          raw_input: message.trim(),
          title: m.title,
          items: m.items,
          calories: m.calories,
          protein_g: m.protein_g,
          carbs_g: m.carbs_g,
          fat_g: m.fat_g,
          ai_notes: m.ai_notes,
          created_at: nowIso,
        });
        autoLoggedMeals.push({
          id: savedMeal.id,
          meal_type: m.meal_type,
          title: m.title,
          calories: m.calories,
          protein_g: m.protein_g,
          carbs_g: m.carbs_g,
          fat_g: m.fat_g,
        });
      }
    }

    let autoWeight: number | null = null;
    if (aiReply.logged_weight_kg) {
      autoWeight = aiReply.logged_weight_kg;
      db.weight_logs.push({
        id: createId(),
        date: todayDate,
        weight_kg: autoWeight,
        note: 'Registrado desde Coach AI',
        created_at: nowIso,
      });
      const macros = calculateMacroTargets({ ...profile, weight_kg: autoWeight });
      db.profile = { ...profile, weight_kg: autoWeight, ...macros, updated_at: nowIso };
    }

    let autoRule: string | null = null;
    if (aiReply.new_allergy_or_rule) {
      autoRule = aiReply.new_allergy_or_rule;
      const existing = db.profile?.digestive_rules || '';
      if (!existing.toLowerCase().includes(autoRule.toLowerCase())) {
        db.profile = {
          ...db.profile!,
          digestive_rules: `${existing ? `${existing} · ` : ''}${autoRule}`.slice(0, 390),
          updated_at: nowIso,
        };
      }
    }

    const hasAuto = autoLoggedMeals.length > 0 || autoWeight !== null || autoRule !== null;
    const actionPayload: ChatSuggestedAction | null =
      (aiReply.suggested_action && aiReply.suggested_action.type !== 'none') || hasAuto
        ? {
            type: aiReply.suggested_action?.type ?? 'none',
            label: aiReply.suggested_action?.label,
            auto_logged: hasAuto
              ? { meals: autoLoggedMeals, weight_kg: autoWeight, rule: autoRule }
              : undefined,
          }
        : null;

    const assistantMessage: ChatMessage = {
      id: createId(),
      role: 'assistant',
      content: aiReply.reply,
      suggested_action: actionPayload,
      created_at: new Date(Date.now() + 5).toISOString(),
    };
    db.chat_messages.push(assistantMessage);
    await saveLocalDb(db);

    if (autoLoggedMeals.length > 0) {
      await upsertTomorrowPlanLocal(todayDate);
    }

    return {
      userMessage,
      assistantMessage,
      quickReplies: aiReply.quick_replies,
      suggestedAction: actionPayload,
      aiMode: aiReply.ai_mode,
    };
  },

  clearChat: async () => {
    const { db } = await ensureUserAndProfile();
    db.chat_messages = [];
    await saveLocalDb(db);
    return { ok: true };
  },

  getCalendarOverview: async (): Promise<CalendarOverview> => {
    const { db } = await ensureUserAndProfile();
    const mealDates = Array.from(new Set(db.meal_logs.map((m) => m.date))).sort();
    const loggedWorkoutDates = Array.from(
      new Set([
        ...db.workout_sessions.map((s) => s.date),
        ...db.activity_logs.map((a) => a.date),
      ]),
    ).sort();
    return {
      mealDates,
      loggedWorkoutDates,
      scheduledWorkouts: { ...db.scheduled_workouts },
    };
  },

  setScheduledWorkout: async (payload: {
    date: string;
    time: string;
    type?: ScheduledWorkoutType;
    note?: string;
    repeatWeeks?: number;
  }): Promise<{ scheduledWorkouts: Record<string, ScheduledWorkout> }> => {
    const { db } = await ensureUserAndProfile();
    const cleanTime = /^\d{1,2}:\d{2}$/.test(payload.time.trim())
      ? payload.time
          .trim()
          .split(':')
          .map((p) => p.padStart(2, '0'))
          .join(':')
      : '19:00';
    const type: ScheduledWorkoutType = payload.type ?? 'gym';
    const weeks = Math.max(1, Math.min(12, Math.round(payload.repeatWeeks || 1)));

    for (let i = 0; i < weeks; i++) {
      const targetDate = i === 0 ? payload.date : addDaysISO(payload.date, i * 7);
      db.scheduled_workouts[targetDate] = {
        date: targetDate,
        time: cleanTime,
        type,
        note: payload.note?.trim() || undefined,
      };
    }

    await saveLocalDb(db);
    return { scheduledWorkouts: { ...db.scheduled_workouts } };
  },

  removeScheduledWorkout: async (
    date: string,
  ): Promise<{ scheduledWorkouts: Record<string, ScheduledWorkout> }> => {
    const { db } = await ensureUserAndProfile();
    delete db.scheduled_workouts[date];
    await saveLocalDb(db);
    return { scheduledWorkouts: { ...db.scheduled_workouts } };
  },
};
