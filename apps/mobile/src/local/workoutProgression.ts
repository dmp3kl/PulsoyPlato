import type { LoggedExercise, WorkoutSession } from '../types/api';

export type ExerciseProgressStatus = 'pr' | 'improved' | 'same' | 'lower' | 'new';

export interface ExerciseSessionDelta {
  key: string;
  displayName: string;
  maxWeightKg: number;
  totalReps: number;
  setsCount: number;
  volumeKg: number;
  prevDate: string | null;
  prevMaxWeightKg: number | null;
  prevTotalReps: number | null;
  prevVolumeKg: number | null;
  weightDeltaKg: number | null;
  weightDeltaPct: number | null;
  repsDelta: number | null;
  volumeDeltaKg: number | null;
  volumeDeltaPct: number | null;
  isPR: boolean;
  status: ExerciseProgressStatus;
  badgeText: string;
}

export interface SessionProgressionSummary {
  sessionId: string;
  previousSessionDate: string | null;
  totalVolumeKg: number;
  prevTotalVolumeKg: number | null;
  volumeDeltaKg: number | null;
  volumeDeltaPct: number | null;
  caloriesDelta: number | null;
  cardioLoadDelta: number | null;
  improvedCount: number;
  prCount: number;
  comparableCount: number;
  prNames: string[];
  tone: 'pr' | 'improved' | 'neutral' | 'lower';
  headline: string | null;
  exerciseDeltas: ExerciseSessionDelta[];
}

export interface ExerciseChartPoint {
  sessionId: string;
  date: string;
  shortDate: string;
  maxWeightKg: number;
  totalReps: number;
  setsCount: number;
  volumeKg: number;
}

export interface ExerciseProgressSeries {
  key: string;
  displayName: string;
  sessionsCount: number;
  latestWeightKg: number;
  firstWeightKg: number;
  weightDeltaKg: number;
  weightDeltaPct: number | null;
  latestReps: number;
  firstReps: number;
  repsDelta: number;
  latestVolumeKg: number;
  volumeDeltaPct: number | null;
  points: ExerciseChartPoint[];
}

export interface SessionVolumePoint {
  sessionId: string;
  date: string;
  shortDate: string;
  dayName: string;
  volumeKg: number;
  totalReps: number;
  caloriesBurned: number;
}

export interface WorkoutProgressionReport {
  bySessionId: Record<string, SessionProgressionSummary>;
  exerciseSeries: ExerciseProgressSeries[];
  sessionVolumeSeries: SessionVolumePoint[];
}

export function normalizeExerciseKey(name: string): string {
  const withoutSuperset = (name || '')
    .replace(/\(\s*superset[^)]*\)/gi, ' ')
    .replace(/\(\s*serie[^)]*\)/gi, ' ')
    .replace(/\(\s*biserie[^)]*\)/gi, ' ')
    .replace(/\(\s*triserie[^)]*\)/gi, ' ')
    .replace(/\(\s*banda[^)]*\)/gi, ' ');

  return withoutSuperset
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\bdumbbells?\b/g, 'db')
    .replace(/\bbarbells?\b/g, 'bb')
    .replace(/\bkettlebells?\b/g, 'kb')
    .replace(/\bmancuernas?\b/g, 'db')
    .replace(/\bbarra\b/g, 'bb')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const GENERIC_MODIFIERS = new Set([
  'db',
  'bb',
  'kb',
  'machine',
  'maquina',
  'cable',
  'polea',
  'seated',
  'standing',
  'sentado',
  'de',
  'pie',
  'con',
  'en',
  'neutral',
  'grip',
  'rope',
  'cuerda',
  'banded',
  'iso',
  'hold',
]);

function extractCoreTokens(normalizedKey: string): string[] {
  const all = normalizedKey.split(' ').filter((t) => t.length >= 2);
  const core = all.filter((t) => !GENERIC_MODIFIERS.has(t));
  return core.length > 0 ? core : all;
}

function findMatchingExerciseKey(
  candidateKey: string,
  existingKeys: string[],
): string {
  if (!candidateKey || existingKeys.includes(candidateKey)) return candidateKey;
  const candCore = extractCoreTokens(candidateKey);
  if (candCore.length === 0) return candidateKey;
  const candSet = new Set(candCore);

  let bestKey = candidateKey;
  let bestScore = 0;

  for (const prevKey of existingKeys) {
    const prevCore = extractCoreTokens(prevKey);
    if (prevCore.length === 0) continue;
    const prevSet = new Set(prevCore);
    let overlap = 0;
    for (const tok of candSet) {
      if (prevSet.has(tok)) overlap += 1;
    }
    const minLen = Math.min(candSet.size, prevSet.size);
    const maxLen = Math.max(candSet.size, prevSet.size);
    // Require strong core overlap (e.g. "goblet squat" == "db goblet squat", "lat pulldown" == "lat pulldown neutral grip")
    const jaccard = overlap / Math.max(1, maxLen);
    const containment = overlap / Math.max(1, minLen);
    if (overlap >= 2 && (jaccard >= 0.65 || containment >= 0.85)) {
      const score = jaccard * 0.6 + containment * 0.4;
      if (score > bestScore) {
        bestScore = score;
        bestKey = prevKey;
      }
    }
  }
  return bestKey;
}

export function cleanExerciseDisplayName(name: string): string {
  const stripped = (name || '')
    .replace(/\(\s*superset[^)]*\)/gi, '')
    .replace(/\(\s*serie[^)]*\)/gi, '')
    .replace(/\(\s*biserie[^)]*\)/gi, '')
    .replace(/\(\s*triserie[^)]*\)/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!stripped) return name.trim();

  // If mostly uppercase (e.g. "MACHINE SEATED HIP ABDUCTOR"), convert to clean Title Case
  const letters = stripped.replace(/[^A-Za-zÁÉÍÓÚÑáéíóúñ]/g, '');
  const upperCount = (letters.match(/[A-ZÁÉÍÓÚÑ]/g) || []).length;
  if (letters.length > 4 && upperCount / letters.length > 0.75) {
    return stripped
      .toLowerCase()
      .replace(/(^|[\s(/-])([a-záéíóúñ])/g, (_, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`)
      .replace(/\bBb\b/g, 'BB')
      .replace(/\bDb\b/g, 'DB')
      .replace(/\bKb\b/g, 'KB');
  }
  return stripped;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function formatKg(n: number): string {
  const r = round1(n);
  return Number.isInteger(r) ? `${r}` : `${r.toFixed(1)}`;
}

function formatShortDate(dateISO: string): string {
  const parts = dateISO.split('-');
  if (parts.length !== 3) return dateISO;
  return `${parts[2]}/${parts[1]}`;
}

function summarizeExercise(ex: LoggedExercise): {
  maxWeightKg: number;
  totalReps: number;
  setsCount: number;
  volumeKg: number;
} {
  const sets = Array.isArray(ex.sets) ? ex.sets : [];
  if (sets.length === 0) {
    return { maxWeightKg: 0, totalReps: 0, setsCount: 0, volumeKg: 0 };
  }
  let maxW = 0;
  let totalReps = 0;
  let volume = 0;
  for (const s of sets) {
    const w = Number(s.weight_kg) || 0;
    const r = Number(s.reps) || 0;
    if (w > maxW) maxW = w;
    totalReps += r;
    volume += w * r;
  }
  return {
    maxWeightKg: round1(maxW),
    totalReps: Math.round(totalReps),
    setsCount: sets.length,
    volumeKg: Math.round(volume),
  };
}

function calcSessionVolume(session: WorkoutSession): { volumeKg: number; totalReps: number } {
  let vol = 0;
  let reps = 0;
  for (const ex of session.exercises ?? []) {
    const s = summarizeExercise(ex);
    vol += s.volumeKg;
    reps += s.totalReps;
  }
  const finalVol = vol > 0 ? vol : Math.round(session.total_volume_kg || 0);
  return { volumeKg: finalVol, totalReps: reps };
}

export function analyzeWorkoutProgression(sessions: WorkoutSession[]): WorkoutProgressionReport {
  // Sort chronologically (oldest -> newest) so each session compares against prior history
  const chronological = [...sessions].sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    return (a.completed_at || '').localeCompare(b.completed_at || '');
  });

  const bySessionId: Record<string, SessionProgressionSummary> = {};
  const lastExerciseByKey: Record<
    string,
    { date: string; maxWeightKg: number; totalReps: number; volumeKg: number }
  > = {};
  const bestWeightByKey: Record<string, number> = {};
  const pointsByKey: Record<string, { displayName: string; points: ExerciseChartPoint[] }> = {};
  const sessionVolumeSeries: SessionVolumePoint[] = [];

  let prevSession: WorkoutSession | null = null;
  let prevSessionVolume: number | null = null;

  for (const session of chronological) {
    const { volumeKg: sessionVol, totalReps: sessionReps } = calcSessionVolume(session);

    sessionVolumeSeries.push({
      sessionId: session.id,
      date: session.date,
      shortDate: formatShortDate(session.date),
      dayName: session.day_name,
      volumeKg: sessionVol,
      totalReps: sessionReps,
      caloriesBurned: session.calories_burned ?? 0,
    });

    const exerciseDeltas: ExerciseSessionDelta[] = [];
    let improvedCount = 0;
    let prCount = 0;
    let comparableCount = 0;
    const prNames: string[] = [];

    for (const ex of session.exercises ?? []) {
      const rawKey = normalizeExerciseKey(ex.name);
      const key = findMatchingExerciseKey(rawKey, Object.keys(lastExerciseByKey));
      const displayName = cleanExerciseDisplayName(ex.name);
      const stats = summarizeExercise(ex);
      const prev = lastExerciseByKey[key] ?? null;
      const bestPrior = bestWeightByKey[key] ?? 0;

      let status: ExerciseProgressStatus = 'new';
      let badgeText = '★ Base registrada';
      let isPR = false;
      let weightDeltaKg: number | null = null;
      let weightDeltaPct: number | null = null;
      let repsDelta: number | null = null;
      let volumeDeltaKg: number | null = null;
      let volumeDeltaPct: number | null = null;

      if (prev) {
        comparableCount += 1;
        weightDeltaKg = round1(stats.maxWeightKg - prev.maxWeightKg);
        weightDeltaPct =
          prev.maxWeightKg > 0 ? round1(((stats.maxWeightKg - prev.maxWeightKg) / prev.maxWeightKg) * 100) : null;
        repsDelta = stats.totalReps - prev.totalReps;
        volumeDeltaKg = Math.round(stats.volumeKg - prev.volumeKg);
        volumeDeltaPct =
          prev.volumeKg > 0 ? round1(((stats.volumeKg - prev.volumeKg) / prev.volumeKg) * 100) : null;

        if (stats.maxWeightKg > bestPrior && bestPrior > 0) {
          isPR = true;
          prCount += 1;
          improvedCount += 1;
          prNames.push(displayName);
          status = 'pr';
          const pctStr = weightDeltaPct !== null ? ` (+${weightDeltaPct}%)` : '';
          badgeText = `PR · +${formatKg(weightDeltaKg)} kg${pctStr}`;
        } else if (weightDeltaKg > 0) {
          improvedCount += 1;
          status = 'improved';
          const pctStr = weightDeltaPct !== null ? ` (+${weightDeltaPct}%)` : '';
          badgeText = `▲ +${formatKg(weightDeltaKg)} kg${pctStr}`;
        } else if (weightDeltaKg === 0 && repsDelta > 0) {
          improvedCount += 1;
          status = 'improved';
          const pctStr = volumeDeltaPct && volumeDeltaPct > 0 ? ` (+${volumeDeltaPct}%)` : '';
          badgeText = `▲ +${repsDelta} reps${pctStr}`;
        } else if (volumeDeltaKg > 0) {
          improvedCount += 1;
          status = 'improved';
          const pctStr = volumeDeltaPct && volumeDeltaPct > 0 ? ` (+${volumeDeltaPct}%)` : '';
          badgeText = `▲ +${volumeDeltaKg} kg vol${pctStr}`;
        } else if (weightDeltaKg < 0) {
          status = 'lower';
          const pctStr = weightDeltaPct !== null ? ` (${weightDeltaPct}%)` : '';
          badgeText = `▼ ${formatKg(weightDeltaKg)} kg${pctStr}`;
        } else if (repsDelta < 0 || volumeDeltaKg < 0) {
          status = 'lower';
          badgeText =
            repsDelta < 0
              ? `▼ ${repsDelta} reps`
              : `▼ ${volumeDeltaKg} kg vol`;
        } else {
          status = 'same';
          badgeText = '= Misma carga';
        }
      }

      exerciseDeltas.push({
        key,
        displayName,
        maxWeightKg: stats.maxWeightKg,
        totalReps: stats.totalReps,
        setsCount: stats.setsCount,
        volumeKg: stats.volumeKg,
        prevDate: prev?.date ?? null,
        prevMaxWeightKg: prev?.maxWeightKg ?? null,
        prevTotalReps: prev?.totalReps ?? null,
        prevVolumeKg: prev?.volumeKg ?? null,
        weightDeltaKg,
        weightDeltaPct,
        repsDelta,
        volumeDeltaKg,
        volumeDeltaPct,
        isPR,
        status,
        badgeText,
      });

      // Record in history maps for future sessions & charts
      if (key) {
        lastExerciseByKey[key] = {
          date: session.date,
          maxWeightKg: stats.maxWeightKg,
          totalReps: stats.totalReps,
          volumeKg: stats.volumeKg,
        };
        if (stats.maxWeightKg > (bestWeightByKey[key] ?? 0)) {
          bestWeightByKey[key] = stats.maxWeightKg;
        }
        if (!pointsByKey[key]) {
          pointsByKey[key] = { displayName, points: [] };
        }
        pointsByKey[key].displayName = displayName;
        pointsByKey[key].points.push({
          sessionId: session.id,
          date: session.date,
          shortDate: formatShortDate(session.date),
          maxWeightKg: stats.maxWeightKg,
          totalReps: stats.totalReps,
          setsCount: stats.setsCount,
          volumeKg: stats.volumeKg,
        });
      }
    }

    const volumeDeltaKg =
      prevSessionVolume !== null && sessionVol > 0 ? Math.round(sessionVol - prevSessionVolume) : null;
    const rawVolPct =
      prevSessionVolume !== null && prevSessionVolume >= 500 && sessionVol > 0
        ? round1(((sessionVol - prevSessionVolume) / prevSessionVolume) * 100)
        : null;
    // Ignore extreme % distortions (e.g. bodyweight-only session vs heavy barbell session)
    const volumeDeltaPct = rawVolPct !== null && Math.abs(rawVolPct) <= 300 ? rawVolPct : null;
    const caloriesDelta =
      prevSession?.calories_burned && session.calories_burned
        ? Math.round(session.calories_burned - prevSession.calories_burned)
        : null;
    const cardioLoadDelta =
      prevSession?.cardio_load && session.cardio_load
        ? Math.round(session.cardio_load - prevSession.cardio_load)
        : null;

    let headline: string | null = null;
    let tone: SessionProgressionSummary['tone'] = 'neutral';

    if (prevSession) {
      if (comparableCount === 0) {
        tone = 'neutral';
        const kcalNote =
          caloriesDelta !== null && caloriesDelta > 0 ? ` · +${caloriesDelta} kcal quemadas` : '';
        headline = `Rutina nueva (ejercicios distintos a la sesión anterior)${kcalNote} — se comparará al repetirla`;
      } else {
        const parts: string[] = [];
        if (prCount > 0) {
          tone = 'pr';
          parts.push(
            prCount === 1
              ? `Récord personal en ${prNames[0]}`
              : `${prCount} récords personales de peso`,
          );
        } else if (improvedCount > 0) {
          tone = 'improved';
          parts.push(
            `Superaste carga/reps en ${improvedCount} de ${comparableCount} ejercicio(s)`,
          );
        }

        if (volumeDeltaKg !== null && volumeDeltaPct !== null) {
          if (volumeDeltaKg > 0) {
            if (tone === 'neutral') tone = 'improved';
            parts.push(`+${volumeDeltaKg} kg volumen (+${volumeDeltaPct}%) vs sesión anterior`);
          } else if (volumeDeltaKg < 0 && parts.length === 0) {
            tone = 'lower';
            parts.push(`${volumeDeltaKg} kg volumen (${volumeDeltaPct}%) vs sesión anterior`);
          }
        }

        if (parts.length === 0) {
          tone = 'neutral';
          parts.push('Mantuviste tus pesos y repeticiones respecto a tu sesión anterior');
        }
        headline = parts.join(' · ');
      }
    }

    bySessionId[session.id] = {
      sessionId: session.id,
      previousSessionDate: prevSession?.date ?? null,
      totalVolumeKg: sessionVol,
      prevTotalVolumeKg: prevSessionVolume,
      volumeDeltaKg,
      volumeDeltaPct,
      caloriesDelta,
      cardioLoadDelta,
      improvedCount,
      prCount,
      comparableCount,
      prNames,
      tone,
      headline,
      exerciseDeltas,
    };

    prevSession = session;
    prevSessionVolume = sessionVol > 0 ? sessionVol : prevSessionVolume;
  }

  // Build sorted chart series per exercise
  const exerciseSeries: ExerciseProgressSeries[] = Object.entries(pointsByKey)
    .map(([key, entry]) => {
      const pts = entry.points;
      const first = pts[0];
      const latest = pts[pts.length - 1];
      const weightDeltaKg = round1(latest.maxWeightKg - first.maxWeightKg);
      const weightDeltaPct =
        first.maxWeightKg > 0
          ? round1(((latest.maxWeightKg - first.maxWeightKg) / first.maxWeightKg) * 100)
          : null;
      const repsDelta = latest.totalReps - first.totalReps;
      const volumeDeltaPct =
        first.volumeKg > 0
          ? round1(((latest.volumeKg - first.volumeKg) / first.volumeKg) * 100)
          : null;
      return {
        key,
        displayName: entry.displayName,
        sessionsCount: pts.length,
        latestWeightKg: latest.maxWeightKg,
        firstWeightKg: first.maxWeightKg,
        weightDeltaKg,
        weightDeltaPct,
        latestReps: latest.totalReps,
        firstReps: first.totalReps,
        repsDelta,
        latestVolumeKg: latest.volumeKg,
        volumeDeltaPct,
        points: pts,
      };
    })
    .sort((a, b) => {
      // Prioritize exercises with >= 2 sessions so charts immediately show real trends
      if (a.sessionsCount >= 2 && b.sessionsCount < 2) return -1;
      if (b.sessionsCount >= 2 && a.sessionsCount < 2) return 1;
      if (b.sessionsCount !== a.sessionsCount) return b.sessionsCount - a.sessionsCount;
      return b.latestVolumeKg - a.latestVolumeKg;
    });

  return {
    bySessionId,
    exerciseSeries,
    sessionVolumeSeries,
  };
}
