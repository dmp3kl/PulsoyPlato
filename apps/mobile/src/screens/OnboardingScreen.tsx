import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import { useThemedStyles } from '../context/ThemeContext';
import { colors, radius, spacing } from '../theme/theme';
import type { GoalType, Profile } from '../types/api';

const GOALS: Array<{ key: Profile['goal']; label: string; desc: string }> = [
  { key: 'lose_fat', label: 'Perder grasa', desc: 'Déficit sostenible cuidando tu músculo' },
  { key: 'recomp', label: 'Recomposición', desc: 'Bajar grasa y tonificar a la vez' },
  { key: 'gain_muscle', label: 'Ganar músculo', desc: 'Superávit limpio y fuerza progresiva' },
  { key: 'maintain', label: 'Mantenerme', desc: 'Energía estable y hábitos saludables' },
];

const EQUIPMENT: Array<{ key: Profile['equipment']; label: string }> = [
  { key: 'gym', label: 'Gimnasio completo' },
  { key: 'home_dumbbells', label: 'Casa con mancuernas' },
  { key: 'bodyweight', label: 'Solo peso corporal' },
];

const ACTIVITIES: Array<{ key: Profile['activity_level']; label: string }> = [
  { key: 'sedentary', label: 'Sedentario' },
  { key: 'light', label: 'Ligera (1-2 días)' },
  { key: 'moderate', label: 'Moderada (3-4 días)' },
  { key: 'active', label: 'Activa (5+ días)' },
];

export const OnboardingScreen: React.FC = () => {
  const styles = useThemedStyles(makeStyles);
  const { user, profile, setProfileState } = useAuth();
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);

  const [age, setAge] = useState(String(profile?.age ?? 28));
  const [sex, setSex] = useState<Profile['sex']>(profile?.sex ?? 'male');
  const [heightCm, setHeightCm] = useState(String(profile?.height_cm ?? 175));
  const [weightKg, setWeightKg] = useState(String(profile?.weight_kg ?? 78));
  const [targetWeightKg, setTargetWeightKg] = useState(String(profile?.target_weight_kg ?? 74));

  const [selectedGoals, setSelectedGoals] = useState<GoalType[]>(
    profile?.goals && profile.goals.length > 0
      ? profile.goals.slice(0, 2)
      : [profile?.goal ?? 'lose_fat'],
  );

  const toggleGoal = (key: GoalType) => {
    setSelectedGoals((prev) => {
      if (prev.includes(key)) {
        return prev.length > 1 ? prev.filter((g) => g !== key) : prev;
      }
      if (prev.length < 2) {
        return [...prev, key];
      }
      return [prev[1], key];
    });
  };
  const [activityLevel, setActivityLevel] = useState<Profile['activity_level']>(
    profile?.activity_level ?? 'moderate',
  );
  const [trainingDays, setTrainingDays] = useState(profile?.training_days_per_week ?? 4);
  const [equipment, setEquipment] = useState<Profile['equipment']>(profile?.equipment ?? 'gym');

  const [dietPreferences, setDietPreferences] = useState(
    profile?.diet_preferences ?? 'Omnívora equilibrada',
  );
  const [allergies, setAllergies] = useState(profile?.allergies ?? 'Ninguna');

  const handleFinish = async () => {
    setSaving(true);
    try {
      const updated = await api.updateProfile({
        age: Math.max(14, Math.min(95, Number(age) || 28)),
        sex,
        height_cm: Math.max(120, Math.min(230, Number(heightCm) || 175)),
        weight_kg: Math.max(35, Math.min(250, Number(weightKg) || 75)),
        target_weight_kg: Math.max(35, Math.min(250, Number(targetWeightKg) || 72)),
        goal: selectedGoals[0] ?? 'lose_fat',
        goals: selectedGoals,
        activity_level: activityLevel,
        training_days_per_week: trainingDays,
        equipment,
        diet_preferences: dietPreferences || 'Omnívora equilibrada',
        allergies: allergies || 'Ninguna',
      });

      await api.bootstrapPlans();
      setProfileState(updated.profile);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'No se pudo guardar tu perfil.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.stepPill}>Paso {step} de 3</Text>
          <Text style={styles.title}>
            Hola {user?.name.split(' ')[0]}, calibremos tu coach Gemini
          </Text>
          <Text style={styles.subtitle}>
            Con estos datos calculamos tus macros base, tu rutina y el rebalanceo diario.
          </Text>
        </View>

        {step === 1 && (
          <View style={styles.section}>
            <Text style={styles.label}>Sexo biológico (para fórmula metabólica)</Text>
            <View style={styles.rowChips}>
              {(
                [
                  { k: 'male', l: 'Hombre' },
                  { k: 'female', l: 'Mujer' },
                  { k: 'other', l: 'Otro' },
                ] as const
              ).map((item) => (
                <TouchableOpacity
                  key={item.k}
                  style={[styles.chip, sex === item.k && styles.chipActive]}
                  onPress={() => setSex(item.k)}
                >
                  <Text style={[styles.chipText, sex === item.k && styles.chipTextActive]}>
                    {item.l}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.grid2}>
              <NumberField label="Edad (años)" value={age} onChangeText={setAge} />
              <NumberField label="Estatura (cm)" value={heightCm} onChangeText={setHeightCm} />
            </View>

            <View style={styles.grid2}>
              <NumberField label="Peso actual (kg)" value={weightKg} onChangeText={setWeightKg} />
              <NumberField
                label="Peso objetivo (kg)"
                value={targetWeightKg}
                onChangeText={setTargetWeightKg}
              />
            </View>
          </View>
        )}

        {step === 2 && (
          <View style={styles.section}>
            <Text style={styles.label}>
              ¿Cuál es tu objetivo? (elige 1 o 2 • {selectedGoals.length}/2)
            </Text>
            <View style={{ gap: 10 }}>
              {GOALS.map((g) => {
                const isSelected = selectedGoals.includes(g.key);
                return (
                  <TouchableOpacity
                    key={g.key}
                    style={[styles.optionCard, isSelected && styles.optionCardActive]}
                    onPress={() => toggleGoal(g.key)}
                  >
                    <Text style={styles.optionTitle}>
                      {isSelected ? `✓ ${g.label}` : g.label}
                    </Text>
                    <Text style={styles.optionDesc}>{g.desc}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={[styles.label, { marginTop: 10 }]}>Nivel de actividad</Text>
            <View style={styles.wrapChips}>
              {ACTIVITIES.map((act) => (
                <TouchableOpacity
                  key={act.key}
                  style={[styles.chip, activityLevel === act.key && styles.chipActive]}
                  onPress={() => setActivityLevel(act.key)}
                >
                  <Text style={[styles.chipText, activityLevel === act.key && styles.chipTextActive]}>
                    {act.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={[styles.label, { marginTop: 10 }]}>
              Días de entrenamiento por semana: {trainingDays}
            </Text>
            <View style={styles.rowChips}>
              {[2, 3, 4, 5, 6].map((d) => (
                <TouchableOpacity
                  key={d}
                  style={[styles.dayBtn, trainingDays === d && styles.chipActive]}
                  onPress={() => setTrainingDays(d)}
                >
                  <Text style={[styles.chipText, trainingDays === d && styles.chipTextActive]}>
                    {d}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text style={[styles.label, { marginTop: 10 }]}>Equipamiento disponible</Text>
            <View style={styles.wrapChips}>
              {EQUIPMENT.map((eq) => (
                <TouchableOpacity
                  key={eq.key}
                  style={[styles.chip, equipment === eq.key && styles.chipActive]}
                  onPress={() => setEquipment(eq.key)}
                >
                  <Text style={[styles.chipText, equipment === eq.key && styles.chipTextActive]}>
                    {eq.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}

        {step === 3 && (
          <View style={styles.section}>
            <Text style={styles.label}>Preferencias de alimentación</Text>
            <TextInput
              style={styles.textInput}
              value={dietPreferences}
              onChangeText={setDietPreferences}
              placeholder="Ej: Omnívora, vegetariana, sin cerdo, alta en proteína..."
              placeholderTextColor={colors.textMuted}
            />

            <Text style={[styles.label, { marginTop: 12 }]}>Alergias o alimentos que no comes</Text>
            <TextInput
              style={styles.textInput}
              value={allergies}
              onChangeText={setAllergies}
              placeholder="Ej: Lactosa, maní, mariscos, o Ninguna"
              placeholderTextColor={colors.textMuted}
            />

            <View style={styles.geminiPreview}>
              <Ionicons name="sparkles" size={18} color={colors.geminiLight} />
              <Text style={styles.geminiPreviewText}>
                Al finalizar, Gemini creará automáticamente tu plan de entrenamiento de{' '}
                {trainingDays} días y tu primer menú inteligente para mañana.
              </Text>
            </View>
          </View>
        )}

        <View style={styles.footer}>
          {step > 1 && (
            <TouchableOpacity
              style={styles.backBtn}
              onPress={() => setStep((s) => s - 1)}
              disabled={saving}
            >
              <Text style={styles.backBtnText}>Atrás</Text>
            </TouchableOpacity>
          )}

          {step < 3 ? (
            <TouchableOpacity style={styles.nextBtn} onPress={() => setStep((s) => s + 1)}>
              <Text style={styles.nextBtnText}>Continuar</Text>
              <Ionicons name="arrow-forward" size={18} color={colors.white} />
            </TouchableOpacity>
          ) : (
            <TouchableOpacity style={styles.nextBtn} onPress={handleFinish} disabled={saving}>
              {saving ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <>
                  <Ionicons name="sparkles" size={18} color={colors.white} />
                  <Text style={styles.nextBtnText}>Crear mi plan con Gemini</Text>
                </>
              )}
            </TouchableOpacity>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const NumberField: React.FC<{
  label: string;
  value: string;
  onChangeText: (v: string) => void;
}> = ({ label, value, onChangeText }) => {
  const styles = useThemedStyles(makeStyles);
  return (
  <View style={{ flex: 1, gap: 6 }}>
    <Text style={styles.label}>{label}</Text>
    <TextInput
      style={styles.textInput}
      value={value}
      onChangeText={onChangeText}
      keyboardType="numeric"
      placeholderTextColor={colors.textMuted}
    />
  </View>
  );
};

const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { flexGrow: 1, padding: spacing.lg, gap: spacing.lg, justifyContent: 'space-between' },
  header: { gap: 8 },
  stepPill: {
    alignSelf: 'flex-start',
    backgroundColor: colors.geminiSoft,
    color: colors.geminiLight,
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: radius.full,
    fontSize: 12,
    fontWeight: '800',
  },
  title: { color: colors.text, fontSize: 24, fontWeight: '900' },
  subtitle: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  section: { gap: 12 },
  label: { color: colors.textSecondary, fontSize: 13, fontWeight: '700' },
  grid2: { flexDirection: 'row', gap: 12 },
  rowChips: { flexDirection: 'row', gap: 10 },
  wrapChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: radius.md,
  },
  dayBtn: {
    flex: 1,
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  chipActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  chipText: { color: colors.textSecondary, fontWeight: '700', fontSize: 13 },
  chipTextActive: { color: colors.primary },
  optionCard: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 3,
  },
  optionCardActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  optionTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  optionDesc: { color: colors.textSecondary, fontSize: 12 },
  textInput: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    color: colors.text,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
  geminiPreview: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: colors.geminiSoft,
    borderRadius: radius.md,
    padding: spacing.md,
    marginTop: 8,
  },
  geminiPreviewText: { flex: 1, color: colors.accentCardText, fontSize: 13, lineHeight: 19 },
  footer: { flexDirection: 'row', gap: 10, marginTop: 12 },
  backBtn: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 18,
    paddingVertical: 15,
    borderRadius: radius.md,
    justifyContent: 'center',
  },
  backBtnText: { color: colors.textSecondary, fontWeight: '700' },
  nextBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 15,
    borderRadius: radius.md,
  },
  nextBtnText: { color: colors.white, fontSize: 15, fontWeight: '800' },
});
