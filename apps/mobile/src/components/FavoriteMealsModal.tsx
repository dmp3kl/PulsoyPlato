import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useThemedStyles } from '../context/ThemeContext';
import { colors, radius, spacing } from '../theme/theme';
import type { FavoriteMeal, MealType } from '../types/api';

const MEAL_TYPE_OPTIONS: Array<{ key: MealType; label: string }> = [
  { key: 'breakfast', label: 'Desayuno' },
  { key: 'snack', label: 'Snack 1' },
  { key: 'lunch', label: 'Almuerzo' },
  { key: 'snack2', label: 'Snack 2' },
  { key: 'dinner', label: 'Once/Cena' },
];

const MEAL_TYPE_NAMES: Record<MealType, string> = {
  breakfast: 'Desayuno',
  lunch: 'Almuerzo',
  snack: 'Snack 1',
  snack2: 'Snack 2',
  dinner: 'Once / Cena',
  post_workout: 'SOS Post-Entreno',
};

interface Props {
  visible: boolean;
  favorites: FavoriteMeal[];
  defaultMealType: MealType;
  targetDateLabel: string;
  onClose: () => void;
  onCopyFavorite: (fav: FavoriteMeal, targetMealType: MealType) => Promise<void>;
  onShareFavorite?: (fav: FavoriteMeal) => void;
  onDeleteFavorite: (id: string) => Promise<void>;
}

export const FavoriteMealsModal: React.FC<Props> = ({
  visible,
  favorites,
  defaultMealType,
  targetDateLabel,
  onClose,
  onCopyFavorite,
  onShareFavorite,
  onDeleteFavorite,
}) => {
  const styles = useThemedStyles(makeStyles);
  const [filterType, setFilterType] = useState<'all' | MealType>('all');
  const [targetType, setTargetType] = useState<MealType>(defaultMealType);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  React.useEffect(() => {
    if (visible) {
      setTargetType(defaultMealType);
      setQuery('');
    }
  }, [visible, defaultMealType]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return favorites.filter((f) => {
      if (filterType !== 'all' && f.meal_type !== filterType) return false;
      if (q && !f.title.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [favorites, filterType, query]);

  const handleCopy = async (fav: FavoriteMeal) => {
    setBusyId(fav.id);
    try {
      await onCopyFavorite(fav, targetType);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="star" size={20} color={colors.amber} />
              <Text style={styles.title}>Comidas favoritas</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={8}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          <Text style={styles.subtitle}>
            Copia cualquiera a <Text style={{ color: colors.primary, fontWeight: '800' }}>{targetDateLabel}</Text> en 1 toque. Toca la estrella ★ en cualquier comida para agregarla aquí.
          </Text>

          {/* Target slot selector */}
          <View style={{ gap: 6 }}>
            <Text style={styles.label}>Copiar como:</Text>
            <View style={styles.chipRow}>
              {MEAL_TYPE_OPTIONS.map((opt) => (
                <TouchableOpacity
                  key={opt.key}
                  style={[styles.slotChip, targetType === opt.key && styles.slotChipActive]}
                  onPress={() => setTargetType(opt.key)}
                >
                  <Text
                    style={[
                      styles.slotChipText,
                      targetType === opt.key && styles.slotChipTextActive,
                    ]}
                  >
                    {opt.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>

          {favorites.length > 0 && (
            <>
              {favorites.length > 3 && (
                <TextInput
                  style={styles.input}
                  value={query}
                  onChangeText={setQuery}
                  placeholder="Buscar en tus favoritas..."
                  placeholderTextColor={colors.textMuted}
                />
              )}

              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ maxHeight: 36 }}>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {([{ key: 'all', label: `Todas (${favorites.length})` }, ...MEAL_TYPE_OPTIONS] as const).map(
                    (f) => (
                      <TouchableOpacity
                        key={f.key}
                        style={[styles.filterChip, filterType === f.key && styles.filterChipActive]}
                        onPress={() => setFilterType(f.key)}
                      >
                        <Text
                          style={[
                            styles.filterChipText,
                            filterType === f.key && styles.filterChipTextActive,
                          ]}
                        >
                          {f.label}
                        </Text>
                      </TouchableOpacity>
                    ),
                  )}
                </View>
              </ScrollView>
            </>
          )}

          <ScrollView style={{ maxHeight: 390 }} contentContainerStyle={{ gap: 10 }}>
            {favorites.length === 0 ? (
              <View style={styles.emptyBox}>
                <Ionicons name="star-outline" size={30} color={colors.amber} />
                <Text style={styles.emptyTitle}>Aún no tienes comidas favoritas</Text>
                <Text style={styles.emptyDesc}>
                  Cuando registres un desayuno, almuerzo u once que vayas a repetir otros días, toca
                  el ícono de estrella (☆) en su tarjeta y quedará guardada aquí para copiarla al
                  instante.
                </Text>
              </View>
            ) : filtered.length === 0 ? (
              <View style={styles.emptyBox}>
                <Text style={styles.emptyDesc}>No hay favoritas que coincidan con ese filtro.</Text>
              </View>
            ) : (
              filtered.map((fav) => (
                <View key={fav.id} style={styles.favCard}>
                  <View style={styles.favTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.favSlotTag}>
                        {MEAL_TYPE_NAMES[fav.meal_type] ?? fav.meal_type}
                      </Text>
                      <Text style={styles.favTitle}>{fav.title}</Text>
                      <Text style={styles.favMacros}>
                        {fav.calories} kcal • P {fav.protein_g}g · C {fav.carbs_g}g · G {fav.fat_g}g
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                      {onShareFavorite && (
                        <TouchableOpacity
                          onPress={() => {
                            onClose();
                            onShareFavorite(fav);
                          }}
                          hitSlop={8}
                        >
                          <Ionicons name="share-social-outline" size={17} color={colors.primary} />
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity onPress={() => onDeleteFavorite(fav.id)} hitSlop={8}>
                        <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
                      </TouchableOpacity>
                    </View>
                  </View>

                  <TouchableOpacity
                    style={[styles.copyBtn, busyId === fav.id && { opacity: 0.65 }]}
                    onPress={() => handleCopy(fav)}
                    disabled={busyId !== null}
                  >
                    {busyId === fav.id ? (
                      <ActivityIndicator size="small" color={colors.white} />
                    ) : (
                      <>
                        <Ionicons name="add-circle-outline" size={16} color={colors.white} />
                        <Text style={styles.copyBtnText}>
                          Copiar a {targetDateLabel} como {MEAL_TYPE_NAMES[targetType]}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              ))
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const makeStyles = () => StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.78)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: spacing.md,
    gap: 11,
    maxHeight: '88%',
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: colors.text, fontSize: 17, fontWeight: '900' },
  subtitle: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  slotChip: {
    flexGrow: 1,
    minWidth: '18%',
    alignItems: 'center',
    paddingHorizontal: 9,
    paddingVertical: 7,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  slotChipActive: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  slotChipText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  slotChipTextActive: { color: colors.primary },
  input: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
  },
  filterChip: {
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: radius.full,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderColor: colors.amber,
  },
  filterChipText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  filterChipTextActive: { color: colors.amber },
  emptyBox: {
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 20,
    gap: 8,
  },
  emptyTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  emptyDesc: { color: colors.textSecondary, fontSize: 12, textAlign: 'center', lineHeight: 18 },
  favCard: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 9,
  },
  favTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  favSlotTag: { color: colors.amber, fontSize: 10, fontWeight: '800', textTransform: 'uppercase' },
  favTitle: { color: colors.text, fontSize: 14, fontWeight: '800', marginTop: 2 },
  favMacros: { color: colors.textSecondary, fontSize: 12, marginTop: 3 },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.primary,
    paddingVertical: 10,
    borderRadius: radius.sm,
  },
  copyBtnText: { color: colors.white, fontSize: 12, fontWeight: '800' },
});
