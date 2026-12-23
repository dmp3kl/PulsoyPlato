import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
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
import {
  analyzeWorkoutProgression,
  type ExerciseProgressStatus,
} from '../local/workoutProgression';
import { api } from '../services/api';
import { useThemedStyles } from '../context/ThemeContext';
import { cardShadow, colors, radius, spacing } from '../theme/theme';
import type {
  ActivityLog,
  ExtractedCyclingPhoto,
  ExtractedWorkoutPhoto,
  WorkoutSession,
} from '../types/api';
import { showAlert, showConfirm } from '../utils/alerts';
import { pickMealPhoto, pickMultiplePhotos, type SelectedMealPhoto } from '../utils/image';

function formatExerciseSets(
  sets: Array<{ weight_kg: number; reps: number }>,
): string {
  if (!sets || sets.length === 0) return '';
  const allSame = sets.every(
    (s) => s.weight_kg === sets[0].weight_kg && s.reps === sets[0].reps,
  );
  if (allSame) {
    return `${sets.length} series × ${sets[0].weight_kg} kg × ${sets[0].reps} reps`;
  }
  return sets.map((s) => `${s.weight_kg}kg×${s.reps}`).join(' · ');
}

const EFFORT_OPTIONS: Array<{ k: ActivityLog['effort_level']; l: string }> = [
  { k: 'light', l: 'Liviano' },
  { k: 'moderate', l: 'Fuerte / Bien' },
  { k: 'hard', l: 'Exigente' },
  { k: 'drained', l: 'Muy agotado/a' },
];

export const WorkoutScreen: React.FC = () => {
  const styles = useThemedStyles(makeStyles);
  const [recentSessions, setRecentSessions] = useState<WorkoutSession[]>([]);
  const [cyclingLogs, setCyclingLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Gym Multi-Screenshot Import (exercise detail tables + optional Google Health dark screenshot; images are never saved)
  const [workoutPhotos, setWorkoutPhotos] = useState<SelectedMealPhoto[]>([]);
  const [photoEffort, setPhotoEffort] = useState<ActivityLog['effort_level']>('moderate');
  const [photoNotes, setPhotoNotes] = useState('');
  const [scanningWorkout, setScanningWorkout] = useState(false);
  const [lastImported, setLastImported] = useState<ExtractedWorkoutPhoto | null>(null);
  const [lastImportedSessionId, setLastImportedSessionId] = useState<string | null>(null);

  const progression = useMemo(
    () => analyzeWorkoutProgression(recentSessions),
    [recentSessions],
  );

  // Cycling Screenshot Telemetry Import (Fitbit / Strava / Garmin -> 8 metrics)
  const [cyclingPhoto, setCyclingPhoto] = useState<SelectedMealPhoto | null>(null);
  const [cyclingEffort, setCyclingEffort] = useState<ActivityLog['effort_level']>('hard');
  const [cyclingNotes, setCyclingNotes] = useState('');
  const [scanningCycling, setScanningCycling] = useState(false);
  const [lastCyclingImported, setLastCyclingImported] = useState<ExtractedCyclingPhoto | null>(null);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [sessRes, actRes] = await Promise.all([
        api.getWorkoutSessions(),
        api.getActivities(),
      ]);
      setRecentSessions(sessRes.recentSessions);
      setCyclingLogs(actRes.activities);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo cargar tu historial.');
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

  const handlePickWorkoutScreenshots = async (mode: 'camera' | 'multiple') => {
    try {
      if (mode === 'camera') {
        const one = await pickMealPhoto('camera');
        if (one) {
          setWorkoutPhotos((prev) => [...prev, one].slice(0, 12));
          setLastImported(null);
        }
        return;
      }
      const picked = await pickMultiplePhotos(12);
      if (picked.length > 0) {
        setWorkoutPhotos((prev) => [...prev, ...picked].slice(0, 12));
        setLastImported(null);
      }
    } catch (err) {
      showAlert(
        'Capturas de gimnasio',
        err instanceof Error ? err.message : 'No se pudieron cargar las imágenes.',
      );
    }
  };

  const handleImportWorkoutPhotos = async () => {
    if (workoutPhotos.length === 0) return;
    setScanningWorkout(true);
    try {
      const res = await api.logWorkoutFromPhotos({
        images: workoutPhotos.map((p) => ({ base64: p.base64, mimeType: p.mimeType })),
        effort_level: photoEffort,
        feeling_notes: photoNotes.trim(),
      });
      setLastImported(res.extracted);
      setLastImportedSessionId(res.session.id);
      // Discard temporary screenshots immediately — only structured workout data is kept!
      setWorkoutPhotos([]);
      setPhotoNotes('');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await load();
    } catch (err) {
      showAlert(
        'Error al analizar capturas',
        err instanceof Error ? err.message : 'No se pudieron leer las capturas de gimnasio.',
      );
    } finally {
      setScanningWorkout(false);
    }
  };

  const handlePickCyclingScreenshot = async (source: 'camera' | 'library') => {
    try {
      const picked = await pickMealPhoto(source);
      if (picked) {
        setCyclingPhoto(picked);
        setLastCyclingImported(null);
      }
    } catch (err) {
      showAlert(
        'Captura de bicicleta',
        err instanceof Error ? err.message : 'No se pudo cargar la captura.',
      );
    }
  };

  const handleImportCyclingPhoto = async () => {
    if (!cyclingPhoto) return;
    setScanningCycling(true);
    try {
      const res = await api.logCyclingFromPhoto({
        image_base64: cyclingPhoto.base64,
        image_mime_type: cyclingPhoto.mimeType,
        effort_level: cyclingEffort,
        feeling_notes: cyclingNotes.trim(),
      });
      setLastCyclingImported(res.extracted);
      setCyclingPhoto(null);
      setCyclingNotes('');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await load();
    } catch (err) {
      showAlert(
        'Error al analizar bicicleta',
        err instanceof Error ? err.message : 'No se pudo leer la captura de bicicleta.',
      );
    } finally {
      setScanningCycling(false);
    }
  };

  const handleDeleteSession = (id: string) => {
    showConfirm(
      'Eliminar entrenamiento',
      '¿Quitar esta sesión de gimnasio de tu historial?',
      async () => {
        await api.deleteWorkoutSession(id);
        await load();
      },
      'Eliminar',
    );
  };

  const handleDeleteCycling = (id: string) => {
    showConfirm(
      'Eliminar salida',
      '¿Quitar esta salida en bicicleta de tu historial?',
      async () => {
        await api.deleteActivity(id);
        await load();
      },
      'Eliminar',
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.primary} />
        }
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Text style={styles.eyebrow}>ENTRENAMIENTO Y CARDIO</Text>
          <Text style={styles.title}>Entreno</Text>
        </View>

        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : (
          <>
            {/* CARD 1: GYM MULTI-SCREENSHOTS (Exercise details + Google Health) */}
            <View style={styles.photoImportCard}>
              <View style={styles.cardHeaderRow}>
                <Ionicons name="barbell" size={17} color={colors.geminiLight} />
                <Text style={styles.photoImportEyebrow}>GIMNASIO POR CAPTURAS</Text>
              </View>
              <Text style={styles.cardDesc}>
                Selecciona <Text style={styles.bold}>las capturas de tus ejercicios</Text> junto con
                la de <Text style={styles.bold}>Google Health</Text>. Se extraen pesos, FC y
                calorías; las fotos no se guardan.
              </Text>

              <View style={styles.btnRow}>
                {Platform.OS !== 'web' && (
                  <TouchableOpacity
                    style={styles.photoPickBtn}
                    onPress={() => handlePickWorkoutScreenshots('camera')}
                    disabled={scanningWorkout}
                  >
                    <Ionicons name="camera-outline" size={16} color={colors.white} />
                    <Text style={styles.photoPickBtnText}>Cámara</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={styles.photoPickBtn}
                  onPress={() => handlePickWorkoutScreenshots('multiple')}
                  disabled={scanningWorkout}
                >
                  <Ionicons name="images-outline" size={16} color={colors.white} />
                  <Text style={styles.photoPickBtnText} numberOfLines={1}>
                    {workoutPhotos.length > 0
                      ? `Agregar más (${workoutPhotos.length}/12)`
                      : 'Seleccionar capturas'}
                  </Text>
                </TouchableOpacity>
              </View>

              {workoutPhotos.length > 0 && (
                <View style={styles.photoReadyBox}>
                  <View style={styles.resultHeader}>
                    <Text style={styles.photoReadyTitle}>
                      {workoutPhotos.length} captura(s) listas
                    </Text>
                    <TouchableOpacity onPress={() => setWorkoutPhotos([])}>
                      <Text style={styles.clearLink}>Quitar todas</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.photoReadySub}>
                    Solo se guardarán los datos de ejercicios y métricas; las imágenes se descartan
                    automáticamente.
                  </Text>

                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8, paddingVertical: 4 }}
                  >
                    {workoutPhotos.map((photo, idx) => (
                      <View key={`wp-${idx}`} style={styles.thumbWrap}>
                        <Image source={{ uri: photo.uri }} style={styles.workoutThumb} />
                        <TouchableOpacity
                          style={styles.thumbRemoveBtn}
                          onPress={() =>
                            setWorkoutPhotos((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          <Ionicons name="close" size={12} color={colors.white} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </ScrollView>

                  <Text style={styles.fieldLabel}>¿Cómo terminaste esta sesión?</Text>
                  <View style={styles.chipsWrap}>
                    {EFFORT_OPTIONS.map((ef) => (
                      <TouchableOpacity
                        key={ef.k}
                        style={[styles.chip, photoEffort === ef.k && styles.chipActive]}
                        onPress={() => setPhotoEffort(ef.k)}
                      >
                        <Text style={[styles.chipText, photoEffort === ef.k && styles.chipTextActive]}>
                          {ef.l}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <TextInput
                    style={styles.input}
                    value={photoNotes}
                    onChangeText={setPhotoNotes}
                    placeholder="Nota opcional (ej. subí peso en bench press, buena energía)"
                    placeholderTextColor={colors.textMuted}
                  />

                  <TouchableOpacity
                    style={[styles.analyzeBtn, scanningWorkout && { opacity: 0.65 }]}
                    onPress={handleImportWorkoutPhotos}
                    disabled={scanningWorkout}
                  >
                    {scanningWorkout ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <>
                        <Ionicons name="sparkles" size={16} color={colors.white} />
                        <Text style={styles.analyzeBtnText}>
                          Analizar {workoutPhotos.length} captura(s) y guardar datos
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              )}

              {lastImported && (
                <View style={styles.resultCard}>
                  <View style={styles.resultHeader}>
                    <Text style={styles.resultTitle}>{lastImported.day_name}</Text>
                    <Text style={styles.resultKcal}>
                      {lastImported.calories_source === 'watch_screenshot'
                        ? `${lastImported.estimated_calories_burned} kcal`
                        : `~${lastImported.estimated_calories_burned} kcal`}
                    </Text>
                  </View>
                  <Text style={styles.resultMeta}>
                    {lastImported.date ? `${lastImported.date} • ` : ''}
                    {lastImported.duration_min} min • {lastImported.exercises.length} ejercicios •
                    Volumen: {lastImported.total_volume_kg} kg
                  </Text>

                  {(lastImported.avg_hr_bpm ||
                    lastImported.max_hr_bpm ||
                    lastImported.cardio_load ||
                    lastImported.zone_minutes) && (
                    <Text style={styles.telemetrySummaryLine}>
                      {[
                        lastImported.avg_hr_bpm ? `FC prom ${lastImported.avg_hr_bpm} ppm` : '',
                        lastImported.max_hr_bpm ? `FC máx ${lastImported.max_hr_bpm} ppm` : '',
                        lastImported.cardio_load ? `Carga ${lastImported.cardio_load}` : '',
                        lastImported.zone_minutes ? `${lastImported.zone_minutes} min zona` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </Text>
                  )}

                  {(() => {
                    const lastProg = lastImportedSessionId
                      ? progression.bySessionId[lastImportedSessionId]
                      : null;
                    return (
                      <>
                        {!!lastProg?.headline && (
                          <View
                            style={[
                              styles.progBanner,
                              lastProg.tone === 'pr' && styles.progBannerPr,
                              lastProg.tone === 'neutral' && styles.progBannerNeutral,
                              lastProg.tone === 'lower' && styles.progBannerLower,
                            ]}
                          >
                            <Ionicons
                              name={
                                lastProg.tone === 'pr'
                                  ? 'trophy'
                                  : lastProg.tone === 'improved'
                                    ? 'trending-up'
                                    : lastProg.tone === 'lower'
                                      ? 'trending-down'
                                      : 'information-circle-outline'
                              }
                              size={14}
                              color={
                                lastProg.tone === 'pr'
                                  ? colors.amber
                                  : lastProg.tone === 'improved'
                                    ? colors.primary
                                    : lastProg.tone === 'lower'
                                      ? colors.rose
                                      : colors.textSecondary
                              }
                            />
                            <Text
                              style={[
                                styles.progBannerText,
                                lastProg.tone === 'pr' && { color: colors.amberCardText },
                                lastProg.tone === 'neutral' && { color: colors.textSecondary },
                                lastProg.tone === 'lower' && { color: colors.rose },
                              ]}
                            >
                              {lastProg.headline}
                            </Text>
                          </View>
                        )}
                        <View style={{ gap: 5, marginVertical: 4 }}>
                          {lastImported.exercises.map((ex, i) => {
                            const delta = lastProg?.exerciseDeltas[i] ?? null;
                            return (
                              <View key={i} style={styles.exProgressBlock}>
                                <Text style={styles.resultExLine}>
                                  ✓ {ex.name} —{' '}
                                  {ex.set_details && ex.set_details.length > 0
                                    ? formatExerciseSets(ex.set_details)
                                    : `${ex.sets}× ${ex.weight_kg} kg × ${ex.reps} reps`}
                                  {ex.notes ? ` (${ex.notes})` : ''}
                                </Text>
                                {delta && (
                                  <View
                                    style={[
                                      styles.deltaPill,
                                      deltaPillStyle(delta.status, styles),
                                    ]}
                                  >
                                    <Text
                                      style={[
                                        styles.deltaPillText,
                                        deltaPillTextStyle(delta.status),
                                      ]}
                                    >
                                      {delta.status === 'pr' ? `🏆 ${delta.badgeText}` : delta.badgeText}
                                    </Text>
                                  </View>
                                )}
                              </View>
                            );
                          })}
                        </View>
                      </>
                    );
                  })()}
                  <Text style={styles.resultFeedback}>{lastImported.coach_feedback}</Text>
                  <View style={styles.tipBox}>
                    <Ionicons name="nutrition-outline" size={14} color={colors.primary} />
                    <Text style={styles.tipText}>{lastImported.nutrition_tip}</Text>
                  </View>
                </View>
              )}
            </View>

            {/* CARD 2: CYCLING SCREENSHOT TELEMETRY (Fitbit / Strava / Garmin) */}
            <View style={styles.cyclingImportCard}>
              <View style={styles.cardHeaderRow}>
                <Ionicons name="bicycle" size={18} color={colors.amber} />
                <Text style={styles.cyclingEyebrow}>BICICLETA POR CAPTURA</Text>
              </View>
              <Text style={styles.cardDesc}>
                Sube tu captura (Fitbit, Google Fit, Strava o Garmin) para extraer duración, gasto
                calórico, distancia, velocidad, FC prom/máx, carga cardiovascular y min en zona.
              </Text>

              <View style={styles.btnRow}>
                {Platform.OS !== 'web' && (
                  <TouchableOpacity
                    style={styles.cyclingPickBtn}
                    onPress={() => handlePickCyclingScreenshot('camera')}
                    disabled={scanningCycling}
                  >
                    <Ionicons name="camera-outline" size={16} color={colors.bg} />
                    <Text style={styles.cyclingPickBtnText}>Tomar foto</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={styles.cyclingPickBtn}
                  onPress={() => handlePickCyclingScreenshot('library')}
                  disabled={scanningCycling}
                >
                  <Ionicons name="image-outline" size={16} color={colors.bg} />
                  <Text style={styles.cyclingPickBtnText}>
                    {Platform.OS === 'web' ? 'Subir captura de bicicleta' : 'Elegir captura'}
                  </Text>
                </TouchableOpacity>
              </View>

              {cyclingPhoto && (
                <View style={styles.photoReadyBox}>
                  <View style={styles.thumbRow}>
                    <Image source={{ uri: cyclingPhoto.uri }} style={styles.workoutThumb} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.photoReadyTitle}>Captura de bicicleta lista</Text>
                      <Text style={styles.photoReadySub}>
                        ~{cyclingPhoto.sizeKb} KB • se extraerán las 8 métricas automáticamente
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => setCyclingPhoto(null)} hitSlop={8}>
                      <Ionicons name="close-circle" size={22} color={colors.textSecondary} />
                    </TouchableOpacity>
                  </View>

                  <Text style={styles.fieldLabel}>¿Cómo sentiste las piernas?</Text>
                  <View style={styles.chipsWrap}>
                    {EFFORT_OPTIONS.map((ef) => (
                      <TouchableOpacity
                        key={ef.k}
                        style={[styles.chip, cyclingEffort === ef.k && styles.chipActive]}
                        onPress={() => setCyclingEffort(ef.k)}
                      >
                        <Text style={[styles.chipText, cyclingEffort === ef.k && styles.chipTextActive]}>
                          {ef.l}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <TextInput
                    style={styles.input}
                    value={cyclingNotes}
                    onChangeText={setCyclingNotes}
                    placeholder="Nota opcional (ej. fondo domingo, viento en contra)"
                    placeholderTextColor={colors.textMuted}
                  />

                  <TouchableOpacity
                    style={[styles.analyzeBtn, scanningCycling && { opacity: 0.65 }]}
                    onPress={handleImportCyclingPhoto}
                    disabled={scanningCycling}
                  >
                    {scanningCycling ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <>
                        <Ionicons name="sparkles" size={16} color={colors.white} />
                        <Text style={styles.analyzeBtnText}>Leer captura de bici y guardar</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              )}

              {lastCyclingImported && (
                <View style={styles.resultCard}>
                  <View style={styles.resultHeader}>
                    <Text style={styles.resultTitle}>{lastCyclingImported.title}</Text>
                    {!!lastCyclingImported.date && (
                      <Text style={styles.resultMeta}>{lastCyclingImported.date}</Text>
                    )}
                  </View>

                  <View style={styles.telemetryGrid}>
                    <TelemetryTile label="Duración" value={lastCyclingImported.duration_label} />
                    <TelemetryTile
                      label="Gasto calórico"
                      value={
                        lastCyclingImported.calories_burned
                          ? `${lastCyclingImported.calories_burned} kcal`
                          : '--'
                      }
                      accent={colors.amber}
                    />
                    <TelemetryTile
                      label="Distancia"
                      value={
                        lastCyclingImported.distance_km
                          ? `${lastCyclingImported.distance_km} km`
                          : '--'
                      }
                      accent={colors.primary}
                    />
                    <TelemetryTile
                      label="Velocidad prom."
                      value={
                        lastCyclingImported.avg_speed_kmh
                          ? `${lastCyclingImported.avg_speed_kmh} km/h`
                          : '--'
                      }
                      accent={colors.sky}
                    />
                    <TelemetryTile
                      label="FC promedio"
                      value={
                        lastCyclingImported.avg_hr_bpm
                          ? `${lastCyclingImported.avg_hr_bpm} ppm`
                          : '--'
                      }
                      accent={colors.rose}
                    />
                    <TelemetryTile
                      label="FC máxima"
                      value={
                        lastCyclingImported.max_hr_bpm
                          ? `${lastCyclingImported.max_hr_bpm} ppm`
                          : '--'
                      }
                      accent={colors.rose}
                    />
                    <TelemetryTile
                      label="Carga cardio"
                      value={
                        lastCyclingImported.cardio_load
                          ? `${lastCyclingImported.cardio_load}`
                          : '--'
                      }
                      accent={colors.geminiLight}
                    />
                    <TelemetryTile
                      label="Min en zona"
                      value={
                        lastCyclingImported.zone_minutes
                          ? `${lastCyclingImported.zone_minutes} min`
                          : '--'
                      }
                      accent={colors.primary}
                    />
                  </View>

                  {!!lastCyclingImported.zones_summary && (
                    <Text style={styles.resultMeta}>
                      Zonas FC: {lastCyclingImported.zones_summary}
                    </Text>
                  )}
                  <Text style={styles.resultFeedback}>{lastCyclingImported.coach_feedback}</Text>
                  <View style={styles.tipBox}>
                    <Ionicons name="nutrition-outline" size={14} color={colors.primary} />
                    <Text style={styles.tipText}>{lastCyclingImported.nutrition_tip}</Text>
                  </View>
                </View>
              )}
            </View>

            {/* GYM HISTORY */}
            <View style={{ gap: 8 }}>
              <Text style={styles.historyHeading}>
                Historial de gimnasio ({recentSessions.length})
              </Text>
              {recentSessions.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Text style={styles.emptyText}>
                    Aún no subes capturas de gimnasio. Sube la primera arriba y Gemini calculará tu
                    volumen y gasto calórico.
                  </Text>
                </View>
              ) : (
                recentSessions.slice(0, 8).map((sess) => {
                  const sessProg = progression.bySessionId[sess.id] ?? null;
                  return (
                    <View key={sess.id} style={styles.historyCard}>
                      <View style={{ flex: 1, gap: 5 }}>
                        <View style={styles.resultHeader}>
                          <Text style={styles.historyName}>{sess.day_name}</Text>
                          <TouchableOpacity onPress={() => handleDeleteSession(sess.id)} hitSlop={8}>
                            <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
                          </TouchableOpacity>
                        </View>
                        <Text style={styles.historyMeta}>
                          {sess.date} • {sess.duration_min} min • {sess.notes}
                        </Text>
                        {(sess.avg_hr_bpm ||
                          sess.max_hr_bpm ||
                          sess.cardio_load ||
                          sess.zone_minutes) && (
                          <Text style={styles.telemetrySummaryLine}>
                            {[
                              sess.avg_hr_bpm ? `FC prom ${sess.avg_hr_bpm} ppm` : '',
                              sess.max_hr_bpm ? `FC máx ${sess.max_hr_bpm} ppm` : '',
                              sess.cardio_load ? `Carga ${sess.cardio_load}` : '',
                              sess.zone_minutes ? `${sess.zone_minutes} min zona` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                        )}
                        {!!sessProg?.headline && (
                          <View
                            style={[
                              styles.progBanner,
                              sessProg.tone === 'pr' && styles.progBannerPr,
                              sessProg.tone === 'neutral' && styles.progBannerNeutral,
                              sessProg.tone === 'lower' && styles.progBannerLower,
                            ]}
                          >
                            <Ionicons
                              name={
                                sessProg.tone === 'pr'
                                  ? 'trophy'
                                  : sessProg.tone === 'improved'
                                    ? 'trending-up'
                                    : sessProg.tone === 'lower'
                                      ? 'trending-down'
                                      : 'information-circle-outline'
                              }
                              size={13}
                              color={
                                sessProg.tone === 'pr'
                                  ? colors.amber
                                  : sessProg.tone === 'improved'
                                    ? colors.primary
                                    : sessProg.tone === 'lower'
                                      ? colors.rose
                                      : colors.textSecondary
                              }
                            />
                            <Text
                              style={[
                                styles.progBannerText,
                                sessProg.tone === 'pr' && { color: colors.amberCardText },
                                sessProg.tone === 'neutral' && { color: colors.textSecondary },
                                sessProg.tone === 'lower' && { color: colors.rose },
                              ]}
                            >
                              {sessProg.headline}
                            </Text>
                          </View>
                        )}
                        {sess.exercises.map((ex, i) => {
                          const delta = sessProg?.exerciseDeltas[i] ?? null;
                          return (
                            <View key={`${sess.id}-e-${i}`} style={styles.exProgressBlock}>
                              <Text style={styles.historyExLine}>
                                • {ex.name} — {formatExerciseSets(ex.sets)}
                              </Text>
                              {delta && (
                                <View
                                  style={[
                                    styles.deltaPill,
                                    deltaPillStyle(delta.status, styles),
                                  ]}
                                >
                                  <Text
                                    style={[
                                      styles.deltaPillText,
                                      deltaPillTextStyle(delta.status),
                                    ]}
                                  >
                                    {delta.status === 'pr' ? `🏆 ${delta.badgeText}` : delta.badgeText}
                                  </Text>
                                </View>
                              )}
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  );
                })
              )}
            </View>

            {/* CYCLING HISTORY */}
            {cyclingLogs.length > 0 && (
              <View style={{ gap: 8 }}>
                <Text style={styles.historyHeading}>
                  Historial de bicicleta ({cyclingLogs.length})
                </Text>
                {cyclingLogs.slice(0, 8).map((act) => (
                  <View key={act.id} style={styles.historyCard}>
                    <View style={{ flex: 1, gap: 4 }}>
                      <View style={styles.resultHeader}>
                        <Text style={styles.historyName}>
                          {act.title}
                          {act.distance_km ? ` • ${act.distance_km} km` : ''}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          {act.calories_burned ? (
                            <Text style={styles.resultKcal}>{act.calories_burned} kcal</Text>
                          ) : null}
                          <TouchableOpacity onPress={() => handleDeleteCycling(act.id)} hitSlop={8}>
                            <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
                          </TouchableOpacity>
                        </View>
                      </View>
                      <Text style={styles.historyMeta}>
                        {act.date} • {act.duration_label || `${act.duration_min} min`}
                        {act.avg_speed_kmh ? ` • ${act.avg_speed_kmh} km/h` : ''}
                      </Text>
                      {(act.avg_hr_bpm || act.max_hr_bpm || act.cardio_load || act.zone_minutes) && (
                        <Text style={styles.telemetrySummaryLine}>
                          {[
                            act.avg_hr_bpm ? `FC prom ${act.avg_hr_bpm} ppm` : '',
                            act.max_hr_bpm ? `FC máx ${act.max_hr_bpm} ppm` : '',
                            act.cardio_load ? `Carga ${act.cardio_load}` : '',
                            act.zone_minutes ? `${act.zone_minutes} min zona` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      )}
                      {!!act.feeling_notes && (
                        <Text style={styles.historyExLine}>"{act.feeling_notes}"</Text>
                      )}
                    </View>
                  </View>
                ))}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const TelemetryTile: React.FC<{ label: string; value: string; accent?: string }> = ({
  label,
  value,
  accent,
}) => {
  const styles = useThemedStyles(makeStyles);
  return (
  <View style={styles.telemetryTile}>
    <Text style={styles.telemetryLabel}>{label}</Text>
    <Text style={[styles.telemetryValue, accent ? { color: accent } : null]}>{value}</Text>
  </View>
  );
};

const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { padding: spacing.md, paddingBottom: 34, gap: 14 },
  header: { gap: 2 },
  eyebrow: { color: colors.amber, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  title: { color: colors.text, fontSize: 22, fontWeight: '900' },
  center: { paddingVertical: 80, alignItems: 'center' },
  photoImportCard: {
    backgroundColor: colors.accentCardBg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.28)',
    padding: spacing.md,
    gap: 10,
    ...cardShadow(),
  },
  cyclingImportCard: {
    backgroundColor: colors.amberCardBg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(217, 119, 6, 0.28)',
    padding: spacing.md,
    gap: 10,
    ...cardShadow(),
  },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  photoImportEyebrow: { color: colors.geminiLight, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  cyclingEyebrow: { color: colors.amber, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  cardDesc: { color: colors.accentBodyText, fontSize: 13, lineHeight: 19 },
  bold: { color: colors.text, fontWeight: '800' },
  btnRow: { flexDirection: 'row', gap: 8 },
  photoPickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.gemini,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: radius.md,
  },
  photoPickBtnText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1,
  },
  cyclingPickBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.amber,
    paddingVertical: 12,
    paddingHorizontal: 10,
    borderRadius: radius.md,
  },
  cyclingPickBtnText: {
    color: colors.bg,
    fontSize: 13,
    fontWeight: '800',
    flexShrink: 1,
  },
  photoReadyBox: {
    backgroundColor: colors.overlayCardBg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    gap: 10,
  },
  thumbRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  thumbWrap: { position: 'relative' },
  thumbRemoveBtn: {
    position: 'absolute',
    top: -4,
    right: -4,
    width: 18,
    height: 18,
    borderRadius: 99,
    backgroundColor: colors.rose,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearLink: { color: colors.rose, fontSize: 11, fontWeight: '700' },
  workoutThumb: { width: 52, height: 68, borderRadius: 8 },
  photoReadyTitle: { color: colors.text, fontSize: 13, fontWeight: '800' },
  photoReadySub: { color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  fieldLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: {
    backgroundColor: colors.surfaceSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.border,
  },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { color: colors.textSecondary, fontSize: 12 },
  chipTextActive: { color: colors.primary, fontWeight: '800' },
  input: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
  },
  analyzeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  analyzeBtnText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  resultCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    padding: 12,
    gap: 6,
  },
  resultHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  resultTitle: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  resultKcal: { color: colors.amber, fontSize: 13, fontWeight: '800' },
  resultMeta: { color: colors.textSecondary, fontSize: 12 },
  resultExLine: { color: colors.text, fontSize: 12, lineHeight: 18 },
  resultFeedback: { color: colors.accentBodyText, fontSize: 12, lineHeight: 18, marginTop: 2 },
  tipBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.primarySoft,
    borderRadius: radius.sm,
    padding: 8,
    marginTop: 2,
  },
  tipText: { flex: 1, color: colors.emeraldText, fontSize: 12, lineHeight: 17 },
  telemetryGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 4 },
  telemetryTile: {
    width: '48%',
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 9,
    paddingVertical: 7,
  },
  telemetryLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  telemetryValue: { color: colors.text, fontSize: 14, fontWeight: '900', marginTop: 2 },
  historyHeading: { color: colors.text, fontSize: 15, fontWeight: '800' },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
  },
  emptyText: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  historyCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  historyName: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '800' },
  historyMeta: { color: colors.textSecondary, fontSize: 12 },
  historyExLine: { color: colors.accentBodyText, fontSize: 12, lineHeight: 17 },
  exProgressBlock: {
    gap: 3,
    paddingVertical: 1,
  },
  progBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.28)',
    borderRadius: radius.sm,
    paddingHorizontal: 9,
    paddingVertical: 6,
    marginVertical: 2,
  },
  progBannerPr: {
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderColor: 'rgba(245, 158, 11, 0.35)',
  },
  progBannerNeutral: {
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
  },
  progBannerLower: {
    backgroundColor: colors.roseSoft,
    borderColor: 'rgba(244, 63, 94, 0.3)',
  },
  progBannerText: {
    flex: 1,
    color: colors.emeraldText,
    fontSize: 11,
    fontWeight: '800',
    lineHeight: 16,
  },
  deltaPill: {
    alignSelf: 'flex-start',
    marginLeft: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  deltaPillPr: {
    backgroundColor: 'rgba(245, 158, 11, 0.18)',
  },
  deltaPillImproved: {
    backgroundColor: colors.primarySoft,
  },
  deltaPillSame: {
    backgroundColor: colors.surfaceElevated,
  },
  deltaPillLower: {
    backgroundColor: colors.roseSoft,
  },
  deltaPillText: {
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  telemetrySummaryLine: { color: colors.sky, fontSize: 11, fontWeight: '700' },
});

function deltaPillStyle(
  status: ExerciseProgressStatus,
  styles: ReturnType<typeof makeStyles>,
) {
  if (status === 'pr') return styles.deltaPillPr;
  if (status === 'improved') return styles.deltaPillImproved;
  if (status === 'lower') return styles.deltaPillLower;
  return styles.deltaPillSame;
}

function deltaPillTextStyle(status: ExerciseProgressStatus) {
  if (status === 'pr') return { color: colors.amber };
  if (status === 'improved') return { color: colors.primary };
  if (status === 'lower') return { color: colors.rose };
  return { color: colors.textMuted };
}
