import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useThemedStyles } from '../context/ThemeContext';
import { cardShadow, colors, radius, spacing } from '../theme/theme';
import type { DailyTotals, MacroTargets } from '../types/api';

interface Props {
  totals: DailyTotals;
  targets: MacroTargets;
}

export const MacroRing: React.FC<Props> = ({ totals, targets }) => {
  const styles = useThemedStyles(makeStyles);
  const size = 148;
  const strokeWidth = 12;
  const r = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * r;
  const progress = Math.min(1, totals.calories / Math.max(1, targets.daily_calories));
  const strokeDashoffset = circumference * (1 - progress);

  const isSurplus = totals.delta_calories > 150;
  const ringColor = isSurplus ? colors.rose : colors.primary;
  const remaining = targets.daily_calories - totals.calories;

  return (
    <View style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.ringWrap}>
          <Svg width={size} height={size}>
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={colors.surfaceSoft}
              strokeWidth={strokeWidth}
              fill="none"
            />
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={ringColor}
              strokeWidth={strokeWidth}
              strokeDasharray={`${circumference} ${circumference}`}
              strokeDashoffset={strokeDashoffset}
              strokeLinecap="round"
              fill="none"
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          </Svg>
          <View style={styles.ringCenter}>
            <Text style={styles.kcalBig}>{totals.calories}</Text>
            <Text style={styles.kcalSub}>de {targets.daily_calories} kcal</Text>
            <Text style={[styles.deltaTag, { color: isSurplus ? colors.rose : colors.primary }]}>
              {remaining >= 0 ? `Faltan ${remaining}` : `+${Math.abs(remaining)} extra`}
            </Text>
          </View>
        </View>

        <View style={styles.macrosCol}>
          <MacroBar
            label="Proteína"
            value={totals.protein_g}
            target={targets.protein_g}
            color={colors.sky}
          />
          <MacroBar
            label="Carbohidratos"
            value={totals.carbs_g}
            target={targets.carbs_g}
            color={colors.amber}
          />
          <MacroBar
            label="Grasas"
            value={totals.fat_g}
            target={targets.fat_g}
            color={colors.rose}
          />
        </View>
      </View>
    </View>
  );
};

const MacroBar: React.FC<{ label: string; value: number; target: number; color: string }> = ({
  label,
  value,
  target,
  color,
}) => {
  const styles = useThemedStyles(makeStyles);
  const pct = Math.min(100, Math.round((value / Math.max(1, target)) * 100));
  return (
    <View style={styles.macroRow}>
      <View style={styles.macroLabelRow}>
        <Text style={styles.macroLabel}>{label}</Text>
        <Text style={styles.macroValue}>
          <Text style={{ color: colors.text, fontWeight: '700' }}>{value}g</Text> / {target}g
        </Text>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${pct}%`, backgroundColor: color }]} />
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
    ...cardShadow(),
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  ringWrap: {
    width: 148,
    height: 148,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ringCenter: {
    position: 'absolute',
    alignItems: 'center',
  },
  kcalBig: {
    color: colors.text,
    fontSize: 27,
    fontWeight: '900',
    letterSpacing: -0.5,
    fontVariant: ['tabular-nums'],
  },
  kcalSub: {
    color: colors.textSecondary,
    fontSize: 11,
    marginTop: 1,
  },
  deltaTag: {
    fontSize: 11,
    fontWeight: '700',
    marginTop: 4,
  },
  macrosCol: {
    flex: 1,
    gap: 12,
  },
  macroRow: {
    gap: 5,
  },
  macroLabelRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  macroLabel: {
    color: colors.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  macroValue: {
    color: colors.textMuted,
    fontSize: 12,
    fontVariant: ['tabular-nums'],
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
});
