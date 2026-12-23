import type {
  ActivityLog,
  ChatMessage,
  DailyTotals,
  EmergencyProtocol,
  ExtractedCyclingPhoto,
  ExtractedWorkoutPhoto,
  MealItem,
  MealLog,
  MealType,
  MedicationEntry,
  NextMealRecommendation,
  PlannedMeal,
  Profile,
  ProgressAnalytics,
  ProgressInsight,
  QuickMealOption,
  RecipeIngredientBreakdown,
  RecipeIngredientInput,
  ScheduledWorkout,
  WorkoutDayPlan,
  WorkoutSession,
} from '../types/api';
import { getGeminiCredentials } from './localDb';
import { computeAdaptiveTargets, normalizeGoals } from './localNutrition';

export interface ImageInput {
  base64: string;
  mimeType: string;
}

export interface HolisticNutritionContext {
  dayOfWeek: string;
  inbodySummary: string;
  visceralFatLevel: number | null;
  mmePctChange: number | null;
  fatKgPctChange: number | null;
  recentWorkoutsSummary: string;
  exerciseBurnYesterdayKcal: number;
  exerciseBurnTodayKcal: number;
  medicationsSummary?: string;
  scheduledWorkoutToday?: ScheduledWorkout | null;
  upcomingScheduledWorkoutsSummary?: string;
}

function buildScheduledWorkoutDirective(sw?: ScheduledWorkout | null): string {
  if (!sw) {
    return 'Hoy NO hay entrenamiento marcado en el calendario (día de descanso/recuperación salvo que ya haya registrado ejercicio hoy): prioriza saciedad, proteína alta, verduras y carbohidratos controlados.';
  }
  const typeLabel =
    sw.type === 'cycling' ? 'BICICLETA' : sw.type === 'other' ? 'EJERCICIO' : 'GIMNASIO / FUERZA';
  const hour = Number(sw.time.split(':')[0] || 19);

  let timingRule: string;
  if (hour < 12) {
    timingRule = `Entrena en la MAÑANA (${sw.time}): Desayuno enfocado en energía limpia pre-entreno o recuperación rápida post-entreno (proteína + carbos de buena calidad); Almuerzo potente en proteína magra + carbohidratos complejos para reponer glucógeno; Once rica en proteína y digestión ligera para reparación muscular nocturna.`;
  } else if (hour < 16) {
    timingRule = `Entrena al MEDIODÍA (${sw.time}): Desayuno con carbohidratos complejos sostenidos + proteína para rendir al máximo; Almuerzo post-entreno con alta proteína (35-45g) + carbohidratos limpios para recuperación muscular; Once ligera y proteica.`;
  } else {
    timingRule = `Entrena en la TARDE/NOCHE (${sw.time}): Desayuno con base sólida de proteína y energía; Almuerzo como carga PRE-ENTRENO principal (carbohidratos complejos de combustión sostenida + proteína magra, evitando exceso de grasas pesadas que entorpezcan el entreno a las ${sw.time}); Snack (si aplica) ligero pre-entreno 60-90 min antes; Once como comida POST-ENTRENO enfocada en recuperación muscular (proteína de alto valor biológico + carbohidratos limpios de fácil digestión antes de dormir).`;
  }

  return `🏋️ HOY ES DÍA DE ${typeLabel} PROGRAMADO EN EL CALENDARIO A LAS ${sw.time} HRS (PRIORIDAD MÁXIMA). TODOS los alimentos de Desayuno, Almuerzo y Once deben diseñarse estratégicamente para rendir al máximo en ese entrenamiento y recuperarse bien. ${timingRule}`;
}

function buildHolisticBlock(holistic?: HolisticNutritionContext): string {
  if (!holistic) return '';
  const clinicalDirectives: string[] = [];
  if (holistic.scheduledWorkoutToday) {
    clinicalDirectives.push(buildScheduledWorkoutDirective(holistic.scheduledWorkoutToday));
  }
  if (holistic.visceralFatLevel !== null && holistic.visceralFatLevel >= 10) {
    clinicalDirectives.push(
      `Grasa visceral en Nivel ${holistic.visceralFatLevel} (ALTO, meta <=9): prioriza alimentos antiinflamatorios, carbohidratos complejos de bajo índice glucémico y buena fibra, proteína magra, grasas saludables controladas (sin azúcares añadidos, frituras ni ultraprocesados).`,
    );
  }
  if (holistic.mmePctChange !== null && holistic.mmePctChange < 0) {
    clinicalDirectives.push(
      `La Masa Muscular Esquelética (MME) bajó ${holistic.mmePctChange}% en el último InBody: asegura síntesis proteica fuerte repartiendo proteína de alto valor biológico en Desayuno, Almuerzo y Once (ideal 30-45g por comida según meta diaria).`,
    );
  }
  if (holistic.fatKgPctChange !== null && holistic.fatKgPctChange > 0) {
    clinicalDirectives.push(
      `La Masa Grasa Corporal subió +${holistic.fatKgPctChange}% en el último InBody: controla porciones calóricas, maximiza saciedad (proteína + vegetales tolerados) y evita calorías líquidas o salsas densas.`,
    );
  }
  if (holistic.exerciseBurnYesterdayKcal >= 350 || holistic.exerciseBurnTodayKcal >= 300) {
    clinicalDirectives.push(
      `Carga real de ejercicio reciente (ayer: ${holistic.exerciseBurnYesterdayKcal} kcal, hoy: ${holistic.exerciseBurnTodayKcal} kcal): incluye carbohidratos limpios estratégicos alrededor del entrenamiento para reponer glucógeno y proteger el músculo.`,
    );
  }
  if (holistic.medicationsSummary && holistic.medicationsSummary !== 'Ninguna registrada.') {
    clinicalDirectives.push(
      `Considera estrictamente las pastillas/medicamentos activos del usuario para elegir alimentos compatibles, horarios de toma, tolerancia digestiva, micronutrientes clave y rendimiento físico (sin modificar jamás su dosis médica).`,
    );
  }

  return `
CONTEXTO CLÍNICO Y DEPORTIVO REAL (CRUZAR CON LA FICHA PARA ELEGIR LOS MEJORES ALIMENTOS):
- Día de la semana del plan: ${holistic.dayOfWeek}.
- Calendario personal de entreno HOY: ${buildScheduledWorkoutDirective(holistic.scheduledWorkoutToday)}
${holistic.upcomingScheduledWorkoutsSummary ? `- Próximos entrenos agendados en calendario: ${holistic.upcomingScheduledWorkoutsSummary}` : ''}
- Análisis InBody Músculo-Grasa y Grasa Visceral: ${holistic.inbodySummary}
- Entrenamientos reales recientes (gimnasio y bicicleta): ${holistic.recentWorkoutsSummary}
- Pastillas / medicamentos y suplementos que toma: ${holistic.medicationsSummary || 'Ninguna registrada.'}
${clinicalDirectives.length > 0 ? `- DIRECTRICES CLÍNICAS PRIORITARIAS:\n  * ${clinicalDirectives.join('\n  * ')}` : ''}`;
}

function extractJson<T>(rawText: string): T {
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

async function callGeminiJson<T>(
  systemInstruction: string,
  prompt: string,
  imageOrImages?: ImageInput | ImageInput[],
): Promise<T | null> {
  const { apiKey, model } = await getGeminiCredentials();
  if (!apiKey) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  const images = Array.isArray(imageOrImages)
    ? imageOrImages
    : imageOrImages
      ? [imageOrImages]
      : [];

  for (const img of images) {
    parts.push({
      inlineData: {
        mimeType: img.mimeType || 'image/jpeg',
        data: img.base64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, ''),
      },
    });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), images.length > 2 ? 55000 : 35000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemInstruction }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.4,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn('[Gemini Direct] HTTP error', res.status, errText.slice(0, 300));
      return null;
    }

    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) return null;
    return extractJson<T>(text);
  } catch (err) {
    console.warn('[Gemini Direct] Request failed:', err);
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export async function testGeminiConnection(
  apiKey: string,
  model: string,
): Promise<{ ok: boolean; message: string }> {
  const key = apiKey.trim();
  if (!key) {
    return { ok: false, message: 'Ingresa tu API Key de Gemini primero.' };
  }
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.trim())}:generateContent?key=${encodeURIComponent(key)}`;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: 'Responde JSON: {"ok": true}' }] }],
        generationConfig: { responseMimeType: 'application/json' },
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      let detail = `Error HTTP ${res.status}`;
      try {
        const parsed = JSON.parse(body) as { error?: { message?: string } };
        if (parsed.error?.message) detail = parsed.error.message;
      } catch {
        // keep detail
      }
      return { ok: false, message: detail };
    }
    return { ok: true, message: `¡Conectado correctamente a ${model.trim()}!` };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Sin conexión a internet para validar la clave.',
    };
  }
}

function singleGoalLabel(goal: Profile['goal']): string {
  switch (goal) {
    case 'lose_fat':
      return 'Perder grasa manteniendo masa muscular';
    case 'gain_muscle':
      return 'Ganar masa muscular limpia';
    case 'recomp':
      return 'Recomposición corporal';
    default:
      return 'Mantener peso y rendimiento';
  }
}

function goalLabel(goal: Profile['goal'], goals?: Profile['goals']): string {
  const active = normalizeGoals(goal, goals);
  return active.map(singleGoalLabel).join(' + ');
}

function equipmentLabel(equipment: Profile['equipment']): string {
  switch (equipment) {
    case 'gym':
      return 'Gimnasio completo (barras, mancuernas, máquinas, poleas)';
    case 'home_dumbbells':
      return 'Casa con mancuernas y banco';
    default:
      return 'Solo peso corporal en casa';
  }
}

function buildProfileBlock(profile: Profile): string {
  const inbody: string[] = [];
  if (profile.inbody_mme_kg) inbody.push(`MME: ${profile.inbody_mme_kg} kg`);
  if (profile.inbody_body_fat_kg) inbody.push(`Masa grasa: ${profile.inbody_body_fat_kg} kg`);
  if (profile.inbody_body_fat_pct) inbody.push(`Grasa: ${profile.inbody_body_fat_pct}%`);
  if (profile.inbody_visceral_fat_level) inbody.push(`Grasa visceral: Nivel ${profile.inbody_visceral_fat_level}`);
  if (profile.inbody_bmr_kcal) inbody.push(`TMB medida: ${profile.inbody_bmr_kcal} kcal`);

  return `FICHA PERSONAL ESTRICTA DEL USUARIO (OBLIGATORIO RESPETAR AL 100%):
- Objetivo: ${goalLabel(profile.goal, profile.goals)} | Peso actual: ${profile.weight_kg} kg -> Meta: ${profile.target_weight_kg} kg
- Meta base diaria: ${profile.daily_calories} kcal (P:${profile.protein_g}g, C:${profile.carbs_g}g, G:${profile.fat_g}g)
${inbody.length > 0 ? `- Datos InBody: ${inbody.join(' | ')}` : '- InBody: aún no ingresado'}
- Preferencias alimentarias: ${profile.diet_preferences}
- Horarios fijos de comidas: ${profile.meal_schedule || 'Desayuno, Almuerzo, Once/Cena'}
- Calendario semanal de actividad: ${profile.weekly_activity_schedule || `${profile.training_days_per_week} días/sem (${equipmentLabel(profile.equipment)})`}

⛔ LISTA NEGRA OBLIGATORIA (PROHIBIDO INCLUIR EN CUALQUIER PLATO, RECETA O INGREDIENTE):
- ALERGIAS E INTOLERANCIAS ESTRICTAS: ${profile.allergies || 'Ninguna'}
- COMIDAS QUE NO COME / DESCARTES PERSONALES: ${profile.disliked_foods || 'Ninguno'}
- REGLAS DIGESTIVAS Y PRE-ENTRENO: ${profile.digestive_rules || 'Ninguna adicional'}
VERIFICACIÓN OBLIGATORIA: Antes de devolver el JSON, revisa cada ingrediente de cada plato propuesto y confirma que NINGUNO pertenece a las alergias ni a las comidas que no come.`;
}

// 1. MEAL ANALYSIS (TEXT + PHOTO)
export interface ParsedMealAI {
  title: string;
  items: MealItem[];
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  ai_notes: string;
  ai_mode: 'gemini' | 'fallback';
}

export async function analyzeMealDirect(
  rawInput: string,
  mealType: MealType,
  profile: Profile,
  todayTotalsBefore: DailyTotals,
  image?: ImageInput,
): Promise<ParsedMealAI> {
  const sys = `Eres Pulso & Plato, nutricionista deportivo experto en Latinoamérica y España.
Analizas comidas descritas en lenguaje natural y/o fotografías reales del plato, estimando porciones, calorías y macros con realismo.
Responde SIEMPRE en JSON estricto:
{
  "title": "Nombre corto y claro",
  "items": [{ "name": "Alimento", "portion": "150 g", "calories": 250, "protein_g": 20, "carbs_g": 15, "fat_g": 10 }],
  "calories": 500, "protein_g": 35, "carbs_g": 45, "fat_g": 18,
  "ai_notes": "Comentario breve (1-2 frases), constructivo y sin culpa."
}`;

  const desc = rawInput.trim()
    ? `Descripción del usuario: "${rawInput.trim()}"`
    : 'El usuario adjuntó una foto del plato sin texto adicional. Identifica visualmente cada alimento y porción.';

  const prompt = `${buildProfileBlock(profile)}
Tipo de comida: ${mealType}
${desc}
Consumido hoy ANTES de esta comida: ${todayTotalsBefore.calories} kcal (${todayTotalsBefore.protein_g}g P).`;

  const res = await callGeminiJson<Omit<ParsedMealAI, 'ai_mode'>>(sys, prompt, image);
  if (res && typeof res.calories === 'number' && Array.isArray(res.items)) {
    return {
      title: res.title || rawInput.slice(0, 48) || 'Plato fotografiado',
      items: res.items,
      calories: Math.max(20, Math.round(res.calories)),
      protein_g: Math.max(0, Math.round(res.protein_g)),
      carbs_g: Math.max(0, Math.round(res.carbs_g)),
      fat_g: Math.max(0, Math.round(res.fat_g)),
      ai_notes: res.ai_notes || 'Registrado. Mañana se ajustará automáticamente.',
      ai_mode: 'gemini',
    };
  }

  return fallbackMeal(rawInput || 'Plato fotografiado', mealType, Boolean(image));
}

function fallbackMeal(rawInput: string, mealType: MealType, hasImage = false): ParsedMealAI {
  const lower = rawInput.toLowerCase();
  const items: MealItem[] = [];
  const dict: Array<{ kw: string[]; item: MealItem }> = [
    { kw: ['pollo', 'pechuga'], item: { name: 'Pechuga de pollo', portion: '180 g', calories: 295, protein_g: 54, carbs_g: 0, fat_g: 7 } },
    { kw: ['arroz'], item: { name: 'Arroz cocido', portion: '160 g', calories: 210, protein_g: 4, carbs_g: 45, fat_g: 1 } },
    { kw: ['huevo', 'huevos'], item: { name: 'Huevos', portion: '2 unidades', calories: 155, protein_g: 13, carbs_g: 1, fat_g: 11 } },
    { kw: ['palta', 'aguacate'], item: { name: 'Palta / Aguacate', portion: '1/2 unidad', calories: 130, protein_g: 2, carbs_g: 7, fat_g: 12 } },
    { kw: ['pan', 'tostada'], item: { name: 'Pan / Tostadas', portion: '2 unidades', calories: 210, protein_g: 7, carbs_g: 40, fat_g: 2 } },
    { kw: ['pizza'], item: { name: 'Pizza', portion: '3 porciones', calories: 810, protein_g: 32, carbs_g: 92, fat_g: 34 } },
    { kw: ['completo', 'hot dog'], item: { name: 'Completo italiano', portion: '1 unidad', calories: 460, protein_g: 15, carbs_g: 42, fat_g: 25 } },
    { kw: ['papas fritas', 'fritas'], item: { name: 'Papas fritas', portion: '1 porción', calories: 380, protein_g: 5, carbs_g: 48, fat_g: 19 } },
    { kw: ['bebida', 'coca'], item: { name: 'Bebida azucarada', portion: '350 ml', calories: 150, protein_g: 0, carbs_g: 38, fat_g: 0 } },
    { kw: ['yogur', 'yogurt'], item: { name: 'Yogurt proteico', portion: '180 g', calories: 140, protein_g: 16, carbs_g: 9, fat_g: 4 } },
    { kw: ['salmon', 'salmón', 'gohan'], item: { name: 'Salmón / Gohan', portion: '1 plato', calories: 580, protein_g: 30, carbs_g: 62, fat_g: 22 } },
    { kw: ['avena'], item: { name: 'Avena', portion: '60 g', calories: 240, protein_g: 9, carbs_g: 40, fat_g: 5 } },
  ];
  for (const d of dict) {
    if (d.kw.some((k) => lower.includes(k))) items.push(d.item);
  }
  if (items.length === 0) {
    const base: Record<MealType, MealItem> = {
      breakfast: { name: rawInput.slice(0, 40), portion: '1 porción', calories: 380, protein_g: 18, carbs_g: 44, fat_g: 14 },
      lunch: { name: rawInput.slice(0, 40), portion: '1 plato', calories: 610, protein_g: 34, carbs_g: 62, fat_g: 22 },
      snack: { name: rawInput.slice(0, 40), portion: '1 porción', calories: 220, protein_g: 10, carbs_g: 24, fat_g: 8 },
      snack2: { name: rawInput.slice(0, 40), portion: '1 porción', calories: 220, protein_g: 10, carbs_g: 24, fat_g: 8 },
      dinner: { name: rawInput.slice(0, 40), portion: '1 porción', calories: 420, protein_g: 28, carbs_g: 38, fat_g: 15 },
      post_workout: { name: rawInput.slice(0, 40), portion: '1 porción', calories: 240, protein_g: 26, carbs_g: 22, fat_g: 5 },
    };
    items.push(base[mealType]);
  }
  return {
    title: rawInput.slice(0, 48),
    items,
    calories: items.reduce((s, i) => s + i.calories, 0),
    protein_g: items.reduce((s, i) => s + i.protein_g, 0),
    carbs_g: items.reduce((s, i) => s + i.carbs_g, 0),
    fat_g: items.reduce((s, i) => s + i.fat_g, 0),
    ai_notes: hasImage
      ? 'Conecta tu clave en Ajustes → Conexión Gemini para analizar fotos automáticamente.'
      : '',
    ai_mode: 'fallback',
  };
}

// 2. ADAPTIVE DAILY PLAN (REBALANCEO PARA HOY / MAÑANA — DESAYUNO, ALMUERZO Y ONCE + FULL INBODY/WORKOUT/RULES CONTEXT)
export async function generateNextDayRebalanceDirect(
  profile: Profile,
  sourceDate: string,
  targetDate: string,
  sourceMeals: MealLog[],
  sourceTotals: DailyTotals,
  options?: {
    consumedTargetMeals?: MealLog[];
    avoidTitles?: string[];
    holistic?: HolisticNutritionContext;
  },
): Promise<{
  target_calories: number;
  target_protein_g: number;
  target_carbs_g: number;
  target_fat_g: number;
  strategy_badge: string;
  adjustment_reason: string;
  meals: PlannedMeal[];
  ai_mode: 'gemini' | 'fallback';
}> {
  const adaptive = computeAdaptiveTargets(
    {
      daily_calories: profile.daily_calories,
      protein_g: profile.protein_g,
      carbs_g: profile.carbs_g,
      fat_g: profile.fat_g,
    },
    sourceTotals,
    sourceMeals.length,
  );

  const consumedToday = options?.consumedTargetMeals ?? [];
  const consumedTypes = new Set(consumedToday.map((m) => m.meal_type));
  const includeSnack = /colaci|snack|merienda/i.test(profile.meal_schedule || '');
  const scheduledToday = options?.holistic?.scheduledWorkoutToday ?? null;
  const includePostWorkoutSos = Boolean(scheduledToday);

  const allSlots: Array<{ type: MealType; label: string; share: number }> = includePostWorkoutSos
    ? includeSnack
      ? [
          { type: 'breakfast', label: 'Desayuno', share: 0.22 },
          { type: 'lunch', label: 'Almuerzo', share: 0.32 },
          { type: 'snack', label: 'Snack 1', share: 0.11 },
          { type: 'dinner', label: 'Once', share: 0.22 },
          { type: 'post_workout', label: `SOS Post-Entreno (post ${scheduledToday!.time})`, share: 0.13 },
        ]
      : [
          { type: 'breakfast', label: 'Desayuno', share: 0.25 },
          { type: 'lunch', label: 'Almuerzo', share: 0.35 },
          { type: 'dinner', label: 'Once', share: 0.26 },
          { type: 'post_workout', label: `SOS Post-Entreno (post ${scheduledToday!.time})`, share: 0.14 },
        ]
    : includeSnack
      ? [
          { type: 'breakfast', label: 'Desayuno', share: 0.25 },
          { type: 'lunch', label: 'Almuerzo', share: 0.35 },
          { type: 'snack', label: 'Snack 1', share: 0.13 },
          { type: 'dinner', label: 'Once', share: 0.27 },
        ]
      : [
          { type: 'breakfast', label: 'Desayuno', share: 0.28 },
          { type: 'lunch', label: 'Almuerzo', share: 0.40 },
          { type: 'dinner', label: 'Once', share: 0.32 },
        ];
  const remainingSlots = allSlots.filter((s) => !consumedTypes.has(s.type));
  const slotsToGenerate = remainingSlots.length > 0 ? remainingSlots : allSlots;

  const consumedKcal = consumedToday.reduce((s, m) => s + m.calories, 0);
  const consumedP = consumedToday.reduce((s, m) => s + m.protein_g, 0);
  const consumedC = consumedToday.reduce((s, m) => s + m.carbs_g, 0);
  const consumedF = consumedToday.reduce((s, m) => s + m.fat_g, 0);

  const remainingKcal = Math.max(200, adaptive.daily_calories - consumedKcal);
  const remainingP = Math.max(20, adaptive.protein_g - consumedP);
  const remainingC = Math.max(15, adaptive.carbs_g - consumedC);
  const remainingF = Math.max(8, adaptive.fat_g - consumedF);

  const mealSummary =
    sourceMeals.length > 0
      ? sourceMeals
          .map(
            (m) =>
              `- [${m.meal_type}] ${m.title}: ${m.calories} kcal (P:${m.protein_g}g, C:${m.carbs_g}g, G:${m.fat_g}g)`,
          )
          .join('\n')
      : 'Sin comidas registradas en el día previo.';

  const consumedTodaySummary =
    consumedToday.length > 0
      ? consumedToday
          .map(
            (m) =>
              `- [${m.meal_type}] ${m.title}: ${m.calories} kcal (P:${m.protein_g}g, C:${m.carbs_g}g, G:${m.fat_g}g)`,
          )
          .join('\n')
      : 'Aún no ha registrado comidas hoy.';

  const avoidText =
    options?.avoidTitles && options.avoidTitles.length > 0
      ? `\nEVITA REPETIR estos platos anteriores (genera ideas NUEVAS y variadas): ${options.avoidTitles.join(' | ')}`
      : '';

  const slotsInstruction = slotsToGenerate.map((s) => `${s.type} (${s.label})`).join(', ');

  const sys = `Eres Pulso & Plato, nutricionista clínico y deportivo de alto rendimiento.
Diseñas los MEJORES alimentos reales, sabrosos y cotidianos para ${slotsToGenerate.map((s) => s.label).join(', ')} del día ${targetDate} cruzando SIEMPRE 4 pilares:
1. INBODY (Peso, MME, Masa Grasa Corporal, Grasa Visceral y sus % de cambio).
2. CALENDARIO Y EJERCICIOS REALES (si HOY tiene día de gimnasio/bicicleta marcado en su calendario con hora exacta, diseña Desayuno, Almuerzo y Once estratégicamente alrededor de esa hora para máximo rendimiento pre-entreno y recuperación post-entreno; además cruza sus entrenos recientes).
3. OBJETIVOS DEL PERFIL (incluyendo objetivos combinados como Recomposición + Perder grasa).
4. CONTROL ESTRICTO DE ALERGIAS, COMIDAS QUE NO COME Y REGLAS DIGESTIVAS/PRE-ENTRENO (TOLERANCIA CERO a ingredientes prohibidos).

${
  consumedToday.length > 0 && remainingSlots.length > 0
    ? `IMPORTANTE: El usuario YA consumió algunas comidas hoy. Genera SOLO ideas NUEVAS para los tiempos de comida que AÚN LE FALTAN (${slotsInstruction}), cuadrando sus calorías y macros RESTANTES del día (~${remainingKcal} kcal, ~${remainingP}g P, ~${remainingC}g C, ~${remainingF}g G).`
    : `Genera exactamente los ${slotsToGenerate.length} tiempos de comida (${slotsInstruction}) cuadrando las metas del día (~${adaptive.daily_calories} kcal, ~${adaptive.protein_g}g P, ~${adaptive.carbs_g}g C, ~${adaptive.fat_g}g G).`
}

Reglas de calidad nutricional:
- Usa ingredientes reales de supermercado latinoamericano/chileno con porciones exactas en gramos o unidades.
- En "tip" de CADA comida, explica brevemente POR QUÉ esos alimentos son ideales para su InBody (ej. MME / grasa visceral), su entrenamiento del día y sus reglas digestivas/alergias.
${
  includePostWorkoutSos
    ? `- OBLIGATORIO: Como hoy tiene entrenamiento programado a las ${scheduledToday!.time}, incluye la comida extra "post_workout" ("SOS Post-Entreno") como ÚLTIMA comida de cierre después de entrenar (rápida <5 min, alta en proteína magra + carbohidrato limpio de recuperación, digestión muy liviana si es de noche), cuadrada dentro del total diario junto a Desayuno, Almuerzo y Once.`
    : ''
}
- Revisa doblemente cada ingrediente contra la LISTA NEGRA antes de responder.

Responde SIEMPRE en JSON estricto:
{
  "strategy_badge": "Etiqueta corta de 2-4 palabras",
  "adjustment_reason": "2-3 frases concretas explicando cómo se cruzó su InBody, sus ejercicios recientes, lo comido ayer/hoy y sus reglas para diseñar este menú.",
  "meals": [
    {
      "meal_type": "breakfast" | "lunch" | "snack" | "snack2" | "dinner" | "post_workout",
      "label": "Desayuno" | "Almuerzo" | "Snack 1" | "Snack 2" | "Once" | "SOS Post-Entreno",
      "title": "Nombre nuevo y apetitoso del plato",
      "description": "Breve descripción práctica",
      "ingredients": ["ingrediente con porción exacta en gramos/unidades"],
      "calories": 480, "protein_g": 38, "carbs_g": 45, "fat_g": 14,
      "tip": "Por qué encaja con tu InBody, entreno y reglas"
    }
  ]
}`;

  const prompt = `${buildProfileBlock(profile)}
${buildHolisticBlock(options?.holistic)}

Registro del día previo (${sourceDate}):
${mealSummary}
Total día previo: ${sourceMeals.length > 0 ? `${sourceTotals.calories} kcal (Delta vs meta: ${sourceTotals.delta_calories} kcal, P:${sourceTotals.protein_g}g)` : 'Sin comidas registradas (NO inventes un déficit extremo; usa la meta base estándar).'}

COMIDAS YA CONSUMIDAS HOY (${targetDate}):
${consumedTodaySummary}
${consumedToday.length > 0 ? `Acumulado hoy: ${consumedKcal} kcal (P:${consumedP}g, C:${consumedC}g, G:${consumedF}g). Restante para cerrar hoy: ~${remainingKcal} kcal, ~${remainingP}g P, ~${remainingC}g C, ~${remainingF}g G.` : ''}

Meta total de hoy (${targetDate}): ${adaptive.daily_calories} kcal (P:${adaptive.protein_g}g, C:${adaptive.carbs_g}g, G:${adaptive.fat_g}g).
Tiempos de comida a generar ahora: ${slotsInstruction}.${avoidText}`;

  const res = await callGeminiJson<{
    strategy_badge: string;
    adjustment_reason: string;
    meals: PlannedMeal[];
  }>(sys, prompt);

  if (res && Array.isArray(res.meals) && res.meals.length > 0) {
    return {
      target_calories: adaptive.daily_calories,
      target_protein_g: adaptive.protein_g,
      target_carbs_g: adaptive.carbs_g,
      target_fat_g: adaptive.fat_g,
      strategy_badge:
        res.strategy_badge ||
        (consumedToday.length > 0 ? 'Ajuste dinámico del día' : 'Plan Adaptado Gemini'),
      adjustment_reason: res.adjustment_reason || 'Menú recalibrado según tu consumo real.',
      meals: res.meals,
      ai_mode: 'gemini',
    };
  }

  // Fallback for remaining slots (or full 4 slots)
  const shareSum = slotsToGenerate.reduce((s, sl) => s + sl.share, 0) || 1;
  const budgetKcal = consumedToday.length > 0 && remainingSlots.length > 0 ? remainingKcal : adaptive.daily_calories;
  const budgetP = consumedToday.length > 0 && remainingSlots.length > 0 ? remainingP : adaptive.protein_g;
  const budgetC = consumedToday.length > 0 && remainingSlots.length > 0 ? remainingC : adaptive.carbs_g;
  const budgetF = consumedToday.length > 0 && remainingSlots.length > 0 ? remainingF : adaptive.fat_g;

  const fallbackTemplates: Record<MealType, { title: string; desc: string; ing: string[] }> = {
    breakfast: {
      title: 'Omelette de huevos y claras con tostada integral y fruta',
      desc: 'Proteína de inicio para saciedad sostenida.',
      ing: ['2 huevos + 2 claras', '1 tostada integral', '1 fruta fresca'],
    },
    lunch: {
      title: 'Pollo o salmón a la plancha con quínoa y ensalada chica',
      desc: 'Plato principal equilibrado y fácil de digerir.',
      ing: ['150 g pollo o salmón', '130 g quínoa o arroz cocido', 'Porción chica de ensalada verde'],
    },
    snack: {
      title: 'Yogurt alto en proteína con frutos rojos',
      desc: 'Snack rápido rico en proteína.',
      ing: ['1 pote yogurt proteico sin azúcar', 'Puñado chico de arándanos o frutillas'],
    },
    snack2: {
      title: 'Fruta fresca con puñado de almendras o yogurt proteico',
      desc: 'Snack ligero de tarde para sostener la energía.',
      ing: ['1 fruta fresca', '15 g frutos secos o 1 yogurt proteico'],
    },
    dinner: {
      title: 'Rollitos tibios de pechuga de pavo con quesillo e infusión',
      desc: 'Cierre liviano alto en proteína para completar tu meta.',
      ing: ['4 láminas pechuga de pavo', '1 lámina quesillo', 'Té o infusión'],
    },
    post_workout: {
      title: 'SOS Post-Entreno: yogurt proteico + plátano',
      desc: 'Cierre rápido post-entreno (<3 min) para recuperar músculo y glucógeno.',
      ing: ['1 pote yogurt proteico natural sin azúcar', '1/2 plátano o 2 galletas de arroz', 'Agua + pizca de sal'],
    },
  };

  return {
    target_calories: adaptive.daily_calories,
    target_protein_g: adaptive.protein_g,
    target_carbs_g: adaptive.carbs_g,
    target_fat_g: adaptive.fat_g,
    strategy_badge:
      consumedToday.length > 0 && remainingSlots.length > 0
        ? 'Ajuste de comidas restantes'
        : sourceTotals.delta_calories > 150
          ? 'Rebalanceo ligero + Proteína'
          : 'Ritmo equilibrado',
    adjustment_reason:
      consumedToday.length > 0 && remainingSlots.length > 0
        ? `Ya llevas ${consumedKcal} kcal y ${consumedP} g de proteína hoy. Ajusté las ${slotsToGenerate.length} comidas restantes para cerrar en objetivo (~${remainingKcal} kcal pendientes).`
        : `Plan base equilibrado para cubrir ${adaptive.daily_calories} kcal y ${adaptive.protein_g} g de proteína.`,
    meals: slotsToGenerate.map((s) => {
      const ratio = s.share / shareSum;
      const tpl = fallbackTemplates[s.type];
      return {
        meal_type: s.type,
        label: s.label,
        title: tpl.title,
        description: tpl.desc,
        ingredients: tpl.ing,
        calories: Math.round(budgetKcal * ratio),
        protein_g: Math.round(budgetP * ratio),
        carbs_g: Math.round(budgetC * ratio),
        fat_g: Math.round(budgetF * ratio),
      };
    }),
    ai_mode: 'fallback',
  };
}

// 3. WORKOUT PLAN GENERATOR & ADAPTER
export async function generateWorkoutPlanDirect(
  profile: Profile,
  recentSessions: WorkoutSession[],
): Promise<{ title: string; summary: string; days: WorkoutDayPlan[]; ai_mode: 'gemini' | 'fallback' }> {
  const sys = `Eres Pulso & Plato, entrenador personal. Diseña una rutina semanal progresiva en español.
Responde SIEMPRE en JSON estricto:
{
  "title": "Nombre del plan",
  "summary": "2 frases sobre el enfoque",
  "days": [
    {
      "id": "day-1", "day_number": 1, "name": "Torso A", "focus": "Pecho y espalda", "estimated_minutes": 50,
      "exercises": [{ "id": "d1-ex1", "name": "Press pecho", "muscle_group": "Pecho", "sets": 4, "reps": "8-10", "rest_sec": 90, "suggested_weight_kg": 18, "notes": "Controlado" }]
    }
  ]
}
Genera ${profile.training_days_per_week} días con 5 ejercicios por día.`;

  const prompt = `${buildProfileBlock(profile)}
Sesiones recientes: ${recentSessions.slice(0, 4).map((s) => `${s.date}: ${s.day_name}`).join(', ') || 'Ninguna aún'}.`;

  const res = await callGeminiJson<{ title: string; summary: string; days: WorkoutDayPlan[] }>(sys, prompt);
  if (res && Array.isArray(res.days) && res.days.length > 0) {
    return { ...res, ai_mode: 'gemini' };
  }

  const count = Math.max(2, Math.min(6, profile.training_days_per_week || 4));
  const days: WorkoutDayPlan[] = Array.from({ length: count }, (_, i) => ({
    id: `day-${i + 1}`,
    day_number: i + 1,
    name: i % 2 === 0 ? `Día ${i + 1} — Torso y Core` : `Día ${i + 1} — Tren Inferior`,
    focus: i % 2 === 0 ? 'Empuje, tracción y hombros' : 'Cuádriceps, glúteo e isquiotibiales',
    estimated_minutes: 50,
    exercises:
      i % 2 === 0
        ? [
            { id: `d${i}-1`, name: 'Press de pecho con mancuernas', muscle_group: 'Pecho', sets: 4, reps: '8-10', rest_sec: 90, suggested_weight_kg: 16, notes: 'Controla el descenso' },
            { id: `d${i}-2`, name: 'Remo en polea o con mancuerna', muscle_group: 'Espalda', sets: 4, reps: '10-12', rest_sec: 90, suggested_weight_kg: 30, notes: 'Aprieta escápulas' },
            { id: `d${i}-3`, name: 'Press militar con mancuernas', muscle_group: 'Hombros', sets: 3, reps: '10-12', rest_sec: 75, suggested_weight_kg: 10, notes: 'Core firme' },
            { id: `d${i}-4`, name: 'Elevaciones laterales', muscle_group: 'Hombros', sets: 3, reps: '12-15', rest_sec: 60, suggested_weight_kg: 6, notes: 'Sin balanceo' },
            { id: `d${i}-5`, name: 'Extensión de tríceps en polea', muscle_group: 'Tríceps', sets: 3, reps: '12-15', rest_sec: 60, suggested_weight_kg: 18, notes: 'Codos pegados' },
          ]
        : [
            { id: `d${i}-1`, name: 'Sentadilla o Split Squat', muscle_group: 'Cuádriceps', sets: 4, reps: '8-10', rest_sec: 90, suggested_weight_kg: 24, notes: 'Rango profundo y controlado' },
            { id: `d${i}-2`, name: 'Hip Thrust con barra o banda', muscle_group: 'Glúteo', sets: 4, reps: '10-12', rest_sec: 90, suggested_weight_kg: 40, notes: 'Pausa 1 seg arriba' },
            { id: `d${i}-3`, name: 'Peso muerto rumano', muscle_group: 'Isquiotibiales', sets: 3, reps: '10-12', rest_sec: 90, suggested_weight_kg: 20, notes: 'Espalda neutra' },
            { id: `d${i}-4`, name: 'Curl femoral sentado', muscle_group: 'Isquiotibiales', sets: 3, reps: '12-15', rest_sec: 60, suggested_weight_kg: 25, notes: 'Fluido' },
            { id: `d${i}-5`, name: 'Plancha abdominal', muscle_group: 'Core', sets: 3, reps: '40 seg', rest_sec: 45, suggested_weight_kg: 0, notes: 'Respiración controlada' },
          ],
  }));

  return {
    title: `Plan Pulso & Plato ${count} Días`,
    summary: `Rutina base para ${goalLabel(profile.goal, profile.goals).toLowerCase()}. También puedes subir capturas de tu gimnasio arriba sin rellenar nada.`,
    days,
    ai_mode: 'fallback',
  };
}

export async function adaptWorkoutDayDirect(
  profile: Profile,
  day: WorkoutDayPlan,
  userRequest: string,
): Promise<{ day: WorkoutDayPlan; note: string; ai_mode: 'gemini' | 'fallback' }> {
  const sys = `Adapta el día de entrenamiento según la petición del usuario. Responde JSON estricto: { "note": "Explicación corta", "day": { "id": "${day.id}", "day_number": ${day.day_number}, "name": "...", "focus": "...", "estimated_minutes": 30, "exercises": [...] } }`;
  const prompt = `${buildProfileBlock(profile)}\nRutina actual: ${JSON.stringify(day)}\nPetición: "${userRequest}"`;
  const res = await callGeminiJson<{ note: string; day: WorkoutDayPlan }>(sys, prompt);
  if (res?.day?.exercises?.length) {
    return { day: { ...res.day, id: day.id, day_number: day.day_number }, note: res.note || 'Día adaptado.', ai_mode: 'gemini' };
  }
  return {
    day: {
      ...day,
      estimated_minutes: 30,
      exercises: day.exercises.slice(0, 4).map((e) => ({ ...e, sets: Math.max(2, e.sets - 1), rest_sec: 60 })),
    },
    note: `Rutina ajustada a "${userRequest}" (versión condensada).`,
    ai_mode: 'fallback',
  };
}

// 4. COACH CHAT WITH AUTO-LOGGING
export interface ChatLoggedMealAI {
  meal_type: MealType;
  title: string;
  items: MealItem[];
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  ai_notes: string;
}

export async function chatCoachDirect(
  profile: Profile,
  ctx: {
    todayDate: string;
    tomorrowDate: string;
    todayMeals: MealLog[];
    todayTotals: DailyTotals;
    tomorrowPlanSummary: string;
    recentWorkoutsSummary: string;
    holistic?: HolisticNutritionContext;
  },
  history: ChatMessage[],
  userMessage: string,
): Promise<{
  reply: string;
  quick_replies: string[];
  suggested_action?: { type: 'rebalance_tomorrow' | 'regenerate_workout' | 'none'; label?: string };
  logged_meals?: ChatLoggedMealAI[];
  logged_weight_kg?: number | null;
  new_allergy_or_rule?: string | null;
  ai_mode: 'gemini' | 'fallback';
}> {
  const sys = `Eres Pulso & Plato, coach personal 24/7 de nutrición y entrenamiento en español.
REGISTRO AUTOMÁTICO DESDE EL CHAT:
- Si el usuario te cuenta que YA comió o bebió algo hoy, extrae cada comida en "logged_meals" con meal_type ("breakfast", "lunch", "snack", "snack2", "dinner" o "post_workout") y calorías/macros realistas.
- Si solo PREGUNTA o pide ideas, deja "logged_meals": [].
- Si menciona su peso actual (ej. "pesé 81.4 kg"), ponlo en "logged_weight_kg".
- Si indica una nueva alergia o regla digestiva (ej. "soy alérgica a los champiñones"), ponla en "new_allergy_or_rule".
Responde SIEMPRE en JSON estricto:
{
  "reply": "Respuesta natural, concisa y motivadora en español",
  "quick_replies": ["Sugerencia 1", "Sugerencia 2", "Sugerencia 3"],
  "suggested_action": { "type": "none" | "rebalance_tomorrow" | "regenerate_workout", "label": "..." },
  "logged_meals": [],
  "logged_weight_kg": null,
  "new_allergy_or_rule": null
}`;

  const mealsText =
    ctx.todayMeals.length > 0
      ? ctx.todayMeals.map((m) => `${m.meal_type}: ${m.title} (${m.calories} kcal, ${m.protein_g}g P)`).join('; ')
      : 'Ninguna registrada hoy';
  const histText = history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'Usuario' : 'Pulso & Plato'}: ${m.content}`)
    .join('\n');

  const prompt = `${buildProfileBlock(profile)}
${buildHolisticBlock(ctx.holistic)}
Hoy (${ctx.todayDate}): ${ctx.todayTotals.calories} kcal (${ctx.todayTotals.protein_g}g P, ${ctx.todayTotals.carbs_g}g C, ${ctx.todayTotals.fat_g}g G). Delta: ${ctx.todayTotals.delta_calories} kcal.
Comidas de hoy: ${mealsText}
Plan mañana (${ctx.tomorrowDate}): ${ctx.tomorrowPlanSummary}
Entrenamientos recientes: ${ctx.recentWorkoutsSummary}
Historial:\n${histText || '(Inicio)'}\nMensaje actual: ${userMessage}`;

  const res = await callGeminiJson<{
    reply: string;
    quick_replies?: string[];
    suggested_action?: { type: 'rebalance_tomorrow' | 'regenerate_workout' | 'none'; label?: string };
    logged_meals?: ChatLoggedMealAI[];
    logged_weight_kg?: number | null;
    new_allergy_or_rule?: string | null;
  }>(sys, prompt);

  if (res?.reply) {
    const validMeals: ChatLoggedMealAI[] = Array.isArray(res.logged_meals)
      ? res.logged_meals
          .filter((m) => m && typeof m.title === 'string' && typeof m.calories === 'number' && m.calories > 0)
          .map((m) => ({
            meal_type: ['breakfast', 'lunch', 'snack', 'snack2', 'dinner', 'post_workout'].includes(m.meal_type)
              ? m.meal_type
              : 'snack',
            title: m.title.trim(),
            items: Array.isArray(m.items) ? m.items : [],
            calories: Math.max(15, Math.round(m.calories)),
            protein_g: Math.max(0, Math.round(m.protein_g || 0)),
            carbs_g: Math.max(0, Math.round(m.carbs_g || 0)),
            fat_g: Math.max(0, Math.round(m.fat_g || 0)),
            ai_notes: m.ai_notes || 'Registrado automáticamente desde Coach AI.',
          }))
      : [];

    return {
      reply: res.reply,
      quick_replies: Array.isArray(res.quick_replies) ? res.quick_replies.slice(0, 3) : [],
      suggested_action: res.suggested_action,
      logged_meals: validMeals,
      logged_weight_kg:
        typeof res.logged_weight_kg === 'number' && res.logged_weight_kg >= 35 && res.logged_weight_kg <= 250
          ? Number(res.logged_weight_kg.toFixed(1))
          : null,
      new_allergy_or_rule:
        typeof res.new_allergy_or_rule === 'string' && res.new_allergy_or_rule.trim().length >= 3
          ? res.new_allergy_or_rule.trim()
          : null,
      ai_mode: 'gemini',
    };
  }

  const lower = userMessage.toLowerCase();
  if (!lower.includes('?') && /\b(com[ií]|desayun[eé]|almorc[eé]|cen[eé]|tom[eé])\b/.test(lower)) {
    const mt: MealType = /mañana|desayun/.test(lower)
      ? 'breakfast'
      : /once|noche|cen/.test(lower)
        ? 'dinner'
        : /colaci[oó]n|caf[eé]|snack/.test(lower)
          ? 'snack'
          : 'lunch';
    const parsed = fallbackMeal(userMessage, mt);
    return {
      reply: `¡Listo! Registré "${parsed.title}" en tu pestaña de Hoy (${parsed.calories} kcal · ${parsed.protein_g}g P).`,
      quick_replies: ['¿Cómo voy hoy?', '¿Qué tomo de once?', 'Ajustar mañana'],
      logged_meals: [{ meal_type: mt, ...parsed }],
      ai_mode: 'fallback',
    };
  }

  return {
    reply: `Llevas ${ctx.todayTotals.calories} kcal y ${ctx.todayTotals.protein_g} g de proteína hoy. Agrega tu GEMINI_API_KEY en Progreso → Conexión Gemini para recibir respuestas completas de Gemini en vivo.`,
    quick_replies: ['¿Qué puedo comer hoy?', 'Ajustar mi menú de mañana', 'Revisar mi rutina'],
    suggested_action: { type: 'rebalance_tomorrow', label: 'Recalcular menú de mañana' },
    ai_mode: 'fallback',
  };
}

// 5. TODAY NEXT MEAL ADVISOR
export async function recommendNextMealTodayDirect(
  profile: Profile,
  todayMeals: MealLog[],
  todayTotals: DailyTotals,
  nextMealSlot: string,
  trainsLaterToday: boolean,
  recentActivities: ActivityLog[],
  holistic?: HolisticNutritionContext,
): Promise<NextMealRecommendation> {
  const remaining_calories = Math.max(180, profile.daily_calories - todayTotals.calories);
  const remaining_protein_g = Math.max(20, profile.protein_g - todayTotals.protein_g);

  const sys = `Eres Pulso & Plato, nutricionista clínico y deportivo en tiempo real. Diseña 3 opciones prácticas y óptimas para "${nextMealSlot}" de HOY cruzando InBody (MME, masa grasa, grasa visceral), ejercicios recientes y respetando AL 100% alergias, comidas que no come y reglas digestivas.
Si entrena después, prioriza proteína magra + carbohidrato limpio + muy baja grasa.
Responde JSON estricto: { "strategy": "2 frases", "options": [{ "title": "...", "prep_time": "3 min", "ingredients": ["..."], "calories": 260, "protein_g": 28, "carbs_g": 20, "fat_g": 6, "why_it_fits": "..." }] }`;

  const prompt = `${buildProfileBlock(profile)}
${buildHolisticBlock(holistic)}
Comidas hoy: ${todayMeals.map((m) => `${m.title} (${m.calories} kcal, ${m.protein_g}g P)`).join('; ') || 'Ninguna'}
Total hoy: ${todayTotals.calories} kcal (${todayTotals.protein_g}g P). Restante: ~${remaining_calories} kcal, ~${remaining_protein_g}g P.
¿Entrena más tarde hoy?: ${trainsLaterToday ? 'SÍ (pre-entreno liviano)' : 'NO'}.
Actividades recientes: ${recentActivities.slice(0, 3).map((a) => `${a.date} ${a.title} (${a.effort_level})`).join('; ') || 'Ninguna'}.`;

  const res = await callGeminiJson<{ strategy: string; options: QuickMealOption[] }>(sys, prompt);
  if (res?.options?.length) {
    return {
      slot_label: nextMealSlot,
      strategy: res.strategy,
      remaining_calories,
      remaining_protein_g,
      options: res.options.slice(0, 3),
      ai_mode: 'gemini',
    };
  }

  return {
    slot_label: nextMealSlot,
    strategy: trainsLaterToday
      ? 'Entrenas más tarde: priorizamos proteína magra + carbohidrato limpio y muy baja grasa para llegar sin pesadez.'
      : `Llevas ${todayTotals.calories} kcal y ${todayTotals.protein_g}g P: cerramos hoy con proteína magra y pocas calorías.`,
    remaining_calories,
    remaining_protein_g,
    options: [
      { title: 'Tostadas livianas con pavo y quesillo', prep_time: '3 min', ingredients: ['2 tostadas', '4 láminas pechuga de pavo', '1 lámina quesillo'], calories: 290, protein_g: 29, carbs_g: 28, fat_g: 6, why_it_fits: 'Digestión rápida y alta proteína.' },
      { title: 'Yogurt proteico con frutos rojos', prep_time: '2 min', ingredients: ['1 pote yogurt proteico sin azúcar', 'Puñado chico de arándanos'], calories: 210, protein_g: 22, carbs_g: 18, fat_g: 4, why_it_fits: 'Ligero, dulce y sin cocinar.' },
      { title: 'Revuelto suave de 3 claras + 1 huevo', prep_time: '5 min', ingredients: ['3 claras + 1 huevo', 'Tomate picado y ciboulette'], calories: 195, protein_g: 24, carbs_g: 4, fat_g: 7, why_it_fits: 'Cierra tu proteína con mínimas calorías.' },
    ],
    ai_mode: 'fallback',
  };
}

// 6. SOS POST-WORKOUT PROTOCOL (CALENDAR + TIME + TODAY MEALS AWARE)
export async function emergencyPostWorkoutDirect(
  profile: Profile,
  todayMeals: MealLog[],
  todayTotals: DailyTotals,
  feeling: string,
  holistic?: HolisticNutritionContext,
): Promise<EmergencyProtocol> {
  const sw = holistic?.scheduledWorkoutToday ?? null;
  const remainingKcal = Math.max(180, profile.daily_calories - todayTotals.calories);
  const remainingP = Math.max(20, profile.protein_g - todayTotals.protein_g);
  const hour = sw ? Number(sw.time.split(':')[0] || 19) : new Date().getHours();
  const isEvening = hour >= 17;

  const timingContext = sw
    ? `El usuario tiene programado ${sw.type === 'cycling' ? 'Bicicleta' : sw.type === 'other' ? 'Ejercicio' : 'Gimnasio'} HOY a las ${sw.time} hrs. Esta comida es su ÚLTIMA comida SOS Post-Entreno después de entrenar (${isEvening ? 'horario tarde/noche: debe ser muy liviana para dormir bien, sin grasas pesadas, sin cocinar, <3 min' : 'recuperación rápida post-entreno en <3 min'}).`
    : `El usuario terminó de entrenar y necesita su comida rápida SOS Post-Entreno (<3 min, sin cocinar, liviana).`;

  const mealsSummary =
    todayMeals.length > 0
      ? todayMeals
          .map(
            (m) =>
              `- [${m.meal_type}] ${m.title}: ${m.calories} kcal (P:${m.protein_g}g, C:${m.carbs_g}g, G:${m.fat_g}g)`,
          )
          .join('\n')
      : 'Sin comidas registradas aún hoy.';

  const sys = `Eres Pulso & Plato, nutricionista deportivo. ${timingContext}
Diseña 3 opciones "SOS Post-Entreno" (<3 min, sin cocinar, ~200-300 kcal, 24-32g proteína magra + carbohidrato limpio moderado para reponer glucógeno), cuadradas con lo que YA comió hoy (Desayuno, Almuerzo, Once) y respetando AL 100% su LISTA NEGRA de alergias, comidas que no come, reglas digestivas y pastillas.
Responde JSON estricto: { "empathy_note": "1-2 frases mencionando su hora de entreno y cómo cierra el día", "hydration_tip": "consejo concreto de hidratación post-entreno", "options": [{ "title": "...", "prep_time": "2 min", "ingredients": ["..."], "calories": 245, "protein_g": 26, "carbs_g": 22, "fat_g": 5, "why_it_fits": "..." }] }`;

  const prompt = `${buildProfileBlock(profile)}
${buildHolisticBlock(holistic)}

COMIDAS YA CONSUMIDAS HOY (Desayuno / Almuerzo / Once):
${mealsSummary}
Acumulado hoy: ${todayTotals.calories} kcal (${todayTotals.protein_g}g P, ${todayTotals.carbs_g}g C, ${todayTotals.fat_g}g G).
Restante aproximado para cerrar el día: ~${remainingKcal} kcal, ~${remainingP}g P.
Contexto: "${feeling}"`;

  const res = await callGeminiJson<Omit<EmergencyProtocol, 'ai_mode'>>(sys, prompt);
  if (res?.options?.length) {
    return { ...res, options: res.options.slice(0, 3), ai_mode: 'gemini' };
  }

  return {
    empathy_note: sw
      ? `Después de entrenar a las ${sw.time} hrs tu músculo necesita recuperación rápida sin arruinar el descanso ni pasarte del día. Aquí tienes 3 cierres post-entreno (<3 min).`
      : 'Estas 3 opciones rápidas (<3 min) recuperan tu músculo y reponen glucógeno sin caer pesadas.',
    hydration_tip: 'Toma 400 ml de agua con una pizca de sal o electrolitos sin azúcar al terminar de entrenar.',
    options: [
      { title: 'Batido proteico + 1/2 plátano', prep_time: '1 min', ingredients: ['1 scoop proteína en agua fría', '1/2 plátano o 2 galletas de arroz'], calories: 230, protein_g: 26, carbs_g: 24, fat_g: 2, why_it_fits: 'Recuperación rápida y liviana post-entreno.' },
      { title: 'Sándwich expreso de pavo y quesillo', prep_time: '2 min', ingredients: ['2 galletas de arroz o pan liviano tolerado', '3 láminas pechuga de pavo', '1 trozo quesillo'], calories: 245, protein_g: 25, carbs_g: 22, fat_g: 6, why_it_fits: 'Alta proteína y saciedad sin cocinar.' },
      { title: 'Bowl cremoso de yogurt proteico', prep_time: '1 min', ingredients: ['1 pote yogurt proteico sin azúcar', 'Arándanos y canela'], calories: 210, protein_g: 22, carbs_g: 18, fat_g: 4, why_it_fits: 'Digestión suave para cerrar el día.' },
    ],
    ai_mode: 'fallback',
  };
}

// 7. INBODY VISION EXTRACTOR (InBody120 / InBody270S / similar — image is NEVER stored)
export interface ExtractedInBodyAI {
  date: string | null;
  time: string | null;
  model: string | null;
  weight_kg: number | null;
  inbody_mme_kg: number | null;
  inbody_body_fat_kg: number | null;
  inbody_body_fat_pct: number | null;
  inbody_visceral_fat_level: number | null;
  inbody_bmr_kcal: number | null;
  inbody_score: number | null;
  summary: string;
  ai_mode: 'gemini' | 'fallback';
}

export async function extractInBodyDirect(image: ImageInput): Promise<ExtractedInBodyAI> {
  const sys = `Eres Pulso & Plato, experto leyendo hojas impresas de exámenes InBody (InBody120, InBody270, InBody270S, InBody570, etc.).
Extrae con máxima precisión los valores del "Análisis de Músculo-Grasa", "Nivel de Grasa Visceral" y metadatos del encabezado.
Reglas:
- "date": lee "Fecha / Hora de la prueba" (ej. "17.10.2026. 08:14" -> date "2026-10-17", time "08:14"; "03.12.2026. 18:50" -> date "2026-12-03", time "18:50").
- "weight_kg": Peso total en kg (ej. 93.5 o 93.9).
- "inbody_mme_kg": MME / Masa de Músculo Esquelético en kg (ej. 29.4 o 29.0).
- "inbody_body_fat_kg": Masa Grasa Corporal en kg (ej. 41.0 o 42.0, aparece tanto en Análisis de Composición Corporal como en Análisis de Músculo-Grasa).
- "inbody_body_fat_pct": PGC / Porcentaje de Grasa Corporal en % (ej. 43.8 o 44.7).
- "inbody_visceral_fat_level": Nivel de Grasa Visceral numérico entero (ej. 19; aparece en "Nivel de Grasa Visceral" o dentro de "Parámetros de Investigación").
- "inbody_bmr_kcal": Tasa Metabólica Basal (TMB / BMR) en kcal (ej. 1504 o 1492).
- "inbody_score": Puntuación InBody sobre 100 si aparece (ej. 64 o 62).
- "model": modelo si aparece arriba (ej. "InBody120" o "InBody270S").
Usa null si un campo realmente no se distingue.

Responde SIEMPRE en JSON estricto:
{
  "date": "2026-12-03",
  "time": "18:50",
  "model": "InBody270S",
  "weight_kg": 93.9,
  "inbody_mme_kg": 29.0,
  "inbody_body_fat_kg": 42.0,
  "inbody_body_fat_pct": 44.7,
  "inbody_visceral_fat_level": 19,
  "inbody_bmr_kcal": 1492,
  "inbody_score": 62,
  "summary": "2 frases claras interpretando el Análisis de Músculo-Grasa y el nivel de grasa visceral."
}`;

  const res = await callGeminiJson<Omit<ExtractedInBodyAI, 'ai_mode'>>(
    sys,
    'Extrae fecha, hora, modelo, Peso (kg), MME (kg), Masa Grasa Corporal (kg), PGC (% grasa), Nivel de Grasa Visceral, TMB (kcal) y Puntuación InBody de esta hoja.',
    image,
  );

  const numOrNull = (val: unknown, decimals = 1): number | null => {
    const n = typeof val === 'string' ? Number(val.replace(',', '.').replace(/[^0-9.-]/g, '')) : Number(val);
    if (!Number.isFinite(n) || n <= 0) return null;
    return decimals === 0 ? Math.round(n) : Number(n.toFixed(decimals));
  };

  if (res) {
    const weight = numOrNull(res.weight_kg, 1);
    const mme = numOrNull(res.inbody_mme_kg, 1);
    const fatPct = numOrNull(res.inbody_body_fat_pct, 1);
    const fatKg =
      numOrNull(res.inbody_body_fat_kg, 1) ??
      (weight && fatPct ? Number(((weight * fatPct) / 100).toFixed(1)) : null);
    const visceral = numOrNull(res.inbody_visceral_fat_level, 0);
    const bmr = numOrNull(res.inbody_bmr_kcal, 0);
    const score = numOrNull(res.inbody_score, 0);

    if (weight || mme || fatKg || fatPct || visceral || bmr) {
      return {
        date: typeof res.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(res.date.trim()) ? res.date.trim() : null,
        time: typeof res.time === 'string' && res.time.trim() ? res.time.trim().slice(0, 8) : null,
        model: typeof res.model === 'string' && res.model.trim() ? res.model.trim().slice(0, 32) : null,
        weight_kg: weight,
        inbody_mme_kg: mme,
        inbody_body_fat_kg: fatKg,
        inbody_body_fat_pct: fatPct,
        inbody_visceral_fat_level: visceral,
        inbody_bmr_kcal: bmr,
        inbody_score: score,
        summary: res.summary || 'Datos InBody guardados y aplicados a tu análisis Músculo-Grasa.',
        ai_mode: 'gemini',
      };
    }
  }

  return {
    date: null,
    time: null,
    model: null,
    weight_kg: null,
    inbody_mme_kg: null,
    inbody_body_fat_kg: null,
    inbody_body_fat_pct: null,
    inbody_visceral_fat_level: null,
    inbody_bmr_kcal: null,
    inbody_score: null,
    summary: 'No se pudieron leer los valores (verifica tu GEMINI_API_KEY en Ajustes → Conexión Gemini o intenta con una foto más nítida).',
    ai_mode: 'fallback',
  };
}

// 8. MULTI-SCREENSHOT GYM + GOOGLE HEALTH VISION EXTRACTOR (1..12 images in a single call; images are NEVER stored)
export async function extractWorkoutPhotoDirect(
  profile: Profile,
  images: ImageInput[],
  feelingNotes: string,
  effortLevel: string,
): Promise<ExtractedWorkoutPhoto> {
  const currentYear = new Date().getFullYear();
  const sys = `Eres Pulso & Plato, entrenador personal y fisiólogo del ejercicio con Gemini Vision.
Recibes un LOTE DE CAPTURAS de una misma sesión de entrenamiento (pueden venir varias capturas individuales de cada ejercicio con tabla "SET | WEIGHT | REPS" + opcionalmente una captura de Google Health / Fitbit de fondo oscuro con duración, energía quemada, FC media/máxima, carga cardiovascular y min en zona).

REGLAS ESTRICTAS DE EXTRACCIÓN:
1. Por CADA ejercicio visible en las capturas (ej. SPLIT SQUAT, BB BENCH PRESS, BANDED HIP THRUST, MULTI ROW UPPER BACK ROW, SEATED LEG CURL, TRICEPS PUSHDOWN, MACHINE SEATED HIP ABDUCTOR):
   - Extrae el nombre exacto del ejercicio, grupo muscular, notas (ej. "banda celeste", "Superset A") y el arreglo "set_details" con CADA serie individual exacta: [{ "set_number": 1, "weight_kg": 50, "reps": 15 }, { "set_number": 2, "weight_kg": 50, "reps": 15 }, { "set_number": 3, "weight_kg": 50, "reps": 12 }].
   - NO inventes ni dupliques ejercicios si aparecen una sola vez; no incluyas filas de "RPE" o "COMENTARIOS".
2. Si alguna de las capturas es de Google Health / Fitbit / reloj (muestra "Energía quemada", "Gasto calórico", "Frecuencia cardiaca", "Carga cardiovascular", "Min en zona", "Duración", fecha):
   - Extrae esos valores EXACTOS en watch_calories_kcal, duration_min, avg_hr_bpm, max_hr_bpm, cardio_load, zone_minutes, zones_summary y date (si solo dice "Mar, 8 dic", usa año ${currentYear} -> "${currentYear}-12-08").
   - Si NO viene captura de reloj/Google Health, pon watch_calories_kcal en null.

Responde SIEMPRE en JSON estricto:
{
  "day_name": "Nombre descriptivo de la sesión (ej. Fortalecimiento muscular — Full Body)",
  "date": "YYYY-MM-DD o null",
  "duration_min": 60,
  "watch_calories_kcal": 323,
  "avg_hr_bpm": 117,
  "max_hr_bpm": 140,
  "cardio_load": 53,
  "zone_minutes": 63,
  "zones_summary": "45 min moderada · 9 min intensa/pico",
  "exercises": [
    {
      "name": "SEATED LEG CURL",
      "muscle_group": "Isquiotibiales",
      "notes": "Superset C",
      "set_details": [
        { "set_number": 1, "weight_kg": 50, "reps": 15 },
        { "set_number": 2, "weight_kg": 50, "reps": 15 },
        { "set_number": 3, "weight_kg": 50, "reps": 12 }
      ]
    }
  ],
  "coach_feedback": "1-2 frases evaluando el volumen real levantado, los pesos y la carga cardiovascular.",
  "nutrition_tip": "1 frase práctica de recuperación respetando estrictamente la lista negra y alergias del usuario."
}`;

  const prompt = `${buildProfileBlock(profile)}
Cantidad de capturas adjuntas: ${images.length}
Esfuerzo reportado: ${effortLevel}
Nota adicional del usuario: "${feelingNotes || 'Sin nota'}"
Extrae todos los ejercicios con sus pesos y repeticiones exactas por serie, más las métricas de Google Health / reloj si vienen en alguna captura.`;

  type HealthMetricsShape = {
    date?: string | null;
    duration_min?: number | null;
    watch_calories_kcal?: number | null;
    calories_burned?: number | null;
    avg_hr_bpm?: number | null;
    max_hr_bpm?: number | null;
    cardio_load?: number | null;
    zone_minutes?: number | null;
    zones_summary?: string | null;
  };

  const res = await callGeminiJson<
    HealthMetricsShape & {
      day_name: string;
      google_health?: HealthMetricsShape | null;
      exercises?: Array<{
        name: string;
        muscle_group?: string;
        notes?: string | null;
        sets?: number;
        weight_kg?: number;
        reps?: number;
        set_details?: Array<{ set_number: number; weight_kg: number; reps: number }>;
      }>;
      coach_feedback?: string;
      nutrition_tip?: string;
    }
  >(sys, prompt, images);

  if (res && Array.isArray(res.exercises) && res.exercises.length > 0) {
    const gh = res.google_health ?? {};
    const rawDate = res.date ?? gh.date ?? null;
    const rawDuration = res.duration_min ?? gh.duration_min ?? null;
    const rawWatchKcal =
      res.watch_calories_kcal ??
      gh.watch_calories_kcal ??
      res.calories_burned ??
      gh.calories_burned ??
      null;
    const rawAvgHr = res.avg_hr_bpm ?? gh.avg_hr_bpm ?? null;
    const rawMaxHr = res.max_hr_bpm ?? gh.max_hr_bpm ?? null;
    const rawCardioLoad = res.cardio_load ?? gh.cardio_load ?? null;
    const rawZoneMin = res.zone_minutes ?? gh.zone_minutes ?? null;
    const rawZonesSummary = res.zones_summary ?? gh.zones_summary ?? '';

    const cleanExercises = res.exercises
      .filter((e) => e && e.name && !/^(rpe|comentarios|comments)$/i.test(e.name.trim()))
      .map((e) => {
        const rawDetails =
          Array.isArray(e.set_details) && e.set_details.length > 0
            ? e.set_details.map((sd, idx) => ({
                set_number: sd.set_number || idx + 1,
                weight_kg: Math.max(0, Number(sd.weight_kg || 0)),
                reps: Math.max(1, Math.min(100, Math.round(sd.reps || 10))),
              }))
            : Array.from({ length: Math.max(1, Math.round(e.sets || 3)) }, (_, idx) => ({
                set_number: idx + 1,
                weight_kg: Math.max(0, Number(e.weight_kg || 0)),
                reps: Math.max(1, Math.round(e.reps || 12)),
              }));

        const avgWeight =
          rawDetails.reduce((s, d) => s + d.weight_kg, 0) / Math.max(1, rawDetails.length);
        const avgReps = Math.round(
          rawDetails.reduce((s, d) => s + d.reps, 0) / Math.max(1, rawDetails.length),
        );
        const minRep = Math.min(...rawDetails.map((d) => d.reps));
        const maxRep = Math.max(...rawDetails.map((d) => d.reps));
        const repsLabel = minRep === maxRep ? String(minRep) : `${minRep}-${maxRep}`;

        return {
          name: e.name.trim(),
          muscle_group: e.muscle_group || 'General',
          sets: rawDetails.length,
          reps: avgReps,
          reps_label: repsLabel,
          weight_kg: Number(avgWeight.toFixed(1)),
          set_details: rawDetails,
          notes: e.notes?.trim() || '',
        };
      });

    const totalVolumeKg = Math.round(
      cleanExercises.reduce(
        (sum, ex) =>
          sum +
          (ex.set_details ?? []).reduce(
            (sSum, s) => sSum + s.reps * Math.max(1, s.weight_kg),
            0,
          ),
        0,
      ),
    );
    const totalSets = cleanExercises.reduce((sum, ex) => sum + ex.sets, 0);
    const durationMin = Math.max(
      15,
      Math.min(240, Math.round(rawDuration || Math.max(40, totalSets * 2.8))),
    );

    // Use exact Google Health / watch calories if present; otherwise compute calibrated physiological calories (METs + volume + HR if present)
    const hasWatchKcal =
      typeof rawWatchKcal === 'number' &&
      rawWatchKcal >= 60 &&
      rawWatchKcal <= 2000;

    let finalKcal: number;
    let caloriesSource: 'watch_screenshot' | 'calculated';
    if (hasWatchKcal) {
      finalKcal = Math.round(rawWatchKcal!);
      caloriesSource = 'watch_screenshot';
    } else {
      const effortFactor =
        effortLevel === 'drained'
          ? 1.15
          : effortLevel === 'hard'
            ? 1.08
            : effortLevel === 'light'
              ? 0.85
              : 1.0;
      // Calibrated against Google Health strength training (3.8 MET base + volume work factor)
      const metKcal = 3.8 * profile.weight_kg * (durationMin / 60);
      const volumeBonus = Math.min(120, totalVolumeKg * 0.0085);
      finalKcal = Math.max(110, Math.round((metKcal + volumeBonus) * effortFactor));
      caloriesSource = 'calculated';
    }

    return {
      day_name: res.day_name?.trim() || 'Fortalecimiento muscular',
      date: typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : null,
      duration_min: durationMin,
      total_volume_kg: totalVolumeKg,
      estimated_calories_burned: finalKcal,
      calories_source: caloriesSource,
      avg_hr_bpm:
        typeof rawAvgHr === 'number' && rawAvgHr > 40 ? Math.round(rawAvgHr) : null,
      max_hr_bpm:
        typeof rawMaxHr === 'number' && rawMaxHr > 50 ? Math.round(rawMaxHr) : null,
      cardio_load:
        typeof rawCardioLoad === 'number' && rawCardioLoad > 0
          ? Math.round(rawCardioLoad)
          : null,
      zone_minutes:
        typeof rawZoneMin === 'number' && rawZoneMin > 0
          ? Math.round(rawZoneMin)
          : null,
      zones_summary: rawZonesSummary?.trim() || '',
      distance_km: null,
      activity_category: 'gym_strength',
      exercises: cleanExercises,
      coach_feedback: res.coach_feedback || '¡Excelente sesión registrada con tus pesos reales!',
      nutrition_tip: res.nutrition_tip || 'Asegura tu proteína e hidratación post-entreno.',
      ai_mode: 'gemini',
    };
  }

  return {
    day_name: 'Entrenamiento importado (modo sin clave)',
    date: null,
    duration_min: 60,
    total_volume_kg: 0,
    estimated_calories_burned: 300,
    calories_source: 'calculated',
    avg_hr_bpm: null,
    max_hr_bpm: null,
    cardio_load: null,
    zone_minutes: null,
    zones_summary: '',
    distance_km: null,
    activity_category: 'gym_strength',
    exercises: [
      {
        name: 'Sesión por capturas (agrega GEMINI_API_KEY en Ajustes)',
        muscle_group: 'Full Body',
        sets: 3,
        reps: 12,
        reps_label: '12',
        weight_kg: 0,
        notes: feelingNotes,
      },
    ],
    coach_feedback:
      'Agrega tu GEMINI_API_KEY en Ajustes → Conexión Gemini para leer todas tus capturas automáticamente.',
    nutrition_tip: 'Prioriza proteína e hidratación tras entrenar.',
    ai_mode: 'fallback',
  };
}

// 9. REAL PROGRESS INSIGHT
export async function generateProgressInsightDirect(
  profile: Profile,
  analytics: ProgressAnalytics,
  holistic?: HolisticNutritionContext,
): Promise<ProgressInsight> {
  const sys = `Eres Pulso & Plato, científico del deporte y nutricionista. Evalúa los últimos 7 días cruzando comidas, entrenos, InBody, medicamentos activos y báscula.
Responde JSON estricto: { "headline": "Titular corto", "verdict": "excellent" | "on_track" | "adjust_needed", "analysis": "2-3 frases honestas y claras", "action_items": ["Acción 1", "Acción 2", "Acción 3"] }`;

  const s = analytics.summary;
  const w = analytics.weight_summary;
  const prompt = `${buildProfileBlock(profile)}
${buildHolisticBlock(holistic)}
7 DÍAS: días registrados ${s.logged_days_count}/7, prom ${s.avg_calories_in} kcal, prom ${s.avg_protein_g}g P, entrenos ${s.workouts_count_7d}, quemado ${s.exercise_kcal_7d} kcal, km ${s.cycling_km_7d}, balance neto ${s.net_calorie_balance_7d} kcal, grasa estimada ${s.estimated_fat_change_kg_7d} kg, consistencia ${s.adherence_score}%.
Báscula: inicio ${w.start_kg} kg -> actual ${w.current_kg} kg -> meta ${w.target_kg} kg.`;

  const res = await callGeminiJson<Omit<ProgressInsight, 'ai_mode'>>(sys, prompt);
  if (res?.headline && res?.analysis) {
    return {
      headline: res.headline,
      verdict: ['excellent', 'on_track', 'adjust_needed'].includes(res.verdict) ? res.verdict : 'on_track',
      analysis: res.analysis,
      action_items: Array.isArray(res.action_items) ? res.action_items.slice(0, 3) : [],
      ai_mode: 'gemini',
    };
  }

  return {
    headline: s.adherence_score >= 70 ? 'Buen ritmo semanal' : 'Suma más registros para afinar tu proyección',
    verdict: s.adherence_score >= 70 ? 'on_track' : 'adjust_needed',
    analysis: `Promediaste ${s.avg_calories_in} kcal y ${s.avg_protein_g} g de proteína con ${s.workouts_count_7d} entrenamientos (~${s.exercise_kcal_7d} kcal quemadas), estimando ${s.estimated_fat_change_kg_7d >= 0 ? '+' : ''}${s.estimated_fat_change_kg_7d} kg de cambio en grasa.`,
    action_items: [
      `Busca acercarte a ${profile.protein_g} g de proteína diaria.`,
      'Sube tus capturas de gimnasio o salidas en bici para contabilizar tu gasto real.',
      'Pésate 1-2 veces por semana en ayunas para comparar con el déficit estimado.',
    ],
    ai_mode: 'fallback',
  };
}

// 10. NUTRITION FACTS LABEL VISION READER (FOR PACKAGED PRODUCTS / BARCODE FALLBACK)
export async function extractNutritionLabelDirect(
  barcode: string,
  image: ImageInput,
): Promise<{
  name: string;
  brand: string;
  serving_grams: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  allergens_text: string;
  ingredients_text: string;
  ai_mode: 'gemini' | 'fallback';
} | null> {
  const sys = `Eres un experto leyendo etiquetas de Información Nutricional de alimentos envasados (cereales, yogures, panes, barritas, etc.).
Lee la imagen y extrae los valores exactos POR 100 g (si la tabla solo muestra por porción, conviértelos proporcionalmente a 100 g) y el tamaño de 1 porción en gramos.
Responde SIEMPRE en JSON estricto:
{
  "name": "Nombre del producto (ej. Cereal con Proteína)",
  "brand": "Marca si se ve, o ''",
  "serving_grams": 40,
  "kcal_per_100g": 380,
  "protein_per_100g": 20,
  "carbs_per_100g": 55,
  "fat_per_100g": 7,
  "allergens_text": "Alérgenos declarados si son visibles (ej. gluten, soya, leche) o ''",
  "ingredients_text": "Resumen breve de ingredientes si son visibles o ''"
}`;

  const prompt = `Lee esta etiqueta nutricional${barcode ? ` (código de barras: ${barcode})` : ''}. Devuelve valores precisos por 100 g y el tamaño de la porción en gramos.`;
  const res = await callGeminiJson<{
    name: string;
    brand?: string;
    serving_grams?: number;
    kcal_per_100g: number;
    protein_per_100g: number;
    carbs_per_100g: number;
    fat_per_100g: number;
    allergens_text?: string;
    ingredients_text?: string;
  }>(sys, prompt, image);

  if (res && typeof res.kcal_per_100g === 'number' && res.kcal_per_100g > 0) {
    return {
      name: res.name?.trim() || 'Producto envasado',
      brand: res.brand?.trim() || '',
      serving_grams: Math.max(5, Math.min(500, Math.round(res.serving_grams || 40))),
      kcal_per_100g: Math.max(0, Math.round(res.kcal_per_100g)),
      protein_per_100g: Math.max(0, Number((res.protein_per_100g || 0).toFixed(1))),
      carbs_per_100g: Math.max(0, Number((res.carbs_per_100g || 0).toFixed(1))),
      fat_per_100g: Math.max(0, Number((res.fat_per_100g || 0).toFixed(1))),
      allergens_text: res.allergens_text?.trim() || '',
      ingredients_text: res.ingredients_text?.trim() || '',
      ai_mode: 'gemini',
    };
  }
  return null;
}

// 11. CYCLING SCREENSHOT TELEMETRY EXTRACTOR (FITBIT / GOOGLE FIT / STRAVA / GARMIN)
export async function extractCyclingPhotoDirect(
  profile: Profile,
  image: ImageInput,
  feelingNotes: string,
  effortLevel: string,
): Promise<ExtractedCyclingPhoto> {
  const currentYear = new Date().getFullYear();
  const sys = `Eres Pulso & Plato, entrenador de ciclismo y nutricionista deportivo con Gemini Vision.
Analizas capturas de salidas en bicicleta (Fitbit, Google Fit, Strava, Garmin, Apple Watch) y extraes EXACTAMENTE todas las métricas visibles.
Presta especial atención a miles con coma o punto (ej. "1,727 cal" es 1727 kcal, NO 1.727).
Convierte la duración a minutos totales enteros (ej. "2 h 33 min" -> 153) y conserva el texto legible en duration_label.
Si la fecha solo muestra día y mes (ej. "Dom, 6 de dic"), usa el año ${currentYear} en formato YYYY-MM-DD.
Responde SIEMPRE en JSON estricto:
{
  "title": "Nombre descriptivo (ej. Fondo en bicicleta 45 km)",
  "date": "YYYY-MM-DD o null",
  "duration_min": 153,
  "duration_label": "2 h 33 min",
  "calories_burned": 1727,
  "distance_km": 45,
  "avg_speed_kmh": 17.65,
  "avg_hr_bpm": 143,
  "max_hr_bpm": 169,
  "cardio_load": 215,
  "zone_minutes": 276,
  "zones_summary": "Resumen breve de zonas FC si aparece (ej. 29 min moderada · 2 h 4 min vigorosa/máxima) o ''",
  "coach_feedback": "Comentario de 1-2 frases evaluando la carga cardiovascular, zonas de FC y rendimiento.",
  "nutrition_tip": "Recomendación práctica de recuperación (carbohidratos, proteína e hidratación) respetando la lista negra y alergias del usuario."
}`;

  const prompt = `${buildProfileBlock(profile)}
Sensación / esfuerzo del usuario: ${effortLevel}
Nota adicional: "${feelingNotes || 'Sin nota adicional'}"
Extrae de esta captura de bicicleta: duración, gasto calórico (kcal), distancia (km), velocidad promedio (km/h), frecuencia cardíaca promedio (ppm), frecuencia cardíaca máxima (ppm), carga cardiovascular y minutos en zona.`;

  const res = await callGeminiJson<Omit<ExtractedCyclingPhoto, 'ai_mode'>>(sys, prompt, image);
  if (res && (res.duration_min || res.distance_km || res.calories_burned)) {
    const durMin = Math.max(5, Math.min(720, Math.round(res.duration_min || 60)));
    const h = Math.floor(durMin / 60);
    const m = durMin % 60;
    const defaultDurLabel = h > 0 ? `${h} h ${m} min` : `${m} min`;

    return {
      title: res.title?.trim() || (res.distance_km ? `Bicicleta ${res.distance_km} km` : 'Salida en bicicleta'),
      date: typeof res.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(res.date) ? res.date : null,
      duration_min: durMin,
      duration_label: res.duration_label?.trim() || defaultDurLabel,
      calories_burned:
        typeof res.calories_burned === 'number' && res.calories_burned > 0
          ? Math.round(res.calories_burned)
          : null,
      distance_km:
        typeof res.distance_km === 'number' && res.distance_km > 0
          ? Number(res.distance_km.toFixed(2))
          : null,
      avg_speed_kmh:
        typeof res.avg_speed_kmh === 'number' && res.avg_speed_kmh > 0
          ? Number(res.avg_speed_kmh.toFixed(2))
          : null,
      avg_hr_bpm:
        typeof res.avg_hr_bpm === 'number' && res.avg_hr_bpm > 0
          ? Math.round(res.avg_hr_bpm)
          : null,
      max_hr_bpm:
        typeof res.max_hr_bpm === 'number' && res.max_hr_bpm > 0
          ? Math.round(res.max_hr_bpm)
          : null,
      cardio_load:
        typeof res.cardio_load === 'number' && res.cardio_load > 0
          ? Math.round(res.cardio_load)
          : null,
      zone_minutes:
        typeof res.zone_minutes === 'number' && res.zone_minutes > 0
          ? Math.round(res.zone_minutes)
          : null,
      zones_summary: res.zones_summary?.trim() || '',
      coach_feedback:
        res.coach_feedback || 'Excelente sesión en bicicleta registrada con todas sus métricas.',
      nutrition_tip:
        res.nutrition_tip ||
        'Rehidrata con electrolitos y repón glucógeno y proteína magra para acelerar tu recuperación.',
      ai_mode: 'gemini',
    };
  }

  return {
    title: 'Salida en bicicleta (modo sin clave)',
    date: null,
    duration_min: 60,
    duration_label: '1 h 0 min',
    calories_burned: null,
    distance_km: null,
    avg_speed_kmh: null,
    avg_hr_bpm: null,
    max_hr_bpm: null,
    cardio_load: null,
    zone_minutes: null,
    zones_summary: '',
    coach_feedback:
      'Agrega tu GEMINI_API_KEY en Ajustes → Conexión Gemini para extraer automáticamente duración, kcal, km, velocidad, FC, carga cardiovascular y min en zona.',
    nutrition_tip: 'Prioriza agua con electrolitos, carbohidratos limpios y proteína magra.',
    ai_mode: 'fallback',
  };
}

// 12. MEDICATION / SUPPLEMENT CLINICAL & NUTRITION LOOKUP
export async function analyzeMedicationDirect(
  profile: Profile,
  name: string,
  dose?: string,
  schedule?: string,
): Promise<Omit<MedicationEntry, 'id' | 'created_at'>> {
  const cleanedName = name.trim();
  const cleanedDose = (dose || '').trim();
  const cleanedSchedule = (schedule || '').trim();

  const sys = `Eres Pulso & Plato, farmacéutico clínico y nutricionista deportivo.
El usuario registra una pastilla, medicamento o suplemento que está tomando para que su plan de comidas y entrenamiento sea 100% compatible y seguro.
REGLAS:
- NUNCA indiques cambiar, subir o suspender una dosis médica (siempre recuérdale seguir la pauta de su médico).
- Explica en español claro y conciso:
  1. "normalized_name": nombre correcto del medicamento o suplemento (ej. "Metformina", "Levotiroxina", "Magnesio").
  2. "indications": para qué se indica habitualmente en medicina/nutrición (1-2 frases).
  3. "how_it_helps": en qué ayuda específicamente en el organismo y en su proceso metabólico/corporal (1-2 frases).
  4. "nutrition_guidance": indicaciones prácticas de alimentación y absorción (ej. tomar con comidas para cuidar el estómago, alimentos o micronutrientes a priorizar como Vitamina B12, interacciones con café/calcio/fibra o alcohol, carbohidratos recomendados).
  5. "training_guidance": qué considerar al entrenar fuerza o cardio/bicicleta (ej. hidratación, evitar bajones de glucosa en salidas largas, timing).
  6. "precautions": precaución breve y recordatorio médico (1 frase).

Responde SIEMPRE en JSON estricto:
{
  "normalized_name": "Metformina",
  "indications": "...",
  "how_it_helps": "...",
  "nutrition_guidance": "...",
  "training_guidance": "...",
  "precautions": "..."
}`;

  const prompt = `${buildProfileBlock(profile)}
Pastilla / medicamento ingresado: "${cleanedName}"
Dosis reportada: "${cleanedDose || 'No especificada'}"
Horario reportado: "${cleanedSchedule || 'No especificado'}"`;

  const res = await callGeminiJson<{
    normalized_name?: string;
    indications?: string;
    how_it_helps?: string;
    nutrition_guidance?: string;
    training_guidance?: string;
    precautions?: string;
  }>(sys, prompt);

  if (res?.indications && res?.how_it_helps && res?.nutrition_guidance) {
    return {
      name: res.normalized_name?.trim() || cleanedName,
      dose: cleanedDose,
      schedule: cleanedSchedule,
      indications: res.indications.trim(),
      how_it_helps: res.how_it_helps.trim(),
      nutrition_guidance: res.nutrition_guidance.trim(),
      training_guidance:
        res.training_guidance?.trim() ||
        'Mantén buena hidratación y energía estable antes y después de entrenar.',
      precautions:
        res.precautions?.trim() ||
        'Información educativa para adaptar tus comidas; sigue siempre la dosis indicada por tu médico.',
      ai_mode: 'gemini',
    };
  }

  // Offline / no-key fallback with built-in common profiles
  const lower = cleanedName.toLowerCase();
  if (lower.includes('metformina')) {
    return {
      name: 'Metformina',
      dose: cleanedDose,
      schedule: cleanedSchedule,
      indications:
        'Indicada habitualmente para resistencia a la insulina, prediabetes, diabetes tipo 2 o síndrome de ovario poliquístico.',
      how_it_helps:
        'Mejora la sensibilidad a la insulina, reduce la producción excesiva de glucosa en el hígado y favorece la reducción de grasa visceral.',
      nutrition_guidance:
        'Tomarla junto con las comidas reduce molestias estomacales. Prioriza carbohidratos complejos con fibra, proteína magra, fuentes de vitamina B12 (huevo, pollo, salmón) y evita excesos de azúcar o alcohol.',
      training_guidance:
        'Asegura buena hidratación y carbohidratos limpios antes de entrenamientos intensos o fondos largos en bicicleta para mantener energía estable.',
      precautions:
        'Sigue siempre la dosis y horarios de tu médico y controla niveles de vitamina B12 en exámenes periódicos.',
      ai_mode: 'fallback',
    };
  }
  if (lower.includes('levotiroxina') || lower.includes('eutirox')) {
    return {
      name: cleanedName,
      dose: cleanedDose,
      schedule: cleanedSchedule,
      indications: 'Indicada para regular la función tiroidea en casos de hipotiroidismo.',
      how_it_helps:
        'Normaliza el metabolismo basal, los niveles de energía diaria y facilita el control del peso corporal.',
      nutrition_guidance:
        'Tomar en ayunas solo con agua y esperar 30–60 minutos antes del desayuno. Evitar café, leche, calcio, hierro o exceso de fibra pegados a la toma.',
      training_guidance:
        'Permite entrenar con normalidad una vez estabilizada; prioriza buen descanso y proteína diaria.',
      precautions:
        'Respeta estrictamente el horario en ayunas y tus controles de TSH con tu médico.',
      ai_mode: 'fallback',
    };
  }

  return {
    name: cleanedName,
    dose: cleanedDose,
    schedule: cleanedSchedule,
    indications:
      'Medicamento o suplemento registrado en tu perfil (conecta tu GEMINI_API_KEY en Ajustes para analizar sus indicaciones completas automáticamente).',
    how_it_helps: 'Se considerará en tu perfil personal al diseñar tu plan de comidas y entrenamiento.',
    nutrition_guidance:
      'Mantén comidas equilibradas, horarios consistentes e hidratación adecuada junto a tu pauta habitual.',
    training_guidance:
      'Escucha tus señales de energía e hidratación durante sesiones de fuerza o cardio.',
    precautions:
      'Esta app no reemplaza indicación médica; sigue siempre la pauta prescrita por tu profesional de salud.',
    ai_mode: 'fallback',
  };
}

// 13. BARCODE MACRO ESTIMATOR (when catalog knows product name/brand but lacks macros)
export async function estimateProductMacrosByNameDirect(
  barcode: string,
  productName: string,
  brand?: string,
  ingredientsText?: string,
): Promise<{
  name: string;
  brand: string;
  serving_grams: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  allergens_text: string;
  ingredients_text: string;
} | null> {
  const sys = `Eres Pulso & Plato, nutricionista experto en productos de supermercado de Chile y Latinoamérica.
Recibes el nombre real y marca de un alimento identificado por su código de barras, pero sin tabla nutricional en la base abierta.
Estima con precisión sus valores nutricionales POR 100 g (o 100 ml) y tamaño de porción habitual en gramos.
Responde SIEMPRE en JSON estricto:
{
  "name": "Nombre limpio del producto",
  "brand": "Marca",
  "serving_grams": 40,
  "kcal_per_100g": 360,
  "protein_per_100g": 18.0,
  "carbs_per_100g": 54.0,
  "fat_per_100g": 6.5,
  "allergens_text": "gluten, leche, soya (o vacío si no aplica)",
  "ingredients_text": "ingredientes principales conocidos"
}`;

  const prompt = `Código de barras: ${barcode}
Producto: "${productName}"
Marca: "${brand || 'Desconocida'}"
Ingredientes conocidos: "${ingredientsText || 'No listados'}"`;

  const res = await callGeminiJson<{
    name?: string;
    brand?: string;
    serving_grams?: number;
    kcal_per_100g?: number;
    protein_per_100g?: number;
    carbs_per_100g?: number;
    fat_per_100g?: number;
    allergens_text?: string;
    ingredients_text?: string;
  }>(sys, prompt);

  if (res && typeof res.kcal_per_100g === 'number' && res.kcal_per_100g > 0) {
    return {
      name: (res.name || productName).trim(),
      brand: (res.brand || brand || '').trim(),
      serving_grams: Math.max(5, Math.min(500, Math.round(res.serving_grams || 40))),
      kcal_per_100g: Math.max(0, Math.round(res.kcal_per_100g)),
      protein_per_100g: Math.max(0, Number((res.protein_per_100g ?? 0).toFixed(1))),
      carbs_per_100g: Math.max(0, Number((res.carbs_per_100g ?? 0).toFixed(1))),
      fat_per_100g: Math.max(0, Number((res.fat_per_100g ?? 0).toFixed(1))),
      allergens_text: (res.allergens_text || '').trim(),
      ingredients_text: (res.ingredients_text || ingredientsText || '').trim(),
    };
  }
  return null;
}

// 14. BARCODE LOOKUP VIA GEMINI + GOOGLE SEARCH GROUNDING (silent optional fallback)
export async function lookupBarcodeWithGeminiSearchDirect(barcode: string): Promise<{
  name: string;
  brand: string;
  serving_grams: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  allergens_text: string;
  ingredients_text: string;
} | null> {
  const { apiKey, model } = await getGeminiCredentials();
  if (!apiKey) return null;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 14000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        tools: [{ google_search: {} }],
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: `Busca en internet el alimento con código de barras EAN/UPC "${barcode}" (supermercados de Chile/LATAM como Jumbo, Líder, Santa Isabel, Tottus, Unimarc, etc.).
Si identificas con seguridad el producto real y sus valores nutricionales por 100 g, responde SOLO con JSON válido:
{
  "found": true,
  "name": "Nombre exacto del producto",
  "brand": "Marca",
  "serving_grams": 40,
  "kcal_per_100g": 360,
  "protein_per_100g": 15.0,
  "carbs_per_100g": 55.0,
  "fat_per_100g": 7.0,
  "allergens_text": "alérgenos si se conocen",
  "ingredients_text": "ingredientes principales si se conocen"
}
Si NO encuentras con certeza ese código de barras, responde {"found": false}. NUNCA inventes un producto.`,
              },
            ],
          },
        ],
        generationConfig: { temperature: 0.1 },
      }),
    });

    if (!res.ok) return null;
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;
    const parsed = JSON.parse(jsonMatch[0]) as {
      found?: boolean;
      name?: string;
      brand?: string;
      serving_grams?: number;
      kcal_per_100g?: number;
      protein_per_100g?: number;
      carbs_per_100g?: number;
      fat_per_100g?: number;
      allergens_text?: string;
      ingredients_text?: string;
    };

    if (!parsed.found || !parsed.name || typeof parsed.kcal_per_100g !== 'number' || parsed.kcal_per_100g <= 0) {
      return null;
    }

    return {
      name: parsed.name.trim(),
      brand: (parsed.brand || '').trim(),
      serving_grams: Math.max(5, Math.min(500, Math.round(parsed.serving_grams || 40))),
      kcal_per_100g: Math.max(0, Math.round(parsed.kcal_per_100g)),
      protein_per_100g: Math.max(0, Number((parsed.protein_per_100g ?? 0).toFixed(1))),
      carbs_per_100g: Math.max(0, Number((parsed.carbs_per_100g ?? 0).toFixed(1))),
      fat_per_100g: Math.max(0, Number((parsed.fat_per_100g ?? 0).toFixed(1))),
      allergens_text: (parsed.allergens_text || '').trim(),
      ingredients_text: (parsed.ingredients_text || '').trim(),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

// 15. RECIPE NUTRITIONAL BREAKDOWN CALCULATOR (CHILEAN MEASURES)
export async function calculateRecipeDirect(
  profile: Profile,
  title: string,
  servings: number,
  ingredients: RecipeIngredientInput[],
): Promise<{
  ingredients: RecipeIngredientBreakdown[];
  total_weight_g: number;
  total_calories: number;
  total_protein_g: number;
  total_carbs_g: number;
  total_fat_g: number;
  ai_notes: string;
  ai_mode: 'gemini' | 'fallback';
}> {
  const unitLabels: Record<string, string> = {
    g: 'g',
    ml: 'ml',
    cda: 'cucharada(s)',
    cdta: 'cucharadita(s)',
    taza: 'taza(s)',
    unid: 'unidad(es)',
    rebanada: 'rebanada(s)',
    scoop: 'scoop(s)',
    pizca: 'pizca(s)',
  };

  const ingLines = ingredients
    .map((ing, i) => `${i + 1}. ${ing.name} — ${ing.amount} ${unitLabels[ing.unit] || ing.unit}`)
    .join('\n');

  const sys = `Eres Pulso & Plato, nutricionista deportivo experto en cocina chilena y latinoamericana.
Recibes el título de una receta y una lista exacta de ingredientes con sus medidas caseras/chilenas (g, ml, cucharadas, cucharaditas, tazas, unidades, rebanadas, scoops, pizcas).
Calcula con máxima precisión el desglose nutricional de CADA ingrediente por separado y el total de la receta.
Si algún ingrediente coincide con las alergias o descartes del perfil, menciónalo claramente en "ai_notes".

Responde SIEMPRE en JSON estricto:
{
  "total_weight_g": 1150,
  "ingredients": [
    {
      "name": "Nombre del ingrediente",
      "portion_label": "100 g",
      "calories": 165,
      "protein_g": 31.0,
      "carbs_g": 0.0,
      "fat_g": 3.6
    }
  ],
  "ai_notes": "1-2 frases prácticas sobre el perfil nutricional de la receta (proteína, saciedad o compatibilidad con su ficha)."
}
Incluye en "total_weight_g" el peso total estimado en gramos de la receta terminada/cocida para poder calcular porciones exactas por gramos.`;

  const prompt = `${buildProfileBlock(profile)}
Receta: "${title.trim()}" (rinde ${servings} porción/es)
Ingredientes exactos:
${ingLines}

Devuelve el desglose en el MISMO orden para los ${ingredients.length} ingredientes.`;

  const unitWeightMap: Record<string, number> = {
    g: 1,
    ml: 1,
    cda: 15,
    cdta: 5,
    taza: 150,
    unid: 60,
    rebanada: 30,
    scoop: 30,
    pizca: 1,
  };
  const fallbackTotalWeightG = Math.max(
    30,
    Math.round(
      ingredients.reduce((s, ing) => s + ing.amount * (unitWeightMap[ing.unit] ?? 30), 0),
    ),
  );

  const res = await callGeminiJson<{
    total_weight_g?: number;
    ingredients?: Array<{
      name?: string;
      portion_label?: string;
      calories?: number;
      protein_g?: number;
      carbs_g?: number;
      fat_g?: number;
    }>;
    ai_notes?: string;
  }>(sys, prompt);

  if (res && Array.isArray(res.ingredients) && res.ingredients.length > 0) {
    const mapped: RecipeIngredientBreakdown[] = ingredients.map((orig, idx) => {
      const aiItem = res.ingredients![idx];
      const kcal = Math.max(0, Math.round(Number(aiItem?.calories ?? 0)));
      const prot = Math.max(0, Number(Number(aiItem?.protein_g ?? 0).toFixed(1)));
      const carb = Math.max(0, Number(Number(aiItem?.carbs_g ?? 0).toFixed(1)));
      const fat = Math.max(0, Number(Number(aiItem?.fat_g ?? 0).toFixed(1)));
      return {
        name: orig.name.trim(),
        amount: orig.amount,
        unit: orig.unit,
        portion_label: aiItem?.portion_label?.trim() || `${orig.amount} ${orig.unit}`,
        calories: kcal,
        protein_g: prot,
        carbs_g: carb,
        fat_g: fat,
      };
    });

    const total_calories = Math.round(mapped.reduce((s, i) => s + i.calories, 0));
    const total_protein_g = Number(mapped.reduce((s, i) => s + i.protein_g, 0).toFixed(1));
    const total_carbs_g = Number(mapped.reduce((s, i) => s + i.carbs_g, 0).toFixed(1));
    const total_fat_g = Number(mapped.reduce((s, i) => s + i.fat_g, 0).toFixed(1));
    const total_weight_g =
      typeof res.total_weight_g === 'number' && res.total_weight_g >= 20 && res.total_weight_g <= 15000
        ? Math.round(res.total_weight_g)
        : fallbackTotalWeightG;

    return {
      ingredients: mapped,
      total_weight_g,
      total_calories,
      total_protein_g,
      total_carbs_g,
      total_fat_g,
      ai_notes: res.ai_notes?.trim() || 'Desglose calculado por ingrediente.',
      ai_mode: 'gemini',
    };
  }

  // Fallback estimate when offline / no API key
  const mapped: RecipeIngredientBreakdown[] = ingredients.map((orig) => {
    const estGrams = Math.max(1, orig.amount * (unitWeightMap[orig.unit] ?? 30));
    const lower = orig.name.toLowerCase();
    let kcalPer100 = 140;
    let pPer100 = 8;
    let cPer100 = 16;
    let fPer100 = 4;

    if (/pollo|pavo|at[uú]n|carne|vacuno|salm[oó]n/.test(lower)) {
      kcalPer100 = 165; pPer100 = 26; cPer100 = 0; fPer100 = 6;
    } else if (/huevo|clara/.test(lower)) {
      kcalPer100 = 145; pPer100 = 12.5; cPer100 = 1; fPer100 = 10;
    } else if (/prote[ií]na|whey|scoop/.test(lower)) {
      kcalPer100 = 380; pPer100 = 78; cPer100 = 8; fPer100 = 4;
    } else if (/avena|arroz|qu[ií]noa|harina|pan|tostada/.test(lower)) {
      kcalPer100 = 340; pPer100 = 10; cPer100 = 64; fPer100 = 5;
    } else if (/pl[aá]tano|manzana|frut|ar[aá]ndano/.test(lower)) {
      kcalPer100 = 75; pPer100 = 1; cPer100 = 18; fPer100 = 0.3;
    } else if (/palta|aceite|almendra|nuez|man[ií]|mantequilla/.test(lower)) {
      kcalPer100 = 420; pPer100 = 6; cPer100 = 10; fPer100 = 40;
    } else if (/yogur|leche|queso|quesillo/.test(lower)) {
      kcalPer100 = 90; pPer100 = 8; cPer100 = 6; fPer100 = 3.5;
    } else if (/sal|canela|polvo|stevia|agua|especia/.test(lower)) {
      kcalPer100 = 10; pPer100 = 0; cPer100 = 2; fPer100 = 0;
    }

    const factor = estGrams / 100;
    return {
      name: orig.name.trim(),
      amount: orig.amount,
      unit: orig.unit,
      portion_label: `${orig.amount} ${orig.unit}`,
      calories: Math.round(kcalPer100 * factor),
      protein_g: Number((pPer100 * factor).toFixed(1)),
      carbs_g: Number((cPer100 * factor).toFixed(1)),
      fat_g: Number((fPer100 * factor).toFixed(1)),
    };
  });

  return {
    ingredients: mapped,
    total_weight_g: fallbackTotalWeightG,
    total_calories: Math.round(mapped.reduce((s, i) => s + i.calories, 0)),
    total_protein_g: Number(mapped.reduce((s, i) => s + i.protein_g, 0).toFixed(1)),
    total_carbs_g: Number(mapped.reduce((s, i) => s + i.carbs_g, 0).toFixed(1)),
    total_fat_g: Number(mapped.reduce((s, i) => s + i.fat_g, 0).toFixed(1)),
    ai_notes: 'Cálculo estimado en modo local. Configura tu clave en Ajustes → Conexión Gemini para precisión exacta.',
    ai_mode: 'fallback',
  };
}
