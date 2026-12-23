import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Svg, { Circle, Line, Polygon, Polyline, Rect, Text as SvgText } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../context/ThemeContext';
import { analyzeWorkoutProgression } from '../local/workoutProgression';
import { cardShadow, colors, radius, spacing } from '../theme/theme';
import type { WorkoutSession } from '../types/api';

interface Props {
  sessions: WorkoutSession[];
}

export const ExerciseProgressChart: React.FC<Props> = ({ sessions }) => {
  const styles = useThemedStyles(makeStyles);
  const [mode, setMode] = useState<'exercise' | 'volume'>('exercise');
  const report = useMemo(() => analyzeWorkoutProgression(sessions), [sessions]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  useEffect(() => {
    if (report.exerciseSeries.length === 0) {
      setSelectedKey(null);
      return;
    }
    if (!selectedKey || !report.exerciseSeries.some((s) => s.key === selectedKey)) {
      setSelectedKey(report.exerciseSeries[0].key);
    }
  }, [report.exerciseSeries, selectedKey]);

  const activeSeries =
    report.exerciseSeries.find((s) => s.key === selectedKey) ?? report.exerciseSeries[0] ?? null;

  const width = 320;
  const height = 178;
  const padX = 28;
  const padTop = 24;
  const padBottom = 26;
  const innerW = width - padX * 2;
  const innerH = height - padTop - padBottom;

  if (sessions.length === 0 || report.exerciseSeries.length === 0) {
    return (
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="barbell-outline" size={16} color={colors.primary} />
            <Text style={styles.eyebrow}>PROGRESO DE FUERZA</Text>
          </View>
        </View>
        <Text style={styles.cardTitle}>Pesos y repeticiones</Text>
        <View style={styles.emptyBox}>
          <Text style={styles.emptyText}>
            Sube tus capturas de gimnasio en la pestaña Entreno para ver el gráfico de evolución de
            pesos y repeticiones por ejercicio.
          </Text>
        </View>
      </View>
    );
  }

  // Build normalized chart points for either selected exercise (weight + reps) or total session volume
  const chartPoints =
    mode === 'exercise' && activeSeries
      ? activeSeries.points.slice(-8).map((p) => ({
          id: p.sessionId,
          shortDate: p.shortDate,
          primaryVal: p.maxWeightKg,
          primaryLabel: `${p.maxWeightKg}kg`,
          repsVal: p.totalReps,
        }))
      : report.sessionVolumeSeries.slice(-8).map((p) => ({
          id: p.sessionId,
          shortDate: p.shortDate,
          primaryVal: p.volumeKg,
          primaryLabel: p.volumeKg >= 1000 ? `${(p.volumeKg / 1000).toFixed(1)}t` : `${p.volumeKg}`,
          repsVal: p.totalReps,
        }));

  const primaryVals = chartPoints.map((p) => p.primaryVal);
  const rawMinP = Math.min(...primaryVals);
  const rawMaxP = Math.max(...primaryVals);
  const minP = Math.max(0, Math.floor(rawMinP * 0.85));
  const maxP = Math.max(minP + 5, Math.ceil(rawMaxP * 1.12));
  const rangeP = Math.max(1, maxP - minP);

  const maxReps = Math.max(10, ...chartPoints.map((p) => p.repsVal));

  const toX = (idx: number) =>
    chartPoints.length === 1
      ? padX + innerW / 2
      : padX + (idx / (chartPoints.length - 1)) * innerW;
  const toYPrimary = (val: number) => padTop + ((maxP - val) / rangeP) * innerH;
  const barWidth = Math.min(24, Math.max(10, Math.floor(innerW / Math.max(4, chartPoints.length * 1.9))));

  const svgPoints = chartPoints.map((pt, idx) => ({
    ...pt,
    x: toX(idx),
    y: toYPrimary(pt.primaryVal),
    barH: Math.max(4, (pt.repsVal / maxReps) * (innerH * 0.72)),
  }));

  const polylineStr = svgPoints.map((p) => `${p.x},${p.y}`).join(' ');
  const areaStr =
    svgPoints.length > 1
      ? `${svgPoints[0].x},${padTop + innerH} ${polylineStr} ${svgPoints[svgPoints.length - 1].x},${padTop + innerH}`
      : '';

  const firstVol = report.sessionVolumeSeries[0]?.volumeKg ?? 0;
  const latestVol =
    report.sessionVolumeSeries[report.sessionVolumeSeries.length - 1]?.volumeKg ?? 0;
  const totalVolDeltaKg = Math.round(latestVol - firstVol);
  const totalVolDeltaPct =
    firstVol > 0 ? Math.round(((latestVol - firstVol) / firstVol) * 1000) / 10 : null;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Ionicons name="barbell-outline" size={15} color={colors.primary} />
            <Text style={styles.eyebrow}>PROGRESO DE FUERZA</Text>
          </View>
          <Text style={styles.cardTitle}>Pesos y repeticiones</Text>
        </View>

        <View style={styles.modeToggle}>
          <TouchableOpacity
            style={[styles.modeBtn, mode === 'exercise' && styles.modeBtnActive]}
            onPress={() => setMode('exercise')}
          >
            <Text style={[styles.modeBtnText, mode === 'exercise' && styles.modeBtnTextActive]}>
              Ejercicio
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.modeBtn, mode === 'volume' && styles.modeBtnActive]}
            onPress={() => setMode('volume')}
          >
            <Text style={[styles.modeBtnText, mode === 'volume' && styles.modeBtnTextActive]}>
              Volumen
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Exercise Picker Chips */}
      {mode === 'exercise' && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chipsRow}
        >
          {report.exerciseSeries.slice(0, 16).map((s) => {
            const active = s.key === activeSeries?.key;
            const gained = s.sessionsCount >= 2 && (s.weightDeltaKg > 0 || s.repsDelta > 0);
            return (
              <TouchableOpacity
                key={s.key}
                style={[styles.exChip, active && styles.exChipActive]}
                onPress={() => setSelectedKey(s.key)}
              >
                <Text
                  style={[styles.exChipText, active && styles.exChipTextActive]}
                  numberOfLines={1}
                >
                  {s.displayName}
                </Text>
                {gained && (
                  <Ionicons
                    name="trending-up"
                    size={12}
                    color={active ? colors.primary : colors.primary}
                  />
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}

      {/* KPI Strip */}
      {mode === 'exercise' && activeSeries ? (
        <View style={styles.kpiRow}>
          <View style={styles.kpiBox}>
            <Text style={styles.kpiLabel}>Peso máx.</Text>
            <Text style={[styles.kpiValue, { color: colors.primary }]}>
              {activeSeries.latestWeightKg} kg
            </Text>
            {activeSeries.sessionsCount >= 2 ? (
              <Text
                style={[
                  styles.kpiDelta,
                  {
                    color:
                      activeSeries.weightDeltaKg > 0
                        ? colors.primary
                        : activeSeries.weightDeltaKg < 0
                          ? colors.rose
                          : colors.textMuted,
                  },
                ]}
              >
                {activeSeries.weightDeltaKg > 0 ? '▲ +' : activeSeries.weightDeltaKg < 0 ? '▼ ' : '= '}
                {activeSeries.weightDeltaKg} kg
                {activeSeries.weightDeltaPct !== null && activeSeries.weightDeltaKg !== 0
                  ? ` (${activeSeries.weightDeltaPct > 0 ? '+' : ''}${activeSeries.weightDeltaPct}%)`
                  : ''}
              </Text>
            ) : (
              <Text style={styles.kpiDelta}>1ª sesión</Text>
            )}
          </View>

          <View style={styles.kpiBox}>
            <Text style={styles.kpiLabel}>Reps totales</Text>
            <Text style={[styles.kpiValue, { color: colors.sky }]}>
              {activeSeries.latestReps}
            </Text>
            {activeSeries.sessionsCount >= 2 ? (
              <Text
                style={[
                  styles.kpiDelta,
                  {
                    color:
                      activeSeries.repsDelta > 0
                        ? colors.sky
                        : activeSeries.repsDelta < 0
                          ? colors.rose
                          : colors.textMuted,
                  },
                ]}
              >
                {activeSeries.repsDelta > 0 ? '▲ +' : activeSeries.repsDelta < 0 ? '▼ ' : '= '}
                {activeSeries.repsDelta} reps
              </Text>
            ) : (
              <Text style={styles.kpiDelta}>{activeSeries.points[0]?.setsCount ?? 0} series</Text>
            )}
          </View>

          <View style={styles.kpiBox}>
            <Text style={styles.kpiLabel}>Volumen</Text>
            <Text style={[styles.kpiValue, { color: colors.text }]}>
              {activeSeries.latestVolumeKg} kg
            </Text>
            {activeSeries.sessionsCount >= 2 && activeSeries.volumeDeltaPct !== null ? (
              <Text
                style={[
                  styles.kpiDelta,
                  {
                    color:
                      activeSeries.volumeDeltaPct > 0
                        ? colors.primary
                        : activeSeries.volumeDeltaPct < 0
                          ? colors.rose
                          : colors.textMuted,
                  },
                ]}
              >
                {activeSeries.volumeDeltaPct > 0 ? '▲ +' : activeSeries.volumeDeltaPct < 0 ? '▼ ' : '= '}
                {activeSeries.volumeDeltaPct}%
              </Text>
            ) : (
              <Text style={styles.kpiDelta}>{activeSeries.sessionsCount} ses.</Text>
            )}
          </View>
        </View>
      ) : (
        <View style={styles.kpiRow}>
          <View style={styles.kpiBox}>
            <Text style={styles.kpiLabel}>Última sesión</Text>
            <Text style={[styles.kpiValue, { color: colors.primary }]}>{latestVol} kg</Text>
            <Text style={styles.kpiDelta}>{report.sessionVolumeSeries.length} sesiones</Text>
          </View>
          <View style={styles.kpiBox}>
            <Text style={styles.kpiLabel}>Evolución vol.</Text>
            <Text
              style={[
                styles.kpiValue,
                {
                  color:
                    totalVolDeltaKg > 0
                      ? colors.primary
                      : totalVolDeltaKg < 0
                        ? colors.rose
                        : colors.text,
                },
              ]}
            >
              {totalVolDeltaKg > 0 ? `+${totalVolDeltaKg}` : totalVolDeltaKg} kg
            </Text>
            <Text style={styles.kpiDelta}>
              {totalVolDeltaPct !== null
                ? `${totalVolDeltaPct > 0 ? '+' : ''}${totalVolDeltaPct}% vs inicio`
                : 'Base inicial'}
            </Text>
          </View>
        </View>
      )}

      {/* Dual-Metric SVG Chart (Sky bars = Total Reps, Emerald line = Max Weight / Volume) */}
      <View style={styles.chartWrap}>
        <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`}>
          {/* Guide lines */}
          <Line x1={padX} y1={padTop} x2={width - padX} y2={padTop} stroke={colors.border} strokeWidth={1} />
          <Line
            x1={padX}
            y1={padTop + innerH / 2}
            x2={width - padX}
            y2={padTop + innerH / 2}
            stroke={colors.border}
            strokeWidth={1}
            strokeDasharray="3,4"
          />
          <Line
            x1={padX}
            y1={padTop + innerH}
            x2={width - padX}
            y2={padTop + innerH}
            stroke={colors.border}
            strokeWidth={1}
          />

          {/* Background bars: Total Reps */}
          {svgPoints.map((p) => (
            <React.Fragment key={`bar-${p.id}`}>
              <Rect
                x={p.x - barWidth / 2}
                y={padTop + innerH - p.barH}
                width={barWidth}
                height={p.barH}
                rx={4}
                fill="rgba(56, 189, 248, 0.24)"
              />
              <SvgText
                x={p.x}
                y={padTop + innerH - 3}
                fill={colors.sky}
                fontSize="8.5"
                fontWeight="800"
                textAnchor="middle"
              >
                {p.repsVal}r
              </SvgText>
            </React.Fragment>
          ))}

          {/* Area under weight/volume line */}
          {areaStr !== '' && <Polygon points={areaStr} fill="rgba(16, 185, 129, 0.11)" />}

          {/* Weight / Volume trend line */}
          {svgPoints.length > 1 && (
            <Polyline
              points={polylineStr}
              fill="none"
              stroke={colors.primary}
              strokeWidth={2.6}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Nodes + Value labels + X-axis dates */}
          {svgPoints.map((p, idx) => {
            const isLast = idx === svgPoints.length - 1;
            const showVal = svgPoints.length <= 5 || idx === 0 || isLast || idx % 2 === 0;
            return (
              <React.Fragment key={`pt-${p.id}`}>
                <Circle
                  cx={p.x}
                  cy={p.y}
                  r={isLast ? 5 : 3.5}
                  fill={isLast ? colors.primary : colors.surface}
                  stroke={colors.primary}
                  strokeWidth={2}
                />
                {showVal && (
                  <SvgText
                    x={p.x}
                    y={Math.max(12, p.y - 8)}
                    fill={colors.text}
                    fontSize="9.5"
                    fontWeight="800"
                    textAnchor="middle"
                  >
                    {p.primaryLabel}
                  </SvgText>
                )}
                <SvgText
                  x={p.x}
                  y={height - 6}
                  fill={colors.textMuted}
                  fontSize="9"
                  fontWeight="700"
                  textAnchor="middle"
                >
                  {p.shortDate}
                </SvgText>
              </React.Fragment>
            );
          })}
        </Svg>

        {/* Legend */}
        <View style={styles.legendRow}>
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: colors.primary }]} />
            <Text style={styles.legendText}>
              {mode === 'exercise' ? 'Peso máx. (kg)' : 'Volumen sesión (kg)'}
            </Text>
          </View>
          <View style={styles.legendItem}>
            <View style={[styles.legendBar, { backgroundColor: 'rgba(56, 189, 248, 0.55)' }]} />
            <Text style={styles.legendText}>Repeticiones totales (r)</Text>
          </View>
        </View>
      </View>
    </View>
  );
};

const makeStyles = () =>
  StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.md,
      gap: 10,
      ...cardShadow(),
    },
    headerRow: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 8,
    },
    eyebrow: {
      color: colors.primary,
      fontSize: 10,
      fontWeight: '800',
      letterSpacing: 0.6,
    },
    cardTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '900',
      marginTop: 2,
    },
    modeToggle: {
      flexDirection: 'row',
      backgroundColor: colors.surfaceElevated,
      borderRadius: radius.full,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 2,
    },
    modeBtn: {
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: radius.full,
    },
    modeBtnActive: {
      backgroundColor: colors.primary,
    },
    modeBtnText: {
      color: colors.textSecondary,
      fontSize: 11,
      fontWeight: '800',
    },
    modeBtnTextActive: {
      color: colors.white,
    },
    chipsRow: {
      gap: 6,
      paddingVertical: 2,
    },
    exChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.surfaceElevated,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: radius.full,
      maxWidth: 210,
    },
    exChipActive: {
      backgroundColor: colors.primarySoft,
      borderColor: colors.primary,
    },
    exChipText: {
      color: colors.textSecondary,
      fontSize: 11,
      fontWeight: '700',
    },
    exChipTextActive: {
      color: colors.primary,
      fontWeight: '800',
    },
    kpiRow: {
      flexDirection: 'row',
      gap: 8,
    },
    kpiBox: {
      flex: 1,
      backgroundColor: colors.surfaceElevated,
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 8,
      paddingVertical: 8,
      alignItems: 'center',
      gap: 2,
    },
    kpiLabel: {
      color: colors.textMuted,
      fontSize: 10,
      fontWeight: '700',
    },
    kpiValue: {
      fontSize: 15,
      fontWeight: '900',
      fontVariant: ['tabular-nums'],
    },
    kpiDelta: {
      color: colors.textSecondary,
      fontSize: 10,
      fontWeight: '800',
      fontVariant: ['tabular-nums'],
      textAlign: 'center',
    },
    chartWrap: {
      backgroundColor: colors.surfaceElevated,
      borderRadius: radius.md,
      paddingHorizontal: 6,
      paddingVertical: 8,
      gap: 6,
    },
    legendRow: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 16,
    },
    legendItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
    },
    legendDot: {
      width: 8,
      height: 8,
      borderRadius: 99,
    },
    legendBar: {
      width: 10,
      height: 8,
      borderRadius: 2,
    },
    legendText: {
      color: colors.textSecondary,
      fontSize: 10,
      fontWeight: '700',
    },
    emptyBox: {
      backgroundColor: colors.surfaceElevated,
      borderRadius: radius.md,
      padding: 16,
      alignItems: 'center',
    },
    emptyText: {
      color: colors.textSecondary,
      fontSize: 12,
      textAlign: 'center',
      lineHeight: 18,
    },
  });
