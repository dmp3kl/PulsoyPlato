import React, { useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { api } from '../services/api';
import { useThemedStyles } from '../context/ThemeContext';
import { colors, radius, spacing } from '../theme/theme';
import type { MedicationEntry } from '../types/api';
import { showAlert, showConfirm } from '../utils/alerts';

interface Props {
  medications: MedicationEntry[];
  onChanged: (next: MedicationEntry[]) => void;
}

export const MedicationsCard: React.FC<Props> = ({ medications, onChanged }) => {
  const styles = useThemedStyles(makeStyles);
  const [name, setName] = useState('');
  const [dose, setDose] = useState('');
  const [schedule, setSchedule] = useState('');
  const [adding, setAdding] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(medications[0]?.id ?? null);

  const handleAdd = async () => {
    const cleaned = name.trim();
    if (!cleaned) {
      showAlert('Falta el nombre', 'Escribe la pastilla que tomas (ej. Metformina, Levotiroxina).');
      return;
    }
    setAdding(true);
    try {
      const res = await api.addMedication({
        name: cleaned,
        dose: dose.trim(),
        schedule: schedule.trim(),
      });
      onChanged(res.medications);
      setExpandedId(res.medication.id);
      setName('');
      setDose('');
      setSchedule('');
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showAlert(
        `${res.medication.name} agregada`,
        `Gemini analizó sus indicaciones y ya la considerará automáticamente al generar tu Desayuno, Almuerzo, Once y consejos de entreno.`,
      );
    } catch (err) {
      showAlert(
        'Error',
        err instanceof Error ? err.message : 'No se pudo analizar la pastilla.',
      );
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = (med: MedicationEntry) => {
    showConfirm(
      'Quitar pastilla',
      `¿Eliminar "${med.name}" de tu lista? Dejará de considerarse en tu plan.`,
      async () => {
        try {
          const res = await api.deleteMedication(med.id);
          onChanged(res.medications);
        } catch (err) {
          showAlert('Error', err instanceof Error ? err.message : 'No se pudo eliminar.');
        }
      },
      'Eliminar',
    );
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <View style={styles.eyebrowRow}>
            <Ionicons name="medkit-outline" size={14} color={colors.sky} />
            <Text style={styles.eyebrow}>SALUD Y COMPATIBILIDAD</Text>
          </View>
          <Text style={styles.title}>Pastillas que tomo</Text>
          <Text style={styles.subtitle}>
            Agrega tus medicamentos o suplementos (ej. Metformina). Gemini busca sus indicaciones, en
            qué ayudan y los cruza con tu plan completo.
          </Text>
        </View>
      </View>

      {/* Add medication form */}
      <View style={{ gap: 8 }}>
        <TextInput
          style={styles.input}
          value={name}
          onChangeText={setName}
          placeholder="Nombre de la pastilla (ej. Metformina, Levotiroxina)"
          placeholderTextColor={colors.textMuted}
        />
        <View style={styles.row2}>
          <TextInput
            style={[styles.input, { flex: 1, minWidth: 0 }]}
            value={dose}
            onChangeText={setDose}
            placeholder="Dosis (ej. 850 mg)"
            placeholderTextColor={colors.textMuted}
          />
          <TextInput
            style={[styles.input, { flex: 1.2, minWidth: 0 }]}
            value={schedule}
            onChangeText={setSchedule}
            placeholder="Horario (ej. con almuerzo)"
            placeholderTextColor={colors.textMuted}
          />
        </View>
        <TouchableOpacity
          style={[styles.addBtn, adding && { opacity: 0.65 }]}
          onPress={handleAdd}
          disabled={adding}
        >
          {adding ? (
            <>
              <ActivityIndicator size="small" color={colors.white} />
              <Text style={styles.addBtnText}>Buscando indicaciones con Gemini...</Text>
            </>
          ) : (
            <>
              <Ionicons name="sparkles" size={15} color={colors.white} />
              <Text style={styles.addBtnText}>Analizar con Gemini y agregar</Text>
            </>
          )}
        </TouchableOpacity>
      </View>

      {/* Registered medications list */}
      {medications.length > 0 && (
        <View style={{ gap: 8, marginTop: 4 }}>
          {medications.map((med) => {
            const isOpen = expandedId === med.id;
            const metaLine = [med.dose, med.schedule].filter(Boolean).join(' · ');

            return (
              <View key={med.id} style={styles.medBox}>
                <TouchableOpacity
                  style={styles.medHeader}
                  onPress={() => setExpandedId(isOpen ? null : med.id)}
                  activeOpacity={0.75}
                >
                  <View style={styles.medIcon}>
                    <Ionicons name="medical-outline" size={16} color={colors.sky} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.medName}>{med.name}</Text>
                    <Text style={styles.medMeta} numberOfLines={1}>
                      {metaLine || 'Activa en tu plan de comidas y entreno'}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => handleDelete(med)}
                    hitSlop={8}
                    style={{ padding: 4 }}
                  >
                    <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
                  </TouchableOpacity>
                  <Ionicons
                    name={isOpen ? 'chevron-up' : 'chevron-down'}
                    size={16}
                    color={colors.textSecondary}
                  />
                </TouchableOpacity>

                {isOpen && (
                  <View style={styles.medDetails}>
                    <DetailBlock
                      icon="information-circle-outline"
                      color={colors.sky}
                      label="Indicaciones"
                      text={med.indications}
                    />
                    <DetailBlock
                      icon="heart-outline"
                      color={colors.primary}
                      label="En qué ayuda"
                      text={med.how_it_helps}
                    />
                    <DetailBlock
                      icon="restaurant-outline"
                      color={colors.amber}
                      label="Aplicación en tus comidas"
                      text={med.nutrition_guidance}
                    />
                    <DetailBlock
                      icon="barbell-outline"
                      color={colors.geminiLight}
                      label="Consideración en tu entreno"
                      text={med.training_guidance}
                    />
                    <Text style={styles.precautionText}>⚕️ {med.precautions}</Text>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
    </View>
  );
};

const DetailBlock: React.FC<{
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
  label: string;
  text: string;
}> = ({ icon, color, label, text }) => {
  const styles = useThemedStyles(makeStyles);
  return (
  <View style={styles.detailBlock}>
    <View style={styles.detailHeader}>
      <Ionicons name={icon} size={13} color={color} />
      <Text style={[styles.detailLabel, { color }]}>{label}</Text>
    </View>
    <Text style={styles.detailText}>{text}</Text>
  </View>
  );
};

const makeStyles = () => StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.30)',
    padding: spacing.md,
    gap: 12,
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  eyebrowRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  eyebrow: { color: colors.sky, fontSize: 10, fontWeight: '800', letterSpacing: 0.5 },
  title: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 2 },
  subtitle: { color: colors.textSecondary, fontSize: 12, lineHeight: 17, marginTop: 3 },
  row2: { flexDirection: 'row', gap: 8 },
  input: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 11,
    paddingVertical: 10,
    fontSize: 13,
  },
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: colors.gemini,
    paddingVertical: 11,
    borderRadius: radius.md,
  },
  addBtnText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  medBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  medHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
  },
  medIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: 'rgba(56, 189, 248, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  medName: { color: colors.text, fontSize: 14, fontWeight: '800' },
  medMeta: { color: colors.textSecondary, fontSize: 11, marginTop: 1 },
  medDetails: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    padding: 10,
    gap: 9,
  },
  detailBlock: { gap: 3 },
  detailHeader: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  detailLabel: { fontSize: 11, fontWeight: '800' },
  detailText: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  precautionText: {
    color: colors.textMuted,
    fontSize: 11,
    lineHeight: 16,
    fontStyle: 'italic',
    paddingTop: 4,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
});
