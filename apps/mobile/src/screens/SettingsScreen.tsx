import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { api, getApiUrl } from '../services/api';
import { useTheme, useThemedStyles } from '../context/ThemeContext';
import { cardShadow, colors, radius, spacing } from '../theme/theme';
import type { MealHistoryDay, MealLog, MealType } from '../types/api';
import { showAlert, showConfirm } from '../utils/alerts';
import { downloadBackupFile, pickBackupJsonFile } from '../utils/backupFile';

const MEAL_TYPE_LABELS: Record<MealType, string> = {
  breakfast: 'Desayuno',
  lunch: 'Almuerzo',
  snack: 'Snack 1',
  snack2: 'Snack 2',
  dinner: 'Once / Cena',
  post_workout: 'SOS Post-Entreno',
};

export const SettingsScreen: React.FC = () => {
  const styles = useThemedStyles(makeStyles);
  const { isLight, toggleThemeMode } = useTheme();
  const { user, profile, aiConfigured, geminiModel, updateGeminiSettings, refreshSession, signOut } =
    useAuth();

  // Water config state
  const [waterModalOpen, setWaterModalOpen] = useState(false);
  const [waterMlInput, setWaterMlInput] = useState('250');
  const [waterGoalLitersInput, setWaterGoalLitersInput] = useState('2.75');
  const [savingWater, setSavingWater] = useState(false);

  // Meal History modal state
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyDays, setHistoryDays] = useState<MealHistoryDay[]>([]);
  const [historyQuery, setHistoryQuery] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Gemini API Key config state
  const [geminiModalOpen, setGeminiModalOpen] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [geminiModelInput, setGeminiModelInput] = useState(geminiModel);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [savingGemini, setSavingGemini] = useState(false);

  // Backup JSON modal state
  const [backupModalOpen, setBackupModalOpen] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [importingBackup, setImportingBackup] = useState(false);

  // Account modal state
  const [accountModalOpen, setAccountModalOpen] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const [dayRes, geminiCfg] = await Promise.all([api.getMealsDay(), api.getGeminiConfig()]);
      setWaterMlInput(String(dayRes.water.ml_per_glass));
      setWaterGoalLitersInput((dayRes.water.goal_ml / 1000).toFixed(2));
      setGeminiKeyInput(geminiCfg.apiKey);
      setGeminiModelInput(geminiCfg.model);
    } catch {
      // ignore initial hydration glitches
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadSettings();
    }, [loadSettings]),
  );

  const handleSaveWater = async () => {
    const ml = Number(waterMlInput.replace(',', '.'));
    const liters = Number(waterGoalLitersInput.replace(',', '.'));
    if (!Number.isFinite(ml) || ml < 100 || ml > 1500) {
      showAlert('Tamaño de vaso inválido', 'Ingresa un valor entre 100 ml y 1500 ml (ej. 300).');
      return;
    }
    if (!Number.isFinite(liters) || liters < 1 || liters > 6) {
      showAlert('Meta diaria inválida', 'Ingresa una meta entre 1.0 y 6.0 litros al día.');
      return;
    }
    setSavingWater(true);
    try {
      const saved = await api.setWaterSettings({
        ml_per_glass: ml,
        goal_ml: Math.round(liters * 1000),
      });
      setWaterModalOpen(false);
      showAlert(
        'Hidratación actualizada',
        `Con vasos de ${saved.ml_per_glass} ml para ${(saved.goal_ml / 1000).toFixed(2)} L/día, tu meta quedó en ${saved.goal_glasses} vasos.`,
      );
    } finally {
      setSavingWater(false);
    }
  };

  const handleOpenHistory = async () => {
    setHistoryOpen(true);
    setLoadingHistory(true);
    try {
      const res = await api.getMealHistory();
      setHistoryDays(res.days);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo cargar el historial.');
    } finally {
      setLoadingHistory(false);
    }
  };

  const handleCopyHistoryMealToToday = async (meal: MealLog) => {
    try {
      const res = await api.copyMealToToday(meal);
      showAlert(
        'Copiado a Hoy',
        `"${res.meal.title}" (${res.meal.calories} kcal · ${res.meal.protein_g}g P) quedó registrado en Hoy.`,
      );
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo copiar.');
    }
  };

  const handleStarHistoryMeal = async (meal: MealLog) => {
    try {
      const res = await api.toggleFavoriteMeal(meal);
      showAlert(
        res.isFavorite ? 'Agregada a Favoritas' : 'Quitada de Favoritas',
        res.isFavorite
          ? `"${meal.title}" quedó guardada en tus ★ Favoritas de la pestaña Hoy.`
          : `"${meal.title}" se quitó de tus favoritas.`,
      );
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo guardar favorita.');
    }
  };

  const handleSaveGemini = async () => {
    const key = geminiKeyInput.trim();
    const model = geminiModelInput.trim() || 'gemini-3.5-flash-lite';
    setSavingGemini(true);
    try {
      if (key) {
        const check = await api.testGeminiConfig(key, model);
        if (!check.ok) {
          showAlert('No se pudo validar la clave', check.message);
          return;
        }
      }
      await updateGeminiSettings(key, model);
      setGeminiModalOpen(false);
      showAlert(
        key ? 'Gemini conectado en vivo' : 'Clave eliminada',
        key
          ? `Tu teléfono ahora habla directo con ${model}.`
          : 'Volviste a modo demo sin API Key.',
      );
    } finally {
      setSavingGemini(false);
    }
  };

  const handleOpenBackup = () => {
    setBackupModalOpen(true);
  };

  const handleDownloadBackup = async () => {
    setExportingBackup(true);
    try {
      const json = await api.exportBackup();
      const today = new Date().toISOString().slice(0, 10);
      const filename = `pulso-y-plato-respaldo-${today}.json`;
      const result = await downloadBackupFile(json, filename);
      if (result.method === 'web_download') {
        showAlert('Archivo descargado', `Se descargó "${filename}" en tu carpeta de Descargas.`);
      } else if (result.method === 'native_saved') {
        showAlert('Respaldo guardado', `Archivo creado: ${filename}`);
      }
    } catch (err) {
      showAlert(
        'Error al exportar',
        err instanceof Error ? err.message : 'No se pudo generar el archivo de respaldo.',
      );
    } finally {
      setExportingBackup(false);
    }
  };

  const handleImportBackupFile = async () => {
    setImportingBackup(true);
    try {
      const picked = await pickBackupJsonFile();
      if (!picked) return;
      showConfirm(
        'Restaurar respaldo',
        `¿Cargar los datos desde "${picked.filename}"? Esto reemplazará tus datos locales actuales.`,
        async () => {
          try {
            await api.importBackup(picked.content);
            await refreshSession();
            await loadSettings();
            setBackupModalOpen(false);
            showAlert(
              'Respaldo restaurado',
              `Se restauraron todos tus datos desde "${picked.filename}".`,
            );
          } catch (err) {
            showAlert(
              'Archivo inválido',
              err instanceof Error ? err.message : 'El archivo .json no corresponde a un respaldo de Pulso & Plato.',
            );
          }
        },
        'Restaurar',
      );
    } catch (err) {
      showAlert(
        'Error al leer archivo',
        err instanceof Error ? err.message : 'No se pudo abrir el archivo seleccionado.',
      );
    } finally {
      setImportingBackup(false);
    }
  };

  const computedGlasses = Math.max(
    2,
    Math.round(
      ((Number(waterGoalLitersInput.replace(',', '.')) || 2.5) * 1000) /
        Math.max(100, Number(waterMlInput) || 250),
    ),
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>CONFIGURACIÓN</Text>
            <Text style={styles.title}>Ajustes</Text>
          </View>
        </View>

        {/* Compact Settings Menu Rows */}
        <TouchableOpacity
          style={[
            styles.historyOpenBtn,
            { borderColor: isLight ? 'rgba(217, 119, 6, 0.35)' : 'rgba(245, 158, 11, 0.35)' },
          ]}
          onPress={toggleThemeMode}
          activeOpacity={0.8}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
            <View
              style={[
                styles.historyIconBox,
                { backgroundColor: isLight ? 'rgba(217, 119, 6, 0.14)' : 'rgba(245, 158, 11, 0.16)' },
              ]}
            >
              <Ionicons
                name={isLight ? 'sunny' : 'moon'}
                size={20}
                color={colors.amber}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.historyOpenTitle}>Apariencia de la app</Text>
              <Text style={styles.historyOpenSub}>
                {isLight ? 'Tema claro activo · Toca para pasar a oscuro' : 'Tema oscuro activo · Toca para pasar a claro'}
              </Text>
            </View>
          </View>
          <View
            style={[
              styles.themeTogglePill,
              isLight && styles.themeTogglePillLight,
            ]}
          >
            <Ionicons
              name={isLight ? 'sunny-outline' : 'moon-outline'}
              size={13}
              color={isLight ? colors.amber : colors.geminiLight}
            />
            <Text
              style={[
                styles.themeToggleText,
                { color: isLight ? colors.amber : colors.geminiLight },
              ]}
            >
              {isLight ? 'Claro' : 'Oscuro'}
            </Text>
          </View>
        </TouchableOpacity>

        <SettingsMenuRow
          icon="calendar-outline"
          iconColor={colors.primary}
          iconBg={colors.primarySoft}
          borderColor="rgba(16, 185, 129, 0.35)"
          title="Historial de comidas"
          subtitle="Consulta y busca todas tus comidas y agua por día"
          onPress={handleOpenHistory}
        />

        <SettingsMenuRow
          icon="water"
          iconColor={colors.sky}
          iconBg="rgba(56, 189, 248, 0.16)"
          borderColor="rgba(56, 189, 248, 0.30)"
          title="Hidratación y tamaño de vaso"
          subtitle={`Vasos de ${Number(waterMlInput) || 250} ml · Meta ${waterGoalLitersInput} L (${computedGlasses} vasos/día)`}
          onPress={() => setWaterModalOpen(true)}
        />

        <SettingsMenuRow
          icon="sparkles"
          iconColor={colors.geminiLight}
          iconBg={colors.geminiSoft}
          borderColor="rgba(129, 140, 248, 0.32)"
          title="Conexión Gemini"
          subtitle={
            aiConfigured
              ? `Conectado en vivo (${geminiModel})`
              : 'Modo demo · Toca para ingresar tu API Key'
          }
          onPress={() => setGeminiModalOpen(true)}
        />

        <SettingsMenuRow
          icon="cloud-download-outline"
          iconColor={colors.text}
          iconBg={colors.surfaceElevated}
          borderColor={colors.border}
          title="Respaldo local (JSON)"
          subtitle="Exporta o restaura tus comidas, entrenos, InBody y agua"
          onPress={handleOpenBackup}
        />

        <SettingsMenuRow
          icon="person-outline"
          iconColor={colors.rose}
          iconBg={colors.roseSoft}
          borderColor="rgba(244, 63, 94, 0.25)"
          title={`Perfil y cuenta${user?.name ? ` (${user.name})` : ''}`}
          subtitle={`${profile?.daily_calories ?? '--'} kcal/día · ${profile?.weight_kg ?? '--'} kg → ${profile?.target_weight_kg ?? '--'} kg`}
          onPress={() => setAccountModalOpen(true)}
        />
      </ScrollView>

      {/* Water Settings Modal */}
      <Modal visible={waterModalOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.sectionHeader}>
                <Ionicons name="water" size={20} color={colors.sky} />
                <Text style={styles.modalTitle}>Hidratación y tamaño de vaso</Text>
              </View>
              <TouchableOpacity onPress={() => setWaterModalOpen(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.label}>Tamaño rápido de vaso</Text>
            <View style={styles.presetRow}>
              {[200, 250, 300, 350, 500].map((ml) => {
                const active = Number(waterMlInput) === ml;
                return (
                  <TouchableOpacity
                    key={ml}
                    style={[styles.presetChip, active && styles.presetChipActive]}
                    onPress={() => setWaterMlInput(String(ml))}
                  >
                    <Text style={[styles.presetText, active && styles.presetTextActive]}>
                      {ml} ml
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.grid2}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.label}>Mililitros por vaso</Text>
                <TextInput
                  style={styles.input}
                  value={waterMlInput}
                  onChangeText={setWaterMlInput}
                  keyboardType="number-pad"
                  placeholder="300"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={styles.label}>Meta diaria (litros)</Text>
                <TextInput
                  style={styles.input}
                  value={waterGoalLitersInput}
                  onChangeText={setWaterGoalLitersInput}
                  keyboardType="decimal-pad"
                  placeholder="2.75"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
            </View>

            <Text style={styles.waterPreview}>
              Equivale automáticamente a {computedGlasses} vasos de {Number(waterMlInput) || 250} ml
              al día
            </Text>

            <TouchableOpacity
              style={[styles.skyBtn, savingWater && { opacity: 0.65 }]}
              onPress={handleSaveWater}
              disabled={savingWater}
            >
              {savingWater ? (
                <ActivityIndicator color={colors.bg} />
              ) : (
                <Text style={styles.skyBtnText}>Guardar vaso y meta de agua</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Gemini Connection Modal */}
      <Modal visible={geminiModalOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.sectionHeader}>
                <Ionicons name="sparkles" size={20} color={colors.geminiLight} />
                <Text style={styles.modalTitle}>Conexión Gemini</Text>
              </View>
              <TouchableOpacity onPress={() => setGeminiModalOpen(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.helperText}>
              Tu clave se guarda de forma privada en este dispositivo para conectar directo con Gemini
              sin servidores externos.
            </Text>
            <View style={styles.keyRow}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                value={geminiKeyInput}
                onChangeText={setGeminiKeyInput}
                placeholder="AIzaSy..."
                placeholderTextColor={colors.textMuted}
                secureTextEntry={!showGeminiKey}
                autoCapitalize="none"
                autoCorrect={false}
              />
              <TouchableOpacity style={styles.eyeBtn} onPress={() => setShowGeminiKey((v) => !v)}>
                <Ionicons
                  name={showGeminiKey ? 'eye-off-outline' : 'eye-outline'}
                  size={18}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>
            </View>
            <TextInput
              style={styles.input}
              value={geminiModelInput}
              onChangeText={setGeminiModelInput}
              placeholder="gemini-3.5-flash-lite"
              placeholderTextColor={colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TouchableOpacity
              style={[styles.geminiBtn, savingGemini && { opacity: 0.65 }]}
              onPress={handleSaveGemini}
              disabled={savingGemini}
            >
              {savingGemini ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text style={styles.geminiBtnText}>Probar y guardar conexión Gemini</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Account & Profile Modal */}
      <Modal visible={accountModalOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.sectionHeader}>
                <Ionicons name="person-outline" size={20} color={colors.rose} />
                <Text style={styles.modalTitle}>Perfil y cuenta</Text>
              </View>
              <TouchableOpacity onPress={() => setAccountModalOpen(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <Text style={styles.accountName}>{user?.name}</Text>
            <Text style={styles.helperText}>
              Meta base: {profile?.daily_calories} kcal • {profile?.protein_g}g P •{' '}
              {profile?.carbs_g}g C • {profile?.fat_g}g G
            </Text>
            <Text style={styles.helperText}>
              Peso: {profile?.weight_kg} kg → {profile?.target_weight_kg} kg • {getApiUrl()}
            </Text>
            <TouchableOpacity
              style={styles.logoutBtn}
              onPress={() => {
                setAccountModalOpen(false);
                signOut();
              }}
            >
              <Ionicons name="log-out-outline" size={18} color={colors.rose} />
              <Text style={styles.logoutText}>Cambiar perfil / salir</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Meal History Modal */}
      <Modal visible={historyOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '90%' }]}>
            <View style={styles.modalHeader}>
              <View style={styles.sectionHeader}>
                <Ionicons name="calendar-outline" size={20} color={colors.primary} />
                <Text style={styles.modalTitle}>Historial de comidas</Text>
              </View>
              <TouchableOpacity onPress={() => setHistoryOpen(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <TextInput
              style={styles.input}
              value={historyQuery}
              onChangeText={setHistoryQuery}
              placeholder="Buscar comida (ej. palta, salmón, pollo)..."
              placeholderTextColor={colors.textMuted}
            />

            <ScrollView style={{ maxHeight: 480 }} contentContainerStyle={{ gap: 12 }}>
              {loadingHistory ? (
                <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                  <ActivityIndicator size="large" color={colors.primary} />
                </View>
              ) : (
                (() => {
                  const q = historyQuery.trim().toLowerCase();
                  const filteredDays = historyDays
                    .map((day) => ({
                      ...day,
                      meals: q
                        ? day.meals.filter(
                            (m) =>
                              m.title.toLowerCase().includes(q) ||
                              m.raw_input.toLowerCase().includes(q),
                          )
                        : day.meals,
                    }))
                    .filter((d) => d.meals.length > 0);

                  if (filteredDays.length === 0) {
                    return (
                      <View style={styles.emptyCard}>
                        <Ionicons name="restaurant-outline" size={28} color={colors.textMuted} />
                        <Text style={styles.emptyText}>
                          {q
                            ? `No se encontraron comidas que coincidan con "${historyQuery}".`
                            : 'Aún no tienes comidas registradas en tu historial.'}
                        </Text>
                      </View>
                    );
                  }

                  return filteredDays.map((day) => (
                    <View key={day.date} style={styles.historyDayCard}>
                      <View style={styles.modalHeader}>
                        <Text style={styles.historyDateTitle}>{day.date}</Text>
                        <Text style={styles.historyDayKcal}>{day.total_calories} kcal</Text>
                      </View>
                      <Text style={styles.historyDayMacros}>
                        P {day.total_protein_g}g • C {day.total_carbs_g}g • G {day.total_fat_g}g
                        {day.water_glasses > 0
                          ? ` • 💧 ${day.water_glasses} vasos (${(day.water_ml / 1000).toFixed(2)} L)`
                          : ''}
                      </Text>

                      <View style={{ gap: 6, marginTop: 4 }}>
                        {day.meals.map((m) => (
                          <View key={m.id} style={styles.historyMealRow}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.historyMealTitle}>{m.title}</Text>
                                <Text style={styles.historyMealMeta}>
                                  {MEAL_TYPE_LABELS[m.meal_type] ?? m.meal_type} • {m.calories} kcal (P{' '}
                                  {m.protein_g}g · C {m.carbs_g}g · G {m.fat_g}g)
                                </Text>
                              </View>
                              <TouchableOpacity
                                style={styles.historyActionIcon}
                                onPress={() => handleStarHistoryMeal(m)}
                                hitSlop={6}
                              >
                                <Ionicons name="star-outline" size={16} color={colors.amber} />
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.historyCopyPill}
                                onPress={() => handleCopyHistoryMealToToday(m)}
                              >
                                <Ionicons name="copy-outline" size={13} color={colors.primary} />
                                <Text style={styles.historyCopyText}>Hoy</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        ))}
                      </View>
                    </View>
                  ));
                })()
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Backup Modal */}
      <Modal visible={backupModalOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={styles.sectionHeader}>
                <Ionicons name="cloud-download-outline" size={20} color={colors.primary} />
                <Text style={styles.modalTitle}>Respaldo local (JSON)</Text>
              </View>
              <TouchableOpacity onPress={() => setBackupModalOpen(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <Text style={styles.helperText}>
              Descarga un archivo .json con todas tus comidas, entrenos, InBody, agua y perfil, o
              selecciona un archivo guardado para restaurarlo.
            </Text>

            <TouchableOpacity
              style={[styles.primaryBtn, exportingBackup && { opacity: 0.65 }]}
              onPress={handleDownloadBackup}
              disabled={exportingBackup || importingBackup}
            >
              {exportingBackup ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <View style={styles.btnRow}>
                  <Ionicons name="download-outline" size={18} color={colors.white} />
                  <Text style={styles.geminiBtnText}>Descargar archivo de respaldo (.json)</Text>
                </View>
              )}
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.secondaryBtn, importingBackup && { opacity: 0.65 }]}
              onPress={handleImportBackupFile}
              disabled={exportingBackup || importingBackup}
            >
              {importingBackup ? (
                <ActivityIndicator color={colors.text} />
              ) : (
                <>
                  <Ionicons name="folder-open-outline" size={18} color={colors.text} />
                  <Text style={styles.secondaryBtnText}>Importar desde archivo (.json)</Text>
                </>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
};

const SettingsMenuRow: React.FC<{
  icon: React.ComponentProps<typeof Ionicons>['name'];
  iconColor: string;
  iconBg: string;
  borderColor: string;
  title: string;
  subtitle: string;
  onPress: () => void;
}> = ({ icon, iconColor, iconBg, borderColor, title, subtitle, onPress }) => {
  const styles = useThemedStyles(makeStyles);
  return (
  <TouchableOpacity style={[styles.historyOpenBtn, { borderColor }]} onPress={onPress}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
      <View style={[styles.historyIconBox, { backgroundColor: iconBg }]}>
        <Ionicons name={icon} size={20} color={iconColor} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.historyOpenTitle}>{title}</Text>
        <Text style={styles.historyOpenSub} numberOfLines={2}>
          {subtitle}
        </Text>
      </View>
    </View>
    <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
  </TouchableOpacity>
  );
};

const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { padding: spacing.md, paddingBottom: 34, gap: 14 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eyebrow: { color: colors.textSecondary, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  title: { color: colors.text, fontSize: 22, fontWeight: '900', marginTop: 2 },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  dot: { width: 8, height: 8, borderRadius: 99 },
  statusPillText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  historyOpenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    padding: spacing.md,
    gap: 8,
    ...cardShadow(),
  },
  historyIconBox: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyOpenTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  historyOpenSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  themeTogglePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.geminiSoft,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.35)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  themeTogglePillLight: {
    backgroundColor: 'rgba(217, 119, 6, 0.12)',
    borderColor: 'rgba(217, 119, 6, 0.4)',
  },
  themeToggleText: { fontSize: 12, fontWeight: '800' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 10,
  },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  helperText: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  presetChip: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: radius.full,
  },
  presetChipActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.18)',
    borderColor: colors.sky,
  },
  presetText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  presetTextActive: { color: colors.sky },
  grid2: { flexDirection: 'row', gap: 10 },
  keyRow: { flexDirection: 'row', gap: 8 },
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
  eyeBtn: {
    width: 42,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  waterPreview: { color: colors.sky, fontSize: 12, fontWeight: '700' },
  skyBtn: {
    backgroundColor: colors.sky,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  skyBtnText: { color: colors.bg, fontSize: 13, fontWeight: '800' },
  geminiBtn: {
    backgroundColor: colors.gemini,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  primaryBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  geminiBtnText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  btnRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  secondaryBtnText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  accountName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.roseSoft,
    paddingVertical: 12,
    borderRadius: radius.md,
    marginTop: 4,
  },
  logoutText: { color: colors.rose, fontWeight: '800', fontSize: 14 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: spacing.lg,
    gap: 12,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  emptyCard: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    padding: spacing.lg,
    alignItems: 'center',
    gap: 8,
  },
  emptyText: { color: colors.textSecondary, fontSize: 13, textAlign: 'center' },
  historyDayCard: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 4,
  },
  historyDateTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  historyDayKcal: { color: colors.primary, fontSize: 14, fontWeight: '900' },
  historyDayMacros: { color: colors.textSecondary, fontSize: 11 },
  historyMealRow: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    padding: 9,
    borderWidth: 1,
    borderColor: colors.border,
  },
  historyMealTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  historyMealMeta: { color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  historyActionIcon: {
    width: 30,
    height: 30,
    borderRadius: radius.sm,
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyCopyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 9,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  historyCopyText: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  backupTextArea: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    padding: 10,
    height: 180,
    fontSize: 11,
    textAlignVertical: 'top',
  },
});
