import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../services/api';
import { useThemedStyles } from '../context/ThemeContext';
import { colors, radius, spacing } from '../theme/theme';
import type { MealType, ScannedProduct } from '../types/api';
import { showAlert } from '../utils/alerts';
import { pickMealPhoto } from '../utils/image';

interface Props {
  visible: boolean;
  mealType: MealType;
  date?: string;
  onClose: () => void;
  onLogged: (toastSummary?: string) => Promise<void> | void;
}

export const BarcodeScannerModal: React.FC<Props> = ({
  visible,
  mealType,
  date,
  onClose,
  onLogged,
}) => {
  const styles = useThemedStyles(makeStyles);
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraActive, setCameraActive] = useState(Platform.OS !== 'web');
  const [barcodeInput, setBarcodeInput] = useState('');
  const [searching, setSearching] = useState(false);
  const [notFoundCode, setNotFoundCode] = useState<string | null>(null);
  const [product, setProduct] = useState<ScannedProduct | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [gramsInput, setGramsInput] = useState('40');
  const [scanningLabel, setScanningLabel] = useState(false);
  const [savingMeal, setSavingMeal] = useState(false);
  const [nameQuery, setNameQuery] = useState('');
  const [searchingName, setSearchingName] = useState(false);
  const [nameResults, setNameResults] = useState<ScannedProduct[]>([]);

  useEffect(() => {
    if (visible) {
      setProduct(null);
      setWarnings([]);
      setNotFoundCode(null);
      setBarcodeInput('');
      setNameQuery('');
      setNameResults([]);
      setCameraActive(Platform.OS !== 'web');
    }
  }, [visible]);

  const handleLookup = async (rawCode: string) => {
    const cleaned = rawCode.replace(/\D/g, '').trim();
    if (cleaned.length < 6) {
      showAlert('Código muy corto', 'Ingresa un código de barras válido (mínimo 6 dígitos).');
      return;
    }

    setCameraActive(false);
    setBarcodeInput(cleaned);
    setSearching(true);
    setNotFoundCode(null);
    setProduct(null);
    setWarnings([]);

    try {
      const res = await api.lookupBarcode(cleaned);
      if (res.product) {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setProduct(res.product);
        setWarnings(res.warnings);
        setGramsInput(String(res.product.serving_grams));
      } else {
        setNotFoundCode(cleaned);
      }
    } catch (err) {
      showAlert('Error al buscar', err instanceof Error ? err.message : 'Intenta nuevamente.');
    } finally {
      setSearching(false);
    }
  };

  const handleNameSearch = async () => {
    const q = nameQuery.trim();
    if (q.length < 2) {
      showAlert('Escribe el nombre', 'Ingresa al menos 2 letras (ej. "protein soprole", "cereal vivo").');
      return;
    }
    setSearchingName(true);
    try {
      const res = await api.searchProductsByName(q);
      setNameResults(res.results);
      if (res.results.length === 0) {
        showAlert('Sin resultados', `No encontramos "${q}" en el catálogo Chile. Puedes fotografiar la tabla nutricional.`);
      }
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo buscar por nombre.');
    } finally {
      setSearchingName(false);
    }
  };

  const handlePickSearchResult = async (picked: ScannedProduct) => {
    try {
      const res = await api.selectSearchedProduct(picked, notFoundCode || barcodeInput || null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setProduct(res.product);
      setWarnings(res.warnings);
      setGramsInput(String(res.product.serving_grams));
      setNotFoundCode(null);
      setNameResults([]);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo seleccionar el producto.');
    }
  };

  const handleScanLabelFallback = async (source: 'camera' | 'library') => {
    setScanningLabel(true);
    try {
      const photo = await pickMealPhoto(source);
      if (!photo) return;
      const codeToUse = notFoundCode || barcodeInput || '';
      const res = await api.scanNutritionLabel({
        barcode: codeToUse,
        image_base64: photo.base64,
        image_mime_type: photo.mimeType,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setProduct(res.product);
      setWarnings(res.warnings);
      setNotFoundCode(null);
      setGramsInput(String(res.product.serving_grams));
    } catch (err) {
      showAlert(
        'Lectura de tabla nutricional',
        err instanceof Error ? err.message : 'No se pudo leer la etiqueta.',
      );
    } finally {
      setScanningLabel(false);
    }
  };

  const handleConfirmLog = async () => {
    if (!product) return;
    const grams = Number(gramsInput.replace(',', '.'));
    if (!Number.isFinite(grams) || grams < 1 || grams > 2000) {
      showAlert('Cantidad inválida', 'Ingresa los gramos consumidos (ej. 45).');
      return;
    }

    setSavingMeal(true);
    try {
      const res = await api.logScannedProduct({
        product,
        grams: Math.round(grams),
        meal_type: mealType,
        date,
      });
      await onLogged(`${res.meal.title} (${res.meal.calories} kcal)`);
      onClose();
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo guardar el producto.');
    } finally {
      setSavingMeal(false);
    }
  };

  const gramsNum = Math.max(0, Number(gramsInput.replace(',', '.')) || 0);
  const factor = gramsNum / 100;

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="barcode-outline" size={22} color={colors.primary} />
              <Text style={styles.title}>Escanear producto</Text>
            </View>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">
            {/* Live Android Camera Scanner */}
            {Platform.OS !== 'web' && cameraActive && !product && !searching && (
              <View style={styles.cameraWrap}>
                {!permission?.granted ? (
                  <View style={styles.permissionBox}>
                    <Ionicons name="camera-outline" size={28} color={colors.textSecondary} />
                    <Text style={styles.permText}>
                      Necesitamos permiso de cámara para escanear códigos de barras.
                    </Text>
                    <TouchableOpacity style={styles.permBtn} onPress={requestPermission}>
                      <Text style={styles.permBtnText}>Permitir cámara</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <>
                    <CameraView
                      style={styles.camera}
                      facing="back"
                      barcodeScannerSettings={{
                        barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128'],
                      }}
                      onBarcodeScanned={({ data }) => {
                        if (data && !searching) {
                          handleLookup(data);
                        }
                      }}
                    />
                    <View style={styles.reticleOverlay} pointerEvents="none">
                      <View style={styles.reticle} />
                      <Text style={styles.reticleHint}>Apunta al código de barras del envase</Text>
                    </View>
                  </>
                )}
              </View>
            )}

            {/* Manual Barcode Lookup (works on both PC Web and Android) */}
            {!product && (
              <View style={styles.lookupBox}>
                <Text style={styles.label}>
                  {Platform.OS === 'web'
                    ? 'Escribe el número del código de barras (EAN/UPC)'
                    : 'O ingresa el código de barras manualmente'}
                </Text>
                <View style={styles.row}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    value={barcodeInput}
                    onChangeText={setBarcodeInput}
                    placeholder="Ej: 7802900001001"
                    placeholderTextColor={colors.textMuted}
                    keyboardType="number-pad"
                  />
                  <TouchableOpacity
                    style={styles.searchBtn}
                    onPress={() => handleLookup(barcodeInput)}
                    disabled={searching}
                  >
                    {searching ? (
                      <ActivityIndicator size="small" color={colors.white} />
                    ) : (
                      <Ionicons name="search" size={18} color={colors.white} />
                    )}
                  </TouchableOpacity>
                </View>

                <TouchableOpacity
                  style={styles.labelDirectBtn}
                  onPress={() =>
                    handleScanLabelFallback(Platform.OS === 'web' ? 'library' : 'camera')
                  }
                  disabled={scanningLabel}
                >
                  {scanningLabel ? (
                    <ActivityIndicator size="small" color={colors.geminiLight} />
                  ) : (
                    <>
                      <Ionicons name="sparkles" size={15} color={colors.geminiLight} />
                      <Text style={styles.labelDirectText}>
                        Leer tabla nutricional con foto
                      </Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )}

            {/* Not found fallback -> Name search in Chile catalog + Gemini Nutrition Facts Label Reader */}
            {notFoundCode && !product && (
              <View style={styles.notFoundCard}>
                <Text style={styles.notFoundTitle}>
                  Código {notFoundCode} no encontrado
                </Text>
                <Text style={styles.notFoundDesc}>
                  Búscalo por nombre en el catálogo Chile o sácale 1 foto a su tabla nutricional:
                  quedará vinculado a este código en tu teléfono para próximas veces.
                </Text>

                <View style={styles.row}>
                  <TextInput
                    style={[styles.input, { flex: 1 }]}
                    value={nameQuery}
                    onChangeText={setNameQuery}
                    placeholder="Buscar por nombre (ej. protein soprole)"
                    placeholderTextColor={colors.textMuted}
                    returnKeyType="search"
                    onSubmitEditing={handleNameSearch}
                  />
                  <TouchableOpacity
                    style={styles.searchBtn}
                    onPress={handleNameSearch}
                    disabled={searchingName}
                  >
                    {searchingName ? (
                      <ActivityIndicator size="small" color={colors.white} />
                    ) : (
                      <Ionicons name="search" size={18} color={colors.white} />
                    )}
                  </TouchableOpacity>
                </View>

                {nameResults.length > 0 && (
                  <View style={{ gap: 6 }}>
                    {nameResults.map((item, idx) => (
                      <TouchableOpacity
                        key={`${item.barcode}-${idx}`}
                        style={styles.resultRow}
                        onPress={() => handlePickSearchResult(item)}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.resultName} numberOfLines={1}>
                            {item.name}
                          </Text>
                          <Text style={styles.resultMeta} numberOfLines={1}>
                            {item.brand ? `${item.brand} · ` : ''}
                            {item.kcal_per_100g} kcal · P {item.protein_per_100g}g / 100g
                          </Text>
                        </View>
                        <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
                      </TouchableOpacity>
                    ))}
                  </View>
                )}

                <View style={styles.row}>
                  {Platform.OS !== 'web' && (
                    <TouchableOpacity
                      style={[styles.geminiBtn, { flex: 1 }]}
                      onPress={() => handleScanLabelFallback('camera')}
                      disabled={scanningLabel}
                    >
                      <Ionicons name="camera-outline" size={16} color={colors.white} />
                      <Text style={styles.geminiBtnText}>Foto etiqueta</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={[styles.geminiBtn, { flex: 1 }]}
                    onPress={() => handleScanLabelFallback('library')}
                    disabled={scanningLabel}
                  >
                    {scanningLabel ? (
                      <ActivityIndicator size="small" color={colors.white} />
                    ) : (
                      <>
                        <Ionicons name="image-outline" size={16} color={colors.white} />
                        <Text style={styles.geminiBtnText}>
                          {Platform.OS === 'web' ? 'Subir foto de tabla nutricional' : 'Galería'}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Found Product Details & Grams Scaler */}
            {product && (
              <View style={styles.productCard}>
                <View style={styles.sourcePill}>
                  <Ionicons
                    name={
                      product.source === 'gemini_label' || product.source === 'gemini_web'
                        ? 'sparkles'
                        : 'checkmark-circle'
                    }
                    size={13}
                    color={
                      product.source === 'gemini_label' || product.source === 'gemini_web'
                        ? colors.geminiLight
                        : colors.primary
                    }
                  />
                  <Text style={styles.sourcePillText}>
                    {product.source === 'local_cache'
                      ? 'Guardado en tu teléfono'
                      : product.source === 'open_food_facts'
                        ? 'Catálogo Chile'
                        : product.source === 'gemini_web'
                          ? 'Identificado y guardado'
                          : 'Leído desde etiqueta y guardado'}
                  </Text>
                </View>

                <Text style={styles.productName}>{product.name}</Text>
                {!!product.brand && <Text style={styles.productBrand}>{product.brand}</Text>}
                <Text style={styles.per100}>
                  Por 100 g: {product.kcal_per_100g} kcal • P {product.protein_per_100g}g • C{' '}
                  {product.carbs_per_100g}g • G {product.fat_per_100g}g
                </Text>

                {warnings.length > 0 && (
                  <View style={styles.warningBox}>
                    <Ionicons name="warning" size={16} color={colors.rose} />
                    <View style={{ flex: 1, gap: 2 }}>
                      {warnings.map((w, i) => (
                        <Text key={i} style={styles.warningText}>
                          {w}
                        </Text>
                      ))}
                    </View>
                  </View>
                )}

                <Text style={styles.label}>¿Cuántos gramos comiste?</Text>
                <View style={styles.presetsRow}>
                  {[
                    { label: `1 porción (${product.serving_grams}g)`, g: product.serving_grams },
                    { label: '50 g', g: 50 },
                    { label: '100 g', g: 100 },
                    { label: '150 g', g: 150 },
                  ].map((p) => (
                    <TouchableOpacity
                      key={p.label}
                      style={[styles.presetChip, gramsNum === p.g && styles.presetChipActive]}
                      onPress={() => setGramsInput(String(p.g))}
                    >
                      <Text
                        style={[
                          styles.presetText,
                          gramsNum === p.g && { color: colors.primary },
                        ]}
                      >
                        {p.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <TextInput
                  style={styles.input}
                  value={gramsInput}
                  onChangeText={setGramsInput}
                  keyboardType="decimal-pad"
                  placeholder="Gramos"
                  placeholderTextColor={colors.textMuted}
                />

                {/* Live Scaled Macro Preview */}
                <View style={styles.scaledGrid}>
                  <MacroPreviewTile
                    label="Calorías"
                    value={`${Math.round(product.kcal_per_100g * factor)}`}
                    unit="kcal"
                    color={colors.primary}
                  />
                  <MacroPreviewTile
                    label="Proteína"
                    value={`${Math.round(product.protein_per_100g * factor)}`}
                    unit="g"
                    color={colors.sky}
                  />
                  <MacroPreviewTile
                    label="Carbos"
                    value={`${Math.round(product.carbs_per_100g * factor)}`}
                    unit="g"
                    color={colors.amber}
                  />
                  <MacroPreviewTile
                    label="Grasas"
                    value={`${Math.round(product.fat_per_100g * factor)}`}
                    unit="g"
                    color={colors.rose}
                  />
                </View>

                <View style={styles.row}>
                  <TouchableOpacity
                    style={styles.rescanBtn}
                    onPress={() => {
                      setProduct(null);
                      setWarnings([]);
                      setCameraActive(Platform.OS !== 'web');
                    }}
                  >
                    <Text style={styles.rescanText}>Otro código</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.confirmBtn, savingMeal && { opacity: 0.65 }]}
                    onPress={handleConfirmLog}
                    disabled={savingMeal}
                  >
                    {savingMeal ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <Text style={styles.confirmBtnText}>Registrar en Hoy</Text>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const MacroPreviewTile: React.FC<{
  label: string;
  value: string;
  unit: string;
  color: string;
}> = ({ label, value, unit, color }) => {
  const styles = useThemedStyles(makeStyles);
  return (
  <View style={styles.tile}>
    <Text style={styles.tileLabel}>{label}</Text>
    <Text style={[styles.tileVal, { color }]}>
      {value}
      <Text style={styles.tileUnit}> {unit}</Text>
    </Text>
  </View>
  );
};

const makeStyles = () => StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.78)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.lg,
    maxHeight: '92%',
    gap: 12,
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: colors.text, fontSize: 18, fontWeight: '900' },
  cameraWrap: {
    height: 220,
    borderRadius: radius.md,
    overflow: 'hidden',
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  camera: { flex: 1 },
  reticleOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  reticle: {
    width: 220,
    height: 92,
    borderWidth: 2,
    borderColor: colors.primary,
    borderRadius: 12,
    backgroundColor: 'rgba(16, 185, 129, 0.08)',
  },
  reticleHint: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
    backgroundColor: 'rgba(0,0,0,0.6)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  permissionBox: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 16, gap: 10 },
  permText: { color: colors.textSecondary, fontSize: 13, textAlign: 'center' },
  permBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: radius.sm,
  },
  permBtnText: { color: colors.white, fontWeight: '800', fontSize: 13 },
  lookupBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 8,
  },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  searchBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.sm,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  labelDirectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.geminiSoft,
    paddingVertical: 10,
    borderRadius: radius.sm,
    marginTop: 2,
  },
  labelDirectText: { color: colors.accentCardText, fontSize: 12, fontWeight: '700' },
  notFoundCard: {
    backgroundColor: colors.accentCardBg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.35)',
    padding: 12,
    gap: 8,
  },
  notFoundTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  notFoundDesc: { color: colors.accentBodyText, fontSize: 12, lineHeight: 18 },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  resultName: { color: colors.text, fontSize: 13, fontWeight: '700' },
  resultMeta: { color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  geminiBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.gemini,
    paddingVertical: 11,
    borderRadius: radius.sm,
  },
  geminiBtnText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  productCard: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 14,
    gap: 8,
  },
  sourcePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  sourcePillText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  productName: { color: colors.text, fontSize: 17, fontWeight: '900' },
  productBrand: { color: colors.primary, fontSize: 13, fontWeight: '700', marginTop: -4 },
  per100: { color: colors.textSecondary, fontSize: 12 },
  warningBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.roseSoft,
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.45)',
    borderRadius: radius.sm,
    padding: 9,
  },
  warningText: { color: colors.warningText, fontSize: 12, fontWeight: '700', lineHeight: 17 },
  presetsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  presetChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  presetChipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  presetText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  scaledGrid: { flexDirection: 'row', gap: 6, marginVertical: 4 },
  tile: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    padding: 8,
    alignItems: 'center',
  },
  tileLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  tileVal: { fontSize: 15, fontWeight: '900', marginTop: 2 },
  tileUnit: { fontSize: 10, color: colors.textSecondary, fontWeight: '600' },
  rescanBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  rescanText: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  confirmBtn: {
    flex: 1,
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  confirmBtnText: { color: colors.white, fontSize: 14, fontWeight: '800' },
});
