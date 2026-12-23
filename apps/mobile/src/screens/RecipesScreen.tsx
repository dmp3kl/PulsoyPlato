import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { ReceiveRecipeModal, ShareMealModal } from '../components/ShareMealModal';
import { useAuth } from '../context/AuthContext';
import { useThemedStyles } from '../context/ThemeContext';
import { api } from '../services/api';
import { cardShadow, colors, radius, spacing } from '../theme/theme';
import type { MealType, Recipe, RecipeUnit } from '../types/api';
import { showAlert, showConfirm } from '../utils/alerts';
import { buildSharedRecipePayload, type SharedMealPayload } from '../utils/mealShare';

interface IngredientDraft {
  key: string;
  name: string;
  amount: string;
  unit: RecipeUnit;
}

const CHILEAN_UNITS: Array<{ key: RecipeUnit; short: string; label: string }> = [
  { key: 'g', short: 'g', label: 'Gramos (g)' },
  { key: 'ml', short: 'ml', label: 'Mililitros (ml)' },
  { key: 'cda', short: 'cda', label: 'Cucharada (cda)' },
  { key: 'cdta', short: 'cdta', label: 'Cucharadita (cdta)' },
  { key: 'taza', short: 'taza', label: 'Taza' },
  { key: 'unid', short: 'unid', label: 'Unidad' },
  { key: 'rebanada', short: 'reb.', label: 'Rebanada / Lámina' },
  { key: 'scoop', short: 'scoop', label: 'Scoop / Medida' },
  { key: 'pizca', short: 'pizca', label: 'Pizca' },
];

const MEAL_SLOTS: Array<{ key: MealType; label: string }> = [
  { key: 'breakfast', label: 'Desayuno' },
  { key: 'snack', label: 'Snack 1' },
  { key: 'lunch', label: 'Almuerzo' },
  { key: 'snack2', label: 'Snack 2' },
  { key: 'dinner', label: 'Once' },
];

const UNIT_GRAM_ESTIMATES: Record<RecipeUnit, number> = {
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

function estimateRecipeTotalGrams(recipe: Recipe): number {
  if (recipe.total_weight_g && recipe.total_weight_g >= 20) {
    return Math.round(recipe.total_weight_g);
  }
  const sum = recipe.ingredients.reduce(
    (acc, ing) => acc + (ing.amount || 0) * (UNIT_GRAM_ESTIMATES[ing.unit] ?? 30),
    0,
  );
  return Math.max(50, Math.round(sum || 400));
}

function createEmptyDraft(idx: number): IngredientDraft {
  return {
    key: `ing-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`,
    name: '',
    amount: '',
    unit: 'g',
  };
}

export const RecipesScreen: React.FC = () => {
  const styles = useThemedStyles(makeStyles);
  const { user } = useAuth();

  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'favorites'>('all');
  const [creatorOpen, setCreatorOpen] = useState(true);

  // Creator form state
  const [title, setTitle] = useState('');
  const [servings, setServings] = useState(1);
  const [drafts, setDrafts] = useState<IngredientDraft[]>([createEmptyDraft(1)]);
  const [autoFocusKey, setAutoFocusKey] = useState<string | null>(null);
  const [unitPickerDraftKey, setUnitPickerDraftKey] = useState<string | null>(null);
  const [calculating, setCalculating] = useState(false);

  // Expanded breakdown / share / quick log states
  const [expandedRecipeId, setExpandedRecipeId] = useState<string | null>(null);
  const [perServingMap, setPerServingMap] = useState<Record<string, boolean>>({});
  const [logPickerRecipe, setLogPickerRecipe] = useState<Recipe | null>(null);
  const [logMode, setLogMode] = useState<'grams' | 'servings'>('grams');
  const [logGramsInput, setLogGramsInput] = useState('100');
  const [logTotalWeightInput, setLogTotalWeightInput] = useState('500');
  const [logServingsCount, setLogServingsCount] = useState(1);
  const [logMealType, setLogMealType] = useState<MealType>('breakfast');
  const [sharingPayload, setSharingPayload] = useState<SharedMealPayload | null>(null);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 2500);
  }, []);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const res = await api.getRecipes();
      setRecipes(res.recipes);
      if (res.recipes.length > 0) {
        setExpandedRecipeId((prev) => prev ?? res.recipes[0].id);
      }
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudieron cargar las recetas.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const handleAddIngredientRow = () => {
    const next = createEmptyDraft(drafts.length + 1);
    setDrafts((prev) => [next, ...prev]);
    setAutoFocusKey(next.key);
  };

  const handleUpdateDraft = (key: string, patch: Partial<IngredientDraft>) => {
    setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  };

  const handleRemoveDraft = (key: string) => {
    setDrafts((prev) => (prev.length > 1 ? prev.filter((d) => d.key !== key) : prev));
  };

  const handleCalculateRecipe = async () => {
    const cleanTitle = title.trim();
    if (cleanTitle.length < 2) {
      showAlert('Falta el título', 'Escribe un nombre para tu receta (ej. Panqueques proteicos).');
      return;
    }

    const parsedIngredients = drafts
      .map((d) => ({
        name: d.name.trim(),
        amount: Number(d.amount.replace(',', '.')),
        unit: d.unit,
      }))
      .filter((d) => d.name.length > 0 && Number.isFinite(d.amount) && d.amount > 0);

    if (parsedIngredients.length === 0) {
      showAlert(
        'Agrega ingredientes',
        'Completa al menos 1 ingrediente con su nombre y cantidad (ej. Plátano · 1 · unid).',
      );
      return;
    }

    Keyboard.dismiss();
    setCalculating(true);
    try {
      const res = await api.createRecipeAI({
        title: cleanTitle,
        servings,
        ingredients: parsedIngredients,
      });
      setRecipes(res.recipes);
      setExpandedRecipeId(res.recipe.id);
      setTitle('');
      setServings(1);
      setDrafts([createEmptyDraft(1)]);
      setAutoFocusKey(null);
      setCreatorOpen(false);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(`✓ Receta "${res.recipe.title}" calculada (${res.recipe.total_calories} kcal)`);
    } catch (err) {
      showAlert(
        'Error al calcular',
        err instanceof Error ? err.message : 'No se pudo calcular la receta.',
      );
    } finally {
      setCalculating(false);
    }
  };

  const handleToggleFavorite = async (id: string) => {
    const res = await api.toggleRecipeFavorite(id);
    setRecipes(res.recipes);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };

  const handleDeleteRecipe = (recipe: Recipe) => {
    showConfirm(
      'Eliminar receta',
      `¿Borrar "${recipe.title}" de tu recetario?`,
      async () => {
        const res = await api.deleteRecipe(recipe.id);
        setRecipes(res.recipes);
      },
      'Eliminar',
    );
  };

  const handleShareRecipe = (recipe: Recipe) => {
    setSharingPayload(buildSharedRecipePayload(recipe, user?.name));
  };

  const openLogModalForRecipe = (recipe: Recipe) => {
    const estTotal = estimateRecipeTotalGrams(recipe);
    const defaultSlice = Math.max(30, Math.min(250, Math.round(estTotal / Math.max(1, recipe.servings))));
    setLogPickerRecipe(recipe);
    setLogMode('grams');
    setLogTotalWeightInput(String(estTotal));
    setLogGramsInput(String(defaultSlice));
    setLogServingsCount(1);
    setLogMealType('breakfast');
  };

  const handleConfirmLogRecipe = async () => {
    if (!logPickerRecipe) return;
    const totalW = Math.max(20, Number(logTotalWeightInput.replace(',', '.')) || estimateRecipeTotalGrams(logPickerRecipe));
    const grams = Number(logGramsInput.replace(',', '.'));

    if (logMode === 'grams' && (!Number.isFinite(grams) || grams < 1 || grams > 5000)) {
      showAlert('Gramos inválidos', 'Ingresa cuántos gramos comiste (ej. 80).');
      return;
    }

    const res = await api.logRecipeToToday({
      recipe: logPickerRecipe,
      meal_type: logMealType,
      grams_eaten: logMode === 'grams' ? Math.round(grams) : undefined,
      servings_eaten: logMode === 'servings' ? logServingsCount : undefined,
      total_weight_g_override: logMode === 'grams' ? Math.round(totalW) : undefined,
    });
    setRecipes(res.recipes);
    const slotLabel = MEAL_SLOTS.find((s) => s.key === logMealType)?.label ?? 'Hoy';
    const loggedTitle = logPickerRecipe.title;
    setLogPickerRecipe(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    showToast(
      `✓ ${loggedTitle} (${logMode === 'grams' ? `${Math.round(grams)} g` : `${logServingsCount} porc.`}) agregada a ${slotLabel}`,
    );
  };

  const visibleRecipes = useMemo(() => {
    if (filterMode === 'favorites') {
      return recipes.filter((r) => r.is_favorite);
    }
    return recipes;
  }, [recipes, filterMode]);

  const favCount = useMemo(() => recipes.filter((r) => r.is_favorite).length, [recipes]);

  const activePickerDraft = drafts.find((d) => d.key === unitPickerDraftKey) ?? null;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.container}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => load(true)}
              tintColor={colors.primary}
            />
          }
          keyboardShouldPersistTaps="handled"
        >
          {/* Header */}
          <View style={styles.header}>
            <View>
              <Text style={styles.eyebrow}>MI RECETARIO</Text>
              <Text style={styles.title}>Recetas</Text>
            </View>
            <View style={styles.headerActions}>
              <TouchableOpacity
                style={styles.receiveChip}
                onPress={() => setReceiveOpen(true)}
              >
                <Ionicons name="download-outline" size={14} color={colors.primary} />
                <Text style={styles.receiveChipText}>Recibir</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.newBtn, creatorOpen && styles.newBtnActive]}
                onPress={() => setCreatorOpen((v) => !v)}
              >
                <Ionicons
                  name={creatorOpen ? 'chevron-up' : 'add'}
                  size={16}
                  color={creatorOpen ? colors.primary : colors.white}
                />
                <Text
                  style={[styles.newBtnText, creatorOpen && { color: colors.primary }]}
                >
                  {creatorOpen ? 'Ocultar' : 'Nueva'}
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          {/* Interactive Recipe Creator Card */}
          {creatorOpen && (
            <View style={styles.creatorCard}>
              <View style={styles.sectionTitleRow}>
                <Ionicons name="book-outline" size={18} color={colors.primary} />
                <Text style={styles.cardTitle}>Crear y calcular receta</Text>
              </View>

              {/* Title */}
              <View style={{ gap: 5 }}>
                <Text style={styles.label}>Título de la receta</Text>
                <TextInput
                  style={styles.input}
                  value={title}
                  onChangeText={setTitle}
                  placeholder="Ej: Panqueques proteicos de plátano y avena"
                  placeholderTextColor={colors.textMuted}
                />
              </View>

              {/* Servings */}
              <View style={styles.servingsRow}>
                <Text style={styles.label}>Porciones que rinde:</Text>
                <View style={styles.servingsChips}>
                  {[1, 2, 3, 4, 6].map((n) => (
                    <TouchableOpacity
                      key={n}
                      style={[styles.servingChip, servings === n && styles.servingChipActive]}
                      onPress={() => setServings(n)}
                    >
                      <Text
                        style={[
                          styles.servingChipText,
                          servings === n && styles.servingChipTextActive,
                        ]}
                      >
                        {n}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>

              {/* Ingredients Builder */}
              <View style={{ gap: 8 }}>
                <View style={styles.ingHeaderRow}>
                  <Text style={styles.label}>Ingredientes ({drafts.length})</Text>
                  <TouchableOpacity style={styles.addIngChip} onPress={handleAddIngredientRow}>
                    <Ionicons name="add-circle-outline" size={15} color={colors.primary} />
                    <Text style={styles.addIngChipText}>Agregar ingrediente</Text>
                  </TouchableOpacity>
                </View>

                {drafts.map((draft, idx) => {
                  const unitMeta =
                    CHILEAN_UNITS.find((u) => u.key === draft.unit) ?? CHILEAN_UNITS[0];
                  return (
                    <View key={draft.key} style={styles.ingRowCard}>
                      <View style={styles.ingTopLine}>
                        <TextInput
                          style={[styles.ingNameInput, { flex: 1, minWidth: 0 }]}
                          value={draft.name}
                          onChangeText={(v) => handleUpdateDraft(draft.key, { name: v })}
                          autoFocus={autoFocusKey === draft.key}
                          placeholder={`Ingrediente ${drafts.length - idx} (ej. Harina de almendras, Huevo)`}
                          placeholderTextColor={colors.textMuted}
                        />
                        {drafts.length > 1 && (
                          <TouchableOpacity
                            onPress={() => handleRemoveDraft(draft.key)}
                            hitSlop={8}
                          >
                            <Ionicons name="close-circle" size={19} color={colors.textMuted} />
                          </TouchableOpacity>
                        )}
                      </View>

                      <View style={styles.ingMeasureLine}>
                        <TextInput
                          style={styles.amountInput}
                          value={draft.amount}
                          onChangeText={(v) => handleUpdateDraft(draft.key, { amount: v })}
                          placeholder="Cant."
                          placeholderTextColor={colors.textMuted}
                          keyboardType="decimal-pad"
                        />
                        <TouchableOpacity
                          style={styles.unitSelectorBtn}
                          onPress={() => setUnitPickerDraftKey(draft.key)}
                        >
                          <Text style={styles.unitSelectorText}>{unitMeta.label}</Text>
                          <Ionicons name="chevron-down" size={14} color={colors.textSecondary} />
                        </TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>

              <TouchableOpacity
                style={[styles.calcBtn, calculating && { opacity: 0.65 }]}
                onPress={handleCalculateRecipe}
                disabled={calculating}
              >
                {calculating ? (
                  <>
                    <ActivityIndicator size="small" color={colors.white} />
                    <Text style={styles.calcBtnText}>Calculando desglose nutricional...</Text>
                  </>
                ) : (
                  <>
                    <Ionicons name="sparkles" size={16} color={colors.white} />
                    <Text style={styles.calcBtnText}>Agregar / Calcular</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
          )}

          {/* Filter Bar */}
          {recipes.length > 0 && (
            <View style={styles.filterRow}>
              <TouchableOpacity
                style={[styles.filterPill, filterMode === 'all' && styles.filterPillActive]}
                onPress={() => setFilterMode('all')}
              >
                <Text
                  style={[
                    styles.filterPillText,
                    filterMode === 'all' && styles.filterPillTextActive,
                  ]}
                >
                  Todas ({recipes.length})
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.filterPill,
                  filterMode === 'favorites' && styles.filterPillFavActive,
                ]}
                onPress={() => setFilterMode('favorites')}
              >
                <Ionicons name="star" size={12} color={colors.amber} />
                <Text
                  style={[
                    styles.filterPillText,
                    filterMode === 'favorites' && { color: colors.amber },
                  ]}
                >
                  Favoritas ({favCount})
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Saved Recipes List */}
          {loading ? (
            <View style={styles.center}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : visibleRecipes.length === 0 ? (
            <View style={styles.emptyCard}>
              <Ionicons name="book-outline" size={30} color={colors.textMuted} />
              <Text style={styles.emptyTitle}>
                {filterMode === 'favorites'
                  ? 'Aún no marcas recetas como favoritas'
                  : 'Tu recetario está listo'}
              </Text>
              <Text style={styles.emptyDesc}>
                {filterMode === 'favorites'
                  ? 'Toca la estrella ★ en cualquier receta guardada para verla aquí.'
                  : 'Escribe el título, suma tus ingredientes con medidas chilenas (g, ml, cda, taza, unid...) y pulsa "Agregar / Calcular" para ver su cuadro nutricional completo.'}
              </Text>
            </View>
          ) : (
            visibleRecipes.map((recipe) => {
              const isExpanded = expandedRecipeId === recipe.id;
              const showPerServing = recipe.servings > 1 && Boolean(perServingMap[recipe.id]);
              const div = showPerServing ? recipe.servings : 1;

              const kcalDisp = Math.round(recipe.total_calories / div);
              const pDisp = Number((recipe.total_protein_g / div).toFixed(1));
              const cDisp = Number((recipe.total_carbs_g / div).toFixed(1));
              const fDisp = Number((recipe.total_fat_g / div).toFixed(1));

              return (
                <View key={recipe.id} style={styles.recipeCard}>
                  {/* Recipe Header */}
                  <View style={styles.recipeHeader}>
                    <TouchableOpacity
                      style={{ flex: 1 }}
                      onPress={() => setExpandedRecipeId(isExpanded ? null : recipe.id)}
                      activeOpacity={0.75}
                    >
                      <Text style={styles.recipeTitle}>{recipe.title}</Text>
                      <Text style={styles.recipeMeta}>
                        {recipe.ingredients.length} ingrediente(s) · ~{estimateRecipeTotalGrams(recipe)} g totales
                        {recipe.servings > 1 ? ` · ${recipe.servings} porc.` : ''}
                      </Text>
                    </TouchableOpacity>

                    <View style={styles.recipeActions}>
                      <TouchableOpacity onPress={() => handleShareRecipe(recipe)} hitSlop={8}>
                        <Ionicons name="share-social-outline" size={18} color={colors.primary} />
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => handleToggleFavorite(recipe.id)}
                        hitSlop={8}
                      >
                        <Ionicons
                          name={recipe.is_favorite ? 'star' : 'star-outline'}
                          size={19}
                          color={recipe.is_favorite ? colors.amber : colors.textMuted}
                        />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleDeleteRecipe(recipe)} hitSlop={8}>
                        <Ionicons name="trash-outline" size={17} color={colors.textMuted} />
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Total vs Per-Serving toggle when servings > 1 */}
                  {recipe.servings > 1 && (
                    <View style={styles.servingToggleRow}>
                      <TouchableOpacity
                        style={[styles.miniToggle, !showPerServing && styles.miniToggleActive]}
                        onPress={() =>
                          setPerServingMap((m) => ({ ...m, [recipe.id]: false }))
                        }
                      >
                        <Text
                          style={[
                            styles.miniToggleText,
                            !showPerServing && styles.miniToggleTextActive,
                          ]}
                        >
                          Receta completa
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.miniToggle, showPerServing && styles.miniToggleActive]}
                        onPress={() =>
                          setPerServingMap((m) => ({ ...m, [recipe.id]: true }))
                        }
                      >
                        <Text
                          style={[
                            styles.miniToggleText,
                            showPerServing && styles.miniToggleTextActive,
                          ]}
                        >
                          1 porción (1/{recipe.servings})
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {/* Macro Summary Strip */}
                  <View style={styles.macroGrid}>
                    <MacroSummaryTile label="Calorías" value={`${kcalDisp}`} unit="kcal" color={colors.primary} />
                    <MacroSummaryTile label="Proteína" value={`${pDisp}`} unit="g" color={colors.sky} />
                    <MacroSummaryTile label="Carbos" value={`${cDisp}`} unit="g" color={colors.amber} />
                    <MacroSummaryTile label="Grasas" value={`${fDisp}`} unit="g" color={colors.rose} />
                  </View>

                  {/* Expandable Breakdown Table */}
                  <TouchableOpacity
                    style={styles.expandRow}
                    onPress={() => setExpandedRecipeId(isExpanded ? null : recipe.id)}
                  >
                    <Text style={styles.expandRowText}>
                      {isExpanded ? 'Ocultar cuadro de desglose' : 'Ver cuadro de desglose por ingrediente'}
                    </Text>
                    <Ionicons
                      name={isExpanded ? 'chevron-up' : 'chevron-down'}
                      size={16}
                      color={colors.textSecondary}
                    />
                  </TouchableOpacity>

                  {isExpanded && (
                    <View style={styles.tableBox}>
                      {/* Table Header */}
                      <View style={styles.tableHeaderRow}>
                        <Text style={[styles.th, { flex: 2.3, textAlign: 'left' }]}>
                          Ingrediente
                        </Text>
                        <Text style={[styles.th, { flex: 0.9 }]}>Kcal</Text>
                        <Text style={[styles.th, { flex: 0.75, color: colors.sky }]}>P</Text>
                        <Text style={[styles.th, { flex: 0.75, color: colors.amber }]}>C</Text>
                        <Text style={[styles.th, { flex: 0.75, color: colors.rose }]}>G</Text>
                      </View>

                      {/* Table Rows */}
                      {recipe.ingredients.map((ing, idx) => (
                        <View
                          key={`${recipe.id}-ing-${idx}`}
                          style={[styles.tableRow, idx % 2 === 1 && styles.tableRowAlt]}
                        >
                          <View style={{ flex: 2.3 }}>
                            <Text style={styles.tdName} numberOfLines={2}>
                              {ing.name}
                            </Text>
                            <Text style={styles.tdPortion}>{ing.portion_label}</Text>
                          </View>
                          <Text style={[styles.tdNum, { flex: 0.9 }]}>
                            {Math.round(ing.calories / div)}
                          </Text>
                          <Text style={[styles.tdNum, { flex: 0.75, color: colors.sky }]}>
                            {Number((ing.protein_g / div).toFixed(1))}g
                          </Text>
                          <Text style={[styles.tdNum, { flex: 0.75, color: colors.amber }]}>
                            {Number((ing.carbs_g / div).toFixed(1))}g
                          </Text>
                          <Text style={[styles.tdNum, { flex: 0.75, color: colors.rose }]}>
                            {Number((ing.fat_g / div).toFixed(1))}g
                          </Text>
                        </View>
                      ))}

                      {/* Table Total Footer */}
                      <View style={styles.tableFooterRow}>
                        <Text style={[styles.tfLabel, { flex: 2.3 }]}>
                          {showPerServing ? 'Total por porción' : 'Total receta'}
                        </Text>
                        <Text style={[styles.tfNum, { flex: 0.9, color: colors.primary }]}>
                          {kcalDisp}
                        </Text>
                        <Text style={[styles.tfNum, { flex: 0.75, color: colors.sky }]}>
                          {pDisp}g
                        </Text>
                        <Text style={[styles.tfNum, { flex: 0.75, color: colors.amber }]}>
                          {cDisp}g
                        </Text>
                        <Text style={[styles.tfNum, { flex: 0.75, color: colors.rose }]}>
                          {fDisp}g
                        </Text>
                      </View>

                      {!!recipe.ai_notes && (
                        <View style={styles.noteBox}>
                          <Ionicons name="sparkles" size={13} color={colors.geminiLight} />
                          <Text style={styles.noteText}>{recipe.ai_notes}</Text>
                        </View>
                      )}
                    </View>
                  )}

                  {/* Quick Log to Today Button */}
                  <TouchableOpacity
                    style={styles.logToTodayBtn}
                    onPress={() => openLogModalForRecipe(recipe)}
                  >
                    <Ionicons name="add-circle-outline" size={15} color={colors.primary} />
                    <Text style={styles.logToTodayText}>Agregar porción a Hoy</Text>
                  </TouchableOpacity>
                </View>
              );
            })
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Chilean Units Picker Modal */}
      <Modal visible={Boolean(activePickerDraft)} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Unidad de medida</Text>
              <TouchableOpacity onPress={() => setUnitPickerDraftKey(null)} hitSlop={8}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <View style={styles.unitGrid}>
              {CHILEAN_UNITS.map((u) => {
                const active = activePickerDraft?.unit === u.key;
                return (
                  <TouchableOpacity
                    key={u.key}
                    style={[styles.unitOption, active && styles.unitOptionActive]}
                    onPress={() => {
                      if (activePickerDraft) {
                        handleUpdateDraft(activePickerDraft.key, { unit: u.key });
                      }
                      setUnitPickerDraftKey(null);
                    }}
                  >
                    <Text style={[styles.unitOptionText, active && styles.unitOptionTextActive]}>
                      {u.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>
      </Modal>

      {/* Pick Grams / Portion & Meal Slot to Log Recipe to Today */}
      <Modal visible={Boolean(logPickerRecipe)} animationType="slide" transparent>
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Agregar receta a Hoy</Text>
              <TouchableOpacity onPress={() => setLogPickerRecipe(null)} hitSlop={8}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            {logPickerRecipe &&
              (() => {
                const totalW = Math.max(
                  20,
                  Number(logTotalWeightInput.replace(',', '.')) ||
                    estimateRecipeTotalGrams(logPickerRecipe),
                );
                const gramsNum = Math.max(0, Number(logGramsInput.replace(',', '.')) || 0);
                const ratio =
                  logMode === 'grams'
                    ? gramsNum / totalW
                    : logServingsCount / Math.max(1, logPickerRecipe.servings);
                const prevKcal = Math.round(logPickerRecipe.total_calories * ratio);
                const prevP = Number((logPickerRecipe.total_protein_g * ratio).toFixed(1));
                const prevC = Number((logPickerRecipe.total_carbs_g * ratio).toFixed(1));
                const prevF = Number((logPickerRecipe.total_fat_g * ratio).toFixed(1));

                return (
                  <ScrollView contentContainerStyle={{ gap: 11 }} keyboardShouldPersistTaps="handled">
                    <Text style={styles.recipeTitle}>{logPickerRecipe.title}</Text>

                    {/* Mode toggle: Grams vs Servings */}
                    <View style={styles.servingToggleRow}>
                      <TouchableOpacity
                        style={[styles.miniToggle, logMode === 'grams' && styles.miniToggleActive]}
                        onPress={() => setLogMode('grams')}
                      >
                        <Text
                          style={[
                            styles.miniToggleText,
                            logMode === 'grams' && styles.miniToggleTextActive,
                          ]}
                        >
                          Por gramos (g)
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[
                          styles.miniToggle,
                          logMode === 'servings' && styles.miniToggleActive,
                        ]}
                        onPress={() => setLogMode('servings')}
                      >
                        <Text
                          style={[
                            styles.miniToggleText,
                            logMode === 'servings' && styles.miniToggleTextActive,
                          ]}
                        >
                          Por porciones
                        </Text>
                      </TouchableOpacity>
                    </View>

                    {logMode === 'grams' ? (
                      <View style={{ gap: 8 }}>
                        <View style={styles.gramInputGrid}>
                          <View style={{ flex: 1, gap: 4 }}>
                            <Text style={styles.label}>¿Cuántos gramos comiste?</Text>
                            <TextInput
                              style={styles.input}
                              value={logGramsInput}
                              onChangeText={setLogGramsInput}
                              keyboardType="decimal-pad"
                              placeholder="80"
                              placeholderTextColor={colors.textMuted}
                            />
                          </View>
                          <View style={{ flex: 1, gap: 4 }}>
                            <Text style={styles.label}>Peso total receta (g)</Text>
                            <TextInput
                              style={styles.input}
                              value={logTotalWeightInput}
                              onChangeText={setLogTotalWeightInput}
                              keyboardType="number-pad"
                              placeholder="1200"
                              placeholderTextColor={colors.textMuted}
                            />
                          </View>
                        </View>

                        <View style={styles.presetsRow}>
                          {[50, 80, 100, 150, 200].map((g) => (
                            <TouchableOpacity
                              key={g}
                              style={[
                                styles.servingChip,
                                Number(logGramsInput) === g && styles.servingChipActive,
                              ]}
                              onPress={() => setLogGramsInput(String(g))}
                            >
                              <Text
                                style={[
                                  styles.servingChipText,
                                  Number(logGramsInput) === g && styles.servingChipTextActive,
                                ]}
                              >
                                {g} g
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    ) : (
                      <View style={{ gap: 6 }}>
                        <Text style={styles.label}>
                          Porciones (receta rinde {logPickerRecipe.servings})
                        </Text>
                        <View style={styles.presetsRow}>
                          {[0.5, 1, 1.5, 2].map((s) => (
                            <TouchableOpacity
                              key={s}
                              style={[
                                styles.servingChip,
                                { flex: 1 },
                                logServingsCount === s && styles.servingChipActive,
                              ]}
                              onPress={() => setLogServingsCount(s)}
                            >
                              <Text
                                style={[
                                  styles.servingChipText,
                                  logServingsCount === s && styles.servingChipTextActive,
                                ]}
                              >
                                {s} porc.
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )}

                    {/* Live Calculated Preview */}
                    <View style={styles.macroGrid}>
                      <MacroSummaryTile label="Calorías" value={`${prevKcal}`} unit="kcal" color={colors.primary} />
                      <MacroSummaryTile label="Proteína" value={`${prevP}`} unit="g" color={colors.sky} />
                      <MacroSummaryTile label="Carbos" value={`${prevC}`} unit="g" color={colors.amber} />
                      <MacroSummaryTile label="Grasas" value={`${prevF}`} unit="g" color={colors.rose} />
                    </View>

                    {/* Meal Slot Selection */}
                    <View style={{ gap: 6 }}>
                      <Text style={styles.label}>¿En qué comida de Hoy?</Text>
                      <View style={styles.slotRow}>
                        {MEAL_SLOTS.map((slot) => (
                          <TouchableOpacity
                            key={slot.key}
                            style={[
                              styles.slotPill,
                              logMealType === slot.key && styles.slotPillActive,
                            ]}
                            onPress={() => setLogMealType(slot.key)}
                          >
                            <Text
                              style={[
                                styles.slotPillText,
                                logMealType === slot.key && styles.slotPillTextActive,
                              ]}
                            >
                              {slot.label}
                            </Text>
                          </TouchableOpacity>
                        ))}
                      </View>
                    </View>

                    <TouchableOpacity style={styles.calcBtn} onPress={handleConfirmLogRecipe}>
                      <Ionicons name="checkmark-circle-outline" size={18} color={colors.white} />
                      <Text style={styles.calcBtnText}>
                        Agregar a {MEAL_SLOTS.find((s) => s.key === logMealType)?.label ?? 'Hoy'} ({prevKcal} kcal)
                      </Text>
                    </TouchableOpacity>
                  </ScrollView>
                );
              })()}
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Share Recipe Modal (WhatsApp text or .json file) */}
      <ShareMealModal
        payload={sharingPayload}
        onClose={() => setSharingPayload(null)}
        onSharedToast={showToast}
      />

      {/* Receive Shared Recipe Modal (WhatsApp text or .json file) */}
      <ReceiveRecipeModal
        visible={receiveOpen}
        onClose={() => setReceiveOpen(false)}
        onImported={(recipe, updatedRecipes) => {
          setRecipes(updatedRecipes);
          setExpandedRecipeId(recipe.id);
          setCreatorOpen(false);
          showToast(`✓ Receta "${recipe.title}" guardada en tu recetario`);
        }}
      />

      {toastMsg && (
        <View style={styles.toastWrap} pointerEvents="none">
          <View style={styles.toastPill}>
            <Text style={styles.toastText}>{toastMsg}</Text>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
};

const MacroSummaryTile: React.FC<{
  label: string;
  value: string;
  unit: string;
  color: string;
}> = ({ label, value, unit, color }) => {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.macroTile}>
      <Text style={styles.macroTileLabel}>{label}</Text>
      <Text style={[styles.macroTileVal, { color }]}>
        {value}
        <Text style={styles.macroTileUnit}> {unit}</Text>
      </Text>
    </View>
  );
};

const makeStyles = () =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.bg },
    container: { padding: spacing.md, paddingBottom: 34, gap: 14 },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    receiveChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: 'rgba(16, 185, 129, 0.35)',
      paddingHorizontal: 11,
      paddingVertical: 8,
      borderRadius: radius.full,
    },
    receiveChipText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
    eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
    title: { color: colors.text, fontSize: 22, fontWeight: '900', marginTop: 2 },
    newBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.primary,
      paddingHorizontal: 13,
      paddingVertical: 8,
      borderRadius: radius.full,
    },
    newBtnActive: {
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primary,
    },
    newBtnText: { color: colors.white, fontSize: 12, fontWeight: '800' },
    creatorCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.md,
      gap: 12,
      ...cardShadow(),
    },
    sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
    cardTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
    label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
    input: {
      backgroundColor: colors.surfaceElevated,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.border,
      color: colors.text,
      paddingHorizontal: 12,
      paddingVertical: 10,
      fontSize: 14,
    },
    servingsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
    },
    servingsChips: { flexDirection: 'row', gap: 6 },
    servingChip: {
      minWidth: 32,
      height: 30,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceElevated,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: 8,
    },
    servingChipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
    servingChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '800' },
    servingChipTextActive: { color: colors.primary },
    ingHeaderRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
    },
    addIngChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: radius.full,
    },
    addIngChipText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
    ingRowCard: {
      backgroundColor: colors.surfaceElevated,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 9,
      gap: 7,
    },
    ingTopLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    ingNameInput: {
      backgroundColor: colors.surface,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.border,
      color: colors.text,
      paddingHorizontal: 10,
      paddingVertical: 8,
      fontSize: 13,
    },
    ingMeasureLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    amountInput: {
      width: 82,
      backgroundColor: colors.surface,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.border,
      color: colors.text,
      paddingHorizontal: 10,
      paddingVertical: 8,
      fontSize: 13,
      fontWeight: '700',
      textAlign: 'center',
    },
    unitSelectorBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surface,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 11,
      paddingVertical: 8,
    },
    unitSelectorText: { color: colors.text, fontSize: 13, fontWeight: '700' },
    calcBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.primary,
      paddingVertical: 13,
      borderRadius: radius.md,
      marginTop: 2,
    },
    calcBtnText: { color: colors.white, fontSize: 14, fontWeight: '800' },
    filterRow: { flexDirection: 'row', gap: 8 },
    filterPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: radius.full,
    },
    filterPillActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
    filterPillFavActive: {
      backgroundColor: 'rgba(245, 158, 11, 0.14)',
      borderColor: colors.amber,
    },
    filterPillText: { color: colors.textSecondary, fontSize: 12, fontWeight: '800' },
    filterPillTextActive: { color: colors.primary },
    center: { paddingVertical: 50, alignItems: 'center' },
    emptyCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      alignItems: 'center',
      gap: 8,
      ...cardShadow(),
    },
    emptyTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
    emptyDesc: {
      color: colors.textSecondary,
      fontSize: 12,
      textAlign: 'center',
      lineHeight: 18,
    },
    recipeCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.md,
      gap: 10,
      ...cardShadow(),
    },
    recipeHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
    recipeTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
    recipeMeta: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
    recipeActions: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 2 },
    servingToggleRow: { flexDirection: 'row', gap: 6 },
    miniToggle: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 6,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceElevated,
      borderWidth: 1,
      borderColor: colors.border,
    },
    miniToggleActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
    miniToggleText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
    miniToggleTextActive: { color: colors.primary },
    macroGrid: { flexDirection: 'row', gap: 6 },
    macroTile: {
      flex: 1,
      backgroundColor: colors.surfaceElevated,
      borderRadius: radius.sm,
      paddingVertical: 8,
      paddingHorizontal: 4,
      alignItems: 'center',
    },
    macroTileLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
    macroTileVal: {
      fontSize: 14,
      fontWeight: '900',
      marginTop: 2,
      fontVariant: ['tabular-nums'],
    },
    macroTileUnit: { fontSize: 10, color: colors.textSecondary, fontWeight: '600' },
    expandRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingVertical: 4,
    },
    expandRowText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
    tableBox: {
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      overflow: 'hidden',
      backgroundColor: colors.surfaceElevated,
    },
    tableHeaderRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 10,
      paddingVertical: 8,
      backgroundColor: colors.surfaceSoft,
      borderBottomWidth: 1,
      borderColor: colors.border,
    },
    th: {
      color: colors.textSecondary,
      fontSize: 11,
      fontWeight: '800',
      textAlign: 'right',
    },
    tableRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 10,
      paddingVertical: 8,
      borderBottomWidth: 1,
      borderColor: colors.border,
    },
    tableRowAlt: {
      backgroundColor: colors.surface,
    },
    tdName: { color: colors.text, fontSize: 12, fontWeight: '700' },
    tdPortion: { color: colors.textMuted, fontSize: 10, marginTop: 1 },
    tdNum: {
      color: colors.text,
      fontSize: 11,
      fontWeight: '700',
      textAlign: 'right',
      fontVariant: ['tabular-nums'],
    },
    tableFooterRow: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 10,
      paddingVertical: 9,
      backgroundColor: colors.primarySoft,
    },
    tfLabel: { color: colors.text, fontSize: 12, fontWeight: '900' },
    tfNum: {
      fontSize: 12,
      fontWeight: '900',
      textAlign: 'right',
      fontVariant: ['tabular-nums'],
    },
    noteBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      padding: 9,
      backgroundColor: colors.geminiSoft,
    },
    noteText: { flex: 1, color: colors.accentBodyText, fontSize: 11, lineHeight: 16 },
    logToTodayBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: 'rgba(16, 185, 129, 0.35)',
      paddingVertical: 9,
      borderRadius: radius.sm,
    },
    logToTodayText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
    modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'flex-end' },
    modalSheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      padding: spacing.lg,
      gap: 12,
    },
    modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    modalTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
    unitGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    unitOption: {
      width: '48%',
      backgroundColor: colors.surfaceElevated,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.sm,
      paddingVertical: 11,
      paddingHorizontal: 10,
    },
    unitOptionActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
    unitOptionText: { color: colors.text, fontSize: 13, fontWeight: '700' },
    unitOptionTextActive: { color: colors.primary },
    slotGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    slotOption: {
      width: '48%',
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: colors.primary,
      borderRadius: radius.md,
      paddingVertical: 12,
      alignItems: 'center',
    },
    slotOptionText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
    gramInputGrid: { flexDirection: 'row', gap: 10 },
    presetsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    slotRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    slotPill: {
      flexGrow: 1,
      minWidth: '18%',
      alignItems: 'center',
      paddingHorizontal: 10,
      paddingVertical: 9,
      borderRadius: radius.sm,
      backgroundColor: colors.surfaceElevated,
      borderWidth: 1,
      borderColor: colors.border,
    },
    slotPillActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
    slotPillText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
    slotPillTextActive: { color: colors.primary },
    toastWrap: {
      position: 'absolute',
      left: 16,
      right: 16,
      bottom: 16,
      alignItems: 'center',
    },
    toastPill: {
      backgroundColor: colors.toastBg,
      borderWidth: 1,
      borderColor: colors.primary,
      borderRadius: radius.full,
      paddingHorizontal: 16,
      paddingVertical: 10,
    },
    toastText: { color: colors.toastText, fontSize: 13, fontWeight: '800' },
  });
