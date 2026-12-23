import React, { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { api } from '../services/api';
import { useThemedStyles } from '../context/ThemeContext';
import { colors, radius, spacing } from '../theme/theme';
import type { ChatMessage, ChatSuggestedAction, MealType } from '../types/api';
import { showAlert, showConfirm } from '../utils/alerts';

const MEAL_TYPE_SPANISH: Record<MealType, string> = {
  breakfast: 'Desayuno',
  lunch: 'Almuerzo',
  snack: 'Snack 1',
  snack2: 'Snack 2',
  dinner: 'Once / Cena',
  post_workout: 'SOS Post-Entreno',
};

export const CoachChatScreen: React.FC = () => {
  const styles = useThemedStyles(makeStyles);
  const navigation = useNavigation<any>();
  const listRef = useRef<FlatList<ChatMessage>>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [quickReplies, setQuickReplies] = useState<string[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [runningAction, setRunningAction] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await api.getChatMessages();
      setMessages(res.messages);
      setQuickReplies(res.quickReplies);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'No se pudo cargar el chat.');
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || sending) return;

    setInput('');
    setSending(true);
    try {
      const res = await api.sendChatMessage(text);
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      if (res.quickReplies.length > 0) {
        setQuickReplies(res.quickReplies);
      }
      setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 120);
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'No se pudo enviar el mensaje.');
    } finally {
      setSending(false);
    }
  };

  const handleSuggestedAction = async (action: ChatSuggestedAction) => {
    if (runningAction) return;
    setRunningAction(true);
    try {
      if (action.type === 'rebalance_tomorrow') {
        const res = await api.rebalanceTodayFromYesterday();
        showAlert(
          'Plan de hoy actualizado',
          `Estrategia: ${res.todayPlan.strategy_badge} (${res.todayPlan.target_calories} kcal).`,
        );
        navigation.navigate('Tabs', { screen: 'Plan' });
      } else if (action.type === 'regenerate_workout') {
        await api.generateWorkoutPlan();
        showAlert('Rutina regenerada', 'Se actualizó tu plan semanal de entrenamiento.');
        navigation.navigate('Tabs', { screen: 'Entreno' });
      }
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'No se pudo ejecutar la acción.');
    } finally {
      setRunningAction(false);
    }
  };

  const handleClearChat = () => {
    showConfirm(
      'Reiniciar conversación',
      '¿Limpiar el historial del chat con tu coach?',
      async () => {
        await api.clearChat();
        await load();
      },
      'Limpiar',
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={20} color={colors.text} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <View style={styles.titleRow}>
            <Ionicons name="chatbubbles-outline" size={18} color={colors.primary} />
            <Text style={styles.title}>Coach AI</Text>
          </View>
          <Text style={styles.subtitle}>
            Conoce tus comidas, InBody, entrenos y restricciones
          </Text>
        </View>
        <TouchableOpacity onPress={handleClearChat} style={styles.clearBtn}>
          <Ionicons name="trash-outline" size={18} color={colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
      >
        {loading ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" color={colors.geminiLight} />
          </View>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContent}
            onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: false })}
            renderItem={({ item }) => {
              const isUser = item.role === 'user';
              const autoLogged = item.suggested_action?.auto_logged;
              const loggedMeals = autoLogged?.meals ?? [];

              return (
                <View style={[styles.bubbleWrap, isUser ? styles.wrapUser : styles.wrapAi]}>
                  <View style={[styles.bubble, isUser ? styles.bubbleUser : styles.bubbleAi]}>
                    <Text style={[styles.bubbleText, isUser && { color: colors.white }]}>
                      {item.content}
                    </Text>

                    {!isUser &&
                      (loggedMeals.length > 0 || autoLogged?.weight_kg || autoLogged?.rule) && (
                        <View style={styles.autoLoggedBox}>
                          {loggedMeals.map((m) => (
                            <View key={m.id} style={styles.autoLoggedRow}>
                              <Ionicons name="checkmark-circle" size={16} color={colors.primary} />
                              <View style={{ flex: 1 }}>
                                <Text style={styles.autoLoggedTitle}>
                                  Guardado en Hoy ({MEAL_TYPE_SPANISH[m.meal_type] ?? 'Comida'}):{' '}
                                  {m.title}
                                </Text>
                                <Text style={styles.autoLoggedMeta}>
                                  {m.calories} kcal • P {m.protein_g}g • C {m.carbs_g}g • G{' '}
                                  {m.fat_g}g
                                </Text>
                              </View>
                            </View>
                          ))}

                          {autoLogged?.weight_kg && (
                            <View style={styles.autoLoggedRow}>
                              <Ionicons name="scale-outline" size={15} color={colors.sky} />
                              <Text style={styles.autoLoggedTitle}>
                                Peso actualizado: {autoLogged.weight_kg} kg
                              </Text>
                            </View>
                          )}

                          {autoLogged?.rule && (
                            <View style={styles.autoLoggedRow}>
                              <Ionicons name="shield-checkmark-outline" size={15} color={colors.amber} />
                              <Text style={styles.autoLoggedTitle}>
                                Regla guardada en tu ficha: {autoLogged.rule}
                              </Text>
                            </View>
                          )}

                          {loggedMeals.length > 0 && (
                            <TouchableOpacity
                              style={styles.goTodayBtn}
                              onPress={() => navigation.navigate('Tabs', { screen: 'Hoy' })}
                            >
                              <Text style={styles.goTodayText}>Ver en pestaña Hoy →</Text>
                            </TouchableOpacity>
                          )}
                        </View>
                      )}

                    {!isUser &&
                      item.suggested_action &&
                      item.suggested_action.type !== 'none' && (
                        <TouchableOpacity
                          style={styles.actionBtn}
                          onPress={() => handleSuggestedAction(item.suggested_action!)}
                          disabled={runningAction}
                        >
                          <Ionicons name="flash" size={14} color={colors.white} />
                          <Text style={styles.actionBtnText}>
                            {item.suggested_action.label || 'Aplicar sugerencia'}
                          </Text>
                        </TouchableOpacity>
                      )}
                  </View>
                </View>
              );
            }}
          />
        )}

        {quickReplies.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.quickBar}
            contentContainerStyle={{ gap: 8, paddingHorizontal: spacing.md }}
          >
            {quickReplies.map((q) => (
              <TouchableOpacity
                key={q}
                style={styles.quickChip}
                onPress={() => sendMessage(q)}
                disabled={sending}
              >
                <Text style={styles.quickChipText}>{q}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}

        <View style={styles.inputBar}>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            placeholder="Pregúntale a tu coach Gemini..."
            placeholderTextColor={colors.textMuted}
            multiline
            maxLength={600}
          />
          <TouchableOpacity
            style={[styles.sendBtn, (!input.trim() || sending) && { opacity: 0.5 }]}
            onPress={() => sendMessage()}
            disabled={!input.trim() || sending}
          >
            {sending ? (
              <ActivityIndicator size="small" color={colors.white} />
            ) : (
              <Ionicons name="send" size={18} color={colors.white} />
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    gap: 10,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: { color: colors.text, fontSize: 18, fontWeight: '900' },
  subtitle: { color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtn: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  listContent: { padding: spacing.md, gap: 12 },
  bubbleWrap: { flexDirection: 'row' },
  wrapUser: { justifyContent: 'flex-end' },
  wrapAi: { justifyContent: 'flex-start' },
  bubble: {
    maxWidth: '86%',
    borderRadius: 18,
    padding: 13,
    gap: 10,
  },
  bubbleUser: {
    backgroundColor: colors.primary,
    borderBottomRightRadius: 4,
  },
  bubbleAi: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomLeftRadius: 4,
  },
  bubbleText: { color: colors.text, fontSize: 14, lineHeight: 20 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.gemini,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderRadius: radius.sm,
  },
  actionBtnText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  autoLoggedBox: {
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    borderRadius: radius.sm,
    padding: 9,
    gap: 6,
  },
  autoLoggedRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  autoLoggedTitle: { flex: 1, color: colors.emeraldText, fontSize: 12, fontWeight: '700', lineHeight: 16 },
  autoLoggedMeta: { color: colors.textSecondary, fontSize: 11, marginTop: 1 },
  goTodayBtn: { alignSelf: 'flex-start', paddingTop: 2 },
  goTodayText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  quickBar: { flexGrow: 0, minHeight: 46, paddingVertical: 6 },
  quickChip: {
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.full,
    justifyContent: 'center',
  },
  quickChipText: { color: colors.textSecondary, fontSize: 12, fontWeight: '600' },
  inputBar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.surface,
  },
  input: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 14,
    paddingVertical: 10,
    maxHeight: 110,
    fontSize: 14,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.gemini,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
