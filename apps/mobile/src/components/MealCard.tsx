import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../context/ThemeContext';
import { cardShadow, colors, radius, spacing } from '../theme/theme';
import type { MealLog, MealType } from '../types/api';

const MEAL_LABELS: Record<MealType, { label: string; icon: keyof typeof Ionicons.glyphMap }> = {
  breakfast: { label: 'Desayuno', icon: 'sunny-outline' },
  lunch: { label: 'Almuerzo', icon: 'restaurant-outline' },
  snack: { label: 'Snack 1', icon: 'cafe-outline' },
  snack2: { label: 'Snack 2', icon: 'nutrition-outline' },
  dinner: { label: 'Once / Cena', icon: 'moon-outline' },
  post_workout: { label: 'SOS Post-Entreno', icon: 'flash' },
};

interface Props {
  meal: MealLog;
  onDelete: (id: string) => void;
  onEdit?: (meal: MealLog) => void;
  onShare?: (meal: MealLog) => void;
  isFavorite?: boolean;
  onToggleFavorite?: (meal: MealLog) => void;
  onCopyToToday?: (meal: MealLog) => void;
}

export const MealCard: React.FC<Props> = ({
  meal,
  onDelete,
  onEdit,
  onShare,
  isFavorite = false,
  onToggleFavorite,
  onCopyToToday,
}) => {
  const styles = useThemedStyles(makeStyles);
  const meta = MEAL_LABELS[meal.meal_type] ?? MEAL_LABELS.lunch;
  const isPostWorkout = meal.meal_type === 'post_workout';

  return (
    <View style={[styles.card, isPostWorkout && styles.postWorkoutCard]}>
      <View style={styles.header}>
        <View style={[styles.badge, isPostWorkout && styles.postWorkoutBadge]}>
          <Ionicons
            name={meta.icon}
            size={13}
            color={isPostWorkout ? colors.amber : colors.primary}
          />
          <Text style={[styles.badgeText, isPostWorkout && { color: colors.amber }]}>
            {meta.label}
          </Text>
        </View>
        <View style={styles.rightHeader}>
          <Text style={styles.kcal}>{meal.calories} kcal</Text>
          {onShare && (
            <TouchableOpacity onPress={() => onShare(meal)} hitSlop={8}>
              <Ionicons name="share-social-outline" size={17} color={colors.primary} />
            </TouchableOpacity>
          )}
          {onEdit && (
            <TouchableOpacity onPress={() => onEdit(meal)} hitSlop={8}>
              <Ionicons name="create-outline" size={18} color={colors.sky} />
            </TouchableOpacity>
          )}
          {onToggleFavorite && (
            <TouchableOpacity onPress={() => onToggleFavorite(meal)} hitSlop={8}>
              <Ionicons
                name={isFavorite ? 'star' : 'star-outline'}
                size={18}
                color={isFavorite ? colors.amber : colors.textMuted}
              />
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={() => onDelete(meal.id)} hitSlop={8}>
            <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
      </View>

      <Text style={styles.title}>{meal.title}</Text>

      <View style={styles.pillsRow}>
        <View style={[styles.pill, { borderColor: 'rgba(56, 189, 248, 0.35)' }]}>
          <Text style={[styles.pillText, { color: colors.sky }]}>P {meal.protein_g}g</Text>
        </View>
        <View style={[styles.pill, { borderColor: 'rgba(245, 158, 11, 0.35)' }]}>
          <Text style={[styles.pillText, { color: colors.amber }]}>C {meal.carbs_g}g</Text>
        </View>
        <View style={[styles.pill, { borderColor: 'rgba(244, 63, 94, 0.35)' }]}>
          <Text style={[styles.pillText, { color: colors.rose }]}>G {meal.fat_g}g</Text>
        </View>
      </View>

      {meal.items.length > 1 && (
        <View style={styles.itemsBox}>
          {meal.items.map((item, idx) => (
            <Text key={`${meal.id}-i-${idx}`} style={styles.itemLine}>
              • {item.name} ({item.portion}) — {item.calories} kcal
            </Text>
          ))}
        </View>
      )}

      {!!meal.ai_notes && !/0\s*tokens/i.test(meal.ai_notes) && (
        <View style={styles.noteBox}>
          <Ionicons name="sparkles" size={13} color={colors.geminiLight} />
          <Text style={styles.noteText}>{meal.ai_notes}</Text>
        </View>
      )}

      {onCopyToToday && (
        <TouchableOpacity style={styles.copyBtn} onPress={() => onCopyToToday(meal)}>
          <Ionicons name="copy-outline" size={14} color={colors.primary} />
          <Text style={styles.copyBtnText}>Copiar a Hoy</Text>
        </TouchableOpacity>
      )}
    </View>
  );
};

const makeStyles = () => StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 8,
    ...cardShadow(),
  },
  postWorkoutCard: {
    borderColor: 'rgba(245, 158, 11, 0.45)',
    backgroundColor: colors.amberCardBg,
  },
  postWorkoutBadge: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  badgeText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },
  rightHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  kcal: {
    color: colors.text,
    fontSize: 15,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  title: {
    color: colors.text,
    fontSize: 16,
    fontWeight: '700',
  },
  pillsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  pill: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: 10,
    paddingVertical: 3,
    backgroundColor: colors.surfaceElevated,
  },
  pillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  itemsBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    padding: 8,
    gap: 3,
  },
  itemLine: {
    color: colors.textSecondary,
    fontSize: 12,
  },
  noteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    backgroundColor: colors.geminiSoft,
    borderRadius: radius.sm,
    padding: 8,
  },
  noteText: {
    flex: 1,
    color: colors.accentBodyText,
    fontSize: 12,
    lineHeight: 17,
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    borderRadius: radius.sm,
    paddingVertical: 8,
    marginTop: 2,
  },
  copyBtnText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '800',
  },
});
