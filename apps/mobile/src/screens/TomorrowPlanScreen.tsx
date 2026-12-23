import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { addDaysISO } from '../local/localNutrition';
import { api } from '../services/api';
import { useThemedStyles } from '../context/ThemeContext';
import { cardShadow, colors, radius, spacing } from '../theme/theme';
import type { MealType, MealsDayResponse, PlannedMeal, ScheduledWorkout } from '../types/api';
import { showAlert } from '../utils/alerts';

const MEAL_TYPE_NAMES: Record<MealType, string> = {
  breakfast: 'Desayuno',
  lunch: 'Almuerzo',
  snack: 'Snack 1',
  snack2: 'Snack 2',
  dinner: 'Once / Cena',
  post_workout: 'SOS Post-Entreno',
};

export const TomorrowPlanScreen: React.FC = () => {
  const styles = useThemedStyles(makeStyles);
  const { profile } = useAuth();
  const [data, setData] = useState<MealsDayResponse | null>(null);
  const [scheduledToday, setScheduledToday] = useState<ScheduledWorkout | null>(null);
  const [contextBadges, setContextBadges] = useState<string[]>([]);
  const [yesterdaySummary, setYesterdaySummary] = useState<{
    date: string;
    mealsCount: number;
    calories: number;
    protein_g: number;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [recalculating, setRecalculating] = useState(false);
  const [addingKey, setAddingKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [todayRes, historyRes, inbodyRes, analyticsRes, medRes, calRes] = await Promise.all([
        api.getMealsDay(),
        api.getMealHistory(),
        api.getInBodyHistory(),
        api.getProgressAnalytics(),
        api.getMedications(),
        api.getCalendarOverview(),
      ]);
      setData(todayRes);
      const todaySched = calRes.scheduledWorkouts[todayRes.date] ?? null;
      setScheduledToday(todaySched);

      const badges: string[] = [];
      if (todaySched) {
        const typeLabel =
          todaySched.type === 'cycling'
            ? 'Bicicleta hoy'
            : todaySched.type === 'other'
              ? 'Ejercicio hoy'
              : 'Gimnasio hoy';
        badges.push(`${typeLabel} · ${todaySched.time}`);
      }
      const latestInBody = inbodyRes.latest;
      if (latestInBody) {
        badges.push(
          latestInBody.visceral_fat_level !== null
            ? `InBody (MME ${latestInBody.mme_kg ?? '--'}kg · Visceral Nv ${latestInBody.visceral_fat_level})`
            : `InBody (${latestInBody.date})`,
        );
      } else if (profile?.inbody_mme_kg || profile?.inbody_visceral_fat_level) {
        badges.push('InBody activo');
      }
      if (analyticsRes.analytics.summary.workouts_count_7d > 0) {
        badges.push(
          `Entrenos (${analyticsRes.analytics.summary.workouts_count_7d} en 7d · ${analyticsRes.analytics.summary.exercise_kcal_7d} kcal)`,
        );
      }
      const hasRestrictions =
        Boolean(profile?.allergies && profile.allergies.toLowerCase() !== 'ninguna') ||
        Boolean(profile?.disliked_foods && profile.disliked_foods.trim().length > 0) ||
        Boolean(profile?.digestive_rules && profile.digestive_rules.trim().length > 0);
      if (hasRestrictions) {
        badges.push('Alergias, descartes y reglas');
      }
      if (medRes.medications.length > 0) {
        const names = medRes.medications.map((m) => m.name).slice(0, 2).join(', ');
        badges.push(
          medRes.medications.length <= 2
            ? `Pastillas (${names})`
            : `Pastillas (${names} +${medRes.medications.length - 2})`,
        );
      }
      setContextBadges(badges);

      const yesterdayDate = addDaysISO(todayRes.date, -1);
      const foundDay = historyRes.days.find((d) => d.date === yesterdayDate);
      if (foundDay) {
        setYesterdaySummary({
          date: foundDay.date,
          mealsCount: foundDay.meals.length,
          calories: foundDay.total_calories,
          protein_g: foundDay.total_protein_g,
        });
      } else {
        setYesterdaySummary({
          date: yesterdayDate,
          mealsCount: 0,
          calories: 0,
          protein_g: 0,
        });
      }
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo cargar el plan.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const handleRecalculate = async () => {
    setRecalculating(true);
    try {
      await api.rebalanceTodayFromYesterday();
      await load();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo recalcular.');
    } finally {
      setRecalculating(false);
    }
  };

  const handleSelectMealForToday = async (meal: PlannedMeal, cardKey: string) => {
    setAddingKey(cardKey);
    try {
      await api.logPlannedMealToToday(meal);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await load();
      showAlert(
        'Agregado a Hoy',
        `"${meal.title}" (${meal.calories} kcal) quedó registrado en tu pestaña de Hoy como ${MEAL_TYPE_NAMES[meal.meal_type] ?? meal.label}.`,
      );
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo agregar la comida.');
    } finally {
      setAddingKey(null);
    }
  };

  const plan = data?.todayPlan ?? null;
  const kcalDelta = plan && data ? plan.target_calories - data.baseTargets.daily_calories : 0;
  const consumedTypesToday = new Set((data?.meals ?? []).map((m) => m.meal_type));
  const consumedTodayCount = data?.meals.length ?? 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl refreshing={false} onRefresh={load} tintColor={colors.geminiLight} />
        }
      >
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.geminiLight} />
          </View>
        ) : (
          <>
            {/* FIRST CARD AT THE VERY TOP: REBALANCEO PARA HOY */}
            <View style={styles.rebalanceHeroCard}>
              <View style={styles.heroHeader}>
                <View style={styles.eyebrowRow}>
                  <Ionicons name="sparkles" size={16} color={colors.geminiLight} />
                  <Text style={styles.eyebrow}>REBALANCEO PARA HOY • {data?.date ?? ''}</Text>
                </View>
                <TouchableOpacity
                  style={styles.recalcBtn}
                  onPress={handleRecalculate}
                  disabled={recalculating}
                >
                  {recalculating ? (
                    <ActivityIndicator size="small" color={colors.white} />
                  ) : (
                    <>
                      <Ionicons name="refresh" size={14} color={colors.white} />
                      <Text style={styles.recalcText}>Recalcular</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>

              {/* Transparent readout of YESTERDAY + what is ALREADY CONSUMED TODAY */}
              <View style={styles.sourceReadout}>
                <Ionicons name="document-text-outline" size={14} color={colors.textSecondary} />
                <View style={{ flex: 1, gap: 3 }}>
                  {yesterdaySummary && (
                    <Text style={styles.sourceReadoutText}>
                      {yesterdaySummary.mealsCount > 0
                        ? `Ayer (${yesterdaySummary.date}): ${yesterdaySummary.mealsCount} comida(s) • ${yesterdaySummary.calories} kcal • ${yesterdaySummary.protein_g}g P`
                        : `Ayer (${yesterdaySummary.date}): sin registros — usando tu meta base`}
                    </Text>
                  )}
                  <Text style={[styles.sourceReadoutText, { color: colors.primary }]}>
                    {consumedTodayCount > 0
                      ? `Ya consumido hoy: ${consumedTodayCount} comida(s) • ${data?.totals.calories ?? 0} kcal • ${data?.totals.protein_g ?? 0}g P (Recalcular genera ideas nuevas para lo que falta)`
                      : 'Aún no registras comidas hoy — selecciona abajo o registra en Hoy'}
                  </Text>
                </View>
              </View>

              {contextBadges.length > 0 && (
                <View style={styles.contextStrip}>
                  {contextBadges.map((b) => {
                    const isSchedBadge =
                      Boolean(scheduledToday) &&
                      (b.startsWith('Gimnasio hoy') ||
                        b.startsWith('Bicicleta hoy') ||
                        b.startsWith('Ejercicio hoy'));
                    return (
                      <View
                        key={b}
                        style={[styles.contextChip, isSchedBadge && styles.contextChipWorkout]}
                      >
                        <Ionicons
                          name={isSchedBadge ? 'barbell' : 'checkmark-circle'}
                          size={12}
                          color={isSchedBadge ? colors.geminiLight : colors.primary}
                        />
                        <Text
                          style={[
                            styles.contextChipText,
                            isSchedBadge && styles.contextChipWorkoutText,
                          ]}
                        >
                          {b}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}

              {plan ? (
                <>
                  <View style={styles.strategyTop}>
                    <View style={styles.strategyBadge}>
                      <Text style={styles.strategyBadgeText}>{plan.strategy_badge}</Text>
                    </View>
                    <Text style={styles.shiftText}>
                      {kcalDelta === 0
                        ? 'Meta base estándar'
                        : kcalDelta < 0
                          ? `${kcalDelta} kcal vs base`
                          : `+${kcalDelta} kcal vs base`}
                    </Text>
                  </View>

                  <Text style={styles.reasonText}>{plan.adjustment_reason}</Text>

                  <View style={styles.macroGrid}>
                    <TargetTile
                      label="Calorías"
                      value={`${plan.target_calories}`}
                      unit="kcal"
                      color={colors.primary}
                    />
                    <TargetTile
                      label="Proteína"
                      value={`${plan.target_protein_g}`}
                      unit="g"
                      color={colors.sky}
                    />
                    <TargetTile
                      label="Carbos"
                      value={`${plan.target_carbs_g}`}
                      unit="g"
                      color={colors.amber}
                    />
                    <TargetTile
                      label="Grasas"
                      value={`${plan.target_fat_g}`}
                      unit="g"
                      color={colors.rose}
                    />
                  </View>
                </>
              ) : (
                <View style={{ gap: 10 }}>
                  <Text style={styles.reasonText}>
                    Pulsa "Recalcular" para que Gemini lea tus registros y diseñe tus comidas de hoy.
                  </Text>
                  <TouchableOpacity
                    style={styles.bigCta}
                    onPress={handleRecalculate}
                    disabled={recalculating}
                  >
                    <Ionicons name="sparkles" size={16} color={colors.white} />
                    <Text style={styles.bigCtaText}>Generar plan para hoy</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>

            {/* Planned Meals List with 1-tap Selection Button */}
            {plan && (
              <View style={{ gap: 12 }}>
                <Text style={styles.sectionTitle}>
                  {consumedTodayCount > 0
                    ? `Ideas sugeridas para tus comidas restantes (${plan.meals.length})`
                    : `Menú sugerido para hoy (${plan.meals.length} comidas)`}
                </Text>
                {plan.meals.map((meal, index) => {
                  const cardKey = `${meal.meal_type}-${index}`;
                  const alreadyLoggedSlot = consumedTypesToday.has(meal.meal_type);
                  return (
                    <PlannedMealCard
                      key={cardKey}
                      meal={meal}
                      alreadyLoggedSlot={alreadyLoggedSlot}
                      adding={addingKey === cardKey}
                      onSelect={() => handleSelectMealForToday(meal, cardKey)}
                    />
                  );
                })}
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const TargetTile: React.FC<{ label: string; value: string; unit: string; color: string }> = ({
  label,
  value,
  unit,
  color,
}) => {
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

const PlannedMealCard: React.FC<{
  meal: PlannedMeal;
  alreadyLoggedSlot: boolean;
  adding: boolean;
  onSelect: () => void;
}> = ({ meal, alreadyLoggedSlot, adding, onSelect }) => {
  const styles = useThemedStyles(makeStyles);
  const slotName = MEAL_TYPE_NAMES[meal.meal_type] ?? meal.label;
  const isPostWorkout = meal.meal_type === 'post_workout';
  return (
    <View
      style={[
        styles.mealCard,
        isPostWorkout && styles.mealCardPostWorkout,
        alreadyLoggedSlot && styles.mealCardLogged,
      ]}
    >
      <View style={styles.mealHeader}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1, flexWrap: 'wrap' }}>
          {isPostWorkout && <Ionicons name="flash" size={13} color={colors.amber} />}
          <Text style={[styles.mealLabel, isPostWorkout && { color: colors.amber }]}>
            {meal.label.toUpperCase()}
          </Text>
          {alreadyLoggedSlot && (
            <View style={styles.loggedPill}>
              <Ionicons name="checkmark-circle" size={12} color={colors.primary} />
              <Text style={styles.loggedPillText}>Ya cubierto hoy</Text>
            </View>
          )}
        </View>
        <Text style={styles.mealKcal}>{meal.calories} kcal</Text>
      </View>

      <Text style={styles.mealTitle}>{meal.title}</Text>
      <Text style={styles.mealDesc}>{meal.description}</Text>

      <View style={styles.macroRow}>
        <Text style={[styles.macroChip, { color: colors.sky }]}>P {meal.protein_g}g</Text>
        <Text style={[styles.macroChip, { color: colors.amber }]}>C {meal.carbs_g}g</Text>
        <Text style={[styles.macroChip, { color: colors.rose }]}>G {meal.fat_g}g</Text>
      </View>

      <View style={styles.ingredientsBox}>
        <Text style={styles.ingredientsTitle}>Ingredientes sugeridos</Text>
        {meal.ingredients.map((ing, i) => (
          <Text key={i} style={styles.ingredientItem}>
            • {ing}
          </Text>
        ))}
      </View>

      {!!meal.tip && (
        <View style={styles.tipBox}>
          <Ionicons name="bulb-outline" size={14} color={colors.amber} />
          <Text style={styles.tipText}>{meal.tip}</Text>
        </View>
      )}

      <TouchableOpacity
        style={[
          styles.selectBtn,
          alreadyLoggedSlot && styles.selectBtnSecondary,
          adding && { opacity: 0.65 },
        ]}
        onPress={onSelect}
        disabled={adding}
      >
        {adding ? (
          <ActivityIndicator size="small" color={alreadyLoggedSlot ? colors.primary : colors.white} />
        ) : (
          <>
            <Ionicons
              name={alreadyLoggedSlot ? 'add-circle-outline' : 'checkmark-circle'}
              size={17}
              color={alreadyLoggedSlot ? colors.primary : colors.white}
            />
            <Text
              style={[
                styles.selectBtnText,
                alreadyLoggedSlot && { color: colors.primary },
              ]}
            >
              {alreadyLoggedSlot
                ? `Agregar igualmente a Hoy (${slotName})`
                : `Elegir y agregar a Hoy (${slotName})`}
            </Text>
          </>
        )}
      </TouchableOpacity>
    </View>
  );
};

const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { padding: spacing.md, paddingBottom: 32, gap: spacing.md },
  center: { paddingVertical: 80, alignItems: 'center' },
  rebalanceHeroCard: {
    backgroundColor: colors.accentCardBg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.28)',
    padding: spacing.md,
    gap: 11,
    ...cardShadow(),
  },
  heroHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 },
  eyebrow: {
    color: colors.geminiLight,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    flexShrink: 1,
  },
  recalcBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.gemini,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
  },
  recalcText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  sourceReadout: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.overlayCardBg,
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  sourceReadoutText: { color: colors.textSecondary, fontSize: 11, fontWeight: '600', lineHeight: 16 },
  contextStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  contextChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.28)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  contextChipText: {
    color: colors.emeraldText,
    fontSize: 11,
    fontWeight: '700',
  },
  contextChipWorkout: {
    backgroundColor: colors.geminiSoft,
    borderColor: 'rgba(99, 102, 241, 0.45)',
  },
  contextChipWorkoutText: {
    color: colors.geminiLight,
    fontWeight: '800',
  },
  strategyTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  strategyBadge: {
    backgroundColor: colors.geminiSoft,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  strategyBadgeText: { color: colors.accentCardText, fontSize: 12, fontWeight: '800' },
  shiftText: { color: colors.amber, fontSize: 12, fontWeight: '700' },
  reasonText: { color: colors.accentBodyText, fontSize: 13, lineHeight: 19 },
  macroGrid: { flexDirection: 'row', gap: 8 },
  tile: {
    flex: 1,
    backgroundColor: colors.overlayCardBg,
    borderRadius: radius.sm,
    padding: 8,
    alignItems: 'center',
  },
  tileLabel: { color: colors.textMuted, fontSize: 10, fontWeight: '700' },
  tileVal: { fontSize: 15, fontWeight: '900', marginTop: 2, fontVariant: ['tabular-nums'] },
  tileUnit: { fontSize: 10, fontWeight: '600', color: colors.textSecondary },
  bigCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.gemini,
    paddingVertical: 12,
    borderRadius: radius.md,
  },
  bigCtaText: { color: colors.white, fontWeight: '800', fontSize: 14 },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginTop: 2 },
  mealCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 8,
    ...cardShadow(),
  },
  mealCardPostWorkout: {
    borderColor: 'rgba(245, 158, 11, 0.45)',
    backgroundColor: colors.amberCardBg,
  },
  mealCardLogged: {
    borderColor: 'rgba(16, 185, 129, 0.45)',
    backgroundColor: colors.emeraldCardBg,
  },
  mealHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mealLabel: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 0.6 },
  loggedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  loggedPillText: { color: colors.primary, fontSize: 10, fontWeight: '800' },
  mealKcal: { color: colors.text, fontSize: 14, fontWeight: '800' },
  mealTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  mealDesc: { color: colors.textSecondary, fontSize: 13, lineHeight: 18 },
  macroRow: { flexDirection: 'row', gap: 12 },
  macroChip: { fontSize: 12, fontWeight: '800' },
  ingredientsBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    padding: 10,
    gap: 4,
  },
  ingredientsTitle: { color: colors.textSecondary, fontSize: 11, fontWeight: '800', marginBottom: 2 },
  ingredientItem: { color: colors.text, fontSize: 12, lineHeight: 18 },
  tipBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: 'rgba(245, 158, 11, 0.1)',
    borderRadius: radius.sm,
    padding: 8,
  },
  tipText: { flex: 1, color: colors.amberCardText, fontSize: 12, lineHeight: 17 },
  selectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.primary,
    paddingVertical: 11,
    borderRadius: radius.md,
    marginTop: 4,
  },
  selectBtnSecondary: {
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.4)',
  },
  selectBtnText: { color: colors.white, fontSize: 13, fontWeight: '800' },
});
