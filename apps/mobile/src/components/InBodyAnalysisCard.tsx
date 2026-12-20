import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../context/ThemeContext';
import { cardShadow, colors, radius, spacing } from '../theme/theme';
import type {
  InBodyHistoryResponse,
  InBodyMetricDelta,
  InBodyScan,
  Profile,
} from '../types/api';

interface Props {
  profile: Profile | null;
  history: InBodyHistoryResponse | null;
  scanning: boolean;
  onScan: () => void;
  onDeleteScan: (id: string) => void;
}

function getVisceralStatus(level: number): { label: string; color: string; bg: string } {
  if (level <= 9) {
    return { label: 'Óptimo', color: colors.primary, bg: colors.primarySoft };
  }
  if (level <= 12) {
    return { label: 'Límite', color: colors.amber, bg: 'rgba(245, 158, 11, 0.16)' };
  }
  return { label: 'Alto', color: colors.rose, bg: colors.roseSoft };
}

function formatDeltaBadge(
  delta: InBodyMetricDelta | undefined,
  unit: string,
  higherIsGood: boolean,
): { text: string; detail: string; color: string; bg: string } | null {
  if (!delta || delta.direction === 'none' || delta.pct_change === null || delta.diff === null) {
    return null;
  }
  if (delta.direction === 'same') {
    return {
      text: '= 0.0%',
      detail: 'Sin cambio',
      color: colors.textSecondary,
      bg: colors.surfaceElevated,
    };
  }

  const isUp = delta.direction === 'up';
  const isGood = higherIsGood ? isUp : !isUp;
  const arrow = isUp ? '▲' : '▼';
  const sign = isUp ? '+' : '';
  const text = `${arrow} ${sign}${delta.pct_change}%`;
  const detail = `${sign}${delta.diff} ${unit}`.trim();

  return {
    text,
    detail,
    color: isGood ? colors.primary : colors.rose,
    bg: isGood ? colors.primarySoft : colors.roseSoft,
  };
}

function calcInlinePct(curr: number | null, prev: number | null): string | null {
  if (curr === null || prev === null || prev <= 0) return null;
  const pct = Number((((curr - prev) / prev) * 100).toFixed(1));
  if (Math.abs(pct) < 0.05) return '0%';
  return `${pct > 0 ? '+' : ''}${pct}%`;
}

export const InBodyAnalysisCard: React.FC<Props> = ({
  profile,
  history,
  scanning,
  onScan,
  onDeleteScan,
}) => {
  const styles = useThemedStyles(makeStyles);
  const latest = history?.latest ?? null;
  const comparison = history?.comparison ?? null;
  const scans = history?.scans ?? [];

  const weightVal = latest?.weight_kg ?? profile?.weight_kg ?? null;
  const mmeVal = latest?.mme_kg ?? profile?.inbody_mme_kg ?? null;
  const fatKgVal =
    latest?.body_fat_kg ??
    profile?.inbody_body_fat_kg ??
    (weightVal && profile?.inbody_body_fat_pct
      ? Number(((weightVal * profile.inbody_body_fat_pct) / 100).toFixed(1))
      : null);
  const fatPctVal = latest?.body_fat_pct ?? profile?.inbody_body_fat_pct ?? null;
  const visceralVal = latest?.visceral_fat_level ?? profile?.inbody_visceral_fat_level ?? null;

  const activeGoals = profile?.goals?.length ? profile.goals : [profile?.goal ?? 'lose_fat'];
  const weightHigherIsGood =
    activeGoals.includes('gain_muscle') &&
    !activeGoals.includes('lose_fat') &&
    !activeGoals.includes('recomp');

  const visceralInfo = visceralVal !== null ? getVisceralStatus(visceralVal) : null;
  const visceralPctBar = visceralVal !== null ? Math.min(100, Math.max(5, Math.round((visceralVal / 20) * 100))) : 0;

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>ANÁLISIS MÚSCULO-GRASA · INBODY</Text>
          <Text style={styles.title}>Composición InBody</Text>
          {latest ? (
            <Text style={styles.subtitle}>
              Último: {latest.date}
              {latest.time ? ` · ${latest.time}` : ''}
              {latest.model ? ` · ${latest.model}` : ''}
              {comparison ? ` (vs ${comparison.previous_date})` : ' · Base inicial'}
            </Text>
          ) : (
            <Text style={styles.subtitle}>
              Sube tu foto InBody (no se guarda la imagen, solo los valores y su % de cambio).
            </Text>
          )}
        </View>
        <TouchableOpacity
          style={[styles.scanChip, scanning && { opacity: 0.65 }]}
          onPress={onScan}
          disabled={scanning}
        >
          {scanning ? (
            <ActivityIndicator size="small" color={colors.geminiLight} />
          ) : (
            <>
              <Ionicons name="scan-outline" size={14} color={colors.geminiLight} />
              <Text style={styles.scanChipText}>Subir foto InBody</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* 4 Core Muscle-Fat + Visceral Fat Tiles */}
      <View style={styles.grid}>
        <InBodyMetricTile
          label="Peso"
          value={weightVal !== null ? `${weightVal}` : '--'}
          unit="kg"
          accentColor={colors.text}
          badge={formatDeltaBadge(comparison?.weight_kg, 'kg', weightHigherIsGood)}
          hasBase={latest !== null && !comparison}
        />
        <InBodyMetricTile
          label="MME (Músculo)"
          value={mmeVal !== null ? `${mmeVal}` : '--'}
          unit="kg"
          accentColor={colors.sky}
          badge={formatDeltaBadge(comparison?.mme_kg, 'kg', true)}
          hasBase={latest !== null && !comparison}
        />
        <InBodyMetricTile
          label="Masa Grasa Corporal"
          value={fatKgVal !== null ? `${fatKgVal}` : '--'}
          unit="kg"
          subNote={fatPctVal !== null ? `PGC ${fatPctVal}%` : undefined}
          accentColor={colors.amber}
          badge={formatDeltaBadge(comparison?.body_fat_kg, 'kg', false)}
          hasBase={latest !== null && !comparison}
        />
        <InBodyMetricTile
          label="Grasa Visceral"
          value={visceralVal !== null ? `Nivel ${visceralVal}` : '--'}
          unit=""
          subNote={visceralInfo ? visceralInfo.label : undefined}
          accentColor={visceralInfo?.color ?? colors.rose}
          badge={formatDeltaBadge(comparison?.visceral_fat_level, 'niv.', false)}
          hasBase={latest !== null && !comparison}
        />
      </View>

      {/* Visual Visceral Fat Scale */}
      {visceralVal !== null && visceralInfo && (
        <View style={styles.visceralBox}>
          <View style={styles.visceralHeader}>
            <Text style={styles.visceralLabel}>Nivel de Grasa Visceral</Text>
            <View style={[styles.statusPill, { backgroundColor: visceralInfo.bg }]}>
              <Text style={[styles.statusPillText, { color: visceralInfo.color }]}>
                Nivel {visceralVal} · {visceralInfo.label}
              </Text>
            </View>
          </View>
          <View style={styles.barTrack}>
            <View style={styles.limitMarker} />
            <View
              style={[
                styles.barFill,
                { width: `${visceralPctBar}%`, backgroundColor: visceralInfo.color },
              ]}
            />
          </View>
          <View style={styles.scaleLabels}>
            <Text style={styles.scaleText}>Óptimo (1–9)</Text>
            <Text style={styles.scaleText}>Límite (10)</Text>
            <Text style={styles.scaleText}>Alto (11–20)</Text>
          </View>
        </View>
      )}

      {/* Compact InBody Scan History */}
      {scans.length > 0 && (
        <View style={styles.historySection}>
          <Text style={styles.historyTitle}>
            Historial InBody ({scans.length} {scans.length === 1 ? 'examen' : 'exámenes'})
          </Text>
          {scans.slice(0, 5).map((scan: InBodyScan, index: number) => {
            const prevScan = scans[index + 1] ?? null;
            const wPct = calcInlinePct(scan.weight_kg, prevScan?.weight_kg ?? null);
            const mPct = calcInlinePct(scan.mme_kg, prevScan?.mme_kg ?? null);
            const fPct = calcInlinePct(scan.body_fat_kg, prevScan?.body_fat_kg ?? null);
            const vPct = calcInlinePct(scan.visceral_fat_level, prevScan?.visceral_fat_level ?? null);

            return (
              <View key={scan.id} style={styles.historyRow}>
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={styles.historyDateRow}>
                    <Text style={styles.historyDate}>
                      {scan.date}
                      {scan.time ? ` · ${scan.time}` : ''}
                    </Text>
                    {scan.model ? <Text style={styles.historyModel}>{scan.model}</Text> : null}
                    {index === 0 && (
                      <View style={styles.latestBadge}>
                        <Text style={styles.latestBadgeText}>Actual</Text>
                      </View>
                    )}
                  </View>
                  <Text style={styles.historyMetrics}>
                    Peso: {scan.weight_kg ?? '--'}kg{wPct ? ` (${wPct})` : ''} · MME:{' '}
                    {scan.mme_kg ?? '--'}kg{mPct ? ` (${mPct})` : ''}
                  </Text>
                  <Text style={styles.historyMetrics}>
                    Grasa: {scan.body_fat_kg ?? '--'}kg{fPct ? ` (${fPct})` : ''} · Visceral:{' '}
                    {scan.visceral_fat_level !== null ? `Nv ${scan.visceral_fat_level}` : '--'}
                    {vPct ? ` (${vPct})` : ''}
                  </Text>
                </View>
                <TouchableOpacity onPress={() => onDeleteScan(scan.id)} hitSlop={8}>
                  <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
                </TouchableOpacity>
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
};

const InBodyMetricTile: React.FC<{
  label: string;
  value: string;
  unit: string;
  subNote?: string;
  accentColor: string;
  badge: { text: string; detail: string; color: string; bg: string } | null;
  hasBase: boolean;
}> = ({ label, value, unit, subNote, accentColor, badge, hasBase }) => {
  const styles = useThemedStyles(makeStyles);
  return (
  <View style={styles.tile}>
    <Text style={styles.tileLabel} numberOfLines={1}>
      {label}
    </Text>
    <View style={styles.tileValRow}>
      <Text style={[styles.tileVal, { color: accentColor }]}>
        {value}
        {unit ? <Text style={styles.tileUnit}> {unit}</Text> : null}
      </Text>
    </View>
    {subNote ? <Text style={styles.tileSubNote}>{subNote}</Text> : null}
    {badge ? (
      <View style={[styles.deltaPill, { backgroundColor: badge.bg }]}>
        <Text style={[styles.deltaText, { color: badge.color }]}>
          {badge.text} · {badge.detail}
        </Text>
      </View>
    ) : hasBase ? (
      <Text style={styles.baseTag}>Base inicial</Text>
    ) : null}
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
    gap: 12,
    ...cardShadow(),
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
  },
  eyebrow: {
    color: colors.geminiLight,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  title: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 2 },
  subtitle: { color: colors.textSecondary, fontSize: 11, marginTop: 2, lineHeight: 16 },
  scanChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.geminiSoft,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.full,
  },
  scanChipText: { color: colors.accentCardText, fontSize: 11, fontWeight: '800' },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tile: {
    width: '48.5%',
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    gap: 4,
  },
  tileLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '700' },
  tileValRow: { flexDirection: 'row', alignItems: 'baseline' },
  tileVal: { fontSize: 19, fontWeight: '900', fontVariant: ['tabular-nums'] },
  tileUnit: { fontSize: 11, color: colors.textSecondary, fontWeight: '600' },
  tileSubNote: { color: colors.textSecondary, fontSize: 11, fontWeight: '600' },
  deltaPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: radius.full,
    marginTop: 2,
  },
  deltaText: { fontSize: 10, fontWeight: '800' },
  baseTag: { color: colors.textMuted, fontSize: 10, fontWeight: '600', marginTop: 2 },
  visceralBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
    gap: 7,
  },
  visceralHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  visceralLabel: { color: colors.text, fontSize: 12, fontWeight: '700' },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.full },
  statusPillText: { fontSize: 11, fontWeight: '800' },
  barTrack: {
    height: 8,
    backgroundColor: colors.bg,
    borderRadius: radius.full,
    overflow: 'hidden',
    position: 'relative',
  },
  limitMarker: {
    position: 'absolute',
    left: '50%',
    top: 0,
    bottom: 0,
    width: 1.5,
    backgroundColor: colors.textMuted,
    zIndex: 2,
  },
  barFill: { height: '100%', borderRadius: radius.full },
  scaleLabels: { flexDirection: 'row', justifyContent: 'space-between' },
  scaleText: { color: colors.textMuted, fontSize: 10, fontWeight: '600' },
  historySection: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 10,
    gap: 8,
  },
  historyTitle: { color: colors.textSecondary, fontSize: 12, fontWeight: '800' },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 9,
  },
  historyDateRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  historyDate: { color: colors.text, fontSize: 12, fontWeight: '800' },
  historyModel: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  latestBadge: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: radius.full,
  },
  latestBadgeText: { color: colors.primary, fontSize: 10, fontWeight: '800' },
  historyMetrics: { color: colors.textSecondary, fontSize: 11, lineHeight: 16 },
});
