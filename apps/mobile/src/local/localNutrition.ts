import type {
  ActivityLog,
  DailyProgressPoint,
  DailyTotals,
  GoalType,
  MacroTargets,
  MealLog,
  Profile,
  ProgressAnalytics,
  WeightLog,
  WorkoutSession,
} from '../types/api';

const ACTIVITY_MULTIPLIERS: Record<Profile['activity_level'], number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  athlete: 1.9,
};

const GOAL_PARAMS: Record<GoalType, { cal: number; protein: number; fat: number }> = {
  lose_fat: { cal: 0.8, protein: 1.9, fat: 0.26 },
  gain_muscle: { cal: 1.12, protein: 1.9, fat: 0.25 },
  recomp: { cal: 0.94, protein: 2.0, fat: 0.27 },
  maintain: { cal: 1.0, protein: 1.7, fat: 0.28 },
};

export function normalizeGoals(goal: GoalType, goals?: GoalType[]): GoalType[] {
  const unique = Array.from(new Set((goals ?? []).filter((g): g is GoalType => g in GOAL_PARAMS))).slice(
    0,
    2,
  );
  return unique.length > 0 ? unique : [goal in GOAL_PARAMS ? goal : 'lose_fat'];
}

export function calculateBaseBmr(input: {
  age: number;
  sex: Profile['sex'];
  height_cm: number;
  weight_kg: number;
  inbody_bmr_kcal?: number | null;
}): number {
  if (input.inbody_bmr_kcal && input.inbody_bmr_kcal >= 900 && input.inbody_bmr_kcal <= 3500) {
    return input.inbody_bmr_kcal;
  }
  const sexOffset = input.sex === 'male' ? 5 : input.sex === 'female' ? -161 : -78;
  return Math.round(10 * input.weight_kg + 6.25 * input.height_cm - 5 * input.age + sexOffset);
}

export function calculateMacroTargets(input: {
  age: number;
  sex: Profile['sex'];
  height_cm: number;
  weight_kg: number;
  goal: Profile['goal'];
  goals?: GoalType[];
  activity_level: Profile['activity_level'];
  inbody_bmr_kcal?: number | null;
  inbody_mme_kg?: number | null;
  inbody_body_fat_pct?: number | null;
}): MacroTargets {
  const bmr = calculateBaseBmr(input);
  const tdee = bmr * (ACTIVITY_MULTIPLIERS[input.activity_level] ?? 1.55);

  const activeGoals = normalizeGoals(input.goal, input.goals);
  const paramsList = activeGoals.map((g) => GOAL_PARAMS[g] ?? GOAL_PARAMS.maintain);

  // When combining 2 goals (e.g. recomp + lose_fat), blend calorie/fat targets and keep the higher protein floor to protect muscle
  const calorieMultiplier =
    paramsList.reduce((sum, p) => sum + p.cal, 0) / paramsList.length;
  const proteinPerKg = Math.max(...paramsList.map((p) => p.protein));
  const fatShare =
    paramsList.reduce((sum, p) => sum + p.fat, 0) / paramsList.length;

  let protein_g: number;
  if (input.inbody_body_fat_pct && input.inbody_body_fat_pct > 5 && input.inbody_body_fat_pct < 65) {
    const leanMassKg = input.weight_kg * (1 - input.inbody_body_fat_pct / 100);
    protein_g = Math.round(leanMassKg * 2.2);
  } else if (input.inbody_mme_kg && input.inbody_mme_kg > 15 && input.inbody_mme_kg < 80) {
    protein_g = Math.round(Math.max(95, Math.min(220, input.inbody_mme_kg * 3.8)));
  } else {
    protein_g = Math.round(Math.min(220, input.weight_kg * proteinPerKg));
  }

  const daily_calories = Math.max(1350, Math.round((tdee * calorieMultiplier) / 10) * 10);
  const fat_g = Math.round((daily_calories * fatShare) / 9);
  const remainingCalories = Math.max(200, daily_calories - protein_g * 4 - fat_g * 9);
  const carbs_g = Math.round(remainingCalories / 4);

  return { daily_calories, protein_g, carbs_g, fat_g };
}

export function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysISO(dateISO: string, days: number): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function summarizeDailyMeals(
  meals: Pick<MealLog, 'calories' | 'protein_g' | 'carbs_g' | 'fat_g'>[],
  target: MacroTargets,
): DailyTotals {
  const calories = meals.reduce((sum, m) => sum + m.calories, 0);
  const protein_g = meals.reduce((sum, m) => sum + m.protein_g, 0);
  const carbs_g = meals.reduce((sum, m) => sum + m.carbs_g, 0);
  const fat_g = meals.reduce((sum, m) => sum + m.fat_g, 0);

  const delta_calories = calories - target.daily_calories;
  const delta_protein_g = protein_g - target.protein_g;
  const delta_carbs_g = carbs_g - target.carbs_g;
  const delta_fat_g = fat_g - target.fat_g;

  let status: DailyTotals['status'] = 'on_track';
  if (delta_calories > 180) status = 'surplus';
  else if (delta_calories < -350) status = 'deficit';
  else if (protein_g < target.protein_g * 0.75) status = 'low_protein';

  return {
    calories,
    protein_g,
    carbs_g,
    fat_g,
    delta_calories,
    delta_protein_g,
    delta_carbs_g,
    delta_fat_g,
    status,
  };
}

export function computeAdaptiveTargets(
  base: MacroTargets,
  todayTotals: DailyTotals,
  mealsCount = 1,
): MacroTargets {
  // Never fabricate a "+440 kcal starvation boost" when 0 meals have been logged yet
  if (mealsCount === 0 || todayTotals.calories === 0) {
    return { ...base };
  }

  // If only a partial day is logged so far (below 50% of target calories), don't over-boost tomorrow as if the user starved all day
  const isPartialLowDay =
    todayTotals.delta_calories < 0 &&
    mealsCount < 2 &&
    todayTotals.calories < base.daily_calories * 0.55;

  const effectiveDelta = isPartialLowDay ? 0 : todayTotals.delta_calories;
  const maxAdjustment = Math.round(base.daily_calories * 0.18);
  const rawAdjustment = Math.round(-effectiveDelta * 0.55);
  const clampedAdjustment = Math.max(-maxAdjustment, Math.min(maxAdjustment, rawAdjustment));

  const daily_calories = Math.max(1350, Math.round((base.daily_calories + clampedAdjustment) / 10) * 10);

  const proteinBoost =
    !isPartialLowDay && todayTotals.delta_protein_g < -20
      ? Math.min(25, Math.round(Math.abs(todayTotals.delta_protein_g) * 0.35))
      : 0;
  const protein_g = Math.min(Math.round(base.protein_g * 1.18), base.protein_g + proteinBoost);

  const fatShift =
    todayTotals.delta_fat_g > 15 ? -8 : !isPartialLowDay && todayTotals.delta_fat_g < -15 ? 6 : 0;
  const fat_g = Math.max(40, base.fat_g + fatShift);

  const remainingCals = Math.max(240, daily_calories - protein_g * 4 - fat_g * 9);
  const carbs_g = Math.round(remainingCals / 4);

  return { daily_calories, protein_g, carbs_g, fat_g };
}

const EFFORT_MULT: Record<ActivityLog['effort_level'], number> = {
  light: 0.85,
  moderate: 1.0,
  hard: 1.15,
  drained: 1.25,
};

function estimateSessionKcal(session: WorkoutSession): number {
  if (typeof session.calories_burned === 'number' && session.calories_burned >= 40) {
    return Math.round(session.calories_burned);
  }
  const match = session.notes.match(/~?(\d{2,4})\s*kcal/i);
  if (match) {
    const parsed = Number(match[1]);
    if (parsed >= 60 && parsed <= 2200) return parsed;
  }
  return Math.round(Math.max(15, session.duration_min || 45) * 5.8);
}

function estimateActivityKcal(act: ActivityLog): number {
  if (typeof act.calories_burned === 'number' && act.calories_burned >= 30) {
    return Math.round(act.calories_burned);
  }
  const mult = EFFORT_MULT[act.effort_level] ?? 1.0;
  if (act.activity_type === 'cycling') {
    const base =
      act.distance_km && act.distance_km > 0 ? act.distance_km * 28 : act.duration_min * 7.5;
    return Math.round(base * mult);
  }
  if (act.activity_type === 'running') {
    const base =
      act.distance_km && act.distance_km > 0 ? act.distance_km * 62 : act.duration_min * 9.5;
    return Math.round(base * mult);
  }
  if (act.activity_type === 'strength_1on1') {
    return Math.round(act.duration_min * 5.8 * mult);
  }
  return Math.round(act.duration_min * 6.5 * mult);
}

const WEEKDAYS_ES = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

function shortDayLabel(dateISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return WEEKDAYS_ES[dt.getUTCDay()] ?? dateISO.slice(8);
}

export function computeLocalProgressAnalytics(
  profile: Profile,
  meals: MealLog[],
  sessions: WorkoutSession[],
  activities: ActivityLog[],
  weights: WeightLog[],
): ProgressAnalytics {
  const today = getTodayISO();
  const bmr = calculateBaseBmr(profile);
  const baseDailyNeat = Math.round(bmr * 1.32);

  const days: DailyProgressPoint[] = [];
  let loggedDaysCount = 0;
  let completeDaysCount = 0;
  let totalCaloriesIn = 0;
  let totalProteinIn = 0;
  let proteinHitDays = 0;
  let totalWorkouts7d = 0;
  let totalExerciseKcal7d = 0;
  let totalCyclingKm7d = 0;
  let netCalorieBalance7d = 0;

  for (let offset = -6; offset <= 0; offset++) {
    const date = addDaysISO(today, offset);
    const dayMeals = meals.filter((m) => m.date === date);
    const daySessions = sessions.filter((s) => s.date === date);
    const dayActivities = activities.filter((a) => a.date === date);

    const caloriesIn = dayMeals.reduce((s, m) => s + m.calories, 0);
    const proteinIn = dayMeals.reduce((s, m) => s + m.protein_g, 0);

    const sessionKeys = new Set(daySessions.map((s) => s.day_name.trim().toLowerCase()));
    const uniqueActivities = dayActivities.filter(
      (a) => !sessionKeys.has(a.title.trim().toLowerCase()),
    );

    const sessionsKcal = daySessions.reduce((sum, s) => sum + estimateSessionKcal(s), 0);
    const activitiesKcal = uniqueActivities.reduce((sum, a) => sum + estimateActivityKcal(a), 0);
    const exerciseKcal = sessionsKcal + activitiesKcal;
    const workoutsCount = daySessions.length + uniqueActivities.length;
    const distanceKm = dayActivities.reduce((sum, a) => sum + (a.distance_km ?? 0), 0);

    totalWorkouts7d += workoutsCount;
    totalExerciseKcal7d += exerciseKcal;
    totalCyclingKm7d += distanceKm;

    const realMaintenance = baseDailyNeat + exerciseKcal;
    const proteinHit = proteinIn >= profile.protein_g * 0.85;

    const isCompleteDay =
      dayMeals.length > 0 &&
      (date < today || dayMeals.length >= 2 || caloriesIn >= profile.daily_calories * 0.45);

    let netBalance: number | null = null;
    if (dayMeals.length > 0) {
      loggedDaysCount++;
      totalCaloriesIn += caloriesIn;
      totalProteinIn += proteinIn;
      if (proteinHit) proteinHitDays++;
    }

    if (isCompleteDay) {
      completeDaysCount++;
      netBalance = caloriesIn - realMaintenance;
      netCalorieBalance7d += netBalance;
    }

    days.push({
      date,
      label: shortDayLabel(date),
      meals_count: dayMeals.length,
      calories_in: caloriesIn,
      protein_g: proteinIn,
      exercise_kcal: exerciseKcal,
      workouts_count: workoutsCount,
      target_calories: profile.daily_calories,
      maintenance_kcal: realMaintenance,
      net_balance_kcal: netBalance,
      protein_hit: proteinHit,
    });
  }

  const avgCaloriesIn = loggedDaysCount > 0 ? Math.round(totalCaloriesIn / loggedDaysCount) : 0;
  const avgProteinG = loggedDaysCount > 0 ? Math.round(totalProteinIn / loggedDaysCount) : 0;
  const estimatedFatChangeKg7d = Number((netCalorieBalance7d / 7700).toFixed(2));

  let projectedWeeklyRateKg: number | null = null;
  if (completeDaysCount >= 1) {
    const dailyAvgNet = netCalorieBalance7d / completeDaysCount;
    const rawWeeklyKg = (dailyAvgNet * 7) / 7700;
    projectedWeeklyRateKg = Number(Math.max(-1.25, Math.min(0.85, rawWeeklyKg)).toFixed(2));
  }

  const sortedWeights = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const startKg = sortedWeights.length > 0 ? sortedWeights[0].weight_kg : profile.weight_kg;
  const currentKg =
    sortedWeights.length > 0 ? sortedWeights[sortedWeights.length - 1].weight_kg : profile.weight_kg;
  const changeKg = Number((currentKg - startKg).toFixed(1));
  const remainingKg = Number((currentKg - profile.target_weight_kg).toFixed(1));

  let estimatedWeeksToGoal: number | null = null;
  if (projectedWeeklyRateKg !== null && Math.abs(remainingKg) >= 0.2) {
    const needsLoss = remainingKg > 0;
    const movingRightWay =
      (needsLoss && projectedWeeklyRateKg < -0.05) || (!needsLoss && projectedWeeklyRateKg > 0.05);
    if (movingRightWay) {
      estimatedWeeksToGoal = Math.min(
        104,
        Math.max(1, Math.ceil(Math.abs(remainingKg / projectedWeeklyRateKg))),
      );
    }
  }

  const workoutRatio = Math.min(1, totalWorkouts7d / Math.max(1, profile.training_days_per_week));
  const loggingRatio = Math.min(1, loggedDaysCount / 5);
  const proteinRatio = loggedDaysCount > 0 ? Math.min(1, proteinHitDays / loggedDaysCount) : 0;
  const adherenceScore = Math.round(workoutRatio * 40 + loggingRatio * 35 + proteinRatio * 25);

  return {
    days,
    summary: {
      window_days: 7,
      logged_days_count: loggedDaysCount,
      avg_calories_in: avgCaloriesIn,
      avg_protein_g: avgProteinG,
      protein_hit_days: proteinHitDays,
      workouts_count_7d: totalWorkouts7d,
      exercise_kcal_7d: totalExerciseKcal7d,
      cycling_km_7d: Number(totalCyclingKm7d.toFixed(1)),
      net_calorie_balance_7d: Math.round(netCalorieBalance7d),
      estimated_fat_change_kg_7d: estimatedFatChangeKg7d,
      projected_weekly_rate_kg: projectedWeeklyRateKg,
      estimated_weeks_to_goal: estimatedWeeksToGoal,
      adherence_score: adherenceScore,
    },
    weight_summary: {
      start_kg: startKg,
      current_kg: currentKg,
      target_kg: profile.target_weight_kg,
      change_kg: changeKg,
      remaining_kg: remainingKg,
    },
  };
}
