import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../services/api';
import { useThemedStyles } from '../context/ThemeContext';
import { colors, radius, spacing } from '../theme/theme';
import type { Profile } from '../types/api';
import { showAlert } from '../utils/alerts';

const COMMON_ALLERGIES = [
  'Gluten',
  'Champiñones / Hongos',
  'Lactosa',
  'Maní',
  'Frutos secos',
  'Mariscos',
  'Huevo',
  'Soya',
  'Pescado',
];

const COMMON_DISLIKED = [
  'Pescado blanco',
  'Atún',
  'Cerdo',
  'Carne roja',
  'Legumbres',
  'Brócoli',
  'Coliflor',
  'Espinaca',
  'Palta',
  'Avena',
  'Mantequilla de maní',
  'Ensaladas grandes',
];

function parseList(raw?: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && s.toLowerCase() !== 'ninguna' && s.toLowerCase() !== 'ninguno');
}

interface Props {
  profile: Profile;
  onUpdated: (profile: Profile) => void;
}

export const FoodRestrictionsCard: React.FC<Props> = ({ profile, onUpdated }) => {
  const styles = useThemedStyles(makeStyles);
  const [allergies, setAllergies] = useState<string[]>(() => parseList(profile.allergies));
  const [disliked, setDisliked] = useState<string[]>(() => parseList(profile.disliked_foods));
  const [digestiveRules, setDigestiveRules] = useState(profile.digestive_rules || '');

  const [customAllergy, setCustomAllergy] = useState('');
  const [customDisliked, setCustomDisliked] = useState('');
  const [saving, setSaving] = useState(false);
  const [recalculating, setRecalculating] = useState(false);

  useEffect(() => {
    setAllergies(parseList(profile.allergies));
    setDisliked(parseList(profile.disliked_foods));
    setDigestiveRules(profile.digestive_rules || '');
  }, [profile.allergies, profile.disliked_foods, profile.digestive_rules]);

  const toggleItem = (list: string[], setList: (v: string[]) => void, item: string) => {
    const exists = list.some((x) => x.toLowerCase() === item.toLowerCase());
    if (exists) {
      setList(list.filter((x) => x.toLowerCase() !== item.toLowerCase()));
    } else {
      setList([...list, item]);
    }
  };

  const addCustom = (
    rawValue: string,
    clearInput: () => void,
    list: string[],
    setList: (v: string[]) => void,
  ) => {
    const cleaned = rawValue.trim();
    if (cleaned.length < 2) return;
    if (!list.some((x) => x.toLowerCase() === cleaned.toLowerCase())) {
      setList([...list, cleaned]);
    }
    clearInput();
  };

  const handleSave = async (alsoRecalculatePlan: boolean) => {
    if (alsoRecalculatePlan) setRecalculating(true);
    else setSaving(true);

    try {
      const res = await api.updateFoodRestrictions({
        allergies,
        disliked_foods: disliked,
        digestive_rules: digestiveRules,
      });
      onUpdated(res.profile);

      if (alsoRecalculatePlan) {
        await api.rebalanceTodayFromYesterday();
        showAlert(
          'Lista negra guardada + Plan actualizado',
          'Gemini ya aplicó tus alergias y descartes y regeneró tus platos sugeridos en la pestaña Plan.',
        );
      } else {
        showAlert(
          'Restricciones guardadas',
          'Gemini y el escáner de códigos de barras respetarán estrictamente tus alergias y comidas descartadas.',
        );
      }
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudieron guardar tus descartes.');
    } finally {
      setSaving(false);
      setRecalculating(false);
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Ionicons name="shield-checkmark" size={18} color={colors.rose} />
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Alergias y comidas que no como</Text>
          <Text style={styles.subtitle}>
            Lista negra estricta que Gemini respeta al 100% en tus planes y sugerencias
          </Text>
        </View>
      </View>

      {/* SECTION 1: STRICT ALLERGIES */}
      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.rose }]}>
          ⛔ ALERGIAS E INTOLERANCIAS ESTRICTAS ({allergies.length})
        </Text>

        {allergies.length > 0 && (
          <View style={styles.activeRow}>
            {allergies.map((item) => (
              <TouchableOpacity
                key={item}
                style={styles.allergyTag}
                onPress={() => toggleItem(allergies, setAllergies, item)}
              >
                <Text style={styles.allergyTagText}>{item}</Text>
                <Ionicons name="close" size={13} color={colors.warningText} />
              </TouchableOpacity>
            ))}
          </View>
        )}

        <View style={styles.presetsWrap}>
          {COMMON_ALLERGIES.filter(
            (c) => !allergies.some((a) => a.toLowerCase() === c.toLowerCase()),
          ).map((chip) => (
            <TouchableOpacity
              key={chip}
              style={styles.quickChip}
              onPress={() => toggleItem(allergies, setAllergies, chip)}
            >
              <Text style={styles.quickChipText}>+ {chip}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.addRow}>
          <TextInput
            style={styles.input}
            value={customAllergy}
            onChangeText={setCustomAllergy}
            placeholder="Agregar otra alergia (ej. kiwi, nueces)..."
            placeholderTextColor={colors.textMuted}
            onSubmitEditing={() =>
              addCustom(customAllergy, () => setCustomAllergy(''), allergies, setAllergies)
            }
          />
          <TouchableOpacity
            style={[styles.addBtn, { backgroundColor: colors.rose }]}
            onPress={() =>
              addCustom(customAllergy, () => setCustomAllergy(''), allergies, setAllergies)
            }
          >
            <Ionicons name="add" size={20} color={colors.white} />
          </TouchableOpacity>
        </View>
      </View>

      {/* SECTION 2: DISLIKED FOODS */}
      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.amber }]}>
          🚫 COMIDAS QUE NO COMO / DESCARTES ({disliked.length})
        </Text>

        {disliked.length > 0 && (
          <View style={styles.activeRow}>
            {disliked.map((item) => (
              <TouchableOpacity
                key={item}
                style={styles.dislikedTag}
                onPress={() => toggleItem(disliked, setDisliked, item)}
              >
                <Text style={styles.dislikedTagText}>{item}</Text>
                <Ionicons name="close" size={13} color={colors.amberCardText} />
              </TouchableOpacity>
            ))}
          </View>
        )}

        <View style={styles.presetsWrap}>
          {COMMON_DISLIKED.filter(
            (c) => !disliked.some((d) => d.toLowerCase() === c.toLowerCase()),
          ).map((chip) => (
            <TouchableOpacity
              key={chip}
              style={styles.quickChip}
              onPress={() => toggleItem(disliked, setDisliked, chip)}
            >
              <Text style={styles.quickChipText}>+ {chip}</Text>
            </TouchableOpacity>
          ))}
        </View>

        <View style={styles.addRow}>
          <TextInput
            style={styles.input}
            value={customDisliked}
            onChangeText={setCustomDisliked}
            placeholder="Agregar comida que no comes (ej. hígado, pepino)..."
            placeholderTextColor={colors.textMuted}
            onSubmitEditing={() =>
              addCustom(customDisliked, () => setCustomDisliked(''), disliked, setDisliked)
            }
          />
          <TouchableOpacity
            style={[styles.addBtn, { backgroundColor: colors.amber }]}
            onPress={() =>
              addCustom(customDisliked, () => setCustomDisliked(''), disliked, setDisliked)
            }
          >
            <Ionicons name="add" size={20} color={colors.bg} />
          </TouchableOpacity>
        </View>
      </View>

      {/* SECTION 3: DIGESTIVE / PRE-WORKOUT RULES */}
      <View style={styles.section}>
        <Text style={[styles.sectionLabel, { color: colors.sky }]}>
          🩺 REGLAS DIGESTIVAS O EXCEPCIONES (OPCIONAL)
        </Text>
        <TextInput
          style={[styles.input, { minHeight: 54, textAlignVertical: 'top' }]}
          value={digestiveRules}
          onChangeText={setDigestiveRules}
          placeholder="Ej: Solo como salmón (ningún otro pescado) · Máx 120 g carne por comida · Sin mantequilla de maní antes de entrenar"
          placeholderTextColor={colors.textMuted}
          multiline
        />
      </View>

      {/* SAVE BUTTONS */}
      <View style={styles.actionsRow}>
        <TouchableOpacity
          style={[styles.saveBtn, (saving || recalculating) && { opacity: 0.6 }]}
          onPress={() => handleSave(false)}
          disabled={saving || recalculating}
        >
          {saving ? (
            <ActivityIndicator size="small" color={colors.white} />
          ) : (
            <Text style={styles.saveBtnText}>Guardar</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.recalcBtn, (saving || recalculating) && { opacity: 0.6 }]}
          onPress={() => handleSave(true)}
          disabled={saving || recalculating}
        >
          {recalculating ? (
            <ActivityIndicator size="small" color={colors.white} />
          ) : (
            <>
              <Ionicons name="sparkles" size={14} color={colors.white} />
              <Text style={styles.saveBtnText}>Guardar y actualizar Plan</Text>
            </>
          )}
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
    borderColor: 'rgba(244, 63, 94, 0.3)',
    padding: spacing.md,
    gap: 14,
  },
  headerRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 },
  title: { color: colors.text, fontSize: 15, fontWeight: '800' },
  subtitle: { color: colors.textSecondary, fontSize: 11, lineHeight: 16, marginTop: 2 },
  section: { gap: 8 },
  sectionLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
  activeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  allergyTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.roseSoft,
    borderWidth: 1,
    borderColor: 'rgba(244, 63, 94, 0.55)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  allergyTagText: { color: colors.warningText, fontSize: 12, fontWeight: '800' },
  dislikedTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.5)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  dislikedTagText: { color: colors.amberCardText, fontSize: 12, fontWeight: '800' },
  presetsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  quickChip: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  quickChipText: { color: colors.textSecondary, fontSize: 11, fontWeight: '600' },
  addRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  input: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13,
  },
  addBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionsRow: { flexDirection: 'row', gap: 8, marginTop: 2 },
  saveBtn: {
    backgroundColor: colors.primary,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recalcBtn: {
    flex: 1,
    flexDirection: 'row',
    gap: 6,
    backgroundColor: colors.gemini,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtnText: { color: colors.white, fontSize: 13, fontWeight: '800' },
});
