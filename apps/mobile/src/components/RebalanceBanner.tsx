import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../context/ThemeContext';
import { colors, radius, spacing } from '../theme/theme';
import type { DailyMealPlan } from '../types/api';

interface Props {
  plan: DailyMealPlan | null;
  baseCalories: number;
  loading: boolean;
  onRecalculate: () => void;
  onOpenPlan: () => void;
}

export const RebalanceBanner: React.FC<Props> = ({
  plan,
  baseCalories,
  loading,
  onRecalculate,
  onOpenPlan,
}) => {
  const styles = useThemedStyles(makeStyles);
  const diff = plan ? plan.target_calories - baseCalories : 0;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.titleWrap}>
          <Ionicons name="sparkles" size={16} color={colors.geminiLight} />
          <Text style={styles.eyebrow}>REBALANCEO GEMINI PARA MAÑANA</Text>
        </View>
        <TouchableOpacity onPress={onRecalculate} disabled={loading} style={styles.refreshBtn}>
          {loading ? (
            <ActivityIndicator size="small" color={colors.geminiLight} />
          ) : (
            <Ionicons name="refresh" size={16} color={colors.geminiLight} />
          )}
        </TouchableOpacity>
      </View>

      {plan ? (
        <>
          <View style={styles.badgeRow}>
            <View style={styles.strategyPill}>
              <Text style={styles.strategyText}>{plan.strategy_badge}</Text>
            </View>
            <Text style={styles.kcalTarget}>
              {plan.target_calories} kcal{' '}
              {diff !== 0 && (
                <Text style={{ color: diff < 0 ? colors.amber : colors.primary }}>
                  ({diff > 0 ? `+${diff}` : diff})
                </Text>
              )}
            </Text>
          </View>

          <Text style={styles.reason} numberOfLines={3}>
            {plan.adjustment_reason}
          </Text>

          <TouchableOpacity style={styles.ctaBtn} onPress={onOpenPlan}>
            <Text style={styles.ctaText}>Ver menú completo de mañana ({plan.meals.length} comidas)</Text>
            <Ionicons name="arrow-forward" size={16} color={colors.white} />
          </TouchableOpacity>
        </>
      ) : (
        <>
          <Text style={styles.reason}>
            Registra lo que comiste hoy y Gemini diseñará automáticamente tu menú ideal de mañana
            para mantener tus resultados sin dietas extremas.
          </Text>
          <TouchableOpacity style={styles.ctaBtn} onPress={onRecalculate} disabled={loading}>
            <Text style={styles.ctaText}>Generar plan de mañana ahora</Text>
            <Ionicons name="sparkles" size={15} color={colors.white} />
          </TouchableOpacity>
        </>
      )}
    </View>
  );
};

const makeStyles = () => StyleSheet.create({
  card: {
    backgroundColor: colors.accentCardBg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.35)',
    padding: spacing.md,
    gap: 10,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  titleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  eyebrow: {
    color: colors.geminiLight,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  refreshBtn: {
    width: 30,
    height: 30,
    borderRadius: radius.full,
    backgroundColor: colors.geminiSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  },
  strategyPill: {
    backgroundColor: colors.geminiSoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  strategyText: {
    color: colors.accentCardText,
    fontSize: 12,
    fontWeight: '700',
  },
  kcalTarget: {
    color: colors.text,
    fontSize: 14,
    fontWeight: '800',
  },
  reason: {
    color: colors.accentBodyText,
    fontSize: 13,
    lineHeight: 19,
  },
  ctaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.gemini,
    paddingVertical: 11,
    borderRadius: radius.md,
    marginTop: 2,
  },
  ctaText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
});
