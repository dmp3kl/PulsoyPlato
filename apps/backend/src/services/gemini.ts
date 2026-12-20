import { GoogleGenAI } from '@google/genai';
import { config, isGeminiConfigured } from '../config.ts';
import type {
  ActivityLogRecord,
  ChatMessageRecord,
  MealItem,
  MealLogRecord,
  PlannedMeal,
  ProfileRecord,
  WorkoutDayPlan,
  WorkoutSessionRecord,
} from '../db/database.ts';
import { computeAdaptiveTargets, type DailyTotals } from './nutrition.ts';

let aiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  if (!isGeminiConfigured()) return null;
  if (!aiClient) {
    aiClient = new GoogleGenAI({ apiKey: config.geminiApiKey });
  }
  return aiClient;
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

export interface MealImageInput {
  base64: string;
  mimeType: string;
}

async function generateJsonWithGemini<T>(
  systemInstruction: string,
  prompt: string,
  image?: MealImageInput,
): Promise<T | null> {
  const client = getGeminiClient();
  if (!client) return null;

  try {
    const contents = image
      ? [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inlineData: {
                  data: image.base64,
                  mimeType: image.mimeType || 'image/jpeg',
                },
              },
            ],
          },
        ]
      : prompt;

    const response = await client.models.generateContent({
      model: config.geminiModel,
      contents,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        temperature: 0.4,
      },
    });

    const text = response.text;
    if (!text) return null;
    return extractJson<T>(text);
  } catch (error) {
    console.error('[Gemini] Error al generar JSON:', error);
    return null;
  }
}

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

export interface AdaptivePlanAI {
  target_calories: number;
  target_protein_g: number;
  target_carbs_g: number;
  target_fat_g: number;
  strategy_badge: string;
  adjustment_reason: string;
  meals: PlannedMeal[];
  ai_mode: 'gemini' | 'fallback';
}

export interface GeneratedWorkoutPlanAI {
  title: string;
  summary: string;
  days: WorkoutDayPlan[];
  ai_mode: 'gemini' | 'fallback';
}

export interface ChatLoggedMealAI {
  meal_type: MealLogRecord['meal_type'];
  title: string;
  items: MealItem[];
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  ai_notes: string;
}

export interface CoachChatReplyAI {
  reply: string;
  quick_replies: string[];
  suggested_action?: {
    type: 'rebalance_tomorrow' | 'regenerate_workout' | 'none';
    label?: string;
  };
  logged_meals?: ChatLoggedMealAI[];
  logged_weight_kg?: number | null;
  new_allergy_or_rule?: string | null;
  ai_mode: 'gemini' | 'fallback';
}

function goalLabel(goal: ProfileRecord['goal']): string {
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

function equipmentLabel(equipment: ProfileRecord['equipment']): string {
  switch (equipment) {
    case 'gym':
      return 'Gimnasio completo (barras, mancuernas, máquinas, poleas)';
    case 'home_dumbbells':
      return 'Casa con mancuernas y banco';
    default:
      return 'Solo peso corporal en casa';
  }
}

function buildProfileConstraintsBlock(profile: ProfileRecord): string {
  const inbodyLines: string[] = [];
  if (profile.inbody_mme_kg) inbodyLines.push(`MME: ${profile.inbody_mme_kg} kg`);
  if (profile.inbody_body_fat_pct) inbodyLines.push(`Grasa corporal: ${profile.inbody_body_fat_pct}%`);
  if (profile.inbody_bmr_kcal) inbodyLines.push(`TMB medida: ${profile.inbody_bmr_kcal} kcal`);

  return `FICHA PERSONAL ESTRICTA DEL USUARIO (OBLIGATORIO RESPETAR AL 100%):
- Objetivo: ${goalLabel(profile.goal)} | Peso actual: ${profile.weight_kg} kg -> Meta: ${profile.target_weight_kg} kg
- Meta base diaria: ${profile.daily_calories} kcal (P:${profile.protein_g}g, C:${profile.carbs_g}g, G:${profile.fat_g}g)
${inbodyLines.length > 0 ? `- Datos InBody: ${inbodyLines.join(' | ')}` : '- InBody: aún no ingresado'}
- Preferencias alimentarias: ${profile.diet_preferences}
- ALERGIAS Y DESCARTES ESTRICTOS (PROHIBIDO INCLUIR): ${profile.allergies}
- Tolerancia digestiva y reglas personales: ${profile.digestive_rules || 'Sin restricciones digestivas adicionales'}
- Horarios fijos de comidas: ${profile.meal_schedule || 'Desayuno, Almuerzo, Once/Cena'}
- Calendario semanal de actividad/entreno: ${profile.weekly_activity_schedule || `${profile.training_days_per_week} días/semana (${equipmentLabel(profile.equipment)})`}`;
}

// ============================================================================
// 1. ANALYZE LOGGED MEAL (TEXT AND/OR PHOTO VIA GEMINI VISION)
// ============================================================================
export async function analyzeMealWithGemini(
  rawInput: string,
  mealType: MealLogRecord['meal_type'],
  profile: ProfileRecord,
  todayTotalsBefore: DailyTotals,
  image?: MealImageInput,
): Promise<ParsedMealAI> {
  const systemInstruction = `Eres KairoFit, un nutricionista deportivo experto en Latinoamérica y España.
Analizas comidas descritas en lenguaje natural y/o mediante fotografías reales del plato, estimando porciones, calorías y macronutrientes con precisión realista (platos caseros, restaurantes, completos, empanadas, arepas, bowls, etc.).
Responde SIEMPRE en JSON estricto con este formato exacto:
{
  "title": "Nombre corto y claro de la comida identificada",
  "items": [
    { "name": "Alimento", "portion": "1 porción / 150 g", "calories": 250, "protein_g": 20, "carbs_g": 15, "fat_g": 10 }
  ],
  "calories": 500,
  "protein_g": 35,
  "carbs_g": 45,
  "fat_g": 18,
  "ai_notes": "Comentario breve (1-2 frases), constructivo y sin culpa, sobre cómo encaja en el día y si conviene equilibrar algo mañana."
}`;

  const userDescription = rawInput.trim()
    ? `Descripción adicional del usuario: "${rawInput.trim()}"`
    : 'El usuario adjuntó una fotografía del plato sin texto adicional. Identifica visualmente cada alimento y estima las porciones.';

  const prompt = `Tipo de comida: ${mealType}
${userDescription}
Objetivo del usuario: ${goalLabel(profile.goal)}
Meta diaria: ${profile.daily_calories} kcal (${profile.protein_g}g P, ${profile.carbs_g}g C, ${profile.fat_g}g G).
Consumido hoy ANTES de esta comida: ${todayTotalsBefore.calories} kcal (${todayTotalsBefore.protein_g}g P).
Estima cada ítem visible/mencionado y la suma total exacta.`;

  const aiResult = await generateJsonWithGemini<Omit<ParsedMealAI, 'ai_mode'>>(
    systemInstruction,
    prompt,
    image,
  );
  if (aiResult && typeof aiResult.calories === 'number' && Array.isArray(aiResult.items)) {
    return {
      title: aiResult.title || (rawInput ? rawInput.slice(0, 48) : 'Plato analizado por foto'),
      items: aiResult.items,
      calories: Math.max(20, Math.round(aiResult.calories)),
      protein_g: Math.max(0, Math.round(aiResult.protein_g)),
      carbs_g: Math.max(0, Math.round(aiResult.carbs_g)),
      fat_g: Math.max(0, Math.round(aiResult.fat_g)),
      ai_notes: aiResult.ai_notes || 'Comida registrada. Gemini ajustará tu menú de mañana automáticamente.',
      ai_mode: 'gemini',
    };
  }

  return fallbackAnalyzeMeal(rawInput || 'Plato fotografiado (modo demo)', mealType, Boolean(image));
}

function fallbackAnalyzeMeal(
  rawInput: string,
  mealType: MealLogRecord['meal_type'],
  hasImage = false,
): ParsedMealAI {
  const lower = rawInput.toLowerCase();
  const items: MealItem[] = [];

  const catalog: Array<{ keywords: string[]; item: MealItem }> = [
    {
      keywords: ['pollo', 'pechuga'],
      item: { name: 'Pechuga de pollo a la plancha', portion: '180 g', calories: 295, protein_g: 54, carbs_g: 0, fat_g: 7 },
    },
    {
      keywords: ['arroz'],
      item: { name: 'Arroz cocido', portion: '1 taza (160 g)', calories: 210, protein_g: 4, carbs_g: 45, fat_g: 1 },
    },
    {
      keywords: ['huevo', 'huevos', 'omelette'],
      item: { name: 'Huevos revueltos', portion: '3 unidades', calories: 235, protein_g: 19, carbs_g: 2, fat_g: 16 },
    },
    {
      keywords: ['palta', 'aguacate'],
      item: { name: 'Palta / Aguacate', portion: '1/2 unidad (80 g)', calories: 130, protein_g: 2, carbs_g: 7, fat_g: 12 },
    },
    {
      keywords: ['pizza'],
      item: { name: 'Pizza (3 porciones)', portion: '3 slices', calories: 810, protein_g: 32, carbs_g: 92, fat_g: 34 },
    },
    {
      keywords: ['hamburguesa', 'burger'],
      item: { name: 'Hamburguesa completa', portion: '1 unidad', calories: 680, protein_g: 34, carbs_g: 52, fat_g: 36 },
    },
    {
      keywords: ['completo', 'hot dog', 'hotdog'],
      item: { name: 'Completo italiano', portion: '1 unidad', calories: 460, protein_g: 15, carbs_g: 42, fat_g: 25 },
    },
    {
      keywords: ['papas fritas', 'fritas'],
      item: { name: 'Papas fritas medianas', portion: '1 porción (130 g)', calories: 380, protein_g: 5, carbs_g: 48, fat_g: 19 },
    },
    {
      keywords: ['avena'],
      item: { name: 'Avena con leche', portion: '60 g', calories: 290, protein_g: 13, carbs_g: 44, fat_g: 7 },
    },
    {
      keywords: ['yogur', 'yogurt'],
      item: { name: 'Yogurt griego natural', portion: '180 g', calories: 140, protein_g: 16, carbs_g: 9, fat_g: 4 },
    },
    {
      keywords: ['pan', 'tostada', 'marraqueta'],
      item: { name: 'Pan / tostadas', portion: '2 rebanadas', calories: 190, protein_g: 6, carbs_g: 36, fat_g: 2 },
    },
    {
      keywords: ['bebida', 'coca', 'gaseosa', 'refresco'],
      item: { name: 'Bebida azucarada', portion: '350 ml', calories: 150, protein_g: 0, carbs_g: 38, fat_g: 0 },
    },
    {
      keywords: ['ensalada', 'verdura', 'lechuga', 'tomate'],
      item: { name: 'Ensalada fresca variada', portion: '1 plato', calories: 95, protein_g: 3, carbs_g: 12, fat_g: 4 },
    },
    {
      keywords: ['salmon', 'salmón', 'atun', 'atún', 'pescado'],
      item: { name: 'Pescado / Salmón', portion: '170 g', calories: 310, protein_g: 36, carbs_g: 0, fat_g: 18 },
    },
    {
      keywords: ['carne', 'bife', 'vacuno', 'lomo'],
      item: { name: 'Carne magra a la plancha', portion: '180 g', calories: 320, protein_g: 44, carbs_g: 0, fat_g: 15 },
    },
    {
      keywords: ['pasta', 'fideos', 'tallarines'],
      item: { name: 'Pasta cocida con salsa', portion: '1 plato (220 g)', calories: 390, protein_g: 13, carbs_g: 68, fat_g: 7 },
    },
    {
      keywords: ['proteina', 'proteína', 'whey', 'batido'],
      item: { name: 'Batido de proteína whey', portion: '1 scoop', calories: 130, protein_g: 25, carbs_g: 3, fat_g: 2 },
    },
    {
      keywords: ['banana', 'plátano', 'platano', 'manzana', 'fruta'],
      item: { name: 'Fruta fresca', portion: '1 unidad mediana', calories: 105, protein_g: 1, carbs_g: 26, fat_g: 0 },
    },
  ];

  // Detect simple multiplier like "2 completos"
  const multiplierMatch = lower.match(/\b([2-4])\s+(completos|empanadas|hamburguesas|tacos|huevos|porciones)\b/);
  const mult = multiplierMatch ? Number(multiplierMatch[1]) : 1;

  for (const entry of catalog) {
    if (entry.keywords.some((kw) => lower.includes(kw))) {
      const applyMult = mult > 1 && entry.keywords.some((kw) => multiplierMatch?.[2]?.includes(kw.slice(0, 4)));
      const factor = applyMult ? mult : 1;
      items.push({
        name: factor > 1 ? `${entry.item.name} (x${factor})` : entry.item.name,
        portion: entry.item.portion,
        calories: entry.item.calories * factor,
        protein_g: entry.item.protein_g * factor,
        carbs_g: entry.item.carbs_g * factor,
        fat_g: entry.item.fat_g * factor,
      });
    }
  }

  if (items.length === 0) {
    const defaultByType: Record<MealLogRecord['meal_type'], MealItem> = {
      breakfast: { name: rawInput.slice(0, 42), portion: '1 porción', calories: 380, protein_g: 18, carbs_g: 46, fat_g: 13 },
      lunch: { name: rawInput.slice(0, 42), portion: '1 plato', calories: 620, protein_g: 34, carbs_g: 64, fat_g: 22 },
      dinner: { name: rawInput.slice(0, 42), portion: '1 plato', calories: 510, protein_g: 30, carbs_g: 48, fat_g: 19 },
      snack: { name: rawInput.slice(0, 42), portion: '1 porción', calories: 220, protein_g: 8, carbs_g: 28, fat_g: 8 },
    };
    items.push(defaultByType[mealType]);
  }

  const calories = items.reduce((s, i) => s + i.calories, 0);
  const protein_g = items.reduce((s, i) => s + i.protein_g, 0);
  const carbs_g = items.reduce((s, i) => s + i.carbs_g, 0);
  const fat_g = items.reduce((s, i) => s + i.fat_g, 0);

  return {
    title: rawInput.length > 48 ? `${rawInput.slice(0, 45)}...` : rawInput,
    items,
    calories,
    protein_g,
    carbs_g,
    fat_g,
    ai_notes: hasImage
      ? 'Foto recibida en modo demo. Agrega tu GEMINI_API_KEY en apps/backend/.env para que Gemini Vision identifique visualmente los alimentos de tu plato.'
      : calories > 700
        ? 'Comida densa en energía: no pasa nada, ya ajusté tu plan de mañana con más proteína magra y fibra para equilibrar tu semana.'
        : 'Excelente registro. He actualizado el balance diario y tu recomendación para mañana.',
    ai_mode: 'fallback',
  };
}

// ============================================================================
// 2. NEXT-DAY ADAPTIVE MEAL REBALANCING (CORE DIFFERENTIATOR)
// ============================================================================
export async function generateNextDayRebalancePlan(
  profile: ProfileRecord,
  sourceDate: string,
  targetDate: string,
  sourceMeals: MealLogRecord[],
  sourceTotals: DailyTotals,
): Promise<AdaptivePlanAI> {
  const adaptiveTargets = computeAdaptiveTargets(
    {
      daily_calories: profile.daily_calories,
      protein_g: profile.protein_g,
      carbs_g: profile.carbs_g,
      fat_g: profile.fat_g,
    },
    sourceTotals,
  );

  const mealSummary =
    sourceMeals.length > 0
      ? sourceMeals
          .map(
            (m) =>
              `- [${m.meal_type}] ${m.title}: ${m.calories} kcal (P:${m.protein_g}g, C:${m.carbs_g}g, G:${m.fat_g}g)`,
          )
          .join('\n')
      : 'Sin comidas registradas aún hoy.';

  const systemInstruction = `Eres KairoFit, el coach nutricional adaptativo con Gemini.
Tu gran superpoder es diseñar el menú del día siguiente (${targetDate}) compensando de forma saludable, práctica y sin culpa lo que el usuario comió el día ${sourceDate}, periodizando carbohidratos según el calendario de entrenos y respetando TODAS las alergias y reglas digestivas.
Reglas estrictas:
- NUNCA incluyas ningún ingrediente mencionado en alergias o descartes ("${profile.allergies}" / "${profile.digestive_rules}").
- Respeta preferencias ("${profile.diet_preferences}") y horarios de comidas ("${profile.meal_schedule}").
- Si el usuario usa "Once" en lugar de cena pesada, etiqueta la cuarta comida como "Once" ligera y práctica.
- Mantente cerca de las metas adaptadas indicadas (±5%).
- Nunca castigues ni hagas sentir mal al usuario; explica con empatía y claridad qué ajustaste y por qué.
Responde SIEMPRE en JSON estricto con este formato:
{
  "strategy_badge": "Etiqueta corta de 2-4 palabras (ej. 'Rebalanceo ligero + Proteína', 'Carga pre-fondo bici', 'Ritmo óptimo')",
  "adjustment_reason": "Explicación clara de 2-3 frases mencionando lo que comió hoy y cómo el menú de mañana lo compensa.",
  "meals": [
    {
      "meal_type": "breakfast",
      "label": "Desayuno",
      "title": "Nombre apetitoso del plato",
      "description": "Breve descripción de por qué ayuda mañana",
      "ingredients": ["ingrediente 1 con porción", "ingrediente 2 con porción"],
      "calories": 420,
      "protein_g": 34,
      "carbs_g": 38,
      "fat_g": 14,
      "tip": "Consejo práctico opcional"
    }
  ]
}
Incluye exactamente 4 comidas: breakfast, lunch, snack, dinner.`;

  const prompt = `${buildProfileConstraintsBlock(profile)}

Resumen real consumido el ${sourceDate}:
${mealSummary}
Total consumido: ${sourceTotals.calories} kcal (Delta vs meta: ${sourceTotals.delta_calories >= 0 ? '+' : ''}${sourceTotals.delta_calories} kcal, Proteína: ${sourceTotals.protein_g}g/${profile.protein_g}g, Carbs: ${sourceTotals.carbs_g}g/${profile.carbs_g}g, Grasas: ${sourceTotals.fat_g}g/${profile.fat_g}g).

Metas adaptadas calculadas para mañana (${targetDate}):
- Calorías objetivo: ${adaptiveTargets.daily_calories} kcal
- Proteína: ${adaptiveTargets.protein_g} g
- Carbohidratos: ${adaptiveTargets.carbs_g} g
- Grasas: ${adaptiveTargets.fat_g} g

Diseña el menú completo y adaptado para mañana.`;

  const aiResult = await generateJsonWithGemini<{
    strategy_badge: string;
    adjustment_reason: string;
    meals: PlannedMeal[];
  }>(systemInstruction, prompt);

  if (aiResult && Array.isArray(aiResult.meals) && aiResult.meals.length >= 3) {
    return {
      target_calories: adaptiveTargets.daily_calories,
      target_protein_g: adaptiveTargets.protein_g,
      target_carbs_g: adaptiveTargets.carbs_g,
      target_fat_g: adaptiveTargets.fat_g,
      strategy_badge: aiResult.strategy_badge || 'Plan Adaptado Gemini',
      adjustment_reason:
        aiResult.adjustment_reason || 'Menú recalibrado automáticamente según tu ingesta de hoy.',
      meals: aiResult.meals,
      ai_mode: 'gemini',
    };
  }

  return fallbackAdaptivePlan(adaptiveTargets, sourceTotals, sourceMeals);
}

function fallbackAdaptivePlan(
  targets: { daily_calories: number; protein_g: number; carbs_g: number; fat_g: number },
  sourceTotals: DailyTotals,
  sourceMeals: MealLogRecord[],
): AdaptivePlanAI {
  const hasSurplus = sourceTotals.delta_calories > 150;
  const hasDeficit = sourceTotals.delta_calories < -300 && sourceMeals.length > 0;
  const lowProtein = sourceTotals.delta_protein_g < -25 && sourceMeals.length > 0;

  let strategy_badge = 'Ritmo equilibrado';
  let adjustment_reason =
    'Tu consumo de hoy va alineado con tu meta. Mañana mantenemos un menú alto en saciedad, proteína repartida y energía estable para tu entrenamiento.';

  if (hasSurplus) {
    strategy_badge = 'Rebalanceo ligero + Proteína';
    adjustment_reason = `Hoy superaste tu meta en ~${sourceTotals.delta_calories} kcal. Para compensarlo sin pasar hambre, mañana bajamos suavemente a ${targets.daily_calories} kcal priorizando proteína magra (${targets.protein_g} g), verduras con fibra y carbohidratos controlados.`;
  } else if (lowProtein) {
    strategy_badge = 'Refuerzo de proteína';
    adjustment_reason = `Hoy quedaste corto en proteína (${sourceTotals.protein_g} g). Mañana subimos tu meta proteica a ${targets.protein_g} g en 4 comidas fáciles para proteger tu masa muscular y recuperación.`;
  } else if (hasDeficit) {
    strategy_badge = 'Recarga de energía';
    adjustment_reason = `Hoy comiste menos de lo planificado (${sourceTotals.calories} kcal). Mañana agregamos carbohidratos complejos y proteína para que llegues con energía a entrenar sin fatiga.`;
  }

  // Scale meal calories proportionally to target
  const splits = [
    { type: 'breakfast' as const, label: 'Desayuno', share: 0.24 },
    { type: 'lunch' as const, label: 'Almuerzo', share: 0.35 },
    { type: 'snack' as const, label: 'Merienda', share: 0.14 },
    { type: 'dinner' as const, label: 'Cena', share: 0.27 },
  ];

  const templates = hasSurplus
    ? [
        {
          title: 'Omelette de claras y huevo con espinaca y pan integral',
          description: 'Alta saciedad y proteína limpia para arrancar liviano tras el superávit de hoy.',
          ingredients: ['2 huevos + 3 claras', '1 taza de espinaca y tomate', '1 rebanada de pan integral', 'Café o té sin azúcar'],
          tip: 'Toma 500 ml de agua al despertar para mejorar digestión e hidratación.',
        },
        {
          title: 'Bowl de pollo a la plancha, quinoa moderada y ensalada verde',
          description: 'Proteína alta y fibra abundante para estabilizar la glucosa en la tarde.',
          ingredients: ['190 g pechuga de pollo', '100 g quinoa cocida', 'Mix verde, pepino y limón', '1 cdta aceite de oliva'],
          tip: 'Come primero las verduras para aumentar la sensación de saciedad.',
        },
        {
          title: 'Yogurt griego natural con frutos rojos y chía',
          description: 'Snack ligero, fresco y rico en proteína sin exceso de azúcares.',
          ingredients: ['180 g yogurt griego natural', '80 g arándanos o frutillas', '1 cdta semillas de chía'],
          tip: 'Ideal 90 minutos antes de entrenar o a media tarde.',
        },
        {
          title: 'Salmón o pescado blanco al horno con brócoli y zapallo asado',
          description: 'Cena ligera, antiinflamatoria y fácil de digerir para cerrar el día en balance.',
          ingredients: ['180 g merluza o salmón', '1 taza brócoli al vapor', '150 g zapallo/calabaza asada', 'Limón y especias'],
          tip: 'Cenar 2 horas antes de dormir optimiza la recuperación nocturna.',
        },
      ]
    : [
        {
          title: 'Avena proteica con plátano, canela y yogurt griego',
          description: 'Energía sostenida y proteína de calidad para rendir desde temprano.',
          ingredients: ['55 g avena tradicional', '150 g yogurt griego o 1 scoop whey', '1/2 plátano en rodajas', '10 g almendras'],
          tip: 'Puedes dejarla preparada la noche anterior (overnight oats).',
        },
        {
          title: 'Pechuga de pollo o carne magra con arroz y palta',
          description: 'Plato clásico de rendimiento deportivo con macros balanceados.',
          ingredients: ['180 g pollo o lomo magro', '160 g arroz cocido', '1/2 palta', 'Ensalada de tomate y pepino'],
          tip: 'Ideal como comida principal en días de entrenamiento de fuerza.',
        },
        {
          title: 'Tostadas integrales con queso fresco o pavo y fruta',
          description: 'Merienda práctica que mantiene tu ingesta proteica constante.',
          ingredients: ['2 tostadas integrales', '80 g pechuga de pavo o queso fresco', '1 manzana o pera'],
          tip: 'Acompaña con agua o infusión para evitar picoteo nocturno.',
        },
        {
          title: 'Salteado de pavo o huevos con verduras y papa horneada',
          description: 'Cena completa y saciante para recargar glucógeno y reparar fibras musculares.',
          ingredients: ['170 g pavo o 3 huevos', '180 g papa al horno', 'Pimentón, zapallo italiano y cebolla', '1 cdta aceite de oliva'],
          tip: 'Condimenta con cúrcuma, ajo y pimienta para más sabor sin calorías extra.',
        },
      ];

  const meals: PlannedMeal[] = splits.map((s, idx) => ({
    meal_type: s.type,
    label: s.label,
    title: templates[idx].title,
    description: templates[idx].description,
    ingredients: templates[idx].ingredients,
    calories: Math.round(targets.daily_calories * s.share),
    protein_g: Math.round(targets.protein_g * s.share),
    carbs_g: Math.round(targets.carbs_g * s.share),
    fat_g: Math.round(targets.fat_g * s.share),
    tip: templates[idx].tip,
  }));

  return {
    target_calories: targets.daily_calories,
    target_protein_g: targets.protein_g,
    target_carbs_g: targets.carbs_g,
    target_fat_g: targets.fat_g,
    strategy_badge,
    adjustment_reason,
    meals,
    ai_mode: 'fallback',
  };
}

// ============================================================================
// 3. WORKOUT PLAN GENERATOR & DAY ADAPTER
// ============================================================================
export async function generateWorkoutPlanWithGemini(
  profile: ProfileRecord,
  recentSessions: WorkoutSessionRecord[],
): Promise<GeneratedWorkoutPlanAI> {
  const recentSummary =
    recentSessions.length > 0
      ? recentSessions
          .slice(0, 5)
          .map((s) => `- ${s.date}: ${s.day_name} (${s.duration_min} min, volumen ${Math.round(s.total_volume_kg)} kg)`)
          .join('\n')
      : 'Sin sesiones registradas aún.';

  const systemInstruction = `Eres KairoFit, entrenador personal certificado en hipertrofia, fuerza y pérdida de grasa.
Diseña un plan semanal de entrenamiento práctico, progresivo y adaptado al equipamiento disponible.
Responde SIEMPRE en JSON estricto con este formato:
{
  "title": "Nombre del programa (ej. Torso-Pierna 4 Días Fuerza + Hipertrofia)",
  "summary": "Explicación breve de 2 frases sobre la estructura y sobrecarga progresiva.",
  "days": [
    {
      "id": "day-1",
      "day_number": 1,
      "name": "Torso A (Empuje + Espalda)",
      "focus": "Pecho, espalda y hombros",
      "estimated_minutes": 50,
      "exercises": [
        {
          "id": "d1-ex1",
          "name": "Press de banca con mancuernas",
          "muscle_group": "Pecho",
          "sets": 4,
          "reps": "8-10",
          "rest_sec": 90,
          "suggested_weight_kg": 20,
          "notes": "Baja controlado en 2 segundos"
        }
      ]
    }
  ]
}
Genera exactamente ${profile.training_days_per_week} días, con 5 ejercicios bien seleccionados por día.`;

  const prompt = `Perfil del usuario:
- Edad: ${profile.age}, Peso: ${profile.weight_kg} kg, Altura: ${profile.height_cm} cm
- Objetivo: ${goalLabel(profile.goal)}
- Días de entrenamiento por semana: ${profile.training_days_per_week}
- Equipamiento: ${equipmentLabel(profile.equipment)}
- Sesiones recientes:
${recentSummary}

Crea un plan semanal optimizado en español.`;

  const aiResult = await generateJsonWithGemini<Omit<GeneratedWorkoutPlanAI, 'ai_mode'>>(systemInstruction, prompt);
  if (aiResult && Array.isArray(aiResult.days) && aiResult.days.length > 0) {
    return {
      title: aiResult.title || 'Plan Personalizado KairoFit',
      summary: aiResult.summary || 'Rutina estructurada para progresar semana a semana.',
      days: aiResult.days,
      ai_mode: 'gemini',
    };
  }

  return fallbackWorkoutPlan(profile);
}

function fallbackWorkoutPlan(profile: ProfileRecord): GeneratedWorkoutPlanAI {
  const isBodyweight = profile.equipment === 'bodyweight';
  const isHome = profile.equipment === 'home_dumbbells';
  const daysCount = Math.max(2, Math.min(6, profile.training_days_per_week || 4));

  const baseDays: WorkoutDayPlan[] = [
    {
      id: 'day-1',
      day_number: 1,
      name: 'Torso A — Empuje y Tracción',
      focus: 'Pecho, espalda, hombros y brazos',
      estimated_minutes: 50,
      exercises: [
        {
          id: 'd1-ex1',
          name: isBodyweight ? 'Flexiones declinadas' : 'Press de pecho con mancuernas',
          muscle_group: 'Pecho',
          sets: 4,
          reps: isBodyweight ? '10-15' : '8-10',
          rest_sec: 90,
          suggested_weight_kg: isBodyweight ? 0 : 18,
          notes: 'Controla la bajada 2 segundos y empuja explosivo.',
        },
        {
          id: 'd1-ex2',
          name: isBodyweight ? 'Remo invertido en mesa/barra' : isHome ? 'Remo a un brazo con mancuerna' : 'Jalón al pecho en polea',
          muscle_group: 'Espalda',
          sets: 4,
          reps: '10-12',
          rest_sec: 90,
          suggested_weight_kg: isBodyweight ? 0 : isHome ? 18 : 45,
          notes: 'Lleva los codos hacia las costillas apretando escápulas.',
        },
        {
          id: 'd1-ex3',
          name: isBodyweight ? 'Flexiones en pica (hombros)' : 'Press militar sentado con mancuernas',
          muscle_group: 'Hombros',
          sets: 3,
          reps: '10-12',
          rest_sec: 75,
          suggested_weight_kg: isBodyweight ? 0 : 12,
          notes: 'Abdomen firme sin arquear la zona lumbar.',
        },
        {
          id: 'd1-ex4',
          name: isBodyweight ? 'Fondos entre bancos' : 'Elevaciones laterales con mancuernas',
          muscle_group: 'Hombros',
          sets: 3,
          reps: '12-15',
          rest_sec: 60,
          suggested_weight_kg: isBodyweight ? 0 : 8,
          notes: 'Sube hasta la línea del hombro con codos levemente flexionados.',
        },
        {
          id: 'd1-ex5',
          name: isBodyweight ? 'Plancha abdominal con toque de hombro' : 'Curl de bíceps alterno + Extensión tríceps',
          muscle_group: 'Brazos / Core',
          sets: 3,
          reps: '12',
          rest_sec: 60,
          suggested_weight_kg: isBodyweight ? 0 : 10,
          notes: 'Sin balancear el tronco.',
        },
      ],
    },
    {
      id: 'day-2',
      day_number: 2,
      name: 'Pierna A — Cuádriceps y Glúteo',
      focus: 'Tren inferior completo y core',
      estimated_minutes: 50,
      exercises: [
        {
          id: 'd2-ex1',
          name: isBodyweight ? 'Sentadilla búlgara' : isHome ? 'Sentadilla copa con mancuerna' : 'Sentadilla libre o en Multipower',
          muscle_group: 'Cuádriceps',
          sets: 4,
          reps: '8-10',
          rest_sec: 120,
          suggested_weight_kg: isBodyweight ? 0 : isHome ? 22 : 55,
          notes: 'Rodillas alineadas con la punta del pie, baja profundo.',
        },
        {
          id: 'd2-ex2',
          name: isBodyweight ? 'Puente de glúteo a una pierna' : 'Peso muerto rumano con mancuernas',
          muscle_group: 'Isquiotibiales / Glúteo',
          sets: 4,
          reps: '10-12',
          rest_sec: 90,
          suggested_weight_kg: isBodyweight ? 0 : 20,
          notes: 'Empuja la cadera hacia atrás manteniendo espalda neutra.',
        },
        {
          id: 'd2-ex3',
          name: 'Zancadas caminando o estáticas',
          muscle_group: 'Piernas',
          sets: 3,
          reps: '10 por pierna',
          rest_sec: 75,
          suggested_weight_kg: isBodyweight ? 0 : 12,
          notes: 'Paso estable y torso erguido.',
        },
        {
          id: 'd2-ex4',
          name: 'Elevación de talones de pie',
          muscle_group: 'Gemelos',
          sets: 3,
          reps: '15-20',
          rest_sec: 45,
          suggested_weight_kg: isBodyweight ? 0 : 16,
          notes: 'Pausa de 1 segundo arriba en máxima contracción.',
        },
        {
          id: 'd2-ex5',
          name: 'Dead bug / Crunch controlado',
          muscle_group: 'Core',
          sets: 3,
          reps: '12-15',
          rest_sec: 45,
          suggested_weight_kg: 0,
          notes: 'Mantén la zona lumbar pegada al suelo.',
        },
      ],
    },
    {
      id: 'day-3',
      day_number: 3,
      name: 'Torso B — Hipertrofia y Espalda',
      focus: 'Espalda densa, pecho inclinado y brazos',
      estimated_minutes: 45,
      exercises: [
        {
          id: 'd3-ex1',
          name: isBodyweight ? 'Dominadas australianas' : isHome ? 'Remo inclinado con mancuernas' : 'Remo sentado en polea baja',
          muscle_group: 'Espalda',
          sets: 4,
          reps: '10-12',
          rest_sec: 90,
          suggested_weight_kg: isBodyweight ? 0 : isHome ? 16 : 45,
          notes: 'Pecho arriba y retracción escapular limpia.',
        },
        {
          id: 'd3-ex2',
          name: isBodyweight ? 'Flexiones inclinadas pausa 2s' : 'Press inclinado con mancuernas',
          muscle_group: 'Pecho superior',
          sets: 4,
          reps: '10-12',
          rest_sec: 90,
          suggested_weight_kg: isBodyweight ? 0 : 16,
          notes: 'Banco a 30 grados para enfatizar haz clavicular.',
        },
        {
          id: 'd3-ex3',
          name: isBodyweight ? 'Superman / Facepull con banda' : 'Facepull en polea o pájaros con mancuernas',
          muscle_group: 'Deltoide posterior',
          sets: 3,
          reps: '15',
          rest_sec: 60,
          suggested_weight_kg: isBodyweight ? 0 : 10,
          notes: 'Clave para postura y salud de hombros.',
        },
        {
          id: 'd3-ex4',
          name: isBodyweight ? 'Flexiones diamante' : 'Extensión de tríceps sobre cabeza',
          muscle_group: 'Tríceps',
          sets: 3,
          reps: '12',
          rest_sec: 60,
          suggested_weight_kg: isBodyweight ? 0 : 14,
          notes: 'Estiramiento completo antes de extender.',
        },
        {
          id: 'd3-ex5',
          name: isBodyweight ? 'Plancha lateral' : 'Curl martillo con mancuernas',
          muscle_group: 'Bíceps / Core',
          sets: 3,
          reps: '12',
          rest_sec: 60,
          suggested_weight_kg: isBodyweight ? 0 : 12,
          notes: 'Controla el descenso.',
        },
      ],
    },
    {
      id: 'day-4',
      day_number: 4,
      name: 'Pierna B + Acondicionamiento',
      focus: 'Glúteo, posterior y gasto calórico',
      estimated_minutes: 45,
      exercises: [
        {
          id: 'd4-ex1',
          name: isBodyweight ? 'Hip thrust en sillón/banco' : 'Hip thrust con barra o mancuerna',
          muscle_group: 'Glúteo',
          sets: 4,
          reps: '10-12',
          rest_sec: 90,
          suggested_weight_kg: isBodyweight ? 0 : 40,
          notes: 'Aprieta glúteos 1 segundo en la parte alta.',
        },
        {
          id: 'd4-ex2',
          name: isBodyweight ? 'Sentadilla sumo con pausa' : isHome ? 'Sentadilla sumo con mancuerna' : 'Prensa de piernas',
          muscle_group: 'Cuádriceps / Aductores',
          sets: 4,
          reps: '12',
          rest_sec: 90,
          suggested_weight_kg: isBodyweight ? 0 : isHome ? 24 : 90,
          notes: 'Empuja con toda la planta del pie.',
        },
        {
          id: 'd4-ex3',
          name: isBodyweight ? 'Step-ups en banco' : 'Curl femoral tumbado o con mancuerna',
          muscle_group: 'Isquiotibiales',
          sets: 3,
          reps: '12-15',
          rest_sec: 60,
          suggested_weight_kg: isBodyweight ? 0 : 25,
          notes: 'Movimiento fluido sin tirones.',
        },
        {
          id: 'd4-ex4',
          name: 'Caminata del granjero o plancha frontal',
          muscle_group: 'Core / Estabilidad',
          sets: 3,
          reps: '40 seg',
          rest_sec: 60,
          suggested_weight_kg: isBodyweight ? 0 : 18,
          notes: 'Hombros atrás y respiración controlada.',
        },
        {
          id: 'd4-ex5',
          name: 'Finisher metabólico (caminata inclinada o jumping jacks)',
          muscle_group: 'Cardio',
          sets: 1,
          reps: '10 min',
          rest_sec: 0,
          suggested_weight_kg: 0,
          notes: 'Ritmo moderado (zona 2) para acelerar recuperación y gasto.',
        },
      ],
    },
  ];

  const selectedDays: WorkoutDayPlan[] = [];
  for (let i = 0; i < daysCount; i++) {
    const template = baseDays[i % baseDays.length];
    selectedDays.push({
      ...template,
      id: `day-${i + 1}`,
      day_number: i + 1,
      name: i >= baseDays.length ? `Día ${i + 1} — Full Body Metabólico` : template.name,
    });
  }

  return {
    title: `Plan KairoFit ${daysCount} Días (${profile.equipment === 'gym' ? 'Gimnasio' : profile.equipment === 'home_dumbbells' ? 'Casa con Mancuernas' : 'Peso Corporal'})`,
    summary: `Rutina diseñada para ${goalLabel(profile.goal).toLowerCase()}. Registra tus series y pesos para aplicar sobrecarga progresiva cada semana.`,
    days: selectedDays,
    ai_mode: 'fallback',
  };
}

export async function adaptWorkoutDayWithGemini(
  profile: ProfileRecord,
  day: WorkoutDayPlan,
  userRequest: string,
): Promise<{ day: WorkoutDayPlan; note: string; ai_mode: 'gemini' | 'fallback' }> {
  const systemInstruction = `Eres KairoFit, entrenador personal. Adapta el día de entrenamiento actual según la petición del usuario (tiempo limitado, molestia física, falta de equipo, etc.).
Responde SIEMPRE en JSON estricto:
{
  "note": "Explicación corta de qué cambiaste",
  "day": {
    "id": "${day.id}",
    "day_number": ${day.day_number},
    "name": "Nombre adaptado",
    "focus": "Enfoque",
    "estimated_minutes": 30,
    "exercises": [
      { "id": "ex-1", "name": "...", "muscle_group": "...", "sets": 3, "reps": "10-12", "rest_sec": 60, "suggested_weight_kg": 15, "notes": "..." }
    ]
  }
}`;

  const prompt = `Equipamiento del usuario: ${equipmentLabel(profile.equipment)}
Rutina actual: ${JSON.stringify(day)}
Petición del usuario: "${userRequest}"`;

  const aiResult = await generateJsonWithGemini<{ note: string; day: WorkoutDayPlan }>(systemInstruction, prompt);
  if (aiResult && aiResult.day && Array.isArray(aiResult.day.exercises) && aiResult.day.exercises.length > 0) {
    return {
      day: { ...aiResult.day, id: day.id, day_number: day.day_number },
      note: aiResult.note || 'Día adaptado por Gemini.',
      ai_mode: 'gemini',
    };
  }

  // Fallback adaptation: condense sets and rest if user mentions time, or swap to low-impact
  const wantsShort = /20|25|30|corto|rápido|rapido|tiempo|prisa/i.test(userRequest);
  const adaptedExercises = wantsShort
    ? day.exercises.slice(0, 4).map((ex) => ({
        ...ex,
        sets: Math.max(2, ex.sets - 1),
        rest_sec: Math.min(60, ex.rest_sec),
        notes: `${ex.notes || ''} (Versión exprés en superserie)`.trim(),
      }))
    : day.exercises.map((ex) => ({
        ...ex,
        sets: 3,
        reps: '12-15',
        suggested_weight_kg: ex.suggested_weight_kg ? Math.round(ex.suggested_weight_kg * 0.8) : 0,
        notes: `Adaptado a: "${userRequest}". Prioriza rango sin molestias.`,
      }));

  return {
    day: {
      ...day,
      estimated_minutes: wantsShort ? 28 : Math.max(30, day.estimated_minutes - 10),
      exercises: adaptedExercises,
    },
    note: wantsShort
      ? 'Condensé la sesión a ~28 min reduciendo descansos y manteniendo los ejercicios clave.'
      : `Ajusté la intensidad y notas según tu indicación: "${userRequest}".`,
    ai_mode: 'fallback',
  };
}

// ============================================================================
// 4. 24/7 CONTEXT-AWARE GEMINI COACH CHAT
// ============================================================================
export async function chatWithGeminiCoach(
  profile: ProfileRecord,
  liveContext: {
    todayDate: string;
    tomorrowDate: string;
    todayMeals: MealLogRecord[];
    todayTotals: DailyTotals;
    tomorrowPlanSummary: string;
    recentWorkoutsSummary: string;
  },
  history: ChatMessageRecord[],
  userMessage: string,
): Promise<CoachChatReplyAI> {
  const systemInstruction = `Eres KairoFit, el coach personal 24/7 de nutrición y entrenamiento del usuario (impulsado por Gemini).
Hablas en español cercano, motivador, claro y basado en evidencia. Conoces TODO el historial real del usuario que se incluye en el contexto.
PODER ESPECIAL — REGISTRO AUTOMÁTICO DESDE EL CHAT:
- Si el usuario te cuenta que YA comió o bebió algo hoy (ej. "en la mañana comí dos panes con palta y huevo", "almorcé pollo con arroz", "me tomé un café con leche", "desayuné..."), DEBES extraer cada comida dentro de "logged_meals" con su meal_type exacto ("breakfast" para desayuno/mañana, "lunch" para almuerzo, "snack" para colación/media mañana/tarde, "dinner" para once/cena) y sus calorías/macros realistas.
- Si el usuario solo PREGUNTA o pide ideas (ej. "¿puedo comer palta?", "¿qué desayuno mañana?"), deja "logged_meals": [].
- Si el usuario menciona su peso de hoy (ej. "hoy pesé 81.5 kg"), inclúyelo en "logged_weight_kg". Si no, pon null.
- Si el usuario te indica una alergia o regla digestiva nueva (ej. "soy alérgica a los champiñones", "no puedo comer mantequilla de maní antes de entrenar"), inclúyela brevemente en "new_allergy_or_rule". Si no, pon null.
- Sé conciso y accionable (máximo 2-3 párrafos cortos). Nunca digas que registraste algo si "logged_meals" está vacío.
Responde SIEMPRE en JSON estricto:
{
  "reply": "Tu respuesta natural y útil en español (si registraste comidas, menciona brevemente las kcal/proteína sumadas)",
  "quick_replies": ["Sugerencia corta 1", "Sugerencia corta 2", "Sugerencia corta 3"],
  "suggested_action": { "type": "none" | "rebalance_tomorrow" | "regenerate_workout", "label": "Texto del botón si aplica" },
  "logged_meals": [
    {
      "meal_type": "breakfast",
      "title": "Dos panes con palta y huevo",
      "items": [
        { "name": "Pan", "portion": "2 unidades", "calories": 240, "protein_g": 8, "carbs_g": 46, "fat_g": 2 }
      ],
      "calories": 520,
      "protein_g": 21,
      "carbs_g": 48,
      "fat_g": 27,
      "ai_notes": "Comentario breve"
    }
  ],
  "logged_weight_kg": null,
  "new_allergy_or_rule": null
}`;

  const mealsText =
    liveContext.todayMeals.length > 0
      ? liveContext.todayMeals.map((m) => `${m.meal_type}: ${m.title} (${m.calories} kcal, ${m.protein_g}g P)`).join('; ')
      : 'Ninguna registrada hoy';

  const conversationHistory = history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'Usuario' : 'KairoFit'}: ${m.content}`)
    .join('\n');

  const prompt = `=== CONTEXTO VIVO DEL USUARIO ===
${buildProfileConstraintsBlock(profile)}
Hoy (${liveContext.todayDate}) consumido: ${liveContext.todayTotals.calories} kcal (${liveContext.todayTotals.protein_g}g P, ${liveContext.todayTotals.carbs_g}g C, ${liveContext.todayTotals.fat_g}g G). Delta: ${liveContext.todayTotals.delta_calories} kcal.
Comidas de hoy: ${mealsText}
Plan actual de mañana (${liveContext.tomorrowDate}): ${liveContext.tomorrowPlanSummary}
Entrenamientos y actividades recientes: ${liveContext.recentWorkoutsSummary}

=== HISTORIAL RECIENTE ===
${conversationHistory || '(Inicio de conversación)'}

=== MENSAJE ACTUAL DEL USUARIO ===
${userMessage}`;

  const aiResult = await generateJsonWithGemini<Omit<CoachChatReplyAI, 'ai_mode'>>(systemInstruction, prompt);
  if (aiResult && aiResult.reply) {
    const validMeals: ChatLoggedMealAI[] = Array.isArray(aiResult.logged_meals)
      ? aiResult.logged_meals
          .filter((m) => m && typeof m.title === 'string' && typeof m.calories === 'number' && m.calories > 0)
          .map((m) => ({
            meal_type:
              m.meal_type === 'breakfast' ||
              m.meal_type === 'lunch' ||
              m.meal_type === 'snack' ||
              m.meal_type === 'dinner'
                ? m.meal_type
                : 'snack',
            title: m.title.trim(),
            items: Array.isArray(m.items) ? m.items : [],
            calories: Math.max(15, Math.round(m.calories)),
            protein_g: Math.max(0, Math.round(m.protein_g || 0)),
            carbs_g: Math.max(0, Math.round(m.carbs_g || 0)),
            fat_g: Math.max(0, Math.round(m.fat_g || 0)),
            ai_notes: m.ai_notes || 'Registrado automáticamente desde el chat con Coach Gemini.',
          }))
      : [];

    const validWeight =
      typeof aiResult.logged_weight_kg === 'number' &&
      aiResult.logged_weight_kg >= 35 &&
      aiResult.logged_weight_kg <= 250
        ? Number(aiResult.logged_weight_kg.toFixed(1))
        : null;

    const validRule =
      typeof aiResult.new_allergy_or_rule === 'string' && aiResult.new_allergy_or_rule.trim().length >= 3
        ? aiResult.new_allergy_or_rule.trim()
        : null;

    return {
      reply: aiResult.reply,
      quick_replies: Array.isArray(aiResult.quick_replies) ? aiResult.quick_replies.slice(0, 3) : [],
      suggested_action: aiResult.suggested_action,
      logged_meals: validMeals,
      logged_weight_kg: validWeight,
      new_allergy_or_rule: validRule,
      ai_mode: 'gemini',
    };
  }

  return fallbackCoachReply(profile, liveContext, userMessage);
}

function fallbackCoachReply(
  profile: ProfileRecord,
  liveContext: {
    todayTotals: DailyTotals;
    tomorrowPlanSummary: string;
    recentWorkoutsSummary: string;
  },
  userMessage: string,
): CoachChatReplyAI {
  const lower = userMessage.toLowerCase();
  const remainingKcal = Math.max(0, profile.daily_calories - liveContext.todayTotals.calories);
  const remainingProtein = Math.max(0, profile.protein_g - liveContext.todayTotals.protein_g);

  // Detect meal logging statements in fallback mode too (not questions)
  const looksLikeMealReport =
    !lower.includes('?') &&
    /\b(com[ií]|desayun[eé]|almorc[eé]|cen[eé]|tom[eé]|me com[ií]|me tom[eé])\b/.test(lower);
  if (looksLikeMealReport) {
    let mealType: MealLogRecord['meal_type'] = 'lunch';
    if (/mañana|desayun/.test(lower)) mealType = 'breakfast';
    else if (/once|noche|cen/.test(lower)) mealType = 'dinner';
    else if (/colaci[oó]n|merienda|caf[eé]|snack|puñado/.test(lower)) mealType = 'snack';

    const parsed = fallbackAnalyzeMeal(userMessage, mealType);
    return {
      reply: `¡Listo! Ya registré "${parsed.title}" en tu pestaña de Hoy (${parsed.calories} kcal · ${parsed.protein_g}g P · ${parsed.carbs_g}g C · ${parsed.fat_g}g G) y actualicé tu balance diario.`,
      quick_replies: ['¿Qué me recomiendas para la próxima comida?', '¿Cómo voy con mis macros hoy?', 'Ajustar mi menú de mañana'],
      suggested_action: { type: 'none' },
      logged_meals: [
        {
          meal_type: mealType,
          title: parsed.title,
          items: parsed.items,
          calories: parsed.calories,
          protein_g: parsed.protein_g,
          carbs_g: parsed.carbs_g,
          fat_g: parsed.fat_g,
          ai_notes: parsed.ai_notes,
        },
      ],
      ai_mode: 'fallback',
    };
  }

  if (/mañana|rebalance|exceso|comí mucho|comi mucho|compensar|pizza|hamburguesa|completo/.test(lower)) {
    return {
      reply: `Llevas ${liveContext.todayTotals.calories} kcal de tu meta de ${profile.daily_calories} kcal hoy. Lo más efectivo no es hacer dietas extremas, sino ajustar mañana suavemente priorizando proteína magra (${profile.protein_g} g) y verduras con fibra.\n\nSi quieres, puedo recalcular tu menú de mañana ahora mismo con un toque.`,
      quick_replies: ['Recalcular menú de mañana', '¿Qué ceno hoy liviano?', '¿Hago cardio extra mañana?'],
      suggested_action: {
        type: 'rebalance_tomorrow',
        label: 'Recalcular menú de mañana ahora',
      },
      ai_mode: 'fallback',
    };
  }

  if (/entreno|rutina|gimnasio|peso|músculo|musculo|ejercicio|pierna|pecho/.test(lower)) {
    return {
      reply: `Tu plan está configurado para ${profile.training_days_per_week} días/semana (${equipmentLabel(profile.equipment).toLowerCase()}). Última actividad: ${liveContext.recentWorkoutsSummary}.\n\nPara progresar esta semana, intenta sumar 1 repetición o +2.5 kg en tu primer ejercicio compuesto manteniendo buena técnica.`,
      quick_replies: ['Regenerar mi rutina semanal', 'Solo tengo 30 min hoy', '¿Cuánta proteína post-entreno?'],
      suggested_action: {
        type: 'regenerate_workout',
        label: 'Regenerar plan de entrenamiento',
      },
      ai_mode: 'fallback',
    };
  }

  return {
    reply: `Hoy llevas ${liveContext.todayTotals.calories} kcal y ${liveContext.todayTotals.protein_g} g de proteína. Te quedan aproximadamente ${remainingKcal} kcal y ${remainingProtein} g de proteína para cerrar el día en objetivo.\n\nTe recomiendo una comida con buena fuente proteica (pollo, huevos, pescado o yogurt griego) + vegetales. ¿Quieres que ajustemos tu menú de mañana o revisemos tu rutina?`,
    quick_replies: ['¿Qué puedo comer hoy?', 'Ajustar mi menú de mañana', 'Revisar mi rutina de entreno'],
    suggested_action: { type: 'none' },
    ai_mode: 'fallback',
  };
}

// ============================================================================
// 5. REAL-TIME NEXT MEAL TODAY RECOMMENDATION (ONCE / REST OF TODAY)
// ============================================================================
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

export interface NextMealTodayAI {
  slot_label: string;
  strategy: string;
  remaining_calories: number;
  remaining_protein_g: number;
  options: QuickMealOption[];
  ai_mode: 'gemini' | 'fallback';
}

export async function recommendNextMealTodayWithGemini(
  profile: ProfileRecord,
  todayMeals: MealLogRecord[],
  todayTotals: DailyTotals,
  nextMealSlot: string,
  trainsLaterToday: boolean,
  recentActivities: ActivityLogRecord[],
): Promise<NextMealTodayAI> {
  const remaining_calories = Math.max(180, profile.daily_calories - todayTotals.calories);
  const remaining_protein_g = Math.max(20, profile.protein_g - todayTotals.protein_g);

  const mealsText =
    todayMeals.length > 0
      ? todayMeals
          .map((m) => `- [${m.meal_type}] ${m.title}: ${m.calories} kcal (P:${m.protein_g}g, C:${m.carbs_g}g, G:${m.fat_g}g)`)
          .join('\n')
      : 'Ninguna comida registrada aún hoy.';

  const activitiesText =
    recentActivities.length > 0
      ? recentActivities
          .slice(0, 3)
          .map((a) => `${a.date}: ${a.title}${a.distance_km ? ` (${a.distance_km} km)` : ''} — sensación: ${a.effort_level} ${a.feeling_notes}`)
          .join('\n')
      : 'Sin actividades externas recientes.';

  const systemInstruction = `Eres KairoFit, coach nutricional en tiempo real.
Con base en lo que el usuario YA comió hoy y sus macros restantes, diseña exactamente 3 opciones prácticas para su próxima comida de HOY ("${nextMealSlot}").
Reglas CRÍTICAS:
- Respeta AL 100% sus alergias, descartes y reglas digestivas (NUNCA incluyas alimentos prohibidos ni grasas densas/mantequilla de maní si entrena después).
- Si entrena más tarde hoy (pre-entreno), prioriza proteína magra de rápida digestión + carbohidrato limpio + MUY baja grasa para evitar pesadez o reflujo.
- Si NO entrena hoy y ya consumió muchos carbohidratos/grasas, prioriza proteína magra alta y pocas calorías para cerrar el día en déficit.
Responde SIEMPRE en JSON estricto:
{
  "strategy": "Explicación clara de 2 frases sobre qué falta cubrir hoy y por qué propones estas 3 opciones.",
  "options": [
    {
      "title": "Nombre atractivo y claro",
      "prep_time": "5 min",
      "ingredients": ["ingrediente con porción exacta"],
      "calories": 260,
      "protein_g": 30,
      "carbs_g": 15,
      "fat_g": 6,
      "why_it_fits": "1 frase explicando por qué encaja con hoy y su digestión"
    }
  ]
}`;

  const prompt = `${buildProfileConstraintsBlock(profile)}

Comidas registradas HOY hasta ahora:
${mealsText}
Total acumulado hoy: ${todayTotals.calories} kcal (P:${todayTotals.protein_g}g / C:${todayTotals.carbs_g}g / G:${todayTotals.fat_g}g)
Restante aproximado para cerrar hoy: ~${remaining_calories} kcal y ~${remaining_protein_g} g de proteína.
¿Entrena más tarde hoy?: ${trainsLaterToday ? 'SÍ (esta comida actúa como PRE-ENTRENO, debe ser liviana y de rápido vaciamiento gástrico)' : 'NO (día sin entreno posterior)'}
Actividades recientes:
${activitiesText}

Genera 3 opciones concretas para: ${nextMealSlot}.`;

  const aiResult = await generateJsonWithGemini<{
    strategy: string;
    options: QuickMealOption[];
  }>(systemInstruction, prompt);

  if (aiResult && Array.isArray(aiResult.options) && aiResult.options.length > 0) {
    return {
      slot_label: nextMealSlot,
      strategy: aiResult.strategy,
      remaining_calories,
      remaining_protein_g,
      options: aiResult.options.slice(0, 3),
      ai_mode: 'gemini',
    };
  }

  // Fallback smart options honoring pre-workout vs low-carb closing
  const options: QuickMealOption[] = trainsLaterToday
    ? [
        {
          title: 'Tostadas livianas con pavo y quesillo',
          prep_time: '3 min',
          ingredients: ['2 tostadas (sin gluten si aplica)', '4 láminas de pechuga de pavo asada', '1 lámina fina de quesillo', 'Infusión o té'],
          calories: 300,
          protein_g: 29,
          carbs_g: 30,
          fat_g: 6,
          why_it_fits: 'Energía limpia y muy baja en grasa para entrenar sin reflujo ni pesadez.',
        },
        {
          title: 'Yogurt proteico con plátano chico y canela',
          prep_time: '2 min',
          ingredients: ['1 pote yogurt alto en proteína sin azúcar', '1 plátano chico o 2 galletas de arroz', 'Canela al gusto'],
          calories: 270,
          protein_g: 22,
          carbs_g: 36,
          fat_g: 3,
          why_it_fits: 'Digestión rapidísima antes de fuerza o bicicleta.',
        },
        {
          title: 'Revuelto suave de claras y 1 huevo con tostada',
          prep_time: '5 min',
          ingredients: ['3 claras + 1 huevo entero', '1 tostada', 'Tomate picado y ciboulette'],
          calories: 265,
          protein_g: 26,
          carbs_g: 22,
          fat_g: 7,
          why_it_fits: 'Alta proteína biodisponible con carbohidrato justo para rendir.',
        },
      ]
    : [
        {
          title: 'Revuelto liviano de claras y 1 huevo',
          prep_time: '5 min',
          ingredients: ['3 claras + 1 huevo entero', 'Tomate picado o ciboulette', 'Té o infusión'],
          calories: 195,
          protein_g: 24,
          carbs_g: 4,
          fat_g: 7,
          why_it_fits: 'Cierra tu meta de proteína con mínimas calorías y digestión súper liviana.',
        },
        {
          title: 'Bowl frío de yogurt proteico con frutos rojos',
          prep_time: '2 min',
          ingredients: ['1 pote yogurt alto en proteína sin azúcar', '1/2 taza quesillo o 1 scoop proteína', 'Puñado chico de arándanos o frutillas'],
          calories: 240,
          protein_g: 32,
          carbs_g: 14,
          fat_g: 4,
          why_it_fits: 'Saciante, dulce y sin cocinar para cerrar el día en déficit.',
        },
        {
          title: 'Rollitos tibios de pechuga de pavo y quesillo',
          prep_time: '3 min',
          ingredients: ['4 láminas gruesas de pechuga de pavo', '1 lámina de quesillo o ricotta light', 'Infusión tibia'],
          calories: 220,
          protein_g: 30,
          carbs_g: 3,
          fat_g: 7,
          why_it_fits: 'Porción moderada y amable con el estómago para cerrar el día.',
        },
      ];

  return {
    slot_label: nextMealSlot,
    strategy: trainsLaterToday
      ? `Llevas ${todayTotals.calories} kcal y entrenas más tarde: priorizamos proteína magra + carbohidrato limpio y muy baja grasa para llegar con energía y sin pesadez.`
      : `Llevas ${todayTotals.calories} kcal y ${todayTotals.protein_g} g de proteína. Para cerrar hoy en objetivo, te conviene una comida alta en proteína magra y ligera en grasas/carbos.`,
    remaining_calories,
    remaining_protein_g,
    options,
    ai_mode: 'fallback',
  };
}

// ============================================================================
// 6. EMERGENCY POST-WORKOUT PROTOCOL ("SOS Llegué agotado/a del entreno")
// ============================================================================
export interface EmergencyProtocolAI {
  empathy_note: string;
  hydration_tip: string;
  options: QuickMealOption[];
  ai_mode: 'gemini' | 'fallback';
}

export async function generateEmergencyPostWorkoutWithGemini(
  profile: ProfileRecord,
  todayTotals: DailyTotals,
  userFeeling: string,
): Promise<EmergencyProtocolAI> {
  const systemInstruction = `Eres KairoFit. El usuario acaba de volver MUY agotado/a o drenado/a de entrenar (posiblemente de noche) y necesita un "Protocolo SOS Cortafuegos" para NO caer en comida chatarra (como una hamburguesa o delivery), pero tampoco acostarse sin recuperar.
Reglas CRÍTICAS:
- Máximo 3 minutos de preparación, CERO cocina compleja.
- 220–290 kcal aprox., 22–32 g de proteína, digestión liviana para dormir bien.
- Respeta 100% las alergias, descartes y reglas digestivas del usuario.
Responde SIEMPRE en JSON estricto:
{
  "empathy_note": "1-2 frases empáticas explicando fisiológicamente por qué siente ese bajón y que esta opción salva su déficit.",
  "hydration_tip": "1 consejo corto de hidratación/electrolitos.",
  "options": [
    {
      "title": "Opción express (ej. Sándwich salado express 2 min)",
      "prep_time": "2 min",
      "ingredients": ["ingrediente exacto"],
      "calories": 250,
      "protein_g": 26,
      "carbs_g": 22,
      "fat_g": 6,
      "why_it_fits": "Por qué calma el bajón sin caer en exceso"
    }
  ]
}`;

  const prompt = `${buildProfileConstraintsBlock(profile)}
Consumido hoy hasta ahora: ${todayTotals.calories} kcal (${todayTotals.protein_g}g P).
Cómo se siente ahora el usuario: "${userFeeling || 'Llegué muy agotado/a del entrenamiento y tengo mucha hambre'}"
Genera 3 opciones cortafuegos (<3 min) respetando estrictamente sus alergias y preferencias.`;

  const aiResult = await generateJsonWithGemini<Omit<EmergencyProtocolAI, 'ai_mode'>>(
    systemInstruction,
    prompt,
  );
  if (aiResult && Array.isArray(aiResult.options) && aiResult.options.length > 0) {
    return {
      empathy_note: aiResult.empathy_note,
      hydration_tip: aiResult.hydration_tip,
      options: aiResult.options.slice(0, 3),
      ai_mode: 'gemini',
    };
  }

  return {
    empathy_note:
      'Ese bajón post-entreno es glucógeno bajo y cansancio real, no falta de voluntad. Come una de estas opciones cortafuegos en menos de 3 minutos para recuperar músculo y dormir bien sin arruinar tu déficit.',
    hydration_tip:
      'Toma 400 ml de agua con una pizca de sal o electrolitos sin azúcar: a menudo el agotamiento nocturno post-entreno es deshidratación leve.',
    options: [
      {
        title: 'Sándwich expreso salado (2 min)',
        prep_time: '2 min',
        ingredients: ['1 rebanada pan (sin gluten si aplica) o 2 galletas de arroz', '3 láminas pechuga de pavo', '1 trozo de quesillo + pizca de sal'],
        calories: 245,
        protein_g: 25,
        carbs_g: 22,
        fat_g: 6,
        why_it_fits: 'Calma exactamente el antojo salado de hamburguesa con un tercio de las calorías.',
      },
      {
        title: 'Vía rápida dulce proteica (1 min)',
        prep_time: '1 min',
        ingredients: ['1 scoop proteína en polvo con agua fría o leche descremada', '1/2 plátano o 2 galletas de arroz'],
        calories: 230,
        protein_g: 26,
        carbs_g: 24,
        fat_g: 2,
        why_it_fits: 'Glucosa rápida + aminoácidos inmediatos sin exigirle trabajo al estómago antes de dormir.',
      },
      {
        title: 'Bowl cremoso listo para abrir (1 min)',
        prep_time: '1 min',
        ingredients: ['1 pote yogurt alto en proteína sin azúcar', 'Puñado chico de arándanos o frutillas', 'Canela al gusto'],
        calories: 210,
        protein_g: 22,
        carbs_g: 18,
        fat_g: 4,
        why_it_fits: 'Textura cremosa y saciante en 60 segundos sin prender la cocina.',
      },
    ],
    ai_mode: 'fallback',
  };
}

// ============================================================================
// 7. INBODY REPORT VISION EXTRACTOR
// ============================================================================
export interface ExtractedInBodyAI {
  weight_kg: number | null;
  inbody_mme_kg: number | null;
  inbody_body_fat_pct: number | null;
  inbody_bmr_kcal: number | null;
  summary: string;
  ai_mode: 'gemini' | 'fallback';
}

export async function extractInBodyFromPhotoWithGemini(
  image: MealImageInput,
): Promise<ExtractedInBodyAI> {
  const systemInstruction = `Eres un especialista en composición corporal. Extrae con precisión los datos de una hoja de examen InBody (o báscula de bioimpedancia) desde la imagen.
Responde SIEMPRE en JSON estricto:
{
  "weight_kg": 82.4,
  "inbody_mme_kg": 31.2,
  "inbody_body_fat_pct": 28.5,
  "inbody_bmr_kcal": 1620,
  "summary": "Breve interpretación en 2 frases de su masa muscular y recomendación nutricional."
}
Si algún número no es legible en la imagen, pon null en ese campo.`;

  const prompt =
    'Lee esta imagen de resultado InBody y extrae: Peso (kg), Masa Muscular Esquelética / MME / SMM (kg), Porcentaje de Grasa Corporal / PBF (%), y Tasa Metabólica Basal / TMB / BMR (kcal).';

  const aiResult = await generateJsonWithGemini<Omit<ExtractedInBodyAI, 'ai_mode'>>(
    systemInstruction,
    prompt,
    image,
  );

  if (aiResult && (aiResult.weight_kg || aiResult.inbody_mme_kg || aiResult.inbody_body_fat_pct || aiResult.inbody_bmr_kcal)) {
    return {
      weight_kg: typeof aiResult.weight_kg === 'number' ? Number(aiResult.weight_kg.toFixed(1)) : null,
      inbody_mme_kg: typeof aiResult.inbody_mme_kg === 'number' ? Number(aiResult.inbody_mme_kg.toFixed(1)) : null,
      inbody_body_fat_pct:
        typeof aiResult.inbody_body_fat_pct === 'number'
          ? Number(aiResult.inbody_body_fat_pct.toFixed(1))
          : null,
      inbody_bmr_kcal: typeof aiResult.inbody_bmr_kcal === 'number' ? Math.round(aiResult.inbody_bmr_kcal) : null,
      summary: aiResult.summary || 'Datos InBody extraídos y aplicados a tus metas calóricas.',
      ai_mode: 'gemini',
    };
  }

  return {
    weight_kg: null,
    inbody_mme_kg: null,
    inbody_body_fat_pct: null,
    inbody_bmr_kcal: null,
    summary:
      'No se pudieron extraer números automáticamente (verifica que tu GEMINI_API_KEY esté activa o ingresa tus valores MME, % Grasa y TMB manualmente).',
    ai_mode: 'fallback',
  };
}

// ============================================================================
// 8. WORKOUT SCREENSHOT VISION EXTRACTOR (GYM APP / TRUECOACH / STRAVA / PHOTO)
// ============================================================================
export interface ExtractedWorkoutExercise {
  name: string;
  muscle_group: string;
  sets: number;
  reps: number;
  reps_label: string;
  weight_kg: number;
  notes?: string;
}

export interface ExtractedWorkoutPhotoAI {
  day_name: string;
  date: string | null;
  duration_min: number;
  estimated_calories_burned: number;
  distance_km: number | null;
  activity_category: 'gym_strength' | 'cycling' | 'running' | 'cardio' | 'mixed';
  exercises: ExtractedWorkoutExercise[];
  coach_feedback: string;
  nutrition_tip: string;
  ai_mode: 'gemini' | 'fallback';
}

export async function extractWorkoutFromPhotoWithGemini(
  profile: ProfileRecord,
  image: MealImageInput,
  userFeelingNote: string,
  effortLevel: string,
): Promise<ExtractedWorkoutPhotoAI> {
  const systemInstruction = `Eres KairoFit, entrenador personal y nutricionista deportivo con Gemini Vision.
Analizas capturas de pantalla de apps de entrenamiento (como TrueCoach, Strong, Hevy, Strava, Garmin, Apple Watch) o fotos de pizarras/rutinas de gimnasio.
Extrae TODOS los ejercicios visibles con sus series, repeticiones, pesos (si aparecen; si no aparecen, pon 0) y detalles (ej. "banda celeste", "superserie A").
Si es una captura de bicicleta o cardio (Strava/Garmin), extrae la distancia en km, duración y crea 1 ejercicio descriptivo del recorrido.
Responde SIEMPRE en JSON estricto:
{
  "day_name": "Nombre claro de la sesión (ej. Full Body — Pierna, Pecho y Espalda)",
  "date": "YYYY-MM-DD si aparece fecha visible en la captura, o null si no se distingue",
  "duration_min": 60,
  "estimated_calories_burned": 360,
  "distance_km": null,
  "activity_category": "gym_strength",
  "exercises": [
    {
      "name": "Split Squat",
      "muscle_group": "Cuádriceps / Glúteo",
      "sets": 3,
      "reps": 12,
      "reps_label": "10-12",
      "weight_kg": 0,
      "notes": "Superserie A"
    }
  ],
  "coach_feedback": "Comentario motivador de 1-2 frases evaluando el volumen y músculos trabajados.",
  "nutrition_tip": "Recomendación práctica de 1 frase sobre proteína/carbohidratos para recuperar esta sesión respetando las alergias y reglas del usuario."
}`;

  const prompt = `${buildProfileConstraintsBlock(profile)}
Sensación / esfuerzo reportado por el usuario: ${effortLevel}
Nota adicional del usuario: "${userFeelingNote || 'Sin nota adicional'}"
Extrae el entrenamiento completo de esta captura de pantalla y entrega feedback + tip de recuperación.`;

  const aiResult = await generateJsonWithGemini<Omit<ExtractedWorkoutPhotoAI, 'ai_mode'>>(
    systemInstruction,
    prompt,
    image,
  );

  if (aiResult && aiResult.day_name && Array.isArray(aiResult.exercises)) {
    return {
      day_name: aiResult.day_name,
      date:
        typeof aiResult.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(aiResult.date)
          ? aiResult.date
          : null,
      duration_min: Math.max(10, Math.min(360, Math.round(aiResult.duration_min || 55))),
      estimated_calories_burned: Math.max(
        50,
        Math.round(aiResult.estimated_calories_burned || 320),
      ),
      distance_km: typeof aiResult.distance_km === 'number' ? aiResult.distance_km : null,
      activity_category: aiResult.activity_category || 'gym_strength',
      exercises: aiResult.exercises.map((ex) => ({
        name: ex.name || 'Ejercicio',
        muscle_group: ex.muscle_group || 'General',
        sets: Math.max(1, Math.min(12, Math.round(ex.sets || 3))),
        reps: Math.max(1, Math.min(100, Math.round(ex.reps || 12))),
        reps_label: ex.reps_label || String(ex.reps || 12),
        weight_kg: Math.max(0, Number(ex.weight_kg || 0)),
        notes: ex.notes || '',
      })),
      coach_feedback:
        aiResult.coach_feedback || '¡Excelente sesión registrada automáticamente desde tu captura!',
      nutrition_tip:
        aiResult.nutrition_tip ||
        'Prioriza buena proteína magra y buena hidratación para acelerar tu recuperación.',
      ai_mode: 'gemini',
    };
  }

  return {
    day_name: 'Entrenamiento importado por captura',
    date: null,
    duration_min: 60,
    estimated_calories_burned: 340,
    distance_km: null,
    activity_category: 'gym_strength',
    exercises: [
      {
        name: 'Sesión registrada desde captura (modo demo)',
        muscle_group: 'Full Body',
        sets: 3,
        reps: 12,
        reps_label: '10-12',
        weight_kg: 0,
        notes: userFeelingNote || 'Verifica GEMINI_API_KEY para lectura automática completa',
      },
    ],
    coach_feedback:
      'Captura recibida. Con Gemini Vision activo se extraerán automáticamente todos los ejercicios, series y repeticiones.',
    nutrition_tip: 'Asegura tu cuota de proteína e hidratación post-entreno.',
    ai_mode: 'fallback',
  };
}

// ============================================================================
// 9. REAL PROGRESS INSIGHT (CROSSING MEALS + WORKOUTS + WEIGHT SCALE)
// ============================================================================
export interface ProgressAnalyticsSummary {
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
}

export interface ProgressInsightAI {
  headline: string;
  verdict: 'excellent' | 'on_track' | 'adjust_needed';
  analysis: string;
  action_items: string[];
  ai_mode: 'gemini' | 'fallback';
}

export async function generateProgressInsightWithGemini(
  profile: ProfileRecord,
  analytics: ProgressAnalyticsSummary,
  weightSummary: { start_kg: number; current_kg: number; target_kg: number; change_kg: number },
): Promise<ProgressInsightAI> {
  const systemInstruction = `Eres KairoFit, científico del deporte y nutricionista.
Analizas el progreso real de los últimos 7 días cruzando:
1. Comidas registradas (calorías y proteína)
2. Entrenamientos/bicicleta realizados y calorías quemadas
3. Balance energético estimado (~7.700 kcal = 1 kg de grasa) vs cambio real en la báscula
Sé honesto, claro, empático y práctico. Si hay pocos días registrados, anímalo a registrar más para mejorar la precisión.
Responde SIEMPRE en JSON estricto:
{
  "headline": "Titular corto de 4-8 palabras",
  "verdict": "excellent" | "on_track" | "adjust_needed",
  "analysis": "Análisis de 2-3 frases explicando cómo se conectan sus comidas, entrenos y peso actual.",
  "action_items": ["Acción concreta 1 para esta semana", "Acción concreta 2", "Acción concreta 3"]
}`;

  const prompt = `${buildProfileConstraintsBlock(profile)}

MÉTRICAS REALES DE LOS ÚLTIMOS 7 DÍAS:
- Días con comidas registradas: ${analytics.logged_days_count}/7
- Promedio calórico diario: ${analytics.avg_calories_in} kcal (Meta: ${profile.daily_calories} kcal)
- Promedio proteína diaria: ${analytics.avg_protein_g} g (Meta: ${profile.protein_g} g, cumplida ${analytics.protein_hit_days} días)
- Entrenamientos completados (7d): ${analytics.workouts_count_7d} (Meta semanal: ${profile.training_days_per_week})
- Gasto calórico entrenando (7d): ~${analytics.exercise_kcal_7d} kcal${analytics.cycling_km_7d > 0 ? ` (${analytics.cycling_km_7d} km bici/trote)` : ''}
- Balance calórico neto estimado (7d): ${analytics.net_calorie_balance_7d >= 0 ? '+' : ''}${analytics.net_calorie_balance_7d} kcal
- Cambio de grasa estimado por balance (7d): ${analytics.estimated_fat_change_kg_7d >= 0 ? '+' : ''}${analytics.estimated_fat_change_kg_7d} kg
- Consistencia global: ${analytics.adherence_score}/100
- Peso báscula: inicio ${weightSummary.start_kg} kg -> actual ${weightSummary.current_kg} kg (cambio ${weightSummary.change_kg >= 0 ? '+' : ''}${weightSummary.change_kg} kg) -> meta ${weightSummary.target_kg} kg.

Genera tu evaluación semanal personalizada.`;

  const aiResult = await generateJsonWithGemini<Omit<ProgressInsightAI, 'ai_mode'>>(
    systemInstruction,
    prompt,
  );
  if (aiResult && aiResult.headline && aiResult.analysis) {
    return {
      headline: aiResult.headline,
      verdict:
        aiResult.verdict === 'excellent' ||
        aiResult.verdict === 'on_track' ||
        aiResult.verdict === 'adjust_needed'
          ? aiResult.verdict
          : 'on_track',
      analysis: aiResult.analysis,
      action_items: Array.isArray(aiResult.action_items) ? aiResult.action_items.slice(0, 3) : [],
      ai_mode: 'gemini',
    };
  }

  return {
    headline:
      analytics.logged_days_count === 0
        ? 'Empieza a registrar comidas y entrenos'
        : analytics.adherence_score >= 75
          ? 'Excelente ritmo de recomposición y déficit'
          : 'Buen comienzo — afinemos consistencia',
    verdict:
      analytics.adherence_score >= 75
        ? 'excellent'
        : analytics.adherence_score >= 45
          ? 'on_track'
          : 'adjust_needed',
    analysis:
      analytics.logged_days_count === 0
        ? 'Aún no hay suficientes comidas registradas esta semana para proyectar tu cambio de grasa. Registra al menos 3 días y tus entrenos para que el cálculo refleje tu gasto real.'
        : `En los últimos 7 días promediaste ${analytics.avg_calories_in} kcal y ${analytics.avg_protein_g} g de proteína con ${analytics.workouts_count_7d} entrenamientos (~${analytics.exercise_kcal_7d} kcal quemadas). Eso equivale a un cambio estimado de ${analytics.estimated_fat_change_kg_7d >= 0 ? '+' : ''}${analytics.estimated_fat_change_kg_7d} kg de grasa esta semana.`,
    action_items: [
      `Apunta a cubrir al menos ${Math.round(profile.protein_g * 0.9)} g de proteína en cada día registrado.`,
      `Registra tus sesiones de fuerza y bicicleta (o sube la captura) para sumar su gasto real al balance.`,
      'Pésate 1 a 2 veces por semana en ayunas para comparar la báscula contra tu déficit estimado.',
    ],
    ai_mode: 'fallback',
  };
}
