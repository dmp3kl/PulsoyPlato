import { Platform, Share } from 'react-native';
import type {
  FavoriteMeal,
  MealItem,
  MealLog,
  MealType,
  Profile,
  Recipe,
  RecipeIngredientBreakdown,
  RecipeUnit,
} from '../types/api';
import { downloadBackupFile, pickBackupJsonFile } from './backupFile';

export interface SharedMealPayload {
  v: 1;
  app: 'pulso_y_plato';
  kind?: 'meal' | 'recipe';
  meal_type: MealType;
  title: string;
  calories: number;
  protein_g: number;
  carbs_g: number;
  fat_g: number;
  items: MealItem[];
  from?: string;
  servings?: number;
  total_weight_g?: number;
  ai_notes?: string;
  recipe_ingredients?: RecipeIngredientBreakdown[];
}

const MEAL_NAMES: Record<MealType, string> = {
  breakfast: 'Desayuno',
  lunch: 'Almuerzo',
  snack: 'Snack 1',
  snack2: 'Snack 2',
  dinner: 'Once / Cena',
  post_workout: 'SOS Post-Entreno',
};

// Pure-JS UTF-8 + Base64URL codec (works identically on Hermes Android, iOS, and Web)
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function utf8ToBytes(str: string): number[] {
  const encoded = encodeURIComponent(str);
  const bytes: number[] = [];
  for (let i = 0; i < encoded.length; i++) {
    if (encoded[i] === '%') {
      bytes.push(parseInt(encoded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(encoded.charCodeAt(i));
    }
  }
  return bytes;
}

function bytesToUtf8(bytes: number[]): string {
  let encoded = '';
  for (let i = 0; i < bytes.length; i++) {
    encoded += `%${bytes[i].toString(16).padStart(2, '0')}`;
  }
  return decodeURIComponent(encoded);
}

function encodeBase64Url(str: string): string {
  const bytes = utf8ToBytes(str);
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    const triple = (b0 << 16) | (b1 << 8) | b2;
    out += B64_CHARS[(triple >> 18) & 63];
    out += B64_CHARS[(triple >> 12) & 63];
    out += i + 1 < bytes.length ? B64_CHARS[(triple >> 6) & 63] : '';
    out += i + 2 < bytes.length ? B64_CHARS[triple & 63] : '';
  }
  return out.replace(/\+/g, '-').replace(/\//g, '_');
}

function decodeBase64Url(b64url: string): string {
  const cleaned = b64url.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '');
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const val = B64_CHARS.indexOf(cleaned[i]);
    if (val < 0) continue;
    buffer = (buffer << 6) | val;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 255);
    }
  }
  return bytesToUtf8(bytes);
}

export function buildSharedMealPayload(
  source: Pick<MealLog | FavoriteMeal, 'meal_type' | 'title' | 'calories' | 'protein_g' | 'carbs_g' | 'fat_g' | 'items'>,
  senderName?: string,
): SharedMealPayload {
  const items: MealItem[] =
    Array.isArray(source.items) && source.items.length > 0
      ? source.items
      : [
          {
            name: source.title,
            portion: '1 porción',
            calories: source.calories,
            protein_g: source.protein_g,
            carbs_g: source.carbs_g,
            fat_g: source.fat_g,
          },
        ];

  return {
    v: 1,
    app: 'pulso_y_plato',
    kind: 'meal',
    meal_type: source.meal_type,
    title: source.title.trim(),
    calories: Math.round(source.calories),
    protein_g: Math.round(source.protein_g),
    carbs_g: Math.round(source.carbs_g),
    fat_g: Math.round(source.fat_g),
    items,
    from: senderName?.trim().split(' ')[0] || undefined,
  };
}

export function buildSharedRecipePayload(recipe: Recipe, senderName?: string): SharedMealPayload {
  const items: MealItem[] = recipe.ingredients.map((i) => ({
    name: i.name,
    portion: i.portion_label,
    calories: Math.round(i.calories),
    protein_g: Number(i.protein_g.toFixed(1)),
    carbs_g: Number(i.carbs_g.toFixed(1)),
    fat_g: Number(i.fat_g.toFixed(1)),
  }));

  return {
    v: 1,
    app: 'pulso_y_plato',
    kind: 'recipe',
    meal_type: 'lunch',
    title: recipe.title.trim(),
    calories: Math.round(recipe.total_calories),
    protein_g: Number(recipe.total_protein_g.toFixed(1)),
    carbs_g: Number(recipe.total_carbs_g.toFixed(1)),
    fat_g: Number(recipe.total_fat_g.toFixed(1)),
    items,
    from: senderName?.trim().split(' ')[0] || undefined,
    servings: recipe.servings,
    total_weight_g: recipe.total_weight_g,
    ai_notes: recipe.ai_notes,
    recipe_ingredients: recipe.ingredients,
  };
}

export function formatWhatsAppShareMessage(payload: SharedMealPayload): string {
  const isRecipe = payload.kind === 'recipe';
  // Compact wire format to keep the WhatsApp share token short
  const compact: Record<string, unknown> = {
    v: 1,
    m: payload.meal_type,
    t: payload.title,
    k: payload.calories,
    p: payload.protein_g,
    c: payload.carbs_g,
    f: payload.fat_g,
    u: payload.from,
    i: payload.items.map((it) => [
      it.name,
      it.portion,
      Math.round(it.calories),
      isRecipe ? Number(it.protein_g.toFixed(1)) : Math.round(it.protein_g),
      isRecipe ? Number(it.carbs_g.toFixed(1)) : Math.round(it.carbs_g),
      isRecipe ? Number(it.fat_g.toFixed(1)) : Math.round(it.fat_g),
    ]),
  };

  if (isRecipe) {
    compact.r = 1;
    if (payload.servings) compact.s = payload.servings;
    if (payload.total_weight_g) compact.w = Math.round(payload.total_weight_g);
    if (payload.ai_notes) compact.n = payload.ai_notes;
    if (payload.recipe_ingredients && payload.recipe_ingredients.length > 0) {
      compact.ri = payload.recipe_ingredients.map((ing) => [
        ing.name,
        ing.amount,
        ing.unit,
        ing.portion_label,
        Math.round(ing.calories),
        Number(ing.protein_g.toFixed(1)),
        Number(ing.carbs_g.toFixed(1)),
        Number(ing.fat_g.toFixed(1)),
      ]);
      // Avoid duplicating the full ingredient list in both `i` and `ri`
      delete compact.i;
    }
  }

  const token = encodeBase64Url(JSON.stringify(compact));
  const itemsLines =
    payload.items.length > 1
      ? `\n${payload.items
          .slice(0, 12)
          .map((it) => `• ${it.name}${it.portion ? ` (${it.portion})` : ''} — ${it.calories} kcal`)
          .join('\n')}${payload.items.length > 12 ? `\n• ...y ${payload.items.length - 12} más` : ''}`
      : '';

  if (isRecipe) {
    const metaBits: string[] = [];
    if (payload.servings && payload.servings > 1) metaBits.push(`${payload.servings} porciones`);
    if (payload.total_weight_g) metaBits.push(`~${Math.round(payload.total_weight_g)} g`);
    const metaSuffix = metaBits.length > 0 ? ` (${metaBits.join(' · ')})` : '';
    return `📖 Receta compartida desde Pulso & Plato:\n${payload.title}${metaSuffix}\n🔥 ${payload.calories} kcal • P ${payload.protein_g}g · C ${payload.carbs_g}g · G ${payload.fat_g}g${itemsLines}\n\nCopia este mensaje y toca "Recibir" en la pestaña Recetas de Pulso & Plato:\n[PP:${token}]`;
  }

  const slotName = MEAL_NAMES[payload.meal_type] ?? 'Comida';
  return `🍽️ ${slotName} compartido desde Pulso & Plato:\n${payload.title}\n🔥 ${payload.calories} kcal • P ${payload.protein_g}g · C ${payload.carbs_g}g · G ${payload.fat_g}g${itemsLines}\n\nCopia este mensaje y toca "Recibir" en Pulso & Plato:\n[PP:${token}]`;
}

export async function shareMealAsWhatsAppText(payload: SharedMealPayload): Promise<string> {
  const message = formatWhatsAppShareMessage(payload);
  if (Platform.OS === 'web') {
    const nav = (globalThis as { navigator?: { clipboard?: { writeText?: (t: string) => Promise<void> } } }).navigator;
    if (nav?.clipboard?.writeText) {
      await nav.clipboard.writeText(message);
    }
    return message;
  }

  await Share.share({
    title:
      payload.kind === 'recipe'
        ? `Receta: ${payload.title} — Pulso & Plato`
        : `${MEAL_NAMES[payload.meal_type] ?? 'Comida'} — Pulso & Plato`,
    message,
  });
  return message;
}

export async function shareMealAsJsonFile(payload: SharedMealPayload): Promise<string> {
  const slug = payload.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28) || 'comida';
  const filename = `pulso-plato-${slug}.json`;
  const json = JSON.stringify(payload, null, 2);
  await downloadBackupFile(json, filename);
  return filename;
}

export async function pickSharedMealJsonFile(): Promise<SharedMealPayload | null> {
  const picked = await pickBackupJsonFile();
  if (!picked) return null;
  const parsed = parseSharedMealInput(picked.content);
  if (!parsed) {
    throw new Error('Ese archivo .json no corresponde a una comida compartida de Pulso & Plato.');
  }
  return parsed;
}

function normalizeMealType(raw: unknown): MealType {
  if (
    raw === 'breakfast' ||
    raw === 'lunch' ||
    raw === 'snack' ||
    raw === 'snack2' ||
    raw === 'dinner' ||
    raw === 'post_workout'
  ) {
    return raw;
  }
  return 'lunch';
}

const VALID_RECIPE_UNITS: RecipeUnit[] = [
  'g',
  'ml',
  'cda',
  'cdta',
  'taza',
  'unid',
  'rebanada',
  'scoop',
  'pizca',
];

function normalizeRecipeUnit(raw: unknown): RecipeUnit {
  if (typeof raw === 'string' && (VALID_RECIPE_UNITS as string[]).includes(raw)) {
    return raw as RecipeUnit;
  }
  return 'g';
}

export function parseSharedMealInput(rawInput: string): SharedMealPayload | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // 1. Check for [PP:<base64url>] token (from WhatsApp / message copy) or kairofit://meal?d=<base64url>
  const tokenMatch =
    trimmed.match(/\[PP:([A-Za-z0-9_-]+)\]/) ||
    trimmed.match(/kairofit:\/\/meal\?d=([A-Za-z0-9_-]+)/);

  if (tokenMatch) {
    try {
      const jsonStr = decodeBase64Url(tokenMatch[1]);
      const obj = JSON.parse(jsonStr) as {
        r?: number;
        s?: number;
        w?: number;
        n?: string;
        m?: string;
        t?: string;
        k?: number;
        p?: number;
        c?: number;
        f?: number;
        u?: string;
        i?: Array<[string, string, number, number, number, number]>;
        ri?: Array<[string, number, string, string, number, number, number, number]>;
      };
      if (obj && typeof obj.t === 'string' && typeof obj.k === 'number') {
        const isRecipe = obj.r === 1 || Array.isArray(obj.ri);
        const recipeIngredients: RecipeIngredientBreakdown[] | undefined = Array.isArray(obj.ri)
          ? obj.ri.map((row) => ({
              name: String(row[0] || obj.t),
              amount: Math.max(0, Number(row[1] || 1)),
              unit: normalizeRecipeUnit(row[2]),
              portion_label: String(row[3] || `${row[1] || 1} ${row[2] || 'g'}`),
              calories: Math.max(0, Math.round(Number(row[4] || 0))),
              protein_g: Math.max(0, Number(Number(row[5] || 0).toFixed(1))),
              carbs_g: Math.max(0, Number(Number(row[6] || 0).toFixed(1))),
              fat_g: Math.max(0, Number(Number(row[7] || 0).toFixed(1))),
            }))
          : undefined;

        const items: MealItem[] = recipeIngredients
          ? recipeIngredients.map((ing) => ({
              name: ing.name,
              portion: ing.portion_label,
              calories: ing.calories,
              protein_g: ing.protein_g,
              carbs_g: ing.carbs_g,
              fat_g: ing.fat_g,
            }))
          : Array.isArray(obj.i)
            ? obj.i.map((row) => ({
                name: String(row[0] || obj.t),
                portion: String(row[1] || '1 porción'),
                calories: Math.max(0, Math.round(Number(row[2] || 0))),
                protein_g: Math.max(0, Number(Number(row[3] || 0).toFixed(1))),
                carbs_g: Math.max(0, Number(Number(row[4] || 0).toFixed(1))),
                fat_g: Math.max(0, Number(Number(row[5] || 0).toFixed(1))),
              }))
            : [];

        return {
          v: 1,
          app: 'pulso_y_plato',
          kind: isRecipe ? 'recipe' : 'meal',
          meal_type: normalizeMealType(obj.m),
          title: obj.t.trim(),
          calories: Math.max(0, Math.round(obj.k)),
          protein_g: Math.max(0, Number(Number(obj.p || 0).toFixed(1))),
          carbs_g: Math.max(0, Number(Number(obj.c || 0).toFixed(1))),
          fat_g: Math.max(0, Number(Number(obj.f || 0).toFixed(1))),
          items,
          from: typeof obj.u === 'string' ? obj.u : undefined,
          servings: typeof obj.s === 'number' && obj.s >= 1 ? Math.round(obj.s) : undefined,
          total_weight_g:
            typeof obj.w === 'number' && obj.w >= 20 ? Math.round(obj.w) : undefined,
          ai_notes: typeof obj.n === 'string' ? obj.n : undefined,
          recipe_ingredients: recipeIngredients,
        };
      }
    } catch {
      return null;
    }
  }

  // 2. Check for raw JSON file content
  try {
    const parsed = JSON.parse(trimmed) as Partial<SharedMealPayload>;
    if (parsed && typeof parsed.title === 'string' && typeof parsed.calories === 'number') {
      const isRecipe =
        parsed.kind === 'recipe' ||
        (Array.isArray(parsed.recipe_ingredients) && parsed.recipe_ingredients.length > 0);
      return {
        v: 1,
        app: 'pulso_y_plato',
        kind: isRecipe ? 'recipe' : 'meal',
        meal_type: normalizeMealType(parsed.meal_type),
        title: parsed.title.trim(),
        calories: Math.max(0, Math.round(parsed.calories)),
        protein_g: Math.max(0, Number(Number(parsed.protein_g || 0).toFixed(1))),
        carbs_g: Math.max(0, Number(Number(parsed.carbs_g || 0).toFixed(1))),
        fat_g: Math.max(0, Number(Number(parsed.fat_g || 0).toFixed(1))),
        items: Array.isArray(parsed.items) ? parsed.items : [],
        from: typeof parsed.from === 'string' ? parsed.from : undefined,
        servings:
          typeof parsed.servings === 'number' && parsed.servings >= 1
            ? Math.round(parsed.servings)
            : undefined,
        total_weight_g:
          typeof parsed.total_weight_g === 'number' && parsed.total_weight_g >= 20
            ? Math.round(parsed.total_weight_g)
            : undefined,
        ai_notes: typeof parsed.ai_notes === 'string' ? parsed.ai_notes : undefined,
        recipe_ingredients: Array.isArray(parsed.recipe_ingredients)
          ? parsed.recipe_ingredients
          : undefined,
      };
    }
  } catch {
    return null;
  }

  return null;
}

export function payloadToRecipeIngredients(payload: SharedMealPayload): RecipeIngredientBreakdown[] {
  if (payload.recipe_ingredients && payload.recipe_ingredients.length > 0) {
    return payload.recipe_ingredients.map((ing) => ({
      ...ing,
      unit: normalizeRecipeUnit(ing.unit),
    }));
  }
  const source =
    payload.items.length > 0
      ? payload.items
      : [
          {
            name: payload.title,
            portion: '1 porción',
            calories: payload.calories,
            protein_g: payload.protein_g,
            carbs_g: payload.carbs_g,
            fat_g: payload.fat_g,
          },
        ];
  return source.map((it) => {
    const match = it.portion.match(/^([\d.,]+)\s*(g|ml|cda|cdta|taza|unid|rebanada|scoop|pizca)/i);
    const amount = match ? Math.max(0.1, Number(match[1].replace(',', '.')) || 1) : 1;
    const unit = match ? normalizeRecipeUnit(match[2].toLowerCase()) : 'unid';
    return {
      name: it.name,
      amount,
      unit,
      portion_label: it.portion || `${amount} ${unit}`,
      calories: Math.max(0, Math.round(it.calories)),
      protein_g: Math.max(0, Number(it.protein_g.toFixed(1))),
      carbs_g: Math.max(0, Number(it.carbs_g.toFixed(1))),
      fat_g: Math.max(0, Number(it.fat_g.toFixed(1))),
    };
  });
}

export function scaleSharedMeal(payload: SharedMealPayload, factor: number): SharedMealPayload {
  const f = Math.max(0.25, Math.min(3, factor));
  const scaledItems: MealItem[] = payload.items.map((it) => ({
    ...it,
    portion: f === 1 ? it.portion : `${it.portion} ×${Math.round(f * 100)}%`,
    calories: Math.round(it.calories * f),
    protein_g: Math.round(it.protein_g * f),
    carbs_g: Math.round(it.carbs_g * f),
    fat_g: Math.round(it.fat_g * f),
  }));
  return {
    ...payload,
    title: f === 1 ? payload.title : `${payload.title} (${Math.round(f * 100)}%)`,
    calories: Math.round(payload.calories * f),
    protein_g: Math.round(payload.protein_g * f),
    carbs_g: Math.round(payload.carbs_g * f),
    fat_g: Math.round(payload.fat_g * f),
    items: scaledItems,
  };
}

export function checkSharedMealWarnings(payload: SharedMealPayload, profile: Profile | null): string[] {
  if (!profile) return [];
  const haystack = `${payload.title} ${payload.items.map((i) => i.name).join(' ')}`.toLowerCase();
  const terms = `${profile.allergies || ''},${profile.disliked_foods || ''}`
    .split(/[,·;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3 && s.toLowerCase() !== 'ninguna' && s.toLowerCase() !== 'ninguno');

  const warnings: string[] = [];
  for (const term of terms) {
    const clean = term.toLowerCase();
    if (haystack.includes(clean)) {
      warnings.push(`Contiene "${term}" (en tu lista de alergias/descartes).`);
    }
  }
  return warnings;
}
