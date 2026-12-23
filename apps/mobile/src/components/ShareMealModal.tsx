import React, { useEffect, useMemo, useState } from 'react';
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
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { useThemedStyles } from '../context/ThemeContext';
import { colors, radius, spacing } from '../theme/theme';
import type { MealType, Recipe } from '../types/api';
import { showAlert } from '../utils/alerts';
import {
  checkSharedMealWarnings,
  parseSharedMealInput,
  payloadToRecipeIngredients,
  pickSharedMealJsonFile,
  scaleSharedMeal,
  shareMealAsJsonFile,
  shareMealAsWhatsAppText,
  type SharedMealPayload,
} from '../utils/mealShare';

const MEAL_TYPE_OPTIONS: Array<{ key: MealType; label: string }> = [
  { key: 'breakfast', label: 'Desayuno' },
  { key: 'snack', label: 'Snack 1' },
  { key: 'lunch', label: 'Almuerzo' },
  { key: 'snack2', label: 'Snack 2' },
  { key: 'dinner', label: 'Once/Cena' },
];

const PORTION_FACTORS = [
  { factor: 0.5, label: '50%' },
  { factor: 0.75, label: '75%' },
  { factor: 1, label: '100%' },
  { factor: 1.25, label: '125%' },
  { factor: 1.5, label: '150%' },
];

interface ShareProps {
  payload: SharedMealPayload | null;
  onClose: () => void;
  onSharedToast?: (msg: string) => void;
}

export const ShareMealModal: React.FC<ShareProps> = ({ payload, onClose, onSharedToast }) => {
  const styles = useThemedStyles(makeStyles);
  const [busy, setBusy] = useState(false);

  const handleShareWhatsApp = async () => {
    if (!payload) return;
    setBusy(true);
    try {
      await shareMealAsWhatsAppText(payload);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onClose();
      if (Platform.OS === 'web') {
        onSharedToast?.('✓ Mensaje copiado al portapapeles para enviar por WhatsApp');
      }
    } catch (err) {
      showAlert('Error al compartir', err instanceof Error ? err.message : 'No se pudo compartir.');
    } finally {
      setBusy(false);
    }
  };

  const handleShareJson = async () => {
    if (!payload) return;
    setBusy(true);
    try {
      const filename = await shareMealAsJsonFile(payload);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onClose();
      if (Platform.OS === 'web') {
        onSharedToast?.(`✓ Archivo ${filename} descargado`);
      }
    } catch (err) {
      showAlert('Error al exportar', err instanceof Error ? err.message : 'No se pudo crear el archivo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal visible={Boolean(payload)} animationType="slide" transparent>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="share-social" size={20} color={colors.primary} />
              <Text style={styles.title}>
                {payload?.kind === 'recipe' ? 'Compartir receta' : 'Compartir comida'}
              </Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {payload && (
            <>
              <View style={styles.previewBox}>
                <Text style={styles.previewTitle}>{payload.title}</Text>
                <Text style={styles.previewMacros}>
                  {payload.calories} kcal • P {payload.protein_g}g · C {payload.carbs_g}g · G{' '}
                  {payload.fat_g}g
                  {payload.kind === 'recipe' && payload.total_weight_g
                    ? ` · ~${Math.round(payload.total_weight_g)} g`
                    : ''}
                </Text>
                {payload.items.length > 1 && (
                  <View style={{ gap: 2, marginTop: 4 }}>
                    {payload.items.slice(0, 6).map((it, i) => (
                      <Text key={i} style={styles.previewItem}>
                        • {it.name} ({it.portion}) — {it.calories} kcal
                      </Text>
                    ))}
                    {payload.items.length > 6 && (
                      <Text style={styles.previewItem}>
                        • ...y {payload.items.length - 6} ingrediente(s) más
                      </Text>
                    )}
                  </View>
                )}
              </View>

              <Text style={styles.helper}>
                {payload.kind === 'recipe' ? (
                  <>
                    La otra persona solo copia tu mensaje de WhatsApp (o abre el archivo `.json`) y
                    toca{' '}
                    <Text style={{ color: colors.primary, fontWeight: '800' }}>Recibir</Text> en la
                    pestaña <Text style={{ color: colors.text, fontWeight: '800' }}>Recetas</Text>{' '}
                    para guardarla completa en su recetario.
                  </>
                ) : (
                  <>
                    La otra persona solo copia tu mensaje de WhatsApp (o abre el archivo `.json`) y
                    toca{' '}
                    <Text style={{ color: colors.primary, fontWeight: '800' }}>Recibir</Text> en
                    Pulso &amp; Plato. Puede incluso ajustar su porción (ej. 75%).
                  </>
                )}
              </Text>

              <TouchableOpacity
                style={[styles.primaryBtn, busy && { opacity: 0.65 }]}
                onPress={handleShareWhatsApp}
                disabled={busy}
              >
                {busy ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <>
                    <Ionicons name="logo-whatsapp" size={18} color={colors.white} />
                    <Text style={styles.primaryBtnText}>
                      {Platform.OS === 'web'
                        ? 'Copiar mensaje para WhatsApp'
                        : 'Enviar por WhatsApp / mensaje'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.secondaryBtn, busy && { opacity: 0.65 }]}
                onPress={handleShareJson}
                disabled={busy}
              >
                <Ionicons name="document-outline" size={17} color={colors.text} />
                <Text style={styles.secondaryBtnText}>Enviar como archivo (.json)</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
};

interface ReceiveProps {
  visible: boolean;
  defaultMealType: MealType;
  targetDate: string;
  targetDateLabel: string;
  onClose: () => void;
  onImported: (summary: string) => Promise<void> | void;
}

export const ReceiveMealModal: React.FC<ReceiveProps> = ({
  visible,
  defaultMealType,
  targetDate,
  targetDateLabel,
  onClose,
  onImported,
}) => {
  const styles = useThemedStyles(makeStyles);
  const { profile } = useAuth();
  const [pastedText, setPastedText] = useState('');
  const [parsedMeal, setParsedMeal] = useState<SharedMealPayload | null>(null);
  const [portionFactor, setPortionFactor] = useState(1);
  const [targetType, setTargetType] = useState<MealType>(defaultMealType);
  const [saveAsFavorite, setSaveAsFavorite] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (visible) {
      setPastedText('');
      setParsedMeal(null);
      setPortionFactor(1);
      setTargetType(defaultMealType);
      setSaveAsFavorite(false);
    }
  }, [visible, defaultMealType]);

  const handleTextChange = (text: string) => {
    setPastedText(text);
    const detected = parseSharedMealInput(text);
    if (detected) {
      setParsedMeal(detected);
      setTargetType(detected.meal_type);
      setPortionFactor(1);
    } else {
      setParsedMeal(null);
    }
  };

  const handlePickFile = async () => {
    try {
      const loaded = await pickSharedMealJsonFile();
      if (loaded) {
        setParsedMeal(loaded);
        setTargetType(loaded.meal_type);
        setPortionFactor(1);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    } catch (err) {
      showAlert(
        'Archivo no válido',
        err instanceof Error ? err.message : 'No se pudo leer el archivo.',
      );
    }
  };

  const scaled = useMemo(
    () => (parsedMeal ? scaleSharedMeal(parsedMeal, portionFactor) : null),
    [parsedMeal, portionFactor],
  );

  const warnings = useMemo(
    () => (parsedMeal ? checkSharedMealWarnings(parsedMeal, profile) : []),
    [parsedMeal, profile],
  );

  const handleConfirmImport = async () => {
    if (!scaled) return;
    setImporting(true);
    try {
      const res = await api.importSharedMealToDate({
        title: scaled.title,
        meal_type: targetType,
        items: scaled.items,
        calories: scaled.calories,
        protein_g: scaled.protein_g,
        carbs_g: scaled.carbs_g,
        fat_g: scaled.fat_g,
        from: scaled.from,
        date: targetDate,
        alsoSaveFavorite: saveAsFavorite,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await onImported(`${scaled.title} (${scaled.calories} kcal)`);
      onClose();
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo agregar la comida.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="download-outline" size={20} color={colors.primary} />
              <Text style={styles.title}>Recibir comida compartida</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ gap: 11 }} keyboardShouldPersistTaps="handled">
            {!scaled ? (
              <>
                <Text style={styles.helper}>
                  Pega aquí el mensaje que te enviaron por WhatsApp, o abre el archivo `.json`:
                </Text>
                <TextInput
                  style={styles.pasteInput}
                  value={pastedText}
                  onChangeText={handleTextChange}
                  placeholder="Pega aquí el mensaje de Pulso & Plato..."
                  placeholderTextColor={colors.textMuted}
                  multiline
                />
                {pastedText.trim().length > 10 && !parsedMeal && (
                  <Text style={styles.errorHint}>
                    No encontramos el código [PP:...] en ese texto. Asegúrate de copiar el mensaje
                    completo.
                  </Text>
                )}

                <TouchableOpacity style={styles.secondaryBtn} onPress={handlePickFile}>
                  <Ionicons name="folder-open-outline" size={17} color={colors.text} />
                  <Text style={styles.secondaryBtnText}>Importar desde archivo (.json)</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View style={styles.previewBox}>
                  <View style={styles.header}>
                    <Text style={styles.fromBadge}>
                      {scaled.from ? `Compartido por ${scaled.from}` : 'Comida detectada ✓'}
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        setParsedMeal(null);
                        setPastedText('');
                      }}
                    >
                      <Text style={styles.changeLink}>Cambiar</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.previewTitle}>{scaled.title}</Text>
                  <Text style={styles.previewMacros}>
                    {scaled.calories} kcal • P {scaled.protein_g}g · C {scaled.carbs_g}g · G{' '}
                    {scaled.fat_g}g
                  </Text>
                  {scaled.items.length > 1 && (
                    <View style={{ gap: 2, marginTop: 4 }}>
                      {scaled.items.map((it, i) => (
                        <Text key={i} style={styles.previewItem}>
                          • {it.name} ({it.portion}) — {it.calories} kcal
                        </Text>
                      ))}
                    </View>
                  )}
                </View>

                {warnings.length > 0 && (
                  <View style={styles.warnBox}>
                    <Ionicons name="warning" size={16} color={colors.rose} />
                    <View style={{ flex: 1, gap: 2 }}>
                      {warnings.map((w, i) => (
                        <Text key={i} style={styles.warnText}>
                          {w}
                        </Text>
                      ))}
                    </View>
                  </View>
                )}

                {/* Portion Scaler */}
                <View style={{ gap: 5 }}>
                  <Text style={styles.label}>¿Qué tamaño de porción comiste?</Text>
                  <View style={styles.chipRow}>
                    {PORTION_FACTORS.map((p) => (
                      <TouchableOpacity
                        key={p.label}
                        style={[
                          styles.slotChip,
                          portionFactor === p.factor && styles.portionChipActive,
                        ]}
                        onPress={() => setPortionFactor(p.factor)}
                      >
                        <Text
                          style={[
                            styles.slotChipText,
                            portionFactor === p.factor && { color: colors.sky },
                          ]}
                        >
                          {p.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                {/* Target Meal Type */}
                <View style={{ gap: 5 }}>
                  <Text style={styles.label}>Agregar en {targetDateLabel} como:</Text>
                  <View style={styles.chipRow}>
                    {MEAL_TYPE_OPTIONS.map((opt) => (
                      <TouchableOpacity
                        key={opt.key}
                        style={[styles.slotChip, targetType === opt.key && styles.slotChipActive]}
                        onPress={() => setTargetType(opt.key)}
                      >
                        <Text
                          style={[
                            styles.slotChipText,
                            targetType === opt.key && styles.slotChipTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>

                {/* Optional save as favorite */}
                <TouchableOpacity
                  style={styles.favCheckRow}
                  onPress={() => setSaveAsFavorite((v) => !v)}
                >
                  <Ionicons
                    name={saveAsFavorite ? 'checkbox' : 'square-outline'}
                    size={19}
                    color={saveAsFavorite ? colors.amber : colors.textSecondary}
                  />
                  <Text style={styles.favCheckText}>
                    Guardar también en mis ★ Favoritas
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.primaryBtn, importing && { opacity: 0.65 }]}
                  onPress={handleConfirmImport}
                  disabled={importing}
                >
                  {importing ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <>
                      <Ionicons name="checkmark-circle-outline" size={18} color={colors.white} />
                      <Text style={styles.primaryBtnText}>
                        Agregar a {targetDateLabel}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

interface ReceiveRecipeProps {
  visible: boolean;
  onClose: () => void;
  onImported: (recipe: Recipe, recipes: Recipe[]) => void;
}

export const ReceiveRecipeModal: React.FC<ReceiveRecipeProps> = ({
  visible,
  onClose,
  onImported,
}) => {
  const styles = useThemedStyles(makeStyles);
  const { profile } = useAuth();
  const [pastedText, setPastedText] = useState('');
  const [parsed, setParsed] = useState<SharedMealPayload | null>(null);
  const [saveAsFavorite, setSaveAsFavorite] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (visible) {
      setPastedText('');
      setParsed(null);
      setSaveAsFavorite(false);
    }
  }, [visible]);

  const handleTextChange = (text: string) => {
    setPastedText(text);
    const detected = parseSharedMealInput(text);
    setParsed(detected);
  };

  const handlePickFile = async () => {
    try {
      const loaded = await pickSharedMealJsonFile();
      if (loaded) {
        setParsed(loaded);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
    } catch (err) {
      showAlert(
        'Archivo no válido',
        err instanceof Error ? err.message : 'No se pudo leer el archivo.',
      );
    }
  };

  const warnings = useMemo(
    () => (parsed ? checkSharedMealWarnings(parsed, profile) : []),
    [parsed, profile],
  );

  const ingredientsPreview = useMemo(
    () => (parsed ? payloadToRecipeIngredients(parsed) : []),
    [parsed],
  );

  const handleConfirmImport = async () => {
    if (!parsed) return;
    setImporting(true);
    try {
      const res = await api.importSharedRecipe({
        title: parsed.title,
        servings: parsed.servings ?? 1,
        total_weight_g: parsed.total_weight_g,
        ingredients: ingredientsPreview,
        total_calories: parsed.calories,
        total_protein_g: parsed.protein_g,
        total_carbs_g: parsed.carbs_g,
        total_fat_g: parsed.fat_g,
        ai_notes: parsed.ai_notes,
        from: parsed.from,
        is_favorite: saveAsFavorite,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      onImported(res.recipe, res.recipes);
      onClose();
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo guardar la receta.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="download-outline" size={20} color={colors.primary} />
              <Text style={styles.title}>Recibir receta compartida</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ gap: 11 }} keyboardShouldPersistTaps="handled">
            {!parsed ? (
              <>
                <Text style={styles.helper}>
                  Pega aquí el mensaje de WhatsApp que te enviaron con la receta, o abre el archivo
                  `.json`:
                </Text>
                <TextInput
                  style={styles.pasteInput}
                  value={pastedText}
                  onChangeText={handleTextChange}
                  placeholder="Pega aquí el mensaje con código [PP:...] de Pulso & Plato..."
                  placeholderTextColor={colors.textMuted}
                  multiline
                />
                {pastedText.trim().length > 10 && !parsed && (
                  <Text style={styles.errorHint}>
                    No encontramos el código [PP:...] en ese texto. Asegúrate de copiar el mensaje
                    completo.
                  </Text>
                )}

                <TouchableOpacity style={styles.secondaryBtn} onPress={handlePickFile}>
                  <Ionicons name="folder-open-outline" size={17} color={colors.text} />
                  <Text style={styles.secondaryBtnText}>Importar desde archivo (.json)</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <View style={styles.previewBox}>
                  <View style={styles.header}>
                    <Text style={styles.fromBadge}>
                      {parsed.from ? `Compartida por ${parsed.from}` : 'Receta detectada ✓'}
                    </Text>
                    <TouchableOpacity
                      onPress={() => {
                        setParsed(null);
                        setPastedText('');
                      }}
                    >
                      <Text style={styles.changeLink}>Cambiar</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.previewTitle}>{parsed.title}</Text>
                  <Text style={styles.previewMacros}>
                    {parsed.calories} kcal • P {parsed.protein_g}g · C {parsed.carbs_g}g · G{' '}
                    {parsed.fat_g}g
                  </Text>
                  <Text style={styles.previewItem}>
                    {ingredientsPreview.length} ingrediente(s)
                    {parsed.servings && parsed.servings > 1
                      ? ` · Rinde ${parsed.servings} porciones`
                      : ''}
                    {parsed.total_weight_g ? ` · ~${Math.round(parsed.total_weight_g)} g` : ''}
                  </Text>
                  {ingredientsPreview.length > 0 && (
                    <View style={{ gap: 2, marginTop: 4 }}>
                      {ingredientsPreview.slice(0, 8).map((ing, i) => (
                        <Text key={i} style={styles.previewItem}>
                          • {ing.name} ({ing.portion_label}) — {ing.calories} kcal
                        </Text>
                      ))}
                      {ingredientsPreview.length > 8 && (
                        <Text style={styles.previewItem}>
                          • ...y {ingredientsPreview.length - 8} ingrediente(s) más
                        </Text>
                      )}
                    </View>
                  )}
                </View>

                {warnings.length > 0 && (
                  <View style={styles.warnBox}>
                    <Ionicons name="warning" size={16} color={colors.rose} />
                    <View style={{ flex: 1, gap: 2 }}>
                      {warnings.map((w, i) => (
                        <Text key={i} style={styles.warnText}>
                          {w}
                        </Text>
                      ))}
                    </View>
                  </View>
                )}

                <TouchableOpacity
                  style={styles.favCheckRow}
                  onPress={() => setSaveAsFavorite((v) => !v)}
                >
                  <Ionicons
                    name={saveAsFavorite ? 'checkbox' : 'square-outline'}
                    size={19}
                    color={saveAsFavorite ? colors.amber : colors.textSecondary}
                  />
                  <Text style={styles.favCheckText}>
                    Marcar también como ★ Favorita
                  </Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[styles.primaryBtn, importing && { opacity: 0.65 }]}
                  onPress={handleConfirmImport}
                  disabled={importing}
                >
                  {importing ? (
                    <ActivityIndicator color={colors.white} />
                  ) : (
                    <>
                      <Ionicons name="book-outline" size={18} color={colors.white} />
                      <Text style={styles.primaryBtnText}>Guardar en mis Recetas</Text>
                    </>
                  )}
                </TouchableOpacity>
              </>
            )}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const makeStyles = () => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.78)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: spacing.md,
    gap: 11,
    maxHeight: '88%',
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: colors.text, fontSize: 17, fontWeight: '900' },
  helper: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  previewBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 4,
  },
  fromBadge: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  changeLink: { color: colors.geminiLight, fontSize: 12, fontWeight: '700' },
  previewTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  previewMacros: { color: colors.amber, fontSize: 12, fontWeight: '700' },
  previewItem: { color: colors.textSecondary, fontSize: 11, lineHeight: 16 },
  pasteInput: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    padding: 12,
    fontSize: 13,
    minHeight: 96,
    textAlignVertical: 'top',
  },
  errorHint: { color: colors.rose, fontSize: 12, fontWeight: '600' },
  warnBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.roseSoft,
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.4)',
    borderRadius: radius.sm,
    padding: 9,
  },
  warnText: { color: colors.warningText, fontSize: 12, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  slotChip: {
    flexGrow: 1,
    minWidth: '18%',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  slotChipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  portionChipActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    borderColor: colors.sky,
  },
  slotChipText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  slotChipTextActive: { color: colors.primary },
  favCheckRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  favCheckText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  primaryBtnText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  secondaryBtnText: { color: colors.text, fontSize: 13, fontWeight: '700' },
});
