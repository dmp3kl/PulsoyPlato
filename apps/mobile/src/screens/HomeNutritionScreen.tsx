import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { BarcodeScannerModal } from '../components/BarcodeScannerModal';
import { EditMealModal } from '../components/EditMealModal';
import { FavoriteMealsModal } from '../components/FavoriteMealsModal';
import { MacroRing } from '../components/MacroRing';
import { MealCard } from '../components/MealCard';
import { ReceiveMealModal, ShareMealModal } from '../components/ShareMealModal';
import { TrainingCalendarModal } from '../components/TrainingCalendarModal';
import { WaterTrackerCard } from '../components/WaterTrackerCard';
import { useAuth } from '../context/AuthContext';
import { addDaysISO, getTodayISO } from '../local/localNutrition';
import { api } from '../services/api';
import { useThemedStyles } from '../context/ThemeContext';
import { cardShadow, colors, radius, spacing } from '../theme/theme';
import type {
  CalendarOverview,
  EmergencyProtocol,
  FavoriteMeal,
  MealLog,
  MealType,
  MealsDayResponse,
  NextMealRecommendation,
  QuickMealOption,
} from '../types/api';
import { showAlert, showConfirm } from '../utils/alerts';
import { subscribeOpenMealLogger } from '../utils/deepLinkActions';
import { pickMealPhoto, type SelectedMealPhoto } from '../utils/image';
import { buildSharedMealPayload, type SharedMealPayload } from '../utils/mealShare';

const MEAL_TYPES: Array<{ key: MealType; label: string }> = [
  { key: 'breakfast', label: 'Desayuno' },
  { key: 'snack', label: 'Snack 1' },
  { key: 'lunch', label: 'Almuerzo' },
  { key: 'snack2', label: 'Snack 2' },
  { key: 'dinner', label: 'Once/Cena' },
];

const SHORT_WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
const SHORT_MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

function formatDateHeading(dateISO: string, todayISO: string): string {
  const [y, m, d] = dateISO.split('-').map(Number);
  const dt = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const wd = SHORT_WEEKDAYS[dt.getUTCDay()] ?? '';
  const mon = SHORT_MONTHS[(m || 1) - 1] ?? '';
  if (dateISO === todayISO) return `Hoy · ${wd} ${d} ${mon}`;
  if (dateISO === addDaysISO(todayISO, -1)) return `Ayer · ${wd} ${d} ${mon}`;
  return `${wd} ${d} ${mon} ${y}`;
}

export const HomeNutritionScreen: React.FC = () => {
  const styles = useThemedStyles(makeStyles);
  const navigation = useNavigation<any>();
  const { user, aiConfigured } = useAuth();
  const todayISO = getTodayISO();

  const [selectedDate, setSelectedDate] = useState<string>(todayISO);
  const [data, setData] = useState<MealsDayResponse | null>(null);
  const [favorites, setFavorites] = useState<FavoriteMeal[]>([]);
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [editingMeal, setEditingMeal] = useState<MealLog | null>(null);
  const [sharingPayload, setSharingPayload] = useState<SharedMealPayload | null>(null);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [calendarOverview, setCalendarOverview] = useState<CalendarOverview>({
    mealDates: [],
    loggedWorkoutDates: [],
    scheduledWorkouts: {},
  });
  const [highlightLogger, setHighlightLogger] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [keyboardPad, setKeyboardPad] = useState(0);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const logCardYRef = useRef<number>(0);
  const [loading, setLoading] = useState(true);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMsg(null), 2600);
  }, []);

  useEffect(() => {
    const showSub = Keyboard.addListener('keyboardDidShow', (e) => {
      setKeyboardPad(Math.max(180, e.endCoordinates?.height ? e.endCoordinates.height - 40 : 240));
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', () => {
      setKeyboardPad(0);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const scrollToMealInput = useCallback(() => {
    const targetY = Math.max(0, logCardYRef.current - 12);
    scrollRef.current?.scrollTo({ y: targetY, animated: true });
    setTimeout(() => {
      scrollRef.current?.scrollTo({ y: Math.max(0, logCardYRef.current - 12), animated: true });
    }, 220);
  }, []);
  const [refreshing, setRefreshing] = useState(false);

  const [mealType, setMealType] = useState<MealType>('lunch');
  const [mealText, setMealText] = useState('');
  const [selectedPhoto, setSelectedPhoto] = useState<SelectedMealPhoto | null>(null);
  const [loggingMeal, setLoggingMeal] = useState(false);

  // Real-time next meal advisor (today)
  const [advisorOpen, setAdvisorOpen] = useState(false);
  const [advisorSlot, setAdvisorSlot] = useState('Once / Cena');
  const [trainsLater, setTrainsLater] = useState(false);
  const [loadingAdvisor, setLoadingAdvisor] = useState(false);
  const [nextMealRec, setNextMealRec] = useState<NextMealRecommendation | null>(null);

  // SOS Post-workout emergency protocol
  const [sosOpen, setSosOpen] = useState(false);
  const [loadingSos, setLoadingSos] = useState(false);
  const [sosProtocol, setSosProtocol] = useState<EmergencyProtocol | null>(null);

  // Barcode scanner modal
  const [barcodeOpen, setBarcodeOpen] = useState(false);

  const fetchDay = useCallback(
    async (isRefresh = false, dateOverride?: string) => {
      if (isRefresh) setRefreshing(true);
      try {
        const targetDate = dateOverride ?? selectedDate;
        const [res, favRes, calRes] = await Promise.all([
          api.getMealsDay(targetDate),
          api.getFavoriteMeals(),
          api.getCalendarOverview(),
        ]);
        setData(res);
        setFavorites(favRes.favorites);
        setCalendarOverview(calRes);
        if (calRes.scheduledWorkouts[todayISO]) {
          setTrainsLater(true);
        }
      } catch (err) {
        showAlert('Error', err instanceof Error ? err.message : 'No se pudieron cargar tus datos.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [selectedDate],
  );

  useFocusEffect(
    useCallback(() => {
      fetchDay();
    }, [fetchDay]),
  );

  useEffect(() => {
    return subscribeOpenMealLogger(() => {
      setSelectedDate(todayISO);
      fetchDay(false, todayISO);
      setHighlightLogger(true);
      setTimeout(() => {
        scrollToMealInput();
      }, 260);
      setTimeout(() => setHighlightLogger(false), 2200);
    });
  }, [todayISO, fetchDay, scrollToMealInput]);

  const isToday = selectedDate === todayISO;

  const handleChangeDate = (deltaDays: number) => {
    const next = addDaysISO(selectedDate, deltaDays);
    if (next > todayISO) return;
    setSelectedDate(next);
    fetchDay(false, next);
  };

  const handleJumpToday = () => {
    setSelectedDate(todayISO);
    fetchDay(false, todayISO);
  };

  const isMealFavorite = (meal: MealLog) => {
    const norm = meal.title.trim().toLowerCase();
    return favorites.some(
      (f) => f.title.trim().toLowerCase() === norm && f.calories === meal.calories,
    );
  };

  const handleToggleFavorite = async (meal: MealLog) => {
    try {
      const res = await api.toggleFavoriteMeal(meal);
      setFavorites(res.favorites);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo actualizar favorita.');
    }
  };

  const handleCopyFavoriteToDay = async (fav: FavoriteMeal, targetMealType: MealType) => {
    try {
      const res = await api.logFavoriteMealToDate({
        favorite: fav,
        meal_type: targetMealType,
        date: selectedDate,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setFavoritesOpen(false);
      await fetchDay();
      showToast(`✓ ${res.meal.title} (${res.meal.calories} kcal)`);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo copiar la favorita.');
    }
  };

  const handleDeleteFavorite = async (id: string) => {
    try {
      const res = await api.deleteFavoriteMeal(id);
      setFavorites(res.favorites);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo eliminar la favorita.');
    }
  };

  const handleCopyPastMealToToday = async (meal: MealLog) => {
    try {
      const res = await api.copyMealToToday(meal);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(`✓ Copiado a Hoy: ${res.meal.title} (${res.meal.calories} kcal)`);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo copiar la comida.');
    }
  };

  const handlePickPhoto = async (source: 'camera' | 'library') => {
    try {
      const photo = await pickMealPhoto(source);
      if (photo) {
        setSelectedPhoto(photo);
      }
    } catch (err) {
      showAlert('Foto del plato', err instanceof Error ? err.message : 'No se pudo cargar la foto.');
    }
  };

  const handleLogMeal = async () => {
    const trimmed = mealText.trim();
    if (trimmed.length < 2 && !selectedPhoto) {
      showAlert(
        'Describe o fotografía tu comida',
        'Escribe qué comiste o sube una foto del plato para que Gemini calcule calorías y macros.',
      );
      return;
    }

    setLoggingMeal(true);
    Keyboard.dismiss();
    try {
      const res = await api.logMealAI({
        raw_input: trimmed,
        meal_type: mealType,
        date: selectedDate,
        image_base64: selectedPhoto?.base64,
        image_mime_type: selectedPhoto?.mimeType,
        auto_rebalance: false,
      });
      setMealText('');
      setSelectedPhoto(null);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      await fetchDay();
      showToast(`✓ ${res.meal.title} (${res.meal.calories} kcal) registrada`);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo registrar la comida.');
    } finally {
      setLoggingMeal(false);
    }
  };

  const handleFetchNextMeal = async (slotOverride?: string, trainsOverride?: boolean) => {
    const slot = slotOverride ?? advisorSlot;
    const trains = trainsOverride ?? trainsLater;
    setLoadingAdvisor(true);
    try {
      const res = await api.recommendNextMealToday({
        next_meal_slot: slot,
        trains_later_today: trains,
      });
      setNextMealRec(res.recommendation);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo consultar a Gemini.');
    } finally {
      setLoadingAdvisor(false);
    }
  };

  const selectedScheduled = calendarOverview.scheduledWorkouts[selectedDate] ?? null;
  const scheduledTypeLabel =
    selectedScheduled?.type === 'cycling'
      ? 'Bicicleta'
      : selectedScheduled?.type === 'other'
        ? 'Ejercicio'
        : 'Gimnasio';
  const hasPostWorkoutLogged = (data?.meals ?? []).some((m) => m.meal_type === 'post_workout');
  const hasDinnerLogged = (data?.meals ?? []).some((m) => m.meal_type === 'dinner');
  const nowMinutes = new Date().getHours() * 60 + new Date().getMinutes();
  const scheduledMinutes = selectedScheduled
    ? (() => {
        const [hh, mm] = selectedScheduled.time.split(':').map(Number);
        return (hh || 19) * 60 + (mm || 0);
      })()
    : null;
  const isNearOrAfterWorkout =
    scheduledMinutes !== null && nowMinutes >= Math.max(0, scheduledMinutes - 15);
  const isSosAutoActive = Boolean(
    isToday && selectedScheduled && !hasPostWorkoutLogged && (isNearOrAfterWorkout || hasDinnerLogged),
  );

  const handleOpenSos = async () => {
    if (!selectedScheduled) {
      showConfirm(
        'Sin entreno agendado hoy',
        'El SOS Post-Entreno se activa los días que tienes ejercicio marcado en tu calendario (con su hora). ¿Quieres abrir el calendario para marcar tu entreno de hoy?',
        () => setCalendarOpen(true),
        'Abrir calendario',
      );
      return;
    }
    setSosOpen(true);
    setLoadingSos(true);
    try {
      const res = await api.getEmergencyPostWorkout(
        `Entreno de ${scheduledTypeLabel.toLowerCase()} hoy a las ${selectedScheduled.time}: necesito mi última comida SOS Post-Entreno acorde a lo que comí hoy`,
      );
      setSosProtocol(res.protocol);
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo cargar el protocolo SOS.');
    } finally {
      setLoadingSos(false);
    }
  };

  const handleQuickLogOption = async (opt: QuickMealOption, targetType: MealType) => {
    setAdvisorOpen(false);
    setSosOpen(false);
    setLoggingMeal(true);
    try {
      await api.logQuickMealOption({
        option: opt,
        meal_type: targetType,
        date: selectedDate,
      });
      await fetchDay();
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast(
        targetType === 'post_workout'
          ? `⚡ Post-Entreno guardado: ${opt.title} (${opt.calories} kcal)`
          : `✓ ${opt.title} (${opt.calories} kcal) registrada`,
      );
    } catch (err) {
      showAlert('Error', err instanceof Error ? err.message : 'No se pudo registrar.');
    } finally {
      setLoggingMeal(false);
    }
  };

  const handleChangeWater = async (nextGlasses: number) => {
    if (!data) return;
    setData((prev) =>
      prev ? { ...prev, water: { ...prev.water, glasses: nextGlasses } } : prev,
    );
    await api.setWaterGlasses(nextGlasses, data.date);
  };

  const handleDeleteMeal = (id: string) => {
    showConfirm(
      'Eliminar comida',
      '¿Quitar este registro de hoy?',
      async () => {
        try {
          await api.deleteMeal(id);
          await fetchDay();
        } catch (err) {
          showAlert('Error', err instanceof Error ? err.message : 'No se pudo eliminar.');
        }
      },
      'Eliminar',
    );
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[
          styles.container,
          keyboardPad > 0 && { paddingBottom: keyboardPad + 32 },
        ]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => fetchDay(true)}
            tintColor={colors.primary}
          />
        }
        keyboardShouldPersistTaps="handled"
      >
        {/* Top Header — clean & compact with circular Coach AI button */}
        <View style={styles.header}>
          <Text style={styles.greeting}>Hola, {user?.name.split(' ')[0]}</Text>
          <View style={styles.headerRight}>
            {!aiConfigured && (
              <View style={styles.demoTag}>
                <View style={[styles.statusDot, { backgroundColor: colors.amber }]} />
                <Text style={styles.aiStatusText}>Sin clave IA</Text>
              </View>
            )}
            <TouchableOpacity
              style={styles.coachCircleBtn}
              onPress={() => navigation.navigate('CoachAI')}
              accessibilityLabel="Abrir Coach AI"
            >
              <Ionicons name="chatbubbles-outline" size={20} color={colors.primary} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Fitia-style Date Navigator (browse yesterday / past days) */}
        <View style={styles.dateBar}>
          <TouchableOpacity
            style={styles.dateArrowBtn}
            onPress={() => handleChangeDate(-1)}
            hitSlop={8}
          >
            <Ionicons name="chevron-back" size={18} color={colors.text} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.dateCenter}
            onPress={() => setCalendarOpen(true)}
            activeOpacity={0.7}
          >
            <Ionicons
              name="calendar-outline"
              size={14}
              color={isToday ? colors.primary : colors.amber}
            />
            <Text style={[styles.dateText, !isToday && { color: colors.amber }]}>
              {formatDateHeading(selectedDate, todayISO)}
            </Text>
            {calendarOverview.scheduledWorkouts[selectedDate] && (
              <View style={styles.schedDatePill}>
                <Ionicons
                  name={
                    calendarOverview.scheduledWorkouts[selectedDate].type === 'cycling'
                      ? 'bicycle'
                      : calendarOverview.scheduledWorkouts[selectedDate].type === 'other'
                        ? 'fitness'
                        : 'barbell'
                  }
                  size={11}
                  color={colors.geminiLight}
                />
                <Text style={styles.schedDatePillText}>
                  {calendarOverview.scheduledWorkouts[selectedDate].time}
                </Text>
              </View>
            )}
            {!isToday && (
              <TouchableOpacity
                style={styles.todayBackPill}
                onPress={(e) => {
                  e.stopPropagation();
                  handleJumpToday();
                }}
              >
                <Text style={styles.todayBackText}>Hoy</Text>
              </TouchableOpacity>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.dateArrowBtn, isToday && { opacity: 0.3 }]}
            onPress={() => handleChangeDate(1)}
            disabled={isToday}
            hitSlop={8}
          >
            <Ionicons name="chevron-forward" size={18} color={colors.text} />
          </TouchableOpacity>
        </View>

        {loading || !data ? (
          <View style={styles.centerLoader}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : (
          <>
            {/* Calorie & Macro Ring */}
            <MacroRing totals={data.totals} targets={data.targets} />

            {/* Daily Water Tracker (right below Macro Ring) */}
            <WaterTrackerCard
              glasses={data.water.glasses}
              goalGlasses={data.water.goal_glasses}
              mlPerGlass={data.water.ml_per_glass}
              goalMl={data.water.goal_ml}
              onChangeGlasses={handleChangeWater}
            />

            {/* Real-time Today Advisor & SOS Post-Workout Bar */}
            <View style={styles.liveToolsRow}>
              <TouchableOpacity
                style={styles.advisorChipBtn}
                onPress={() => {
                  setAdvisorOpen(true);
                  handleFetchNextMeal();
                }}
              >
                <Ionicons name="sparkles" size={16} color={colors.geminiLight} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.liveToolTitle}>¿Qué como hoy?</Text>
                  <Text style={styles.liveToolSub}>Ajusta tu Once / próxima comida</Text>
                </View>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.sosChipBtn,
                  !selectedScheduled && styles.sosChipBtnInactive,
                  isSosAutoActive && styles.sosChipBtnActive,
                ]}
                onPress={handleOpenSos}
              >
                <Ionicons
                  name="flash"
                  size={16}
                  color={selectedScheduled ? colors.amber : colors.textMuted}
                />
                <View style={{ flex: 1 }}>
                  <Text style={styles.liveToolTitle}>SOS Post-Entreno</Text>
                  <Text
                    style={[
                      styles.liveToolSub,
                      isSosAutoActive && { color: colors.amber, fontWeight: '800' },
                    ]}
                    numberOfLines={1}
                  >
                    {!selectedScheduled
                      ? 'Sin entreno hoy'
                      : hasPostWorkoutLogged
                        ? `Listo · post ${selectedScheduled.time}`
                        : isSosAutoActive
                          ? `ACTIVO · post ${selectedScheduled.time}`
                          : `${scheduledTypeLabel} · ${selectedScheduled.time}`}
                  </Text>
                </View>
              </TouchableOpacity>
            </View>

            {/* Auto-Activated SOS Post-Workout Banner when workout day/hour triggers */}
            {isSosAutoActive && selectedScheduled && (
              <TouchableOpacity
                style={styles.sosAutoBanner}
                onPress={handleOpenSos}
                activeOpacity={0.85}
              >
                <View style={styles.sosAutoHeader}>
                  <View style={styles.sosAutoPill}>
                    <Ionicons name="flash" size={12} color={colors.amber} />
                    <Text style={styles.sosAutoPillText}>
                      SOS POST-ENTRENO ACTIVADO · {scheduledTypeLabel.toUpperCase()} {selectedScheduled.time}
                    </Text>
                  </View>
                </View>
                <Text style={styles.sosAutoDesc}>
                  Por tu horario de entrenamiento ({selectedScheduled.time}), se habilitó tu última
                  comida de cierre post-entreno ajustada a lo que comiste hoy.
                </Text>
                <View style={styles.sosAutoCta}>
                  <Ionicons name="add-circle-outline" size={16} color={colors.white} />
                  <Text style={styles.sosAutoCtaText}>Elegir mi última comida Post-Entreno</Text>
                </View>
              </TouchableOpacity>
            )}

            {/* Natural-Language Meal Logger */}
            <View
              style={[
                styles.logCard,
                highlightLogger && { borderColor: colors.primary, borderWidth: 2 },
              ]}
              onLayout={(e) => {
                logCardYRef.current = e.nativeEvent.layout.y;
              }}
            >
              <View style={styles.logHeaderRow}>
                <View style={styles.logTitleRow}>
                  <Ionicons name="add-circle" size={20} color={colors.primary} />
                  <Text style={styles.sectionTitle} numberOfLines={1}>
                    {isToday ? 'Registrar comida' : `Registrar (${selectedDate})`}
                  </Text>
                </View>
                <TouchableOpacity
                  style={styles.favTriggerChip}
                  onPress={() => setFavoritesOpen(true)}
                >
                  <Ionicons name="star" size={13} color={colors.amber} />
                  <Text style={styles.favTriggerText}>
                    Favoritas{favorites.length > 0 ? ` (${favorites.length})` : ''}
                  </Text>
                </TouchableOpacity>
              </View>

              <View style={styles.mealTypeRow}>
                {MEAL_TYPES.map((mt) => (
                  <TouchableOpacity
                    key={mt.key}
                    style={[styles.typePill, mealType === mt.key && styles.typePillActive]}
                    onPress={() => setMealType(mt.key)}
                  >
                    <Text
                      style={[
                        styles.typePillText,
                        mealType === mt.key && styles.typePillTextActive,
                      ]}
                    >
                      {mt.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <TextInput
                style={styles.input}
                value={mealText}
                onChangeText={setMealText}
                onFocus={scrollToMealInput}
                placeholder='Ej: "Pollo con arroz y palta" o adjunta una foto del plato'
                placeholderTextColor={colors.textMuted}
                multiline
              />

              {/* Photo + Barcode buttons */}
              <View style={styles.photoActionsRow}>
                {Platform.OS !== 'web' && (
                  <TouchableOpacity
                    style={styles.photoBtn}
                    onPress={() => handlePickPhoto('camera')}
                    disabled={loggingMeal}
                  >
                    <Ionicons name="camera-outline" size={16} color={colors.geminiLight} />
                    <Text style={styles.photoBtnText}>Foto</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={styles.photoBtn}
                  onPress={() => handlePickPhoto('library')}
                  disabled={loggingMeal}
                >
                  <Ionicons name="image-outline" size={16} color={colors.geminiLight} />
                  <Text style={styles.photoBtnText}>
                    {Platform.OS === 'web' ? 'Foto del plato' : 'Galería'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.photoBtn}
                  onPress={() => setBarcodeOpen(true)}
                  disabled={loggingMeal}
                >
                  <Ionicons name="barcode-outline" size={16} color={colors.geminiLight} />
                  <Text style={styles.photoBtnText} numberOfLines={1}>
                    {Platform.OS === 'web' ? 'Código de barras' : 'Código'}
                  </Text>
                </TouchableOpacity>
              </View>

              {selectedPhoto && (
                <View style={styles.photoPreviewBox}>
                  <Image source={{ uri: selectedPhoto.uri }} style={styles.photoThumb} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.photoPreviewTitle}>Foto lista para analizar</Text>
                    <Text style={styles.photoPreviewSub}>
                      ~{selectedPhoto.sizeKb} KB • se calcularán calorías y macros
                    </Text>
                  </View>
                  <TouchableOpacity onPress={() => setSelectedPhoto(null)} hitSlop={8}>
                    <Ionicons name="close-circle" size={22} color={colors.textSecondary} />
                  </TouchableOpacity>
                </View>
              )}

              <TouchableOpacity
                style={[styles.logBtn, loggingMeal && { opacity: 0.65 }]}
                onPress={handleLogMeal}
                disabled={loggingMeal}
              >
                {loggingMeal ? (
                  <ActivityIndicator color={colors.white} />
                ) : (
                  <>
                    <Ionicons name="sparkles" size={16} color={colors.white} />
                    <Text style={styles.logBtnText}>
                      {selectedPhoto ? 'Analizar foto y registrar' : 'Registrar comida'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </View>

            {/* Meals List for selected day */}
            <View style={{ gap: 10 }}>
              <View style={styles.mealsHeadingRow}>
                <Text style={styles.sectionHeading}>
                  {isToday ? `Comidas de hoy (${data.meals.length})` : `Comidas del ${selectedDate} (${data.meals.length})`}
                </Text>
                <TouchableOpacity
                  style={styles.receiveChip}
                  onPress={() => setReceiveOpen(true)}
                >
                  <Ionicons name="download-outline" size={14} color={colors.primary} />
                  <Text style={styles.receiveChipText}>Recibir</Text>
                </TouchableOpacity>
              </View>
              {data.meals.length === 0 ? (
                <View style={styles.emptyCard}>
                  <Ionicons name="restaurant-outline" size={28} color={colors.textMuted} />
                  <Text style={styles.emptyText}>
                    {isToday
                      ? 'Aún no registras comidas hoy. Escribe arriba, escanea un código o toca ★ Favoritas para copiar una comida habitual.'
                      : 'No hay comidas registradas en esta fecha.'}
                  </Text>
                </View>
              ) : (
                data.meals.map((meal) => (
                  <MealCard
                    key={meal.id}
                    meal={meal}
                    onDelete={handleDeleteMeal}
                    onEdit={setEditingMeal}
                    onShare={(m) => setSharingPayload(buildSharedMealPayload(m, user?.name))}
                    isFavorite={isMealFavorite(meal)}
                    onToggleFavorite={handleToggleFavorite}
                    onCopyToToday={!isToday ? handleCopyPastMealToToday : undefined}
                  />
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>
      </KeyboardAvoidingView>

      {/* Barcode Scanner & Nutrition Label Modal */}
      <BarcodeScannerModal
        visible={barcodeOpen}
        mealType={mealType}
        date={selectedDate}
        onClose={() => setBarcodeOpen(false)}
        onLogged={async (summary) => {
          await fetchDay();
          if (summary) showToast(`✓ ${summary}`);
        }}
      />

      {/* Real-time Today Next Meal Modal */}
      <Modal visible={advisorOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '86%' }]}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="sparkles" size={18} color={colors.geminiLight} />
                <Text style={styles.modalTitle}>Ajuste en vivo para hoy</Text>
              </View>
              <TouchableOpacity onPress={() => setAdvisorOpen(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.mealTypeRow}>
              {['Almuerzo', 'Snack 1', 'Snack 2', 'Once / Cena'].map((slot) => (
                <TouchableOpacity
                  key={slot}
                  style={[styles.typePill, advisorSlot === slot && styles.typePillActive]}
                  onPress={() => {
                    setAdvisorSlot(slot);
                    handleFetchNextMeal(slot, trainsLater);
                  }}
                >
                  <Text style={[styles.typePillText, advisorSlot === slot && styles.typePillTextActive]}>
                    {slot}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              style={[styles.preWorkoutToggle, trainsLater && styles.preWorkoutToggleActive]}
              onPress={() => {
                const next = !trainsLater;
                setTrainsLater(next);
                handleFetchNextMeal(advisorSlot, next);
              }}
            >
              <Ionicons
                name={trainsLater ? 'checkbox' : 'square-outline'}
                size={18}
                color={trainsLater ? colors.primary : colors.textSecondary}
              />
              <Text style={styles.preWorkoutText}>
                Entreno más tarde hoy (opción pre-entreno liviana y baja en grasa)
              </Text>
            </TouchableOpacity>

            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 10 }}>
              {loadingAdvisor ? (
                <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                  <ActivityIndicator size="large" color={colors.geminiLight} />
                  <Text style={[styles.infoMeta, { marginTop: 8 }]}>
                    Gemini está calculando tus mejores 3 opciones...
                  </Text>
                </View>
              ) : nextMealRec ? (
                <>
                  <Text style={styles.strategyText}>{nextMealRec.strategy}</Text>
                  {nextMealRec.options.map((opt, idx) => (
                    <View key={idx} style={styles.optionBox}>
                      <View style={styles.modalHeader}>
                        <Text style={styles.optionBoxTitle}>{opt.title}</Text>
                        <Text style={styles.optionTime}>{opt.prep_time}</Text>
                      </View>
                      <Text style={styles.optionMacros}>
                        {opt.calories} kcal • P {opt.protein_g}g • C {opt.carbs_g}g • G {opt.fat_g}g
                      </Text>
                      {opt.ingredients.map((ing, i) => (
                        <Text key={i} style={styles.infoMeta}>• {ing}</Text>
                      ))}
                      <Text style={styles.optionWhy}>{opt.why_it_fits}</Text>
                      <TouchableOpacity
                        style={styles.quickLogBtn}
                        onPress={() =>
                          handleQuickLogOption(
                            opt,
                            advisorSlot === 'Almuerzo'
                              ? 'lunch'
                              : advisorSlot === 'Snack 1'
                                ? 'snack'
                                : advisorSlot === 'Snack 2'
                                  ? 'snack2'
                                  : 'dinner',
                          )
                        }
                      >
                        <Text style={styles.quickLogBtnText}>Elegir y registrar hoy</Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* SOS Post-Workout Emergency Modal */}
      <Modal visible={sosOpen} animationType="slide" transparent>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { maxHeight: '86%' }]}>
            <View style={styles.modalHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="flash" size={18} color={colors.amber} />
                <Text style={styles.modalTitle}>SOS Post-Entreno</Text>
              </View>
              <TouchableOpacity onPress={() => setSosOpen(false)}>
                <Ionicons name="close" size={24} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {selectedScheduled && (
              <View style={styles.sosScheduleTag}>
                <Ionicons name="barbell" size={13} color={colors.amber} />
                <Text style={styles.sosScheduleTagText}>
                  {scheduledTypeLabel} hoy · {selectedScheduled.time} hrs · Última comida del día
                </Text>
              </View>
            )}

            <ScrollView style={{ maxHeight: 460 }} contentContainerStyle={{ gap: 10 }}>
              {loadingSos ? (
                <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                  <ActivityIndicator size="large" color={colors.amber} />
                  <Text style={[styles.infoMeta, { marginTop: 8 }]}>
                    Preparando opciones cortafuegos en &lt;3 minutos...
                  </Text>
                </View>
              ) : sosProtocol ? (
                <>
                  <Text style={styles.strategyText}>{sosProtocol.empathy_note}</Text>
                  <View style={styles.hydrationBanner}>
                    <Ionicons name="water-outline" size={16} color={colors.sky} />
                    <Text style={styles.hydrationText}>{sosProtocol.hydration_tip}</Text>
                  </View>
                  {sosProtocol.options.map((opt, idx) => (
                    <View key={idx} style={styles.optionBox}>
                      <View style={styles.modalHeader}>
                        <Text style={styles.optionBoxTitle}>{opt.title}</Text>
                        <Text style={styles.optionTime}>{opt.prep_time}</Text>
                      </View>
                      <Text style={styles.optionMacros}>
                        {opt.calories} kcal • P {opt.protein_g}g • C {opt.carbs_g}g • G {opt.fat_g}g
                      </Text>
                      {opt.ingredients.map((ing, i) => (
                        <Text key={i} style={styles.infoMeta}>• {ing}</Text>
                      ))}
                      <Text style={styles.optionWhy}>{opt.why_it_fits}</Text>
                      <TouchableOpacity
                        style={[styles.quickLogBtn, { backgroundColor: colors.amber }]}
                        onPress={() => handleQuickLogOption(opt, 'post_workout')}
                      >
                        <Text style={[styles.quickLogBtnText, { color: colors.white }]}>
                          Agregar como última comida (Post-Entreno)
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ))}
                </>
              ) : null}
            </ScrollView>
          </View>
        </View>
      </Modal>
      {/* Favorite Meals Modal (1-tap copy to selected day, 0 tokens) */}
      <FavoriteMealsModal
        visible={favoritesOpen}
        favorites={favorites}
        defaultMealType={mealType}
        targetDateLabel={isToday ? 'Hoy' : selectedDate}
        onClose={() => setFavoritesOpen(false)}
        onCopyFavorite={handleCopyFavoriteToDay}
        onShareFavorite={(fav) => setSharingPayload(buildSharedMealPayload(fav, user?.name))}
        onDeleteFavorite={handleDeleteFavorite}
      />

      {/* Edit Meal Modal (add/remove ingredients or tweak macros) */}
      <EditMealModal
        meal={editingMeal}
        onClose={() => setEditingMeal(null)}
        onSaved={async () => {
          await fetchDay();
          showToast('✓ Comida actualizada');
        }}
      />

      {/* Share Meal Modal (WhatsApp text or .json file) */}
      <ShareMealModal
        payload={sharingPayload}
        onClose={() => setSharingPayload(null)}
        onSharedToast={showToast}
      />

      {/* Receive Shared Meal Modal (paste WhatsApp message or open .json file) */}
      <ReceiveMealModal
        visible={receiveOpen}
        defaultMealType={mealType}
        targetDate={selectedDate}
        targetDateLabel={isToday ? 'Hoy' : selectedDate}
        onClose={() => setReceiveOpen(false)}
        onImported={async (summary) => {
          await fetchDay();
          showToast(`✓ Recibida: ${summary}`);
        }}
      />

      {/* Interactive Monthly Calendar & Workout Day Scheduler */}
      <TrainingCalendarModal
        visible={calendarOpen}
        todayISO={todayISO}
        selectedDate={selectedDate}
        mealDates={calendarOverview.mealDates}
        loggedWorkoutDates={calendarOverview.loggedWorkoutDates}
        scheduledWorkouts={calendarOverview.scheduledWorkouts}
        onClose={() => setCalendarOpen(false)}
        onSelectDateToView={(dateISO) => {
          setSelectedDate(dateISO);
          fetchDay(false, dateISO);
        }}
        onScheduledWorkoutsChange={(next) => {
          setCalendarOverview((prev) => ({ ...prev, scheduledWorkouts: next }));
          setTrainsLater(Boolean(next[todayISO]));
          showToast('✓ Calendario de entreno actualizado');
        }}
      />

      {/* Non-blocking auto-dismiss confirmation toast */}
      {toastMsg && (
        <View style={styles.toastWrap} pointerEvents="none">
          <View style={styles.toastPill}>
            <Text style={styles.toastText} numberOfLines={2}>
              {toastMsg}
            </Text>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
};

const makeStyles = () => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  container: { padding: spacing.md, paddingBottom: 32, gap: spacing.md },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  greeting: { color: colors.text, fontSize: 22, fontWeight: '900', letterSpacing: -0.3 },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  coachCircleBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...cardShadow(),
  },
  demoTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  statusDot: { width: 7, height: 7, borderRadius: 99 },
  aiStatusText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  avatarBtn: {
    width: 42,
    height: 42,
    borderRadius: radius.full,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  centerLoader: { paddingVertical: 80, alignItems: 'center' },
  logCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 10,
    ...cardShadow(),
  },
  logTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  logHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  favTriggerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(245, 158, 11, 0.45)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  favTriggerText: { color: colors.amber, fontSize: 12, fontWeight: '800' },
  mealsHeadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  receiveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.primarySoft,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  receiveChipText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  dateBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 6,
    paddingVertical: 6,
    ...cardShadow(),
  },
  dateArrowBtn: {
    width: 34,
    height: 34,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dateCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    flexWrap: 'wrap',
    justifyContent: 'center',
    flex: 1,
  },
  dateText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  todayBackPill: {
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.full,
  },
  todayBackText: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  schedDatePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: colors.geminiSoft,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.full,
  },
  schedDatePillText: {
    color: colors.geminiLight,
    fontSize: 10,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  sectionTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  mealTypeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  typePill: {
    flexGrow: 1,
    minWidth: '18%',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
  },
  typePillActive: {
    backgroundColor: colors.primarySoft,
    borderColor: colors.primary,
  },
  typePillText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  typePillTextActive: { color: colors.primary },
  input: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
    minHeight: 54,
    textAlignVertical: 'top',
  },
  photoActionsRow: { flexDirection: 'row', gap: 8 },
  photoBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.geminiSoft,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.3)',
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: radius.sm,
  },
  photoBtnText: { color: colors.accentCardText, fontSize: 12, fontWeight: '700' },
  photoPreviewBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.4)',
    padding: 8,
  },
  photoThumb: { width: 54, height: 54, borderRadius: 10 },
  photoPreviewTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  photoPreviewSub: { color: colors.textSecondary, fontSize: 11 },
  logBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.primary,
    paddingVertical: 13,
    borderRadius: radius.md,
  },
  logBtnText: { color: colors.white, fontSize: 14, fontWeight: '800' },
  sectionHeading: { color: colors.text, fontSize: 16, fontWeight: '800', marginTop: 4 },
  emptyCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    alignItems: 'center',
    gap: 8,
  },
  emptyText: {
    color: colors.textSecondary,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'flex-end',
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: spacing.lg,
    gap: 16,
    borderTopWidth: 1,
    borderColor: colors.border,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  modalTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  infoBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    padding: spacing.md,
    gap: 6,
  },
  infoName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  infoEmail: { color: colors.primary, fontSize: 13, fontWeight: '600' },
  infoMeta: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.roseSoft,
    paddingVertical: 14,
    borderRadius: radius.md,
  },
  logoutText: { color: colors.rose, fontWeight: '800', fontSize: 14 },
  liveToolsRow: { flexDirection: 'row', gap: 10 },
  advisorChipBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.accentCardBg,
    borderWidth: 1,
    borderColor: 'rgba(129, 140, 248, 0.35)',
    borderRadius: radius.md,
    padding: 11,
  },
  sosChipBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.amberCardBg,
    borderWidth: 1,
    borderColor: 'rgba(217, 119, 6, 0.35)',
    borderRadius: radius.md,
    padding: 11,
  },
  sosChipBtnInactive: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    opacity: 0.72,
  },
  sosChipBtnActive: {
    borderColor: colors.amber,
    borderWidth: 1.5,
  },
  sosAutoBanner: {
    backgroundColor: colors.amberCardBg,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.amber,
    padding: spacing.md,
    gap: 8,
    ...cardShadow(),
  },
  sosAutoHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sosAutoPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(245, 158, 11, 0.18)',
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  sosAutoPillText: { color: colors.amber, fontSize: 10, fontWeight: '900', letterSpacing: 0.4 },
  sosAutoDesc: { color: colors.textSecondary, fontSize: 12, lineHeight: 18 },
  sosAutoCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: colors.amber,
    paddingVertical: 10,
    borderRadius: radius.sm,
  },
  sosAutoCtaText: { color: colors.white, fontSize: 13, fontWeight: '800' },
  sosScheduleTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(245, 158, 11, 0.14)',
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  sosScheduleTagText: { color: colors.amber, fontSize: 12, fontWeight: '800' },
  liveToolTitle: { color: colors.text, fontSize: 13, fontWeight: '800' },
  liveToolSub: { color: colors.textSecondary, fontSize: 11, marginTop: 1 },
  preWorkoutToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.sm,
    padding: 10,
  },
  preWorkoutToggleActive: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  preWorkoutText: { flex: 1, color: colors.text, fontSize: 12, fontWeight: '600' },
  strategyText: { color: colors.accentBodyText, fontSize: 13, lineHeight: 19 },
  hydrationBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: 'rgba(56, 189, 248, 0.12)',
    borderRadius: radius.sm,
    padding: 10,
  },
  hydrationText: { flex: 1, color: colors.skyCardText, fontSize: 12, lineHeight: 17 },
  optionBox: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 5,
  },
  optionBoxTitle: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '800' },
  optionTime: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  optionMacros: { color: colors.amber, fontSize: 12, fontWeight: '700' },
  optionWhy: { color: colors.textSecondary, fontSize: 12, fontStyle: 'italic', marginTop: 2 },
  quickLogBtn: {
    backgroundColor: colors.primary,
    paddingVertical: 9,
    borderRadius: radius.sm,
    alignItems: 'center',
    marginTop: 4,
  },
  quickLogBtnText: { color: colors.white, fontSize: 12, fontWeight: '800' },
  historyOpenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surfaceElevated,
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.35)',
    borderRadius: radius.md,
    padding: 12,
    gap: 8,
  },
  historyIconBox: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  historyOpenTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  historyOpenSub: { color: colors.textSecondary, fontSize: 11, marginTop: 1 },
  waterConfigCard: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 8,
  },
  waterConfigTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  configLabel: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  presetChip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.full,
  },
  presetChipActive: {
    backgroundColor: 'rgba(56, 189, 248, 0.18)',
    borderColor: colors.sky,
  },
  presetText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  presetTextActive: { color: colors.sky },
  configGrid: { flexDirection: 'row', gap: 10 },
  configInput: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    color: colors.text,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 14,
  },
  waterTotalPreview: { color: colors.sky, fontSize: 12, fontWeight: '700' },
  saveWaterBtn: {
    backgroundColor: colors.sky,
    paddingVertical: 11,
    borderRadius: radius.sm,
    alignItems: 'center',
  },
  saveWaterBtnText: { color: colors.bg, fontSize: 13, fontWeight: '800' },
  historyDayCard: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 4,
  },
  historyDateTitle: { color: colors.text, fontSize: 14, fontWeight: '900' },
  historyDayKcal: { color: colors.primary, fontSize: 14, fontWeight: '900' },
  historyDayMacros: { color: colors.textSecondary, fontSize: 11 },
  historyMealRow: {
    backgroundColor: colors.surface,
    borderRadius: radius.sm,
    padding: 9,
    borderWidth: 1,
    borderColor: colors.border,
  },
  historyMealTitle: { color: colors.text, fontSize: 13, fontWeight: '700' },
  historyMealMeta: { color: colors.textSecondary, fontSize: 11, marginTop: 2 },
  toastWrap: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    alignItems: 'center',
  },
  toastPill: {
    backgroundColor: colors.toastBg,
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radius.full,
    paddingHorizontal: 16,
    paddingVertical: 10,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
  },
  toastText: {
    color: colors.toastText,
    fontSize: 13,
    fontWeight: '800',
    textAlign: 'center',
  },
});
