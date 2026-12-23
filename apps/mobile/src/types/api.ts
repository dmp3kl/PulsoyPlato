export interface User {
  id: string;
  google_sub: string;
  email: string;
  name: string;
  avatar_url: string | null;
  created_at: string;
}

export type GoalType = 'lose_fat' | 'maintain' | 'gain_muscle' | 'recomp';

export interface Profile {
  user_id: string;
  age: number;
  sex: 'male' | 'female' | 'other';
  height_cm: number;
  weight_kg: number;
  target_weight_kg: number;
  goal: GoalType;
  goals?: GoalType[];
  activity_level: 'sedentary' | 'light' | 'moderate' | 'active' | 'athlete';
  training_days_per_week: number;
  equipment: 'gym' | 'home_dumbbells' | 'bodyweight';
  diet_preferences: string;
  allergies: string;
  disliked_foods?: string;
  digestive_rules?: string;
  meal_schedule?: string;
  weekly_activity_schedule?: string;
  inbody_mme_kg?: number | null;
  inbody_body_fat_kg?: number | null;
  inbody_body_fat_pct?: number | null;
  inbody_visceral_fat_level?: number | null;
  inbody_bmr_kcal?: number | null;
  daily_calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  onboarding_completed: number;
  updated_at: string;
}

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

export interface MealItem {
  name: string;
  portion: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack' | 'snack2' | 'post_workout';

export interface MealLog {
  id: string;
  date: string;
  meal_type: MealType;
  raw_input: string;
  title: string;
  items: MealItem[];
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  ai_notes: string;
  created_at: string;
}

export interface FavoriteMeal {
  id: string;
  meal_type: MealType;
  title: string;
  items: MealItem[];
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  notes?: string;
  created_at: string;
}

export interface PlannedMeal {
  meal_type: MealType;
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

export interface DailyMealPlan {
  id: string;
  date: string;
  target_calories: number;
  target_protein_g: number;
  target_carbs_g: number;
  target_fat_g: number;
  adjustment_reason: string;
  strategy_badge: string;
  meals: PlannedMeal[];
  source_date: string | null;
  updated_at: string;
}

export interface MealsDayResponse {
  date: string;
  tomorrowDate: string;
  targets: MacroTargets;
  baseTargets: MacroTargets;
  totals: DailyTotals;
  meals: MealLog[];
  todayPlan: DailyMealPlan | null;
  tomorrowPlan: DailyMealPlan | null;
  water: {
    glasses: number;
    goal_glasses: number;
    ml_per_glass: number;
    goal_ml: number;
  };
}

export interface MealHistoryDay {
  date: string;
  total_calories: number;
  total_protein_g: number;
  total_carbs_g: number;
  total_fat_g: number;
  water_glasses: number;
  water_ml: number;
  meals: MealLog[];
}

export interface ScannedProduct {
  barcode: string;
  name: string;
  brand: string;
  serving_grams: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  allergens_text: string;
  ingredients_text: string;
  source: 'local_cache' | 'open_food_facts' | 'gemini_web' | 'gemini_label';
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

export interface WorkoutPlan {
  id: string;
  title: string;
  summary: string;
  days: WorkoutDayPlan[];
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

export interface WorkoutSession {
  id: string;
  plan_id: string | null;
  day_id: string;
  day_name: string;
  date: string;
  duration_min: number;
  notes: string;
  exercises: LoggedExercise[];
  total_volume_kg: number;
  calories_burned?: number | null;
  calories_source?: 'watch_screenshot' | 'calculated';
  avg_hr_bpm?: number | null;
  max_hr_bpm?: number | null;
  cardio_load?: number | null;
  zone_minutes?: number | null;
  zones_summary?: string;
  completed_at: string;
}

export interface ChatAutoLogged {
  meals?: Array<{
    id: string;
    meal_type: MealType;
    title: string;
    calories: number;
    protein_g: number;
    carbs_g: number;
    fat_g: number;
  }>;
  weight_kg?: number | null;
  rule?: string | null;
}

export interface ChatSuggestedAction {
  type: 'rebalance_tomorrow' | 'regenerate_workout' | 'none';
  label?: string;
  auto_logged?: ChatAutoLogged;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  suggested_action: ChatSuggestedAction | null;
  created_at: string;
}

export interface WeightLog {
  id: string;
  date: string;
  weight_kg: number;
  note: string;
  created_at: string;
}

export interface WeightsResponse {
  logs: WeightLog[];
  summary: {
    start_kg: number;
    current_kg: number;
    target_kg: number;
    change_kg: number;
    remaining_kg: number;
  };
}

export interface QuickMealOption {
  title: string;
  prep_time: string;
  ingredients: string[];
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  why_it_fits: string;
}

export interface NextMealRecommendation {
  slot_label: string;
  strategy: string;
  remaining_calories: number;
  remaining_protein_g: number;
  options: QuickMealOption[];
  ai_mode: 'gemini' | 'fallback';
}

export interface EmergencyProtocol {
  empathy_note: string;
  hydration_tip: string;
  options: QuickMealOption[];
  scheduled_time?: string | null;
  scheduled_type?: ScheduledWorkoutType | null;
  ai_mode: 'gemini' | 'fallback';
}

export interface ActivityLog {
  id: string;
  date: string;
  activity_type: 'strength_1on1' | 'cycling' | 'running' | 'cardio' | 'other';
  title: string;
  duration_min: number;
  duration_label?: string;
  distance_km: number | null;
  calories_burned?: number | null;
  avg_speed_kmh?: number | null;
  avg_hr_bpm?: number | null;
  max_hr_bpm?: number | null;
  cardio_load?: number | null;
  zone_minutes?: number | null;
  zones_summary?: string;
  effort_level: 'light' | 'moderate' | 'hard' | 'drained';
  feeling_notes: string;
  created_at: string;
}

export interface ExtractedCyclingPhoto {
  title: string;
  date: string | null;
  duration_min: number;
  duration_label: string;
  calories_burned: number | null;
  distance_km: number | null;
  avg_speed_kmh: number | null;
  avg_hr_bpm: number | null;
  max_hr_bpm: number | null;
  cardio_load: number | null;
  zone_minutes: number | null;
  zones_summary: string;
  coach_feedback: string;
  nutrition_tip: string;
  ai_mode: 'gemini' | 'fallback';
}

export interface ExtractedWorkoutExercise {
  name: string;
  muscle_group: string;
  sets: number;
  reps: number;
  reps_label: string;
  weight_kg: number;
  set_details?: Array<{ set_number: number; weight_kg: number; reps: number }>;
  notes?: string;
}

export interface ExtractedWorkoutPhoto {
  day_name: string;
  date: string | null;
  duration_min: number;
  total_volume_kg: number;
  estimated_calories_burned: number;
  calories_source: 'watch_screenshot' | 'calculated';
  avg_hr_bpm: number | null;
  max_hr_bpm: number | null;
  cardio_load: number | null;
  zone_minutes: number | null;
  zones_summary: string;
  distance_km: number | null;
  activity_category: 'gym_strength' | 'cycling' | 'running' | 'cardio' | 'mixed';
  exercises: ExtractedWorkoutExercise[];
  coach_feedback: string;
  nutrition_tip: string;
  ai_mode: 'gemini' | 'fallback';
}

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

export interface ProgressAnalytics {
  days: DailyProgressPoint[];
  summary: {
    window_days: number;
    logged_days_count: number;
    avg_calories_in: number;
    avg_protein_g: number;
    protein_hit_days: number;
    workouts_count_7d: number;
    exercise_kcal_7d: number;
    cycling_km_7d: number;
    net_calorie_balance_7d: number;
    estimated_fat_change_kg_7d: number;
    projected_weekly_rate_kg: number | null;
    estimated_weeks_to_goal: number | null;
    adherence_score: number;
  };
  weight_summary: {
    start_kg: number;
    current_kg: number;
    target_kg: number;
    change_kg: number;
    remaining_kg: number;
  };
}

export interface ProgressInsight {
  headline: string;
  verdict: 'excellent' | 'on_track' | 'adjust_needed';
  analysis: string;
  action_items: string[];
  ai_mode: 'gemini' | 'fallback';
}

export interface InBodyScan {
  id: string;
  date: string;
  time?: string | null;
  model?: string | null;
  weight_kg: number | null;
  mme_kg: number | null;
  body_fat_kg: number | null;
  body_fat_pct: number | null;
  visceral_fat_level: number | null;
  bmr_kcal: number | null;
  inbody_score?: number | null;
  summary?: string;
  created_at: string;
}

export interface InBodyMetricDelta {
  current: number | null;
  previous: number | null;
  diff: number | null;
  pct_change: number | null;
  direction: 'up' | 'down' | 'same' | 'none';
}

export interface InBodyComparison {
  previous_date: string;
  weight_kg: InBodyMetricDelta;
  mme_kg: InBodyMetricDelta;
  body_fat_kg: InBodyMetricDelta;
  visceral_fat_level: InBodyMetricDelta;
}

export interface InBodyHistoryResponse {
  scans: InBodyScan[];
  latest: InBodyScan | null;
  previous: InBodyScan | null;
  comparison: InBodyComparison | null;
}

export interface MedicationEntry {
  id: string;
  name: string;
  dose: string;
  schedule: string;
  indications: string;
  how_it_helps: string;
  nutrition_guidance: string;
  training_guidance: string;
  precautions: string;
  ai_mode: 'gemini' | 'fallback';
  created_at: string;
}

export type RecipeUnit =
  | 'g'
  | 'ml'
  | 'cda'
  | 'cdta'
  | 'taza'
  | 'unid'
  | 'rebanada'
  | 'scoop'
  | 'pizca';

export interface RecipeIngredientInput {
  name: string;
  amount: number;
  unit: RecipeUnit;
}

export interface RecipeIngredientBreakdown {
  name: string;
  amount: number;
  unit: RecipeUnit;
  portion_label: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
}

export interface Recipe {
  id: string;
  title: string;
  servings: number;
  total_weight_g?: number;
  ingredients: RecipeIngredientBreakdown[];
  total_calories: number;
  total_protein_g: number;
  total_carbs_g: number;
  total_fat_g: number;
  ai_notes: string;
  is_favorite: boolean;
  ai_mode: 'gemini' | 'fallback';
  created_at: string;
}

export type ScheduledWorkoutType = 'gym' | 'cycling' | 'other';

export interface ScheduledWorkout {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM (24h)
  type: ScheduledWorkoutType;
  note?: string;
}

export interface CalendarOverview {
  mealDates: string[];
  loggedWorkoutDates: string[];
  scheduledWorkouts: Record<string, ScheduledWorkout>;
}
