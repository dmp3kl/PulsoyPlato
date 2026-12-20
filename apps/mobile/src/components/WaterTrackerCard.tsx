import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useThemedStyles } from '../context/ThemeContext';
import { cardShadow, colors, radius, spacing } from '../theme/theme';

interface Props {
  glasses: number;
  goalGlasses: number;
  mlPerGlass: number;
  goalMl: number;
  onChangeGlasses: (next: number) => void;
}

export const WaterTrackerCard: React.FC<Props> = ({
  glasses,
  goalGlasses,
  mlPerGlass,
  goalMl,
  onChangeGlasses,
}) => {
  const styles = useThemedStyles(makeStyles);
  const consumedMl = glasses * mlPerGlass;
  const litersDone = (consumedMl / 1000).toFixed(2);
  const litersGoal = (goalMl / 1000).toFixed(2);
  const pct = Math.min(100, Math.round((consumedMl / Math.max(1, goalMl)) * 100));
  const goalReached = consumedMl >= goalMl || glasses >= goalGlasses;

  const updateCount = (next: number) => {
    const clamped = Math.max(0, Math.min(24, next));
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    onChangeGlasses(clamped);
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <View style={styles.iconCircle}>
            <Ionicons name="water" size={16} color={colors.sky} />
          </View>
          <View>
            <Text style={styles.title}>Hidratación de hoy</Text>
            <Text style={styles.subtitle}>
              {litersDone} L / {litersGoal} L ({mlPerGlass} ml por vaso)
            </Text>
          </View>
        </View>

        <View style={styles.countWrap}>
          <Text style={[styles.countText, goalReached && { color: colors.primary }]}>
            {glasses}/{goalGlasses}
          </Text>
          <Text style={styles.countLabel}>{goalReached ? '✓ Meta' : 'vasos'}</Text>
        </View>
      </View>

      {/* Progress Bar */}
      <View style={styles.track}>
        <View
          style={[
            styles.fill,
            {
              width: `${pct}%`,
              backgroundColor: goalReached ? colors.primary : colors.sky,
            },
          ]}
        />
      </View>

      {/* Quick - / + Controls */}
      <View style={styles.controlsRow}>
        <TouchableOpacity
          style={styles.minusBtn}
          onPress={() => updateCount(glasses - 1)}
          disabled={glasses <= 0}
        >
          <Ionicons name="remove" size={18} color={glasses > 0 ? colors.text : colors.textMuted} />
        </TouchableOpacity>

        <TouchableOpacity style={styles.plusBtn} onPress={() => updateCount(glasses + 1)}>
          <Ionicons name="add" size={18} color={colors.bg} />
          <Text style={styles.plusBtnText}>Sumar 1 vaso ({mlPerGlass} ml)</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const makeStyles = () => StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 10,
    ...cardShadow(),
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  iconCircle: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: 'rgba(56, 189, 248, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
  },
  subtitle: {
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 1,
    fontVariant: ['tabular-nums'],
  },
  countWrap: {
    alignItems: 'flex-end',
  },
  countText: {
    color: colors.sky,
    fontSize: 18,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  countLabel: {
    color: colors.textMuted,
    fontSize: 10,
    fontWeight: '700',
  },
  track: {
    height: 8,
    backgroundColor: colors.surfaceSoft,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radius.full,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  minusBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusBtn: {
    flex: 1,
    height: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: colors.sky,
    borderRadius: radius.sm,
  },
  plusBtnText: {
    color: colors.bg,
    fontSize: 13,
    fontWeight: '800',
  },
});
