import type { Profile, ScannedProduct } from '../types/api';
import { loadLocalDb, saveLocalDb } from './localDb';
import {
  estimateProductMacrosByNameDirect,
  extractNutritionLabelDirect,
  lookupBarcodeWithGeminiSearchDirect,
  type ImageInput,
} from './localGemini';

interface OpenFoodFactsProduct {
  code?: string;
  product_name?: string;
  product_name_es?: string;
  brands?: string;
  serving_quantity?: number | string;
  serving_size?: string;
  allergens?: string;
  allergens_tags?: string[];
  ingredients_text?: string;
  ingredients_text_es?: string;
  nutriments?: {
    'energy-kcal_100g'?: number;
    'energy-kcal'?: number;
    'energy-kcal_serving'?: number;
    'energy-kj_100g'?: number;
    'energy-kj_serving'?: number;
    energy_100g?: number;
    energy_serving?: number;
    proteins_100g?: number;
    proteins_serving?: number;
    carbohydrates_100g?: number;
    carbohydrates_serving?: number;
    fat_100g?: number;
    fat_serving?: number;
  };
}

interface OpenFoodFactsResponse {
  status?: number;
  product?: OpenFoodFactsProduct;
}

const OFF_FIELDS =
  'code,product_name,product_name_es,brands,serving_quantity,serving_size,allergens,allergens_tags,ingredients_text,ingredients_text_es,nutriments';

function parseServingGrams(qty?: number | string, sizeText?: string): number {
  const numQty = Number(qty);
  if (Number.isFinite(numQty) && numQty >= 5 && numQty <= 600) {
    return Math.round(numQty);
  }
  if (sizeText) {
    const m = sizeText.match(/(\d+(?:[.,]\d+)?)\s*(?:g|ml)/i);
    if (m) {
      const parsed = Number(m[1].replace(',', '.'));
      if (Number.isFinite(parsed) && parsed >= 5 && parsed <= 600) {
        return Math.round(parsed);
      }
    }
  }
  return 40;
}

function toNumber(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function parseOffNutriments(p: OpenFoodFactsProduct): {
  serving_grams: number;
  kcal_per_100g: number;
  protein_per_100g: number;
  carbs_per_100g: number;
  fat_per_100g: number;
  hasMacros: boolean;
} {
  const nut = p.nutriments ?? {};
  const servingGrams = parseServingGrams(p.serving_quantity, p.serving_size);
  const scaleTo100 = servingGrams > 0 ? 100 / servingGrams : 1;

  // Energy: support kcal_100g, kcal, kJ_100g -> kcal, energy_100g (kJ) -> kcal, and _serving scaled
  let kcal = toNumber(nut['energy-kcal_100g']) ?? toNumber(nut['energy-kcal']);
  if (kcal === null || kcal === 0) {
    const kj100 = toNumber(nut['energy-kj_100g']) ?? toNumber(nut.energy_100g);
    if (kj100 && kj100 > 0) {
      kcal = kj100 / 4.184;
    }
  }
  if (kcal === null || kcal === 0) {
    const kcalSrv = toNumber(nut['energy-kcal_serving']);
    if (kcalSrv && kcalSrv > 0) {
      kcal = kcalSrv * scaleTo100;
    } else {
      const kjSrv = toNumber(nut['energy-kj_serving']) ?? toNumber(nut.energy_serving);
      if (kjSrv && kjSrv > 0) {
        kcal = (kjSrv / 4.184) * scaleTo100;
      }
    }
  }

  let protein = toNumber(nut.proteins_100g);
  if (protein === null) {
    const srv = toNumber(nut.proteins_serving);
    protein = srv !== null ? srv * scaleTo100 : 0;
  }

  let carbs = toNumber(nut.carbohydrates_100g);
  if (carbs === null) {
    const srv = toNumber(nut.carbohydrates_serving);
    carbs = srv !== null ? srv * scaleTo100 : 0;
  }

  let fat = toNumber(nut.fat_100g);
  if (fat === null) {
    const srv = toNumber(nut.fat_serving);
    fat = srv !== null ? srv * scaleTo100 : 0;
  }

  const finalKcal = Math.round(kcal ?? 0);
  const finalP = Number((protein ?? 0).toFixed(1));
  const finalC = Number((carbs ?? 0).toFixed(1));
  const finalF = Number((fat ?? 0).toFixed(1));

  // If kcal still 0 but macros exist, derive kcal from macros (4/4/9)
  const derivedKcal =
    finalKcal > 0 ? finalKcal : Math.round(finalP * 4 + finalC * 4 + finalF * 9);

  return {
    serving_grams: servingGrams,
    kcal_per_100g: derivedKcal,
    protein_per_100g: finalP,
    carbs_per_100g: finalC,
    fat_per_100g: finalF,
    hasMacros: derivedKcal > 0 || finalP > 0 || finalC > 0 || finalF > 0,
  };
}

function buildOffProduct(barcode: string, p: OpenFoodFactsProduct): {
  product: ScannedProduct | null;
  partialInfo: { name: string; brand: string; ingredients: string; allergens: string } | null;
} {
  const name = (p.product_name_es || p.product_name || '').trim();
  const brand = (p.brands || '').split(',')[0].trim();
  const allergensText =
    p.allergens ||
    (Array.isArray(p.allergens_tags)
      ? p.allergens_tags.map((t) => t.replace(/^[a-z]{2}:/, '')).join(', ')
      : '');
  const ingredientsText = (p.ingredients_text_es || p.ingredients_text || '').trim();

  const parsed = parseOffNutriments(p);
  if (parsed.hasMacros) {
    return {
      product: {
        barcode,
        name: name || 'Producto escaneado',
        brand,
        serving_grams: parsed.serving_grams,
        kcal_per_100g: parsed.kcal_per_100g,
        protein_per_100g: parsed.protein_per_100g,
        carbs_per_100g: parsed.carbs_per_100g,
        fat_per_100g: parsed.fat_per_100g,
        allergens_text: allergensText,
        ingredients_text: ingredientsText,
        source: 'open_food_facts',
      },
      partialInfo: null,
    };
  }

  if (name) {
    return {
      product: null,
      partialInfo: { name, brand, ingredients: ingredientsText, allergens: allergensText },
    };
  }
  return { product: null, partialInfo: null };
}

function getBarcodeCandidates(barcode: string): string[] {
  const list = [barcode];
  if (barcode.length === 12) {
    list.push(`0${barcode}`);
  } else if (barcode.length === 13 && barcode.startsWith('0')) {
    list.push(barcode.slice(1));
  }
  return Array.from(new Set(list));
}

async function fetchOpenFoodFactsByCode(code: string): Promise<OpenFoodFactsProduct | null> {
  const endpoints = [
    `https://cl.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`,
    `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`,
  ];

  for (const url of endpoints) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'KairoFitAI-Android/1.3',
        },
        signal: controller.signal,
      });
      if (!res.ok) continue;
      const data = (await res.json()) as OpenFoodFactsResponse;
      if (data.status === 1 && data.product) {
        return data.product;
      }
    } catch {
      // try next endpoint
    } finally {
      clearTimeout(timeout);
    }
  }
  return null;
}

async function fetchUpcItemDbName(barcode: string): Promise<{ name: string; brand: string } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(
      `https://api.upcitemdb.com/prod/trial/lookup?upc=${encodeURIComponent(barcode)}`,
      { headers: { Accept: 'application/json' }, signal: controller.signal },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      items?: Array<{ title?: string; brand?: string }>;
    };
    const item = data.items?.[0];
    if (item?.title?.trim()) {
      return { name: item.title.trim(), brand: (item.brand || '').trim() };
    }
  } catch {
    // ignore free lookup failures
  } finally {
    clearTimeout(timeout);
  }
  return null;
}

export async function lookupBarcodeProduct(rawCode: string): Promise<ScannedProduct | null> {
  const barcode = rawCode.replace(/\D/g, '').trim();
  if (barcode.length < 6) return null;

  // 1. Local phone cache first (instant, 0 tokens, 0 network)
  const db = await loadLocalDb();
  const candidates = getBarcodeCandidates(barcode);
  for (const code of candidates) {
    const cached = db.saved_products[code];
    if (cached) {
      return { ...cached, source: 'local_cache' };
    }
  }

  // 2. Upgraded Open Food Facts (Chile + World, EAN-13/UPC padding, kJ->kcal & _serving support)
  let partialInfo: { name: string; brand: string; ingredients: string; allergens: string } | null =
    null;

  for (const code of candidates) {
    const rawProduct = await fetchOpenFoodFactsByCode(code);
    if (!rawProduct) continue;
    const parsed = buildOffProduct(barcode, rawProduct);
    if (parsed.product) {
      db.saved_products[barcode] = parsed.product;
      await saveLocalDb(db);
      return parsed.product;
    }
    if (parsed.partialInfo && !partialInfo) {
      partialInfo = parsed.partialInfo;
    }
  }

  // 3. Free UPCitemdb name resolver + Gemini macro estimation (works even on free Gemini tier!)
  if (!partialInfo) {
    const upcInfo = await fetchUpcItemDbName(barcode);
    if (upcInfo) {
      partialInfo = { name: upcInfo.name, brand: upcInfo.brand, ingredients: '', allergens: '' };
    }
  }

  if (partialInfo) {
    const estimated = await estimateProductMacrosByNameDirect(
      barcode,
      partialInfo.name,
      partialInfo.brand,
      partialInfo.ingredients,
    );
    if (estimated) {
      const product: ScannedProduct = {
        barcode,
        name: estimated.name,
        brand: estimated.brand,
        serving_grams: estimated.serving_grams,
        kcal_per_100g: estimated.kcal_per_100g,
        protein_per_100g: estimated.protein_per_100g,
        carbs_per_100g: estimated.carbs_per_100g,
        fat_per_100g: estimated.fat_per_100g,
        allergens_text: partialInfo.allergens || estimated.allergens_text,
        ingredients_text: partialInfo.ingredients || estimated.ingredients_text,
        source: 'gemini_web',
      };
      db.saved_products[barcode] = product;
      await saveLocalDb(db);
      return product;
    }
  }

  // 4. Optional Gemini Google Search Grounding fallback (works automatically when key has Search quota)
  const webFound = await lookupBarcodeWithGeminiSearchDirect(barcode);
  if (webFound) {
    const product: ScannedProduct = {
      barcode,
      ...webFound,
      source: 'gemini_web',
    };
    db.saved_products[barcode] = product;
    await saveLocalDb(db);
    return product;
  }

  return null;
}

export async function searchProductsByNameChile(query: string): Promise<ScannedProduct[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const url = `https://cl.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=10&fields=${OFF_FIELDS}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'KairoFitAI-Android/1.3',
      },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { products?: OpenFoodFactsProduct[] };
    const results: ScannedProduct[] = [];
    for (const p of data.products ?? []) {
      const code = (p.code || '').replace(/\D/g, '') || `search-${results.length}`;
      const built = buildOffProduct(code, p);
      if (built.product) {
        results.push(built.product);
      }
      if (results.length >= 6) break;
    }
    return results;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function cacheProductUnderBarcode(
  rawBarcode: string,
  product: ScannedProduct,
): Promise<ScannedProduct> {
  const barcode = rawBarcode.replace(/\D/g, '').trim();
  if (!barcode) return product;
  const linked: ScannedProduct = { ...product, barcode };
  const db = await loadLocalDb();
  db.saved_products[barcode] = linked;
  await saveLocalDb(db);
  return linked;
}

export async function scanNutritionLabelAndCache(
  rawCode: string,
  image: ImageInput,
): Promise<ScannedProduct> {
  const barcode = rawCode.replace(/\D/g, '').trim() || `label-${Date.now()}`;
  const extracted = await extractNutritionLabelDirect(barcode, image);
  if (!extracted) {
    throw new Error(
      'No se pudo leer la tabla nutricional. Asegúrate de que tu GEMINI_API_KEY esté configurada en Ajustes y que la etiqueta sea legible.',
    );
  }

  const product: ScannedProduct = {
    barcode,
    name: extracted.name,
    brand: extracted.brand,
    serving_grams: extracted.serving_grams,
    kcal_per_100g: extracted.kcal_per_100g,
    protein_per_100g: extracted.protein_per_100g,
    carbs_per_100g: extracted.carbs_per_100g,
    fat_per_100g: extracted.fat_per_100g,
    allergens_text: extracted.allergens_text,
    ingredients_text: extracted.ingredients_text,
    source: 'gemini_label',
  };

  // Persist under this barcode in local phone storage so next scan is instant (0 tokens!)
  const db = await loadLocalDb();
  db.saved_products[barcode] = product;
  await saveLocalDb(db);
  return product;
}

export function detectAllergenWarnings(product: ScannedProduct, profile: Profile | null): string[] {
  if (!profile) return [];
  const haystack = `${product.allergens_text} ${product.ingredients_text} ${product.name}`.toLowerCase();
  if (!haystack.trim()) return [];

  const profileRules =
    `${profile.allergies} ${profile.diet_preferences} ${profile.digestive_rules || ''}`.toLowerCase();

  const warnings: string[] = [];

  if (
    /sin gluten|libre de gluten|celiac|celíac/.test(profileRules) &&
    /(gluten|trigo|wheat|cebada|barley|centeno|rye|malta)/.test(haystack) &&
    !/sin gluten|libre de gluten|gluten.?free/.test(haystack)
  ) {
    warnings.push('Posible presencia de GLUTEN (trigo/cebada/centeno) — revisa la etiqueta.');
  }

  if (
    /champiñ|champin|hongo|seta/.test(profileRules) &&
    /(champiñ|champin|hongo|seta|mushroom)/.test(haystack)
  ) {
    warnings.push('Contiene CHAMPIÑONES / HONGOS (alergia registrada en tu ficha).');
  }

  if (
    /man[ií]|cacahuet/.test(profileRules) &&
    /(man[ií]|cacahuet|peanut)/.test(haystack)
  ) {
    warnings.push('Contiene MANÍ (restricción registrada en tu ficha).');
  }

  if (
    /lactosa|sin l[aá]cteo/.test(profileRules) &&
    /(leche|milk|lactosa|lactose|suero de leche|whey)/.test(haystack) &&
    !/sin lactosa|libre de lactosa/.test(haystack)
  ) {
    warnings.push('Posible presencia de LACTOSA / LECHE según tu perfil.');
  }

  // Dynamic match against every custom allergy or disliked food saved by the user
  const customTerms = `${profile.allergies || ''},${profile.disliked_foods || ''}`
    .split(/[,·;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 3 && s.toLowerCase() !== 'ninguna' && s.toLowerCase() !== 'ninguno');

  for (const term of customTerms) {
    const cleanTerm = term.toLowerCase();
    if (
      haystack.includes(cleanTerm) &&
      !warnings.some((w) => w.toLowerCase().includes(cleanTerm))
    ) {
      warnings.push(`Coincide con tu lista de descartes/alergias: "${term}".`);
    }
  }

  return warnings;
}
