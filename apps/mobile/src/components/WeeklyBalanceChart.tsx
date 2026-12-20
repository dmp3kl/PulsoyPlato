import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Rect, Text as SvgText } from 'react-native-svg';
import { useThemedStyles } from '../context/ThemeContext';
import { colors, radius } from '../theme/theme';
import type { DailyProgressPoint } from '../types/api';

interface Props {
  days: DailyProgressPoint[];
}

export const WeeklyBalanceChart: React.FC<Props> = ({ days }) => {
  const styles = useThemedStyles(makeStyles);
  if (!days || days.length === 0) return null;

  const width = 320;
  const height = 148;
  const padX = 16;
  const topY = 24;
  const bottomY = 118;
  const chartH = bottomY - topY;

  const targetKcal = days[0]?.target_calories || 2000;
  const maxVal = Math.max(targetKcal * 1.25, ...days.map((d) => d.calories_in), 1200);

  const slotW = (width - padX * 2) / days.length;
  const barW = Math.min(26, slotW * 0.54);
  const targetY = bottomY - (targetKcal / maxVal) * chartH;

  return (
    <View style={styles.wrap}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        {/* Baseline */}
        <Line x1={padX} y1={bottomY} x2={width - padX} y2={bottomY} stroke={colors.border} strokeWidth={1} />

        {/* Daily target line */}
        <Line
          x1={padX}
          y1={targetY}
          x2={width - padX}
          y2={targetY}
          stroke={colors.geminiLight}
          strokeWidth={1.3}
          strokeDasharray="4,4"
        />
        <SvgText
          x={width - padX}
          y={Math.max(12, targetY - 4)}
          fill={colors.geminiLight}
          fontSize="9"
          fontWeight="700"
          textAnchor="end"
        >
          Meta {targetKcal} kcal
        </SvgText>

        {days.map((day, idx) => {
          const cx = padX + idx * slotW + slotW / 2;
          const barH = day.calories_in > 0 ? Math.max(6, (day.calories_in / maxVal) * chartH) : 4;
          const barY = bottomY - barH;
          const overTarget = day.calories_in > day.target_calories + 150;
          const barColor =
            day.calories_in === 0
              ? colors.surfaceSoft
              : overTarget
                ? colors.rose
                : colors.primary;

          return (
            <React.Fragment key={day.date}>
              <Rect
                x={cx - barW / 2}
                y={barY}
                width={barW}
                height={barH}
                rx={5}
                fill={barColor}
              />

              {/* Workout indicator dot above bar */}
              {day.workouts_count > 0 && (
                <Circle cx={cx} cy={Math.max(10, barY - 8)} r={4} fill={colors.amber} />
              )}

              {/* Weekday label */}
              <SvgText
                x={cx}
                y={height - 10}
                fill={idx === days.length - 1 ? colors.text : colors.textMuted}
                fontSize="10"
                fontWeight={idx === days.length - 1 ? '800' : '600'}
                textAnchor="middle"
              >
                {day.label}
              </SvgText>
            </React.Fragment>
          );
        })}
      </Svg>

      <View style={styles.legendRow}>
        <LegendItem color={colors.primary} label="En meta" />
        <LegendItem color={colors.rose} label="Sobre meta" />
        <LegendItem color={colors.amber} label="Día entrenado" round />
      </View>
    </View>
  );
};

const LegendItem: React.FC<{ color: string; label: string; round?: boolean }> = ({
  color,
  label,
  round,
}) => {
  const styles = useThemedStyles(makeStyles);
  return (
  <View style={styles.legendItem}>
    <View
      style={[
        styles.legendSwatch,
        { backgroundColor: color, borderRadius: round ? 99 : 3 },
      ]}
    />
    <Text style={styles.legendText}>{label}</Text>
  </View>
  );
};

const makeStyles = () => StyleSheet.create({
  wrap: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    paddingTop: 4,
    paddingBottom: 8,
    paddingHorizontal: 6,
  },
  legendRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 14,
    marginTop: 2,
  },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendSwatch: { width: 8, height: 8 },
  legendText: { color: colors.textSecondary, fontSize: 10, fontWeight: '600' },
});
