import {
  queryAll,
  type ActivityLogRecord,
  type MealLogRecord,
  type ProfileRecord,
  type WeightLogRecord,
  type WorkoutSessionRecord,
} from '../db/database.ts';
import type { ProgressAnalyticsSummary } from './gemini.ts';
import { addDaysISO, calculateBaseBmr, getTodayISO } from './nutrition.ts';

export interface DailyProgressPoint {
  date: string;
  label: string;
  meals_count: number;
  calories_in: number;
  protein_g: number;
  exercise_kcal: number;
  workouts_count: number;
  target_calories: number;
  maintenance_kcal: number;
  net_balance_kcal: number | null;
  protein_hit: boolean;
}

export interface FullProgressAnalytics {
  days: DailyProgressPoint[];
  summary: ProgressAnalyticsSummary;
  weight_summary: {
    start_kg: number;
    current_kg: number;
    target_kg: number;
    change_kg: number;
    remaining_kg: number;
  };
}

const EFFORT_MULT: Record<ActivityLogRecord['effort_level'], number> = {
  light: 0.85,
  moderate: 1.0,
  hard: 1.15,
  drained: 1.25,
};

function estimateSessionKcal(session: WorkoutSessionRecord): number {
  const match = session.notes.match(/~?(\d{2,4})\s*kcal/i);
  if (match) {
    const parsed = Number(match[1]);
    if (parsed >= 60 && parsed <= 2200) return parsed;
  }
  return Math.round(Math.max(15, session.duration_min || 45) * 5.8);
}

function estimateActivityKcal(act: ActivityLogRecord): number {
  const mult = EFFORT_MULT[act.effort_level] ?? 1.0;
  if (act.activity_type === 'cycling') {
    const base = act.distance_km && act.distance_km > 0 ? act.distance_km * 28 : act.duration_min * 7.5;
    return Math.round(base * mult);
  }
  if (act.activity_type === 'running') {
    const base = act.distance_km && act.distance_km > 0 ? act.distance_km * 62 : act.duration_min * 9.5;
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

export function computeUserProgressAnalytics(
  userId: string,
  profile: ProfileRecord,
): FullProgressAnalytics {
  const today = getTodayISO();
  const startDate = addDaysISO(today, -6); // 7-day rolling window including today

  const meals = queryAll<MealLogRecord>(
    'SELECT * FROM meal_logs WHERE user_id = ? AND date >= ? AND date <= ?',
    userId,
    startDate,
    today,
  );
  const sessions = queryAll<WorkoutSessionRecord>(
    'SELECT * FROM workout_sessions WHERE user_id = ? AND date >= ? AND date <= ?',
    userId,
    startDate,
    today,
  );
  const activities = queryAll<ActivityLogRecord>(
    'SELECT * FROM activity_logs WHERE user_id = ? AND date >= ? AND date <= ?',
    userId,
    startDate,
    today,
  );
  const weights = queryAll<WeightLogRecord>(
    'SELECT * FROM weight_logs WHERE user_id = ? ORDER BY date ASC, created_at ASC LIMIT 60',
    userId,
  );

  const bmr = calculateBaseBmr(profile);
  // Base NEAT/non-exercise daily expenditure so exercise_kcal adds cleanly without double-counting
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

    // Deduplicate photo-imported sessions that exist in both workout_sessions and activity_logs on the same date & title
    const sessionKeys = new Set(
      daySessions.map((s) => `${s.day_name.trim().toLowerCase()}`),
    );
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

    // A day counts toward net energy balance when it has meaningful intake logged
    // (avoid treating today at 8 AM with 1 coffee as a massive -2,000 kcal deficit)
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
    } else if (workoutsCount > 0 && dayMeals.length === 0 && date < today) {
      // Past workout day with no meals logged: don't fabricate food intake, keep netBalance null
      netBalance = null;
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

  // ~7700 kcal net balance ≈ 1 kg body fat tissue
  const estimatedFatChangeKg7d = Number((netCalorieBalance7d / 7700).toFixed(2));

  // Project weekly pace from complete tracked days
  let projectedWeeklyRateKg: number | null = null;
  if (completeDaysCount >= 1) {
    const dailyAvgNet = netCalorieBalance7d / completeDaysCount;
    const rawWeeklyKg = (dailyAvgNet * 7) / 7700;
    projectedWeeklyRateKg = Number(Math.max(-1.25, Math.min(0.85, rawWeeklyKg)).toFixed(2));
  }

  const startKg = weights.length > 0 ? weights[0].weight_kg : profile.weight_kg;
  const currentKg = weights.length > 0 ? weights[weights.length - 1].weight_kg : profile.weight_kg;
  const changeKg = Number((currentKg - startKg).toFixed(1));
  const remainingKg = Number((currentKg - profile.target_weight_kg).toFixed(1));

  let estimatedWeeksToGoal: number | null = null;
  if (projectedWeeklyRateKg !== null && Math.abs(remainingKg) >= 0.2) {
    // Check if moving in the right direction toward target_weight_kg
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

  // Adherence score (0 - 100): 40% workout goal + 35% meal logging consistency + 25% protein target hit rate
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
