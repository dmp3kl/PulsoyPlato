import React, { useEffect, useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useThemedStyles } from '../context/ThemeContext';
import { api } from '../services/api';
import { colors, radius, spacing } from '../theme/theme';
import type { ScheduledWorkout, ScheduledWorkoutType } from '../types/api';

interface Props {
  visible: boolean;
  todayISO: string;
  selectedDate: string;
  mealDates: string[];
  loggedWorkoutDates: string[];
  scheduledWorkouts: Record<string, ScheduledWorkout>;
  onClose: () => void;
  onSelectDateToView: (dateISO: string) => void;
  onScheduledWorkoutsChange: (next: Record<string, ScheduledWorkout>) => void;
}

const WEEKDAY_HEADERS = ['L', 'M', 'X', 'J', 'V', 'S', 'D'];
const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];
const FULL_WEEKDAYS = [
  'domingo',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábado',
];
const PLURAL_WEEKDAYS = [
  'domingos',
  'lunes',
  'martes',
  'miércoles',
  'jueves',
  'viernes',
  'sábados',
];

const QUICK_TIMES = ['07:00', '08:30', '12:30', '17:30', '18:30', '19:00', '20:00'];

const WORKOUT_TYPES: Array<{
  key: ScheduledWorkoutType;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  { key: 'gym', label: 'Gimnasio', icon: 'barbell' },
  { key: 'cycling', label: 'Bicicleta', icon: 'bicycle' },
  { key: 'other', label: 'Otro', icon: 'fitness' },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toISO(year: number, monthIndex: number, day: number): string {
  return `${year}-${pad2(monthIndex + 1)}-${pad2(day)}`;
}

function parseISO(iso: string): { year: number; month: number; day: number; dow: number } {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth(),
    day: dt.getUTCDate(),
    dow: dt.getUTCDay(),
  };
}

function formatLongSpanishDate(iso: string): string {
  const { month, day, dow } = parseISO(iso);
  const wd = FULL_WEEKDAYS[dow] ?? '';
  const capitalized = wd.charAt(0).toUpperCase() + wd.slice(1);
  return `${capitalized} ${day} de ${(MONTH_NAMES[month] ?? '').toLowerCase()}`;
}

function shiftTimeMinutes(hhmm: string, deltaMin: number): string {
  const match = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  const h = match ? Math.min(23, Math.max(0, Number(match[1]))) : 19;
  const m = match ? Math.min(59, Math.max(0, Number(match[2]))) : 0;
  let total = h * 60 + m + deltaMin;
  if (total < 5 * 60) total = 5 * 60;
  if (total > 23 * 60 + 30) total = 23 * 60 + 30;
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

export const TrainingCalendarModal: React.FC<Props> = ({
  visible,
  todayISO,
  selectedDate,
  mealDates,
  loggedWorkoutDates,
  scheduledWorkouts,
  onClose,
  onSelectDateToView,
  onScheduledWorkoutsChange,
}) => {
  const styles = useThemedStyles(makeStyles);

  const initialParts = parseISO(selectedDate || todayISO);
  const [viewYear, setViewYear] = useState(initialParts.year);
  const [viewMonth, setViewMonth] = useState(initialParts.month);
  const [focusedDate, setFocusedDate] = useState(selectedDate || todayISO);
  const [isEditingWorkout, setIsEditingWorkout] = useState(false);
  const [timeInput, setTimeInput] = useState('19:00');
  const [workoutType, setWorkoutType] = useState<ScheduledWorkoutType>('gym');
  const [saving, setSaving] = useState(false);

  const mealDateSet = useMemo(() => new Set(mealDates), [mealDates]);
  const loggedWorkoutSet = useMemo(() => new Set(loggedWorkoutDates), [loggedWorkoutDates]);

  useEffect(() => {
    if (visible) {
      const target = selectedDate || todayISO;
      const p = parseISO(target);
      setViewYear(p.year);
      setViewMonth(p.month);
      setFocusedDate(target);
      const existing = scheduledWorkouts[target];
      if (existing) {
        setIsEditingWorkout(true);
        setTimeInput(existing.time);
        setWorkoutType(existing.type);
      } else {
        setIsEditingWorkout(false);
        setTimeInput('19:00');
        setWorkoutType('gym');
      }
    }
  }, [visible, selectedDate, todayISO]);

  const handleTapDay = (dateISO: string) => {
    setFocusedDate(dateISO);
    const existing = scheduledWorkouts[dateISO];
    if (existing) {
      setIsEditingWorkout(true);
      setTimeInput(existing.time);
      setWorkoutType(existing.type);
    } else {
      setIsEditingWorkout(false);
      setWorkoutType('gym');
    }
    Haptics.selectionAsync().catch(() => {});
  };

  const handleChangeMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewMonth(m);
    setViewYear(y);
  };

  const handleJumpToday = () => {
    const p = parseISO(todayISO);
    setViewYear(p.year);
    setViewMonth(p.month);
    handleTapDay(todayISO);
  };

  const calendarCells = useMemo(() => {
    const firstDayUtc = new Date(Date.UTC(viewYear, viewMonth, 1));
    // Convert JS Sunday=0..Saturday=6 into Monday=0..Sunday=6
    const startOffset = (firstDayUtc.getUTCDay() + 6) % 7;
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();

    const cells: Array<{ iso: string; day: number } | null> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push(null);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ iso: toISO(viewYear, viewMonth, d), day: d });
    }
    while (cells.length % 7 !== 0) {
      cells.push(null);
    }
    return cells;
  }, [viewYear, viewMonth]);

  const focusedScheduled = scheduledWorkouts[focusedDate] ?? null;
  const focusedDow = parseISO(focusedDate).dow;
  const focusedPluralWeekday = PLURAL_WEEKDAYS[focusedDow] ?? 'días';
  const canViewMealsForFocused = focusedDate <= todayISO;

  const handleSaveSchedule = async (repeatWeeks = 1) => {
    setSaving(true);
    try {
      const normalized = /^\d{1,2}:\d{2}$/.test(timeInput.trim())
        ? timeInput
            .trim()
            .split(':')
            .map((p) => p.padStart(2, '0'))
            .join(':')
        : '19:00';
      setTimeInput(normalized);
      const res = await api.setScheduledWorkout({
        date: focusedDate,
        time: normalized,
        type: workoutType,
        repeatWeeks,
      });
      onScheduledWorkoutsChange(res.scheduledWorkouts);
      setIsEditingWorkout(true);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveSchedule = async () => {
    setSaving(true);
    try {
      const res = await api.removeScheduledWorkout(focusedDate);
      onScheduledWorkoutsChange(res.scheduledWorkouts);
      setIsEditingWorkout(false);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    } finally {
      setSaving(false);
    }
  };

  const workoutTypeLabel =
    WORKOUT_TYPES.find((t) => t.key === workoutType)?.label ?? 'Gimnasio';

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <KeyboardAvoidingView
        style={styles.backdrop}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View style={styles.sheet}>
          {/* Top Modal Header */}
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="calendar" size={19} color={colors.primary} />
              <Text style={styles.modalTitle}>Calendario y días de entreno</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">
            {/* Month Navigation */}
            <View style={styles.monthBar}>
              <TouchableOpacity
                style={styles.monthArrow}
                onPress={() => handleChangeMonth(-1)}
                hitSlop={8}
              >
                <Ionicons name="chevron-back" size={18} color={colors.text} />
              </TouchableOpacity>
              <View style={styles.monthCenter}>
                <Text style={styles.monthTitle}>
                  {MONTH_NAMES[viewMonth]} {viewYear}
                </Text>
                {(viewYear !== parseISO(todayISO).year ||
                  viewMonth !== parseISO(todayISO).month) && (
                  <TouchableOpacity style={styles.todayChip} onPress={handleJumpToday}>
                    <Text style={styles.todayChipText}>Hoy</Text>
                  </TouchableOpacity>
                )}
              </View>
              <TouchableOpacity
                style={styles.monthArrow}
                onPress={() => handleChangeMonth(1)}
                hitSlop={8}
              >
                <Ionicons name="chevron-forward" size={18} color={colors.text} />
              </TouchableOpacity>
            </View>

            {/* Weekday Column Labels */}
            <View style={styles.weekHeaderRow}>
              {WEEKDAY_HEADERS.map((d) => (
                <Text key={d} style={styles.weekHeaderText}>
                  {d}
                </Text>
              ))}
            </View>

            {/* Month Grid */}
            <View style={styles.grid}>
              {calendarCells.map((cell, idx) => {
                if (!cell) {
                  return <View key={`empty-${idx}`} style={styles.dayCell} />;
                }
                const isToday = cell.iso === todayISO;
                const isFocused = cell.iso === focusedDate;
                const hasMeals = mealDateSet.has(cell.iso);
                const hasLoggedWorkout = loggedWorkoutSet.has(cell.iso);
                const sched = scheduledWorkouts[cell.iso];

                return (
                  <TouchableOpacity
                    key={cell.iso}
                    style={[
                      styles.dayCell,
                      sched && styles.dayCellScheduled,
                      isToday && styles.dayCellToday,
                      isFocused && styles.dayCellFocused,
                    ]}
                    onPress={() => handleTapDay(cell.iso)}
                    activeOpacity={0.75}
                  >
                    <Text
                      style={[
                        styles.dayNum,
                        isToday && styles.dayNumToday,
                        isFocused && styles.dayNumFocused,
                      ]}
                    >
                      {cell.day}
                    </Text>

                    {sched ? (
                      <View style={styles.schedBadge}>
                        <Ionicons
                          name={
                            sched.type === 'cycling'
                              ? 'bicycle'
                              : sched.type === 'other'
                                ? 'fitness'
                                : 'barbell'
                          }
                          size={12}
                          color={isFocused ? colors.white : colors.geminiLight}
                        />
                      </View>
                    ) : (
                      <View style={styles.schedBadgePlaceholder} />
                    )}

                    <View style={styles.dotsRow}>
                      {hasMeals && (
                        <View
                          style={[
                            styles.dot,
                            { backgroundColor: isFocused ? colors.white : colors.primary },
                          ]}
                        />
                      )}
                      {hasLoggedWorkout && (
                        <View
                          style={[
                            styles.dot,
                            { backgroundColor: isFocused ? colors.amber : colors.amber },
                          ]}
                        />
                      )}
                    </View>
                  </TouchableOpacity>
                );
              })}
            </View>

            {/* Legend */}
            <View style={styles.legendRow}>
              <View style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: colors.primary }]} />
                <Text style={styles.legendText}>Comidas</Text>
              </View>
              <View style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: colors.amber }]} />
                <Text style={styles.legendText}>Entreno registrado</Text>
              </View>
              <View style={styles.legendItem}>
                <Ionicons name="barbell" size={12} color={colors.geminiLight} />
                <Text style={styles.legendText}>Día programado</Text>
              </View>
            </View>

            {/* Focused Day Action & Workout Scheduler Card */}
            <View style={styles.dayDetailCard}>
              <View style={styles.dayDetailHeader}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.dayDetailTitle}>{formatLongSpanishDate(focusedDate)}</Text>
                  <Text style={styles.dayDetailSub}>
                    {focusedScheduled
                      ? `${WORKOUT_TYPES.find((t) => t.key === focusedScheduled.type)?.label ?? 'Gimnasio'} programado a las ${focusedScheduled.time}`
                      : mealDateSet.has(focusedDate)
                        ? 'Tienes comidas registradas este día'
                        : 'Sin entrenamiento programado'}
                  </Text>
                </View>

                {canViewMealsForFocused && (
                  <TouchableOpacity
                    style={styles.goDayBtn}
                    onPress={() => {
                      onSelectDateToView(focusedDate);
                      onClose();
                    }}
                  >
                    <Text style={styles.goDayBtnText}>Ver día</Text>
                    <Ionicons name="arrow-forward" size={13} color={colors.primary} />
                  </TouchableOpacity>
                )}
              </View>

              {!isEditingWorkout ? (
                <TouchableOpacity
                  style={styles.markGymBtn}
                  onPress={() => {
                    setIsEditingWorkout(true);
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
                  }}
                >
                  <Ionicons name="barbell" size={17} color={colors.geminiLight} />
                  <Text style={styles.markGymBtnText}>
                    Marcar día de ejercicio y elegir hora
                  </Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.schedulerBox}>
                  {/* Activity type */}
                  <View style={styles.typeRow}>
                    {WORKOUT_TYPES.map((t) => {
                      const active = workoutType === t.key;
                      return (
                        <TouchableOpacity
                          key={t.key}
                          style={[styles.typeChip, active && styles.typeChipActive]}
                          onPress={() => setWorkoutType(t.key)}
                        >
                          <Ionicons
                            name={t.icon}
                            size={14}
                            color={active ? colors.geminiLight : colors.textSecondary}
                          />
                          <Text
                            style={[styles.typeChipText, active && styles.typeChipTextActive]}
                          >
                            {t.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {/* Hour Stepper + Input */}
                  <View style={{ gap: 6 }}>
                    <Text style={styles.label}>¿A qué hora vas a entrenar?</Text>
                    <View style={styles.timeStepperRow}>
                      <TouchableOpacity
                        style={styles.stepBtn}
                        onPress={() => setTimeInput((prev) => shiftTimeMinutes(prev, -30))}
                      >
                        <Ionicons name="remove" size={16} color={colors.text} />
                        <Text style={styles.stepBtnText}>30m</Text>
                      </TouchableOpacity>

                      <View style={styles.timeInputWrap}>
                        <Ionicons name="time-outline" size={16} color={colors.geminiLight} />
                        <TextInput
                          style={styles.timeInput}
                          value={timeInput}
                          onChangeText={setTimeInput}
                          placeholder="19:00"
                          placeholderTextColor={colors.textMuted}
                          keyboardType="numbers-and-punctuation"
                          maxLength={5}
                        />
                      </View>

                      <TouchableOpacity
                        style={styles.stepBtn}
                        onPress={() => setTimeInput((prev) => shiftTimeMinutes(prev, 30))}
                      >
                        <Ionicons name="add" size={16} color={colors.text} />
                        <Text style={styles.stepBtnText}>30m</Text>
                      </TouchableOpacity>
                    </View>

                    <View style={styles.quickTimesRow}>
                      {QUICK_TIMES.map((qt) => (
                        <TouchableOpacity
                          key={qt}
                          style={[
                            styles.quickTimeChip,
                            timeInput === qt && styles.quickTimeChipActive,
                          ]}
                          onPress={() => setTimeInput(qt)}
                        >
                          <Text
                            style={[
                              styles.quickTimeText,
                              timeInput === qt && styles.quickTimeTextActive,
                            ]}
                          >
                            {qt}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>

                  <View style={styles.aiHintBox}>
                    <Ionicons name="sparkles" size={13} color={colors.primary} />
                    <Text style={styles.aiHintText}>
                      Tu Plan de Desayuno, Almuerzo y Once se centrará en darte energía antes y
                      recuperación después de tu {workoutTypeLabel.toLowerCase()} a las {timeInput}.
                    </Text>
                  </View>

                  {/* Save Buttons */}
                  <View style={styles.saveActionsRow}>
                    <TouchableOpacity
                      style={[styles.savePrimaryBtn, saving && { opacity: 0.6 }]}
                      onPress={() => handleSaveSchedule(1)}
                      disabled={saving}
                    >
                      <Ionicons name="barbell" size={15} color={colors.white} />
                      <Text style={styles.savePrimaryBtnText}>
                        {focusedScheduled ? 'Actualizar hora' : 'Guardar este día'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.repeatBtn, saving && { opacity: 0.6 }]}
                      onPress={() => handleSaveSchedule(4)}
                      disabled={saving}
                    >
                      <Ionicons name="repeat" size={14} color={colors.geminiLight} />
                      <Text style={styles.repeatBtnText}>4 {focusedPluralWeekday}</Text>
                    </TouchableOpacity>
                  </View>

                  {focusedScheduled && (
                    <TouchableOpacity
                      style={styles.removeBtn}
                      onPress={handleRemoveSchedule}
                      disabled={saving}
                    >
                      <Ionicons name="trash-outline" size={14} color={colors.rose} />
                      <Text style={styles.removeBtnText}>Quitar día de ejercicio</Text>
                    </TouchableOpacity>
                  )}
                </View>
              )}
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const makeStyles = () =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.surface,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      padding: spacing.md,
      gap: 10,
      maxHeight: '92%',
    },
    header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    modalTitle: { color: colors.text, fontSize: 16, fontWeight: '900' },
    monthBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: colors.surfaceElevated,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 6,
      paddingVertical: 6,
    },
    monthArrow: {
      width: 34,
      height: 34,
      borderRadius: radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.surface,
    },
    monthCenter: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    monthTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
    todayChip: {
      backgroundColor: colors.primarySoft,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: radius.full,
    },
    todayChipText: { color: colors.primary, fontSize: 11, fontWeight: '800' },
    weekHeaderRow: { flexDirection: 'row' },
    weekHeaderText: {
      width: '14.285%',
      textAlign: 'center',
      color: colors.textMuted,
      fontSize: 11,
      fontWeight: '800',
    },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    dayCell: {
      width: '14.285%',
      height: 50,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radius.sm,
      gap: 1,
      paddingVertical: 3,
    },
    dayCellScheduled: {
      backgroundColor: colors.geminiSoft,
    },
    dayCellToday: {
      borderWidth: 1.5,
      borderColor: colors.primary,
    },
    dayCellFocused: {
      backgroundColor: colors.primary,
      borderWidth: 0,
    },
    dayNum: {
      color: colors.text,
      fontSize: 13,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    dayNumToday: { color: colors.primary, fontWeight: '900' },
    dayNumFocused: { color: colors.white, fontWeight: '900' },
    schedBadge: { height: 13, justifyContent: 'center', alignItems: 'center' },
    schedBadgePlaceholder: { height: 13 },
    dotsRow: { flexDirection: 'row', gap: 3, height: 6, alignItems: 'center' },
    dot: { width: 5, height: 5, borderRadius: 99 },
    legendRow: {
      flexDirection: 'row',
      justifyContent: 'center',
      flexWrap: 'wrap',
      gap: 14,
      paddingVertical: 2,
    },
    legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
    legendText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
    dayDetailCard: {
      backgroundColor: colors.surfaceElevated,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 12,
      gap: 10,
    },
    dayDetailHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    dayDetailTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
    dayDetailSub: { color: colors.textSecondary, fontSize: 12, marginTop: 2 },
    goDayBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: colors.primarySoft,
      borderWidth: 1,
      borderColor: 'rgba(16, 185, 129, 0.35)',
      paddingHorizontal: 10,
      paddingVertical: 7,
      borderRadius: radius.full,
    },
    goDayBtnText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
    markGymBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      backgroundColor: colors.geminiSoft,
      borderWidth: 1,
      borderColor: 'rgba(99, 102, 241, 0.35)',
      paddingVertical: 11,
      borderRadius: radius.sm,
    },
    markGymBtnText: { color: colors.geminiLight, fontSize: 13, fontWeight: '800' },
    schedulerBox: { gap: 10 },
    typeRow: { flexDirection: 'row', gap: 6 },
    typeChip: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingVertical: 8,
      borderRadius: radius.sm,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    typeChipActive: { backgroundColor: colors.geminiSoft, borderColor: colors.geminiLight },
    typeChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
    typeChipTextActive: { color: colors.geminiLight, fontWeight: '800' },
    label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
    timeStepperRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    stepBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.sm,
      paddingHorizontal: 10,
      paddingVertical: 9,
    },
    stepBtnText: { color: colors.text, fontSize: 12, fontWeight: '800' },
    timeInputWrap: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.geminiLight,
      borderRadius: radius.sm,
      paddingHorizontal: 10,
      paddingVertical: 6,
    },
    timeInput: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '900',
      textAlign: 'center',
      minWidth: 56,
      paddingVertical: 2,
      fontVariant: ['tabular-nums'],
    },
    quickTimesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    quickTimeChip: {
      paddingHorizontal: 9,
      paddingVertical: 5,
      borderRadius: radius.full,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    quickTimeChipActive: { backgroundColor: colors.geminiSoft, borderColor: colors.geminiLight },
    quickTimeText: {
      color: colors.textSecondary,
      fontSize: 11,
      fontWeight: '700',
      fontVariant: ['tabular-nums'],
    },
    quickTimeTextActive: { color: colors.geminiLight, fontWeight: '800' },
    aiHintBox: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: 6,
      backgroundColor: colors.primarySoft,
      borderRadius: radius.sm,
      padding: 9,
    },
    aiHintText: { flex: 1, color: colors.emeraldText, fontSize: 11, lineHeight: 16, fontWeight: '600' },
    saveActionsRow: { flexDirection: 'row', gap: 8 },
    savePrimaryBtn: {
      flex: 1.25,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      backgroundColor: colors.primary,
      paddingVertical: 11,
      borderRadius: radius.sm,
    },
    savePrimaryBtnText: { color: colors.white, fontSize: 13, fontWeight: '800' },
    repeatBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      backgroundColor: colors.geminiSoft,
      borderWidth: 1,
      borderColor: 'rgba(99, 102, 241, 0.35)',
      paddingVertical: 11,
      borderRadius: radius.sm,
    },
    repeatBtnText: { color: colors.geminiLight, fontSize: 12, fontWeight: '800' },
    removeBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 5,
      paddingVertical: 6,
    },
    removeBtnText: { color: colors.rose, fontSize: 12, fontWeight: '700' },
  });
