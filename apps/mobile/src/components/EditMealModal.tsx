import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { api } from '../services/api';
import { useThemedStyles } from '../context/ThemeContext';
import { colors, radius, spacing } from '../theme/theme';
import type { MealItem, MealLog, MealType } from '../types/api';
import { showAlert } from '../utils/alerts';

const MEAL_TYPE_OPTIONS: Array<{ key: MealType; label: string }> = [
  { key: 'breakfast', label: 'Desayuno' },
  { key: 'snack', label: 'Snack 1' },
  { key: 'lunch', label: 'Almuerzo' },
  { key: 'snack2', label: 'Snack 2' },
  { key: 'dinner', label: 'Once/Cena' },
];

interface ParsedPortion {
  amount: number;
  unit: string;
  isGramOrMl: boolean;
}

function parsePortionMeasure(portion: string): ParsedPortion {
  const clean = (portion || '').trim();
  if (!clean) return { amount: 1, unit: 'porción', isGramOrMl: false };

  // Handle fraction like "1/2 palta" or "1/4 taza"
  const fracMatch = clean.match(/^(\d+)\s*\/\s*(\d+)\s*([^\d(]*)/);
  if (fracMatch) {
    const num = Number(fracMatch[1]);
    const den = Number(fracMatch[2]) || 1;
    const unit = (fracMatch[3] || 'porción').trim() || 'porción';
    return {
      amount: Math.max(0.1, Number((num / den).toFixed(2))),
      unit,
      isGramOrMl: /^(g|gr|gramos?|ml|cc)$/i.test(unit),
    };
  }

  // Handle leading number + unit: "200 g", "23 g", "150 g (3 huevos)", "3 rebanadas (90 g)", "100 ml (medio vaso)", "1 taza (sin azúcar)"
  const leadMatch = clean.match(/^(\d+(?:[.,]\d+)?)\s*([a-zA-ZáéíóúñÁÉÍÓÚÑ.%]+)/);
  if (leadMatch) {
    const amount = Math.max(0.1, Number(leadMatch[1].replace(',', '.')) || 1);
    const unit = leadMatch[2].trim();
    return {
      amount,
      unit,
      isGramOrMl: /^(g|gr|gramos?|ml|cc)$/i.test(unit),
    };
  }

  // Handle grams/ml inside parentheses like "medio vaso (100 ml)"
  const parenGram = clean.match(/(\d+(?:[.,]\d+)?)\s*(g|gr|ml)\b/i);
  if (parenGram) {
    const amount = Math.max(0.1, Number(parenGram[1].replace(',', '.')) || 1);
    const unit = parenGram[2].toLowerCase() === 'gr' ? 'g' : parenGram[2].toLowerCase();
    return { amount, unit, isGramOrMl: true };
  }

  return { amount: 1, unit: 'porción', isGramOrMl: false };
}

function formatAmountNumber(val: number): string {
  if (Math.abs(val - Math.round(val)) < 0.01) return String(Math.round(val));
  return String(Number(val.toFixed(1)));
}

function formatScaledPortionLabel(amount: number, unit: string): string {
  const numStr = formatAmountNumber(amount);
  const lower = unit.toLowerCase();
  if (lower === 'porción' || lower === 'porcion') {
    return `${numStr} ${amount === 1 ? 'porción' : 'porciones'}`;
  }
  if (lower === 'unidad' || lower === 'unidades') {
    return `${numStr} ${amount === 1 ? 'unidad' : 'unidades'}`;
  }
  if (lower === 'rebanada' || lower === 'rebanadas') {
    return `${numStr} ${amount === 1 ? 'rebanada' : 'rebanadas'}`;
  }
  if (lower === 'taza' || lower === 'tazas') {
    return `${numStr} ${amount === 1 ? 'taza' : 'tazas'}`;
  }
  if (lower === 'cucharada' || lower === 'cucharadas') {
    return `${numStr} ${amount === 1 ? 'cucharada' : 'cucharadas'}`;
  }
  return `${numStr} ${unit}`;
}

interface Props {
  meal: MealLog | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}

export const EditMealModal: React.FC<Props> = ({ meal, onClose, onSaved }) => {
  const styles = useThemedStyles(makeStyles);
  const [title, setTitle] = useState('');
  const [mealType, setMealType] = useState<MealType>('lunch');
  const [items, setItems] = useState<MealItem[]>([]);
  const [calories, setCalories] = useState('0');
  const [protein, setProtein] = useState('0');
  const [carbs, setCarbs] = useState('0');
  const [fat, setFat] = useState('0');

  const [addInput, setAddInput] = useState('');
  const [addingItem, setAddingItem] = useState(false);
  const [saving, setSaving] = useState(false);

  // Per-item portion editing state
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [editBaseItem, setEditBaseItem] = useState<MealItem | null>(null);
  const [editBaseAmount, setEditBaseAmount] = useState(1);
  const [editUnit, setEditUnit] = useState('g');
  const [editIsGramOrMl, setEditIsGramOrMl] = useState(true);
  const [editAmountInput, setEditAmountInput] = useState('100');

  useEffect(() => {
    if (meal) {
      setTitle(meal.title);
      setMealType(meal.meal_type);
      const initialItems: MealItem[] =
        meal.items && meal.items.length > 0
          ? meal.items.map((i) => ({ ...i }))
          : [
              {
                name: meal.title,
                portion: '1 porción',
                calories: meal.calories,
                protein_g: meal.protein_g,
                carbs_g: meal.carbs_g,
                fat_g: meal.fat_g,
              },
            ];
      setItems(initialItems);
      setCalories(String(meal.calories));
      setProtein(String(meal.protein_g));
      setCarbs(String(meal.carbs_g));
      setFat(String(meal.fat_g));
      setAddInput('');
      setEditingIdx(null);
      setEditBaseItem(null);
    }
  }, [meal]);

  const recalcTotalsFromItems = (nextItems: MealItem[]) => {
    const sumKcal = Math.round(nextItems.reduce((s, i) => s + (i.calories || 0), 0));
    const sumP = Math.round(nextItems.reduce((s, i) => s + (i.protein_g || 0), 0));
    const sumC = Math.round(nextItems.reduce((s, i) => s + (i.carbs_g || 0), 0));
    const sumF = Math.round(nextItems.reduce((s, i) => s + (i.fat_g || 0), 0));
    setCalories(String(sumKcal));
    setProtein(String(sumP));
    setCarbs(String(sumC));
    setFat(String(sumF));
  };

  const handleRemoveItem = (idx: number) => {
    if (editingIdx === idx) {
      setEditingIdx(null);
      setEditBaseItem(null);
    } else if (editingIdx !== null && editingIdx > idx) {
      setEditingIdx(editingIdx - 1);
    }
    const next = items.filter((_, i) => i !== idx);
    setItems(next);
    recalcTotalsFromItems(next);
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  };

  const handleStartEditItem = (idx: number) => {
    if (editingIdx === idx) {
      setEditingIdx(null);
      setEditBaseItem(null);
      return;
    }
    const target = items[idx];
    if (!target) return;
    const parsed = parsePortionMeasure(target.portion);
    setEditingIdx(idx);
    setEditBaseItem({ ...target });
    setEditBaseAmount(parsed.amount);
    setEditUnit(parsed.unit);
    setEditIsGramOrMl(parsed.isGramOrMl);
    setEditAmountInput(formatAmountNumber(parsed.amount));
    Haptics.selectionAsync().catch(() => {});
  };

  const handleApplyEditItem = () => {
    if (editingIdx === null || !editBaseItem) return;
    const nextAmount = Number(editAmountInput.replace(',', '.'));
    if (!Number.isFinite(nextAmount) || nextAmount <= 0 || nextAmount > 10000) {
      showAlert('Cantidad inválida', 'Ingresa una porción válida mayor a 0.');
      return;
    }
    const ratio = nextAmount / Math.max(0.01, editBaseAmount);
    const updatedItem: MealItem = {
      ...editBaseItem,
      portion: formatScaledPortionLabel(nextAmount, editUnit),
      calories: Math.max(0, Math.round(editBaseItem.calories * ratio)),
      protein_g: Math.max(0, Math.round(editBaseItem.protein_g * ratio)),
      carbs_g: Math.max(0, Math.round(editBaseItem.carbs_g * ratio)),
      fat_g: Math.max(0, Math.round(editBaseItem.fat_g * ratio)),
    };
    const nextItems = items.map((it, i) => (i === editingIdx ? updatedItem : it));
    setItems(nextItems);
    recalcTotalsFromItems(nextItems);
    setEditingIdx(null);
    setEditBaseItem(null);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  };

  const handleStepEditAmount = (deltaDir: -1 | 1) => {
    const cur = Number(editAmountInput.replace(',', '.')) || editBaseAmount;
    const step = editIsGramOrMl ? (cur >= 50 ? 10 : 5) : 0.5;
    const next = Math.max(editIsGramOrMl ? 5 : 0.5, Number((cur + deltaDir * step).toFixed(1)));
    setEditAmountInput(formatAmountNumber(next));
  };

  const handleAddWithGemini = async () => {
    const cleaned = addInput.trim();
    if (cleaned.length < 2) {
      showAlert('Escribe qué agregar', 'Ej: "1 café con leche descremada" o "1 lámina de queso".');
      return;
    }
    setAddingItem(true);
    try {
      const res = await api.analyzeAddedFoodAI({ text: cleaned, meal_type: mealType });
      const nextItems = [...items, ...res.items];
      setItems(nextItems);
      // Add new item macros to current totals (preserving any manual edits already made)
      const addKcal = res.items.reduce((s, i) => s + (i.calories || 0), 0);
      const addP = res.items.reduce((s, i) => s + (i.protein_g || 0), 0);
      const addC = res.items.reduce((s, i) => s + (i.carbs_g || 0), 0);
      const addF = res.items.reduce((s, i) => s + (i.fat_g || 0), 0);
      setCalories(String(Math.round((Number(calories) || 0) + addKcal)));
      setProtein(String(Math.round((Number(protein) || 0) + addP)));
      setCarbs(String(Math.round((Number(carbs) || 0) + addC)));
      setFat(String(Math.round((Number(fat) || 0) + addF)));

      const addedLabel = res.items.map((i) => i.name).join(', ');
      if (addedLabel && !title.toLowerCase().includes(addedLabel.toLowerCase())) {
        setTitle((prev) => `${prev} + ${addedLabel}`.slice(0, 90));
      }
      setAddInput('');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo calcular el ingrediente.');
    } finally {
      setAddingItem(false);
    }
  };

  const handleSave = async () => {
    if (!meal) return;
    const kcalNum = Math.max(0, Math.round(Number(calories.replace(',', '.')) || 0));
    const pNum = Math.max(0, Math.round(Number(protein.replace(',', '.')) || 0));
    const cNum = Math.max(0, Math.round(Number(carbs.replace(',', '.')) || 0));
    const fNum = Math.max(0, Math.round(Number(fat.replace(',', '.')) || 0));

    setSaving(true);
    try {
      await api.updateMeal(meal.id, {
        title: title.trim() || meal.title,
        meal_type: mealType,
        items,
        calories: kcalNum,
        protein_g: pNum,
        carbs_g: cNum,
        fat_g: fNum,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await onSaved();
      onClose();
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudieron guardar los cambios.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={Boolean(meal)} animationType="slide" transparent>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="create-outline" size={20} color={colors.sky} />
              <Text style={styles.title}>Editar comida</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">
            {/* Meal slot selector */}
            <View style={{ gap: 5 }}>
              <Text style={styles.label}>Tiempo de comida</Text>
              <View style={styles.slotRow}>
                {MEAL_TYPE_OPTIONS.map((opt) => (
                  <TouchableOpacity
                    key={opt.key}
                    style={[styles.slotChip, mealType === opt.key && styles.slotChipActive]}
                    onPress={() => setMealType(opt.key)}
                  >
                    <Text
                      style={[
                        styles.slotChipText,
                        mealType === opt.key && styles.slotChipTextActive,
                      ]}
                    >
                      {opt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* Meal Title */}
            <View style={{ gap: 5 }}>
              <Text style={styles.label}>Nombre de la comida</Text>
              <TextInput
                style={styles.input}
                value={title}
                onChangeText={setTitle}
                placeholder="Ej: Huevos revueltos con tostada"
                placeholderTextColor={colors.textMuted}
              />
            </View>

            {/* Ingredients list with 1-tap edit portion & remove */}
            <View style={{ gap: 6 }}>
              <Text style={styles.label}>
                Alimentos incluidos ({items.length}) — edita porción o quita
              </Text>
              {items.length === 0 ? (
                <Text style={styles.emptyHint}>
                  Quitaste todos los ítems. Agrega algo abajo o ajusta las calorías manualmente.
                </Text>
              ) : (
                items.map((item, idx) => {
                  const isEditingThis = editingIdx === idx && editBaseItem !== null;
                  const parsedNum = Number(editAmountInput.replace(',', '.'));
                  const previewRatio =
                    isEditingThis && Number.isFinite(parsedNum) && parsedNum > 0
                      ? parsedNum / Math.max(0.01, editBaseAmount)
                      : 1;
                  const previewKcal = isEditingThis
                    ? Math.max(0, Math.round(editBaseItem.calories * previewRatio))
                    : item.calories;
                  const previewP = isEditingThis
                    ? Math.max(0, Math.round(editBaseItem.protein_g * previewRatio))
                    : item.protein_g;
                  const previewC = isEditingThis
                    ? Math.max(0, Math.round(editBaseItem.carbs_g * previewRatio))
                    : item.carbs_g;
                  const previewF = isEditingThis
                    ? Math.max(0, Math.round(editBaseItem.fat_g * previewRatio))
                    : item.fat_g;

                  const quickPresets = editIsGramOrMl
                    ? [0.5, 0.75, 1, 1.5, 2].map((f) => ({
                        val: Math.max(5, Math.round(editBaseAmount * f)),
                        label: `${Math.max(5, Math.round(editBaseAmount * f))} ${editUnit}`,
                      }))
                    : [0.5, 1, 1.5, 2, 3].map((v) => ({
                        val: v,
                        label: `${formatAmountNumber(v)} ${editUnit}`,
                      }));

                  return (
                    <View
                      key={`${item.name}-${idx}`}
                      style={[styles.itemCard, isEditingThis && styles.itemCardEditing]}
                    >
                      <View style={styles.itemRowTop}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemName}>
                            {item.name}
                            {item.portion ? ` (${item.portion})` : ''}
                          </Text>
                          <Text style={styles.itemMacros}>
                            {item.calories} kcal • P {item.protein_g}g · C {item.carbs_g}g · G{' '}
                            {item.fat_g}g
                          </Text>
                        </View>
                        <View style={styles.itemActions}>
                          <TouchableOpacity
                            style={[
                              styles.editCircleBtn,
                              isEditingThis && styles.editCircleBtnActive,
                            ]}
                            onPress={() => handleStartEditItem(idx)}
                            hitSlop={6}
                          >
                            <Ionicons name="pencil" size={12} color={colors.white} />
                          </TouchableOpacity>
                          <TouchableOpacity onPress={() => handleRemoveItem(idx)} hitSlop={6}>
                            <Ionicons name="close-circle" size={22} color={colors.rose} />
                          </TouchableOpacity>
                        </View>
                      </View>

                      {isEditingThis && (
                        <View style={styles.inlineEditor}>
                          <Text style={styles.inlineEditorLabel}>
                            Ajustar porción ({editUnit})
                          </Text>
                          <View style={styles.stepperRow}>
                            <TouchableOpacity
                              style={styles.stepBtn}
                              onPress={() => handleStepEditAmount(-1)}
                            >
                              <Ionicons name="remove" size={15} color={colors.text} />
                            </TouchableOpacity>
                            <View style={styles.amountFieldWrap}>
                              <TextInput
                                style={styles.amountField}
                                value={editAmountInput}
                                onChangeText={setEditAmountInput}
                                keyboardType="decimal-pad"
                                selectTextOnFocus
                              />
                              <Text style={styles.amountUnitText}>{editUnit}</Text>
                            </View>
                            <TouchableOpacity
                              style={styles.stepBtn}
                              onPress={() => handleStepEditAmount(1)}
                            >
                              <Ionicons name="add" size={15} color={colors.text} />
                            </TouchableOpacity>
                          </View>

                          <View style={styles.presetChipsRow}>
                            {quickPresets.map((p) => {
                              const active =
                                Math.abs((Number(editAmountInput.replace(',', '.')) || 0) - p.val) <
                                0.01;
                              return (
                                <TouchableOpacity
                                  key={p.label}
                                  style={[styles.presetChip, active && styles.presetChipActive]}
                                  onPress={() => setEditAmountInput(formatAmountNumber(p.val))}
                                >
                                  <Text
                                    style={[
                                      styles.presetChipText,
                                      active && styles.presetChipTextActive,
                                    ]}
                                  >
                                    {p.label}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>

                          <View style={styles.previewStrip}>
                            <Text style={styles.previewStripText}>
                              Nuevo cálculo: <Text style={{ color: colors.primary }}>{previewKcal} kcal</Text> • P {previewP}g · C {previewC}g · G {previewF}g
                            </Text>
                          </View>

                          <View style={styles.inlineBtnRow}>
                            <TouchableOpacity
                              style={styles.inlineCancelBtn}
                              onPress={() => {
                                setEditingIdx(null);
                                setEditBaseItem(null);
                              }}
                            >
                              <Text style={styles.inlineCancelText}>Cancelar</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={styles.inlineApplyBtn}
                              onPress={handleApplyEditItem}
                            >
                              <Ionicons name="checkmark" size={15} color={colors.white} />
                              <Text style={styles.inlineApplyText}>Aplicar porción</Text>
                            </TouchableOpacity>
                          </View>
                        </View>
                      )}
                    </View>
                  );
                })
              )}
            </View>

            {/* Add something new to this meal with Gemini */}
            <View style={styles.addBox}>
              <Text style={styles.addLabel}>¿Quieres agregar algo más a esta comida?</Text>
              <View style={styles.addRow}>
                <TextInput
                  style={[styles.input, { flex: 1, minWidth: 0 }]}
                  value={addInput}
                  onChangeText={setAddInput}
                  placeholder='Ej: "1 café con leche" o "1/2 palta"'
                  placeholderTextColor={colors.textMuted}
                  returnKeyType="done"
                  onSubmitEditing={handleAddWithGemini}
                />
                <TouchableOpacity
                  style={[styles.addBtn, addingItem && { opacity: 0.65 }]}
                  onPress={handleAddWithGemini}
                  disabled={addingItem}
                >
                  {addingItem ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <>
                      <Ionicons name="sparkles" size={14} color={colors.white} />
                      <Text style={styles.addBtnText}>Sumar</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            </View>

            {/* Manual Macro Override (0 tokens) */}
            <View style={{ gap: 5 }}>
              <Text style={styles.label}>Totales de esta comida (ajustables manualmente)</Text>
              <View style={styles.macroGrid}>
                <MacroInput label="Kcal" value={calories} onChangeText={setCalories} color={colors.primary} />
                <MacroInput label="Prot (g)" value={protein} onChangeText={setProtein} color={colors.sky} />
                <MacroInput label="Carbs (g)" value={carbs} onChangeText={setCarbs} color={colors.amber} />
                <MacroInput label="Grasa (g)" value={fat} onChangeText={setFat} color={colors.rose} />
              </View>
            </View>

            <TouchableOpacity
              style={[styles.saveBtn, saving && { opacity: 0.65 }]}
              onPress={handleSave}
              disabled={saving || addingItem}
            >
              {saving ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons name="checkmark-circle-outline" size={18} color={colors.white} />
                  <Text style={styles.saveBtnText}>Guardar cambios</Text>
                </>
              )}
            </TouchableOpacity>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const MacroInput: React.FC<{
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  color: string;
}> = ({ label, value, onChangeText, color }) => {
  const styles = useThemedStyles(makeStyles);
  return (
  <View style={styles.macroTile}>
    <Text style={[styles.macroLabel, { color }]}>{label}</Text>
    <TextInput
      style={styles.macroField}
      value={value}
      onChangeText={onChangeText}
      keyboardType="number-pad"
    />
  </View>
  );
};

const makeStyles = () => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.78)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: spacing.md,
    gap: 10,
    maxHeight: '90%',
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: colors.text, fontSize: 17, fontWeight: '900' },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  slotRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  slotChip: {
    flexGrow: 1,
    minWidth: '18%',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  slotChipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  slotChipText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  slotChipTextActive: { color: colors.primary },
  input: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13,
  },
  itemCard: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 8,
  },
  itemCardEditing: {
    borderColor: colors.sky,
    backgroundColor: colors.surface,
  },
  itemRowTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  itemActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  editCircleBtn: {
    width: 20,
    height: 20,
    borderRadius: 99,
    backgroundColor: colors.sky,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editCircleBtnActive: {
    backgroundColor: colors.primary,
  },
  inlineEditor: {
    borderTopWidth: 1,
    borderColor: colors.border,
    paddingTop: 8,
    gap: 8,
  },
  inlineEditorLabel: { color: colors.textSecondary, fontSize: 11, fontWeight: '800' },
  stepperRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  amountFieldWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.sky,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  amountField: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
    textAlign: 'center',
    minWidth: 48,
    paddingVertical: 2,
    fontVariant: ['tabular-nums'],
  },
  amountUnitText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  presetChipsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  presetChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  presetChipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  presetChipText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  presetChipTextActive: { color: colors.primary, fontWeight: '800' },
  previewStrip: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    paddingHorizontal: 9,
    paddingVertical: 6,
  },
  previewStripText: {
    color: colors.textSecondary,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  inlineBtnRow: { flexDirection: 'row', gap: 8 },
  inlineCancelBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  inlineCancelText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  inlineApplyBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
  },
  inlineApplyText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  itemName: { color: colors.text, fontSize: 13, fontWeight: '700' },
  itemMacros: { color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  emptyHint: { color: colors.textMuted, fontSize: 12, fontStyle: 'italic' },
  addBox: {
    backgroundColor: colors.accentCardBg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.35)',
    padding: 10,
    gap: 7,
  },
  addLabel: { color: colors.accentCardText, fontSize: 12, fontWeight: '800' },
  addRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.gemini,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: radius.sm,
  },
  addBtnText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  macroGrid: { flexDirection: 'row', gap: 6 },
  macroTile: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 6,
    alignItems: 'center',
    gap: 3,
  },
  macroLabel: { fontSize: 10, fontWeight: '800' },
  macroField: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '900',
    textAlign: 'center',
    width: '100%',
    paddingVertical: 2,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: radius.md,
    marginTop: 4,
  },
  saveBtnText: { color: colors.white, fontSize: 14, fontWeight: '800' },
});
