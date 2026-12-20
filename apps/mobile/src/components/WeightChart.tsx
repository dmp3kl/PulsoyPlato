import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Polygon, Polyline, Text as SvgText } from 'react-native-svg';
import { useThemedStyles } from '../context/ThemeContext';
import { colors, radius, spacing } from '../theme/theme';
import type { WeightLog } from '../types/api';

interface Props {
  logs: WeightLog[];
  targetKg: number;
}

export const WeightChart: React.FC<Props> = ({ logs, targetKg }) => {
  const styles = useThemedStyles(makeStyles);
  const width = 320;
  const height = 165;
  const padX = 28;
  const padY = 22;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  if (logs.length === 0) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>
          Registra tu peso para visualizar tu curva de progreso aquí.
        </Text>
      </View>
    );
  }

  const values = [...logs.map((l) => l.weight_kg), targetKg];
  const minVal = Math.floor(Math.min(...values) - 1);
  const maxVal = Math.ceil(Math.max(...values) + 1);
  const range = Math.max(1, maxVal - minVal);

  const toX = (idx: number) =>
    logs.length === 1 ? padX + innerW / 2 : padX + (idx / (logs.length - 1)) * innerW;
  const toY = (val: number) => padY + ((maxVal - val) / range) * innerH;

  const points = logs.map((l, idx) => ({
    x: toX(idx),
    y: toY(l.weight_kg),
    log: l,
  }));

  const polylineStr = points.map((p) => `${p.x},${p.y}`).join(' ');
  const areaStr =
    points.length > 1
      ? `${points[0].x},${padY + innerH} ${polylineStr} ${points[points.length - 1].x},${padY + innerH}`
      : '';
  const targetY = toY(targetKg);

  return (
    <View style={styles.wrap}>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
        {/* Horizontal guide lines */}
        <Line x1={padX} y1={padY} x2={width - padX} y2={padY} stroke={colors.border} strokeWidth={1} />
        <Line
          x1={padX}
          y1={padY + innerH}
          x2={width - padX}
          y2={padY + innerH}
          stroke={colors.border}
          strokeWidth={1}
        />

        {/* Target weight dashed line */}
        <Line
          x1={padX}
          y1={targetY}
          x2={width - padX}
          y2={targetY}
          stroke={colors.geminiLight}
          strokeWidth={1.5}
          strokeDasharray="5,4"
        />
        <SvgText
          x={width - padX}
          y={Math.max(12, targetY - 5)}
          fill={colors.geminiLight}
          fontSize="10"
          fontWeight="700"
          textAnchor="end"
        >
          Meta {targetKg} kg
        </SvgText>

        {/* Area fill */}
        {areaStr !== '' && <Polygon points={areaStr} fill="rgba(16, 185, 129, 0.14)" />}

        {/* Trend line */}
        {points.length > 1 && (
          <Polyline
            points={polylineStr}
            fill="none"
            stroke={colors.primary}
            strokeWidth={2.8}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {/* Dots + latest value label */}
        {points.map((p, idx) => {
          const isLast = idx === points.length - 1;
          return (
            <React.Fragment key={p.log.id}>
              <Circle
                cx={p.x}
                cy={p.y}
                r={isLast ? 5.5 : 3.5}
                fill={isLast ? colors.primary : colors.bg}
                stroke={colors.primary}
                strokeWidth={2}
              />
              {(isLast || idx === 0) && (
                <SvgText
                  x={p.x}
                  y={Math.max(12, p.y - 9)}
                  fill={colors.text}
                  fontSize="10"
                  fontWeight="700"
                  textAnchor={idx === 0 && points.length > 1 ? 'start' : 'middle'}
                >
                  {p.log.weight_kg} kg
                </SvgText>
              )}
            </React.Fragment>
          );
        })}

        {/* Date axis labels */}
        <SvgText x={padX} y={height - 4} fill={colors.textMuted} fontSize="9" textAnchor="start">
          {logs[0].date.slice(5)}
        </SvgText>
        {logs.length > 1 && (
          <SvgText
            x={width - padX}
            y={height - 4}
            fill={colors.textMuted}
            fontSize="9"
            textAnchor="end"
          >
            {logs[logs.length - 1].date.slice(5)}
          </SvgText>
        )}
      </Svg>
    </View>
  );
};

const makeStyles = () => StyleSheet.create({
  wrap: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    paddingVertical: 8,
    paddingHorizontal: 6,
  },
  empty: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    padding: spacing.lg,
    alignItems: 'center',
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
  },
});
