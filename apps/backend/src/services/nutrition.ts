import type { MealLogRecord, ProfileRecord } from '../db/database.ts';

export interface MacroTargets {
  daily_calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface DailyTotals {
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  delta_calories: number;
  delta_protein_g: number;
  delta_carbs_g: number;
  delta_fat_g: number;
  status: 'on_track' | 'surplus' | 'deficit' | 'low_protein';
}

const ACTIVITY_MULTIPLIERS: Record<ProfileRecord['activity_level'], number> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  athlete: 1.9,
};

export function calculateBaseBmr(input: {
  age: number;
  sex: ProfileRecord['sex'];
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
  sex: ProfileRecord['sex'];
  height_cm: number;
  weight_kg: number;
  goal: ProfileRecord['goal'];
  activity_level: ProfileRecord['activity_level'];
  inbody_bmr_kcal?: number | null;
  inbody_mme_kg?: number | null;
  inbody_body_fat_pct?: number | null;
}): MacroTargets {
  // Prefer measured InBody BMR if available; fallback to Mifflin-St Jeor
  const bmr = calculateBaseBmr(input);
  const tdee = bmr * (ACTIVITY_MULTIPLIERS[input.activity_level] ?? 1.55);

  let calorieMultiplier = 1.0;
  let proteinPerKg = 1.8;
  let fatShare = 0.27;

  switch (input.goal) {
    case 'lose_fat':
      calorieMultiplier = 0.8;
      proteinPerKg = 1.9;
      fatShare = 0.26;
      break;
    case 'gain_muscle':
      calorieMultiplier = 1.12;
      proteinPerKg = 1.9;
      fatShare = 0.25;
      break;
    case 'recomp':
      calorieMultiplier = 0.94;
      proteinPerKg = 2.0;
      fatShare = 0.27;
      break;
    case 'maintain':
    default:
      calorieMultiplier = 1.0;
      proteinPerKg = 1.7;
      fatShare = 0.28;
      break;
  }

  // If we know lean mass / body fat % from InBody, calculate protein from lean mass (avoids overestimating protein at higher body fat)
  let protein_g: number;
  if (input.inbody_body_fat_pct && input.inbody_body_fat_pct > 5 && input.inbody_body_fat_pct < 65) {
    const leanMassKg = input.weight_kg * (1 - input.inbody_body_fat_pct / 100);
    protein_g = Math.round(leanMassKg * 2.2);
  } else if (input.inbody_mme_kg && input.inbody_mme_kg > 15 && input.inbody_mme_kg < 80) {
    // MME (~skeletal muscle mass) * 3.8 is a strong muscle-sparing protein anchor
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
  meals: Pick<MealLogRecord, 'calories' | 'protein_g' | 'carbs_g' | 'fat_g'>[],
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
  if (delta_calories > 180) {
    status = 'surplus';
  } else if (delta_calories < -350) {
    status = 'deficit';
  } else if (protein_g < target.protein_g * 0.75) {
    status = 'low_protein';
  }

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

/**
 * Computes safe, evidence-based target macros for tomorrow based on today's surplus/deficit.
 * Never applies extreme crash adjustments (bounded to +-18% of base calories).
 */
export function computeAdaptiveTargets(base: MacroTargets, todayTotals: DailyTotals): MacroTargets {
  // Compensate gently (~55% of surplus/deficit, clamped to healthy range)
  const maxAdjustment = Math.round(base.daily_calories * 0.18);
  const rawAdjustment = Math.round(-todayTotals.delta_calories * 0.55);
  const clampedAdjustment = Math.max(-maxAdjustment, Math.min(maxAdjustment, rawAdjustment));

  const daily_calories = Math.max(1350, Math.round((base.daily_calories + clampedAdjustment) / 10) * 10);

  // Boost protein slightly if today was low on protein or if calories are lowered
  const proteinBoost =
    todayTotals.delta_protein_g < -20 ? Math.min(25, Math.round(Math.abs(todayTotals.delta_protein_g) * 0.35)) : 0;
  const protein_g = Math.min(Math.round(base.protein_g * 1.18), base.protein_g + proteinBoost);

  // Adjust fat mildly based on today's fat delta
  const fatShift = todayTotals.delta_fat_g > 15 ? -8 : todayTotals.delta_fat_g < -15 ? 6 : 0;
  const fat_g = Math.max(40, base.fat_g + fatShift);

  const remainingCals = Math.max(240, daily_calories - protein_g * 4 - fat_g * 9);
  const carbs_g = Math.round(remainingCals / 4);

  return { daily_calories, protein_g, carbs_g, fat_g };
}
