import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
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
import { ExerciseProgressChart } from '../components/ExerciseProgressChart';
import { FoodRestrictionsCard } from '../components/FoodRestrictionsCard';
import { InBodyAnalysisCard } from '../components/InBodyAnalysisCard';
import { MedicationsCard } from '../components/MedicationsCard';
import { WeightChart } from '../components/WeightChart';
import { WeeklyBalanceChart } from '../components/WeeklyBalanceChart';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { useThemedStyles } from '../context/ThemeContext';
import { cardShadow, colors, radius, spacing } from '../theme/theme';
import type {
  GoalType,
  InBodyHistoryResponse,
  MedicationEntry,
  Profile,
  ProgressAnalytics,
  ProgressInsight,
  WeightsResponse,
  WorkoutSession,
} from '../types/api';
import { showAlert, showConfirm } from '../utils/alerts';
import { pickMealPhoto } from '../utils/image';

const GOALS: Array<{ key: Profile['goal']; label: string }> = [
  { key: 'lose_fat', label: 'Perder grasa' },
  { key: 'recomp', label: 'Recomposición' },
  { key: 'gain_muscle', label: 'Ganar músculo' },
  { key: 'maintain', label: 'Mantener' },
];

const EQUIPMENT: Array<{ key: Profile['equipment']; label: string }> = [
  { key: 'gym', label: 'Gimnasio' },
  { key: 'home_dumbbells', label: 'Mancuernas casa' },
  { key: 'bodyweight', label: 'Peso corporal' },
];

export const ProgressScreen: React.FC = () => {
  const styles = useThemedStyles(makeStyles);
  const { profile, setProfileState } = useAuth();
  const [openSection, setOpenSection] = useState<'allergies' | 'meds' | 'profile' | null>(null);
  const [weights, setWeights] = useState<WeightsResponse | null>(null);
  const [analytics, setAnalytics] = useState<ProgressAnalytics | null>(null);
  const [inbodyHistory, setInbodyHistory] = useState<InBodyHistoryResponse | null>(null);
  const [medications, setMedications] = useState<MedicationEntry[]>([]);
  const [workoutSessions, setWorkoutSessions] = useState<WorkoutSession[]>([]);
  const [insight, setInsight] = useState<ProgressInsight | null>(null);
  const [loadingInsight, setLoadingInsight] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Weight logger form
  const [newWeight, setNewWeight] = useState(String(profile?.weight_kg ?? ''));
  const [weightNote, setWeightNote] = useState('');
  const [savingWeight, setSavingWeight] = useState(false);

  // Profile editor state
  const [editingProfile, setEditingProfile] = useState(false);
  const [selectedGoals, setSelectedGoals] = useState<GoalType[]>(
    profile?.goals && profile.goals.length > 0
      ? profile.goals.slice(0, 2)
      : [profile?.goal ?? 'lose_fat'],
  );
  const [targetWeight, setTargetWeight] = useState(String(profile?.target_weight_kg ?? 74));
  const [trainingDays, setTrainingDays] = useState(profile?.training_days_per_week ?? 4);
  const [equipment, setEquipment] = useState<Profile['equipment']>(profile?.equipment ?? 'gym');
  const [dietPrefs, setDietPrefs] = useState(profile?.diet_preferences ?? 'Omnívora equilibrada');
  const [allergies, setAllergies] = useState(profile?.allergies ?? 'Ninguna');
  const [digestiveRules, setDigestiveRules] = useState(profile?.digestive_rules ?? '');
  const [mealSchedule, setMealSchedule] = useState(
    profile?.meal_schedule ?? 'Desayuno 07:00 · Almuerzo 14:00 · Once 19:00',
  );
  const [weeklySchedule, setWeeklySchedule] = useState(profile?.weekly_activity_schedule ?? '');
  const [inbodyMme, setInbodyMme] = useState(profile?.inbody_mme_kg ? String(profile.inbody_mme_kg) : '');
  const [inbodyFat, setInbodyFat] = useState(
    profile?.inbody_body_fat_pct ? String(profile.inbody_body_fat_pct) : '',
  );
  const [inbodyBmr, setInbodyBmr] = useState(
    profile?.inbody_bmr_kcal ? String(profile.inbody_bmr_kcal) : '',
  );
  const [scanningInbody, setScanningInbody] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [keyboardPad, setKeyboardPad] = useState(0);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      setKeyboardPad(Math.max(180, e.endCoordinates?.height ? e.endCoordinates.height - 40 : 240));
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardPad(0));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const [res, anRes, ibRes, medRes, sessRes] = await Promise.all([
        api.getWeights(),
        api.getProgressAnalytics(),
        api.getInBodyHistory(),
        api.getMedications(),
        api.getWorkoutSessions(),
      ]);
      setWeights(res);
      setAnalytics(anRes.analytics);
      setInbodyHistory(ibRes);
      setMedications(medRes.medications);
      setWorkoutSessions(sessRes.recentSessions);
      setNewWeight(String(res.summary.current_kg));
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo cargar tu progreso.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const handleGenerateInsight = async () => {
    setLoadingInsight(true);
    try {
      const res = await api.getProgressInsight();
      setInsight(res.insight);
      setAnalytics(res.analytics);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo evaluar tu progreso.');
    } finally {
      setLoadingInsight(false);
    }
  };

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const handleLogWeight = async () => {
    const val = Number(newWeight.replace(',', '.'));
    if (!Number.isFinite(val) || val < 35 || val > 250) {
      showAlert('Peso inválido', 'Ingresa un peso válido en kg (ej. 76.4).');
      return;
    }

    setSavingWeight(true);
    try {
      const res = await api.logWeight({ weight_kg: val, note: weightNote.trim() });
      setProfileState(res.profile);
      setWeightNote('');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await load();
      showAlert(
        'Peso registrado',
        `Nuevo peso: ${val} kg. Tus macros diarios se actualizaron a ${res.profile.daily_calories} kcal (${res.profile.protein_g}g P).`,
      );
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo guardar el peso.');
    } finally {
      setSavingWeight(false);
    }
  };

  const handleDeleteWeight = (id: string) => {
    showConfirm(
      'Eliminar registro',
      '¿Borrar este registro de peso del historial?',
      async () => {
        try {
          await api.deleteWeight(id);
          await load();
        } catch (err) {
          showAlert('Error', err instanceof Error ? err.message : 'No se pudo eliminar.');
        }
      },
      'Eliminar',
    );
  };

  const handleScanInBody = async () => {
    setScanningInbody(true);
    try {
      const photo = await pickMealPhoto('library');
      if (!photo) return;
      const res = await api.scanInBodyPhoto({
        image_base64: photo.base64,
        image_mime_type: photo.mimeType,
      });
      setProfileState(res.profile);
      setInbodyHistory(res.history);
      if (res.profile.inbody_mme_kg) setInbodyMme(String(res.profile.inbody_mme_kg));
      if (res.profile.inbody_body_fat_pct) setInbodyFat(String(res.profile.inbody_body_fat_pct));
      if (res.profile.inbody_bmr_kcal) setInbodyBmr(String(res.profile.inbody_bmr_kcal));
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await load();

      const c = res.history.comparison;
      const fmtDelta = (label: string, val: number | null, unit: string, pct: number | null) => {
        if (val === null) return null;
        const pctStr = pct !== null ? ` (${pct > 0 ? '+' : ''}${pct}%)` : '';
        return `${label}: ${val}${unit}${pctStr}`;
      };
      const lines = [
        fmtDelta('Peso', res.scan.weight_kg, ' kg', c?.weight_kg.pct_change ?? null),
        fmtDelta('MME', res.scan.mme_kg, ' kg', c?.mme_kg.pct_change ?? null),
        fmtDelta('Masa Grasa', res.scan.body_fat_kg, ' kg', c?.body_fat_kg.pct_change ?? null),
        fmtDelta(
          'Grasa Visceral',
          res.scan.visceral_fat_level,
          '',
          c?.visceral_fat_level.pct_change ?? null,
        ),
      ].filter(Boolean);

      showAlert(
        `InBody guardado (${res.scan.date})`,
        `${lines.join('\n')}\n\n${res.extracted.summary}`,
      );
    } catch (err) {
      showAlert('InBody', err instanceof Error ? err.message : 'No se pudo leer la imagen InBody.');
    } finally {
      setScanningInbody(false);
    }
  };

  const handleDeleteInBodyScan = (id: string) => {
    showConfirm(
      'Eliminar examen InBody',
      '¿Borrar este examen InBody del historial? Se recalcularán las comparativas.',
      async () => {
        try {
          const res = await api.deleteInBodyScan(id);
          setInbodyHistory(res.history);
          setProfileState(res.profile);
          await load();
        } catch (err) {
          showAlert('Error', err instanceof Error ? err.message : 'No se pudo eliminar el examen.');
        }
      },
      'Eliminar',
    );
  };

  const toggleGoal = (key: GoalType) => {
    setSelectedGoals((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((g) => g !== key) : prev;
      }
      if (prev.length < 2) {
        return [...prev, key];
      }
      return [prev[1], key];
    });
  };

  const formatGoalsText = (p?: Profile | null) => {
    const active = p?.goals && p.goals.length > 0 ? p.goals.slice(0, 2) : [p?.goal ?? 'lose_fat'];
    return active
      .map((k) => GOALS.find((g) => g.key === k)?.label ?? k)
      .join(' + ');
  };

  const handleSaveProfile = async () => {
    if (!profile) return;
    setSavingProfile(true);
    try {
      const mmeNum = Number(inbodyMme.replace(',', '.'));
      const fatNum = Number(inbodyFat.replace(',', '.'));
      const bmrNum = Number(inbodyBmr.replace(',', '.'));
      const activeGoals = selectedGoals.length > 0 ? selectedGoals.slice(0, 2) : [profile.goal];

      const res = await api.updateProfile({
        age: profile.age,
        sex: profile.sex,
        height_cm: profile.height_cm,
        weight_kg: profile.weight_kg,
        target_weight_kg: Math.max(35, Math.min(250, Number(targetWeight.replace(',', '.')) || profile.target_weight_kg)),
        goal: activeGoals[0],
        goals: activeGoals,
        activity_level: profile.activity_level,
        training_days_per_week: trainingDays,
        equipment,
        diet_preferences: dietPrefs.trim() || 'Omnívora equilibrada',
        allergies: allergies.trim() || 'Ninguna',
        digestive_rules: digestiveRules.trim(),
        meal_schedule: mealSchedule.trim(),
        weekly_activity_schedule: weeklySchedule.trim(),
        inbody_mme_kg: Number.isFinite(mmeNum) && mmeNum >= 10 ? mmeNum : null,
        inbody_body_fat_pct: Number.isFinite(fatNum) && fatNum >= 3 ? fatNum : null,
        inbody_bmr_kcal: Number.isFinite(bmrNum) && bmrNum >= 800 ? Math.round(bmrNum) : null,
      });
      setProfileState(res.profile);
      setEditingProfile(false);
      await load();
      showAlert(
        'Ficha actualizada',
        `Nueva meta diaria: ${res.profile.daily_calories} kcal (${res.profile.protein_g}g P / ${res.profile.carbs_g}g C / ${res.profile.fat_g}g G). Gemini aplicará todas tus reglas desde ahora.`,
      );
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudieron guardar tus metas.');
    } finally {
      setSavingProfile(false);
    }
  };

  const summary = weights?.summary;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      <ScrollView
        contentContainerStyle={[
          styles.container,
          keyboardPad > 0 && { paddingBottom: keyboardPad + 34 },
        ]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={colors.primary} />
        }
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View>
            <Text style={styles.eyebrow}>PROGRESO PERSONAL</Text>
            <Text style={styles.title}>Peso y metas</Text>
          </View>
        </View>

        {loading || !summary ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : (
          <>
            {/* REAL PROGRESS ENGINE (MEALS + WORKOUTS LAST 7 DAYS) */}
            {analytics && (
              <View style={styles.realProgressCard}>
                <View style={styles.cardHeaderRow}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="analytics-outline" size={16} color={colors.primary} />
                    <Text style={styles.realProgressEyebrow}>PROGRESO REAL (COMIDAS + ENTRENO · 7 DÍAS)</Text>
                  </View>
                  <View style={styles.scoreBadge}>
                    <Text style={styles.scoreBadgeText}>{analytics.summary.adherence_score}%</Text>
                  </View>
                </View>

                <View style={styles.balanceHeroRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.balanceHeroLabel}>Cambio de grasa estimado (7d)</Text>
                    <Text
                      style={[
                        styles.balanceHeroVal,
                        {
                          color:
                            analytics.summary.estimated_fat_change_kg_7d <= 0
                              ? colors.primary
                              : colors.amber,
                        },
                      ]}
                    >
                      {analytics.summary.estimated_fat_change_kg_7d > 0 ? '+' : ''}
                      {analytics.summary.estimated_fat_change_kg_7d} kg
                    </Text>
                    <Text style={styles.balanceHeroSub}>
                      Balance neto: {analytics.summary.net_calorie_balance_7d > 0 ? '+' : ''}
                      {analytics.summary.net_calorie_balance_7d} kcal
                      {analytics.summary.estimated_weeks_to_goal
                        ? ` • ~${analytics.summary.estimated_weeks_to_goal} sem a tu meta`
                        : ''}
                    </Text>
                  </View>
                </View>

                <View style={styles.statsGrid}>
                  <MiniStat
                    label="Prom. kcal/día"
                    value={`${analytics.summary.avg_calories_in}`}
                    color={colors.text}
                  />
                  <MiniStat
                    label="Prom. proteína"
                    value={`${analytics.summary.avg_protein_g} g`}
                    color={colors.sky}
                  />
                  <MiniStat
                    label="Entrenos (7d)"
                    value={`${analytics.summary.workouts_count_7d}/${profile?.training_days_per_week ?? 4}`}
                    color={colors.amber}
                  />
                  <MiniStat
                    label="Quemado entreno"
                    value={`${analytics.summary.exercise_kcal_7d} kcal`}
                    color={colors.primary}
                  />
                </View>

                {analytics.summary.cycling_km_7d > 0 && (
                  <Text style={styles.kmLine}>
                    🚴 Distancia registrada esta semana: {analytics.summary.cycling_km_7d} km
                  </Text>
                )}

                <WeeklyBalanceChart days={analytics.days} />

                <TouchableOpacity
                  style={[styles.insightBtn, loadingInsight && { opacity: 0.65 }]}
                  onPress={handleGenerateInsight}
                  disabled={loadingInsight}
                >
                  {loadingInsight ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <>
                      <Ionicons name="sparkles" size={15} color={colors.white} />
                      <Text style={styles.insightBtnText}>
                        {insight ? 'Actualizar evaluación con Gemini' : 'Evaluar mi progreso con Gemini'}
                      </Text>
                    </>
                  )}
                </TouchableOpacity>

                {insight && (
                  <View style={styles.insightBox}>
                    <Text style={styles.insightHeadline}>{insight.headline}</Text>
                    <Text style={styles.insightBody}>{insight.analysis}</Text>
                    {insight.action_items.map((item, idx) => (
                      <Text key={idx} style={styles.insightAction}>
                        ✓ {item}
                      </Text>
                    ))}
                  </View>
                )}
              </View>
            )}

            {/* STRENGTH PROGRESSION CHART (WEIGHTS + REPS PER EXERCISE & TOTAL VOLUME) */}
            <ExerciseProgressChart sessions={workoutSessions} />

            {/* KPI Summary Row */}
            <View style={styles.kpiRow}>
              <KpiTile label="Peso actual" value={`${summary.current_kg}`} unit="kg" color={colors.text} />
              <KpiTile
                label="Cambio"
                value={`${summary.change_kg > 0 ? '+' : ''}${summary.change_kg}`}
                unit="kg"
                color={summary.change_kg <= 0 ? colors.primary : colors.amber}
              />
              <KpiTile label="Meta" value={`${summary.target_kg}`} unit="kg" color={colors.geminiLight} />
            </View>

            {/* SVG Weight Chart */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Evolución corporal</Text>
              <WeightChart logs={weights?.logs ?? []} targetKg={summary.target_kg} />
            </View>

            {/* Quick Weight Logger */}
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Registrar peso de hoy</Text>
              <View style={styles.weightRow}>
                <TextInput
                  style={[styles.input, { width: 105, textAlign: 'center', fontWeight: '800' }]}
                  value={newWeight}
                  onChangeText={setNewWeight}
                  keyboardType="decimal-pad"
                  placeholder="76.5"
                  placeholderTextColor={colors.textMuted}
                />
                <TextInput
                  style={[styles.input, { flex: 1 }]}
                  value={weightNote}
                  onChangeText={setWeightNote}
                  placeholder="Nota opcional (ej. en ayunas)"
                  placeholderTextColor={colors.textMuted}
                />
              </View>
              <TouchableOpacity
                style={[styles.primaryBtn, savingWeight && { opacity: 0.6 }]}
                onPress={handleLogWeight}
                disabled={savingWeight}
              >
                {savingWeight ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <>
                    <Ionicons name="scale-outline" size={17} color={colors.white} />
                    <Text style={styles.primaryBtnText}>Guardar peso y recalcular macros</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            {/* InBody Muscle-Fat & Visceral Fat Analysis Card */}
            <InBodyAnalysisCard
              profile={profile}
              history={inbodyHistory}
              scanning={scanningInbody}
              onScan={handleScanInBody}
              onDeleteScan={handleDeleteInBodyScan}
            />

            {/* Collapsible Personal Health & Nutrition Sections (clean compact rows) */}
            {profile && (
              <View style={styles.accordionWrap}>
                <TouchableOpacity
                  style={styles.accordionHeader}
                  onPress={() => setOpenSection((s) => (s === 'allergies' ? null : 'allergies'))}
                  activeOpacity={0.8}
                >
                  <View style={[styles.accordionIcon, { backgroundColor: colors.roseSoft }]}>
                    <Ionicons name="shield-checkmark-outline" size={18} color={colors.rose} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.accordionTitle}>Alergias y comidas que no como</Text>
                    <Text style={styles.accordionSub} numberOfLines={1}>
                      {[profile.allergies !== 'Ninguna' ? profile.allergies : null, profile.disliked_foods || null]
                        .filter(Boolean)
                        .join(' · ') || 'Sin restricciones registradas'}
                    </Text>
                  </View>
                  <Ionicons
                    name={openSection === 'allergies' ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={colors.textSecondary}
                  />
                </TouchableOpacity>
                {openSection === 'allergies' && (
                  <View style={styles.accordionBody}>
                    <FoodRestrictionsCard
                      profile={profile}
                      onUpdated={(updatedProfile) => {
                        setProfileState(updatedProfile);
                        setAllergies(updatedProfile.allergies);
                        setDigestiveRules(updatedProfile.digestive_rules || '');
                      }}
                    />
                  </View>
                )}
              </View>
            )}

            <View style={styles.accordionWrap}>
              <TouchableOpacity
                style={styles.accordionHeader}
                onPress={() => setOpenSection((s) => (s === 'meds' ? null : 'meds'))}
                activeOpacity={0.8}
              >
                <View style={[styles.accordionIcon, { backgroundColor: 'rgba(56, 189, 248, 0.14)' }]}>
                  <Ionicons name="medkit-outline" size={18} color={colors.sky} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.accordionTitle}>Pastillas que tomo</Text>
                  <Text style={styles.accordionSub} numberOfLines={1}>
                    {medications.length > 0
                      ? medications.map((m) => m.name).join(', ')
                      : 'Toca para agregar medicamentos o suplementos'}
                  </Text>
                </View>
                <Ionicons
                  name={openSection === 'meds' ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>
              {openSection === 'meds' && (
                <View style={styles.accordionBody}>
                  <MedicationsCard medications={medications} onChanged={setMedications} />
                </View>
              )}
            </View>

            {/* Collapsible Ficha nutricional, horarios y digestión */}
            <View style={styles.accordionWrap}>
              <TouchableOpacity
                style={styles.accordionHeader}
                onPress={() => setOpenSection((s) => (s === 'profile' ? null : 'profile'))}
                activeOpacity={0.8}
              >
                <View style={[styles.accordionIcon, { backgroundColor: colors.primarySoft }]}>
                  <Ionicons name="document-text-outline" size={18} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.accordionTitle}>Ficha nutricional, horarios y digestión</Text>
                  <Text style={styles.accordionSub} numberOfLines={1}>
                    {formatGoalsText(profile)} · {profile?.daily_calories ?? '--'} kcal/día
                  </Text>
                </View>
                <Ionicons
                  name={openSection === 'profile' ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={colors.textSecondary}
                />
              </TouchableOpacity>

              {openSection === 'profile' && (
                <View style={[styles.card, { borderWidth: 0, borderTopWidth: 1, borderRadius: 0 }]}>
                  <View style={styles.cardHeaderRow}>
                    <Text style={styles.cardTitle}>Detalle de ficha</Text>
                    <TouchableOpacity
                      onPress={() => {
                        setEditingProfile((v) => {
                          const next = !v;
                          if (next && profile) {
                            setSelectedGoals(
                              profile.goals && profile.goals.length > 0
                                ? profile.goals.slice(0, 2)
                                : [profile.goal],
                            );
                          }
                          return next;
                        });
                      }}
                    >
                      <Text style={styles.editLink}>{editingProfile ? 'Cancelar' : 'Editar'}</Text>
                    </TouchableOpacity>
                  </View>

              {!editingProfile ? (
                <View style={styles.metaList}>
                  <Text style={styles.metaLine}>
                    • Objetivo: <Text style={styles.metaStrong}>{formatGoalsText(profile)}</Text>
                  </Text>
                  <Text style={styles.metaLine}>
                    • Calorías base: <Text style={styles.metaStrong}>{profile?.daily_calories} kcal</Text> ({profile?.protein_g}g P / {profile?.carbs_g}g C / {profile?.fat_g}g G)
                  </Text>
                  <Text style={styles.metaLine}>
                    • Horarios: <Text style={styles.metaStrong}>{profile?.meal_schedule || 'Sin definir'}</Text>
                  </Text>
                  <Text style={styles.metaLine}>
                    • Calendario entreno/bici: <Text style={styles.metaStrong}>{profile?.weekly_activity_schedule || `${profile?.training_days_per_week} días/sem`}</Text>
                  </Text>
                  <Text style={styles.metaLine}>
                    • Preferencias: <Text style={styles.metaStrong}>{profile?.diet_preferences}</Text>
                  </Text>
                  <Text style={styles.metaLine}>
                    • Alergias estrictas: <Text style={styles.metaStrong}>{profile?.allergies}</Text>
                  </Text>
                  {!!profile?.digestive_rules && (
                    <Text style={styles.metaLine}>
                      • Reglas digestivas: <Text style={styles.metaStrong}>{profile.digestive_rules}</Text>
                    </Text>
                  )}
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  <Text style={styles.fieldLabel}>
                    Objetivo (elige 1 o 2 • {selectedGoals.length}/2)
                  </Text>
                  <View style={styles.wrapChips}>
                    {GOALS.map((g) => {
                      const isSelected = selectedGoals.includes(g.key);
                      return (
                        <TouchableOpacity
                          key={g.key}
                          style={[styles.chip, isSelected && styles.chipActive]}
                          onPress={() => toggleGoal(g.key)}
                        >
                          <Text style={[styles.chipText, isSelected && styles.chipTextActive]}>
                            {isSelected ? `✓ ${g.label}` : g.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  {selectedGoals.length === 2 && (
                    <Text style={styles.metaLine}>
                      Combinación activa:{' '}
                      <Text style={styles.metaStrong}>
                        {selectedGoals
                          .map((k) => GOALS.find((g) => g.key === k)?.label ?? k)
                          .join(' + ')}
                      </Text>
                    </Text>
                  )}

                  <Text style={styles.fieldLabel}>Peso objetivo (kg)</Text>
                  <TextInput
                    style={styles.input}
                    value={targetWeight}
                    onChangeText={setTargetWeight}
                    keyboardType="decimal-pad"
                  />

                  <Text style={styles.fieldLabel}>Datos InBody manuales (MME kg / % Grasa / TMB kcal)</Text>
                  <View style={styles.weightRow}>
                    <TextInput
                      style={[styles.input, { flex: 1 }]}
                      value={inbodyMme}
                      onChangeText={setInbodyMme}
                      keyboardType="decimal-pad"
                      placeholder="MME kg"
                      placeholderTextColor={colors.textMuted}
                    />
                    <TextInput
                      style={[styles.input, { flex: 1 }]}
                      value={inbodyFat}
                      onChangeText={setInbodyFat}
                      keyboardType="decimal-pad"
                      placeholder="% Grasa"
                      placeholderTextColor={colors.textMuted}
                    />
                    <TextInput
                      style={[styles.input, { flex: 1 }]}
                      value={inbodyBmr}
                      onChangeText={setInbodyBmr}
                      keyboardType="number-pad"
                      placeholder="TMB kcal"
                      placeholderTextColor={colors.textMuted}
                    />
                  </View>

                  <Text style={styles.fieldLabel}>Horarios fijos de comidas y entreno</Text>
                  <TextInput
                    style={styles.input}
                    value={mealSchedule}
                    onChangeText={setMealSchedule}
                    placeholder="Ej: Desayuno 7 AM · Almuerzo 2 PM · Once 7 PM · Gym 9 PM"
                    placeholderTextColor={colors.textMuted}
                    multiline
                  />

                  <Text style={styles.fieldLabel}>Calendario semanal (fuerza, bici, fondos)</Text>
                  <TextInput
                    style={styles.input}
                    value={weeklySchedule}
                    onChangeText={setWeeklySchedule}
                    placeholder="Ej: Mar/Jue 9 PM fuerza 1:1 · Mié 9 PM bici 15 km · Dom 8 AM fondo 50 km"
                    placeholderTextColor={colors.textMuted}
                    multiline
                  />

                  <Text style={styles.fieldLabel}>Días de entreno por semana: {trainingDays}</Text>
                  <View style={styles.rowChips}>
                    {[2, 3, 4, 5, 6].map((d) => (
                      <TouchableOpacity
                        key={d}
                        style={[styles.dayBtn, trainingDays === d && styles.chipActive]}
                        onPress={() => setTrainingDays(d)}
                      >
                        <Text style={[styles.chipText, trainingDays === d && styles.chipTextActive]}>
                          {d}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <Text style={styles.fieldLabel}>Equipamiento</Text>
                  <View style={styles.wrapChips}>
                    {EQUIPMENT.map((eq) => (
                      <TouchableOpacity
                        key={eq.key}
                        style={[styles.chip, equipment === eq.key && styles.chipActive]}
                        onPress={() => setEquipment(eq.key)}
                      >
                        <Text style={[styles.chipText, equipment === eq.key && styles.chipTextActive]}>
                          {eq.label}
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <Text style={styles.fieldLabel}>Preferencias alimentarias</Text>
                  <TextInput
                    style={styles.input}
                    value={dietPrefs}
                    onChangeText={setDietPrefs}
                    placeholder="Ej: Libre de gluten, solo salmón (no otros pescados)"
                    placeholderTextColor={colors.textMuted}
                  />

                  <Text style={styles.fieldLabel}>Alergias y descartes estrictos</Text>
                  <TextInput
                    style={styles.input}
                    value={allergies}
                    onChangeText={setAllergies}
                    placeholder="Ej: Alergia a champiñones/hongos, sin gluten"
                    placeholderTextColor={colors.textMuted}
                  />

                  <Text style={styles.fieldLabel}>Reglas digestivas y pre-entreno</Text>
                  <TextInput
                    style={styles.input}
                    value={digestiveRules}
                    onChangeText={setDigestiveRules}
                    placeholder="Ej: Máx 120 g carne por comida, cero mantequilla de maní antes de entrenar, ensalada chica diaria"
                    placeholderTextColor={colors.textMuted}
                    multiline
                  />

                  <TouchableOpacity
                    style={[styles.geminiBtn, savingProfile && { opacity: 0.6 }]}
                    onPress={handleSaveProfile}
                    disabled={savingProfile}
                  >
                    {savingProfile ? (
                      <ActivityIndicator color={colors.white} />
                    ) : (
                      <Text style={styles.primaryBtnText}>Guardar ficha completa</Text>
                    )}
                  </TouchableOpacity>
                </View>
              )}
                </View>
              )}
            </View>

            {/* Recent Weight History */}
            {(weights?.logs.length ?? 0) > 0 && (
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Registros recientes</Text>
                {[...(weights?.logs ?? [])]
                  .reverse()
                  .slice(0, 8)
                  .map((item) => (
                    <View key={item.id} style={styles.logRow}>
                      <View>
                        <Text style={styles.logWeight}>{item.weight_kg} kg</Text>
                        <Text style={styles.logMeta}>
                          {item.date}
                          {item.note ? ` • ${item.note}` : ''}
                        </Text>
                      </View>
                      <TouchableOpacity onPress={() => handleDeleteWeight(item.id)} hitSlop={8}>
                        <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
                      </TouchableOpacity>
                    </View>
                  ))}
              </View>
            )}

          </>
        )}
      </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const KpiTile: React.FC<{ label: string; value: string; unit: string; color: string }> = ({
  label,
  value,
  unit,
  color,
}) => {
  const styles = useThemedStyles(makeStyles);
  return (
  <View style={styles.kpiCard}>
    <Text style={styles.kpiLabel}>{label}</Text>
    <Text style={[styles.kpiVal, { color }]}>
      {value}
      <Text style={styles.kpiUnit}> {unit}</Text>
    </Text>
  </View>
  );
};

const MiniStat: React.FC<{ label: string; value: string; color: string }> = ({
  label,
  value,
  color,
}) => {
  const styles = useThemedStyles(makeStyles);
  return (
  <View style={styles.miniStat}>
    <Text style={styles.miniStatLabel}>{label}</Text>
    <Text style={[styles.miniStatVal, { color }]}>{value}</Text>
  </View>
  );
};

const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { padding: spacing.md, paddingBottom: 34, gap: 14 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  title: { color: colors.text, fontSize: 22, fontWeight: '900', marginTop: 2 },
  modelPill: {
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
  modelPillText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  center: { paddingVertical: 80, alignItems: 'center' },
  kpiRow: { flexDirection: 'row', gap: 10 },
  kpiCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    alignItems: 'center',
    ...cardShadow(),
  },
  kpiLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  kpiVal: { fontSize: 19, fontWeight: '900', marginTop: 3, fontVariant: ['tabular-nums'] },
  kpiUnit: { fontSize: 11, color: colors.textSecondary, fontWeight: '600' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 10,
    ...cardShadow(),
  },
  accordionWrap: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    ...cardShadow(),
  },
  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: spacing.md,
  },
  accordionIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accordionTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  accordionSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  accordionBody: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    padding: 8,
  },
  cardHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  scanChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.geminiSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  scanChipText: { color: colors.accentCardText, fontSize: 11, fontWeight: '800' },
  editLink: { color: colors.geminiLight, fontSize: 13, fontWeight: '800' },
  weightRow: { flexDirection: 'row', gap: 8 },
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
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  geminiBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.gemini,
    paddingVertical: 13,
    borderRadius: radius.md,
    marginTop: 4,
  },
  primaryBtnText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  metaList: { gap: 6 },
  metaLine: { color: colors.textSecondary, fontSize: 13, lineHeight: 19 },
  metaStrong: { color: colors.text, fontWeight: '700' },
  fieldLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  rowChips: { flexDirection: 'row', gap: 8 },
  chip: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
  },
  dayBtn: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 9,
    borderRadius: radius.sm,
  },
  chipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  chipTextActive: { color: colors.primary },
  logRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  logWeight: { color: colors.text, fontSize: 14, fontWeight: '800' },
  logMeta: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.roseSoft,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  logoutText: { color: colors.rose, fontWeight: '800', fontSize: 14 },
  realProgressCard: {
    backgroundColor: colors.emeraldCardBg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    padding: spacing.md,
    gap: 10,
  },
  realProgressEyebrow: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  scoreBadge: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  scoreBadgeText: { color: colors.primary, fontSize: 12, fontWeight: '900' },
  balanceHeroRow: { flexDirection: 'row', alignItems: 'center' },
  balanceHeroLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  balanceHeroVal: { fontSize: 26, fontWeight: '900', marginTop: 1 },
  balanceHeroSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
  statsGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  miniStat: {
    width: '48%',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: 9,
  },
  miniStatLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  miniStatVal: { fontSize: 15, fontWeight: '900', marginTop: 2 },
  kmLine: { color: colors.amberCardText, fontSize: 12, fontWeight: '700' },
  insightBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.gemini,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  insightBtnText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  insightBox: {
    backgroundColor: colors.accentCardBg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.35)',
    padding: 12,
    gap: 6,
  },
  insightHeadline: { color: colors.accentCardText, fontSize: 14, fontWeight: '900' },
  insightBody: { color: colors.accentBodyText, fontSize: 12, lineHeight: 18 },
  insightAction: { color: colors.emeraldText, fontSize: 12, lineHeight: 17, fontWeight: '600' },
  eyeBtn: {
    width: 42,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backupBtn: {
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
  backupBtnText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.75)', justifyContent: 'flex-end' },
  modalCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: spacing.lg,
    gap: 10,
  },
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
