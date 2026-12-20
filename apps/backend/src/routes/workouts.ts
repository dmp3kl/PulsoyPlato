import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import {
  getDb,
  queryAll,
  queryOne,
  type ActivityLogRecord,
  type LoggedExercise,
  type ProfileRecord,
  type WorkoutDayPlan,
  type WorkoutPlanRecord,
  type WorkoutSessionRecord,
} from '../db/database.ts';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth.ts';
import {
  adaptWorkoutDayWithGemini,
  extractWorkoutFromPhotoWithGemini,
  generateWorkoutPlanWithGemini,
} from '../services/gemini.ts';
import { getTodayISO } from '../services/nutrition.ts';

export const workoutsRouter = Router();
workoutsRouter.use(requireAuth);

function serializePlan(row: WorkoutPlanRecord | undefined) {
  if (!row) return null;
  return {
    ...row,
    days: JSON.parse(row.days_json) as WorkoutDayPlan[],
  };
}

function serializeSession(row: WorkoutSessionRecord) {
  return {
    ...row,
    exercises: JSON.parse(row.exercises_json) as LoggedExercise[],
  };
}

workoutsRouter.get('/plan', async (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;

  let plan = queryOne<WorkoutPlanRecord>(
    'SELECT * FROM workout_plans WHERE user_id = ? AND active = 1 ORDER BY updated_at DESC LIMIT 1',
    userId,
  );

  // Auto-create an initial workout plan if the user doesn't have one yet
  if (!plan) {
    const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
    const generated = await generateWorkoutPlanWithGemini(profile, []);
    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO workout_plans (id, user_id, title, summary, days_json, active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(id, userId, generated.title, generated.summary, JSON.stringify(generated.days), now, now);

    plan = queryOne<WorkoutPlanRecord>('SELECT * FROM workout_plans WHERE id = ?', id);
  }

  const recentSessions = queryAll<WorkoutSessionRecord>(
    'SELECT * FROM workout_sessions WHERE user_id = ? ORDER BY completed_at DESC LIMIT 10',
    userId,
  );

  res.json({
    plan: serializePlan(plan),
    recentSessions: recentSessions.map(serializeSession),
  });
});

workoutsRouter.post('/generate', async (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const userId = req.user!.id;
  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
  const recentSessions = queryAll<WorkoutSessionRecord>(
    'SELECT * FROM workout_sessions WHERE user_id = ? ORDER BY completed_at DESC LIMIT 5',
    userId,
  );

  const generated = await generateWorkoutPlanWithGemini(profile, recentSessions);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();

  db.prepare('UPDATE workout_plans SET active = 0 WHERE user_id = ?').run(userId);
  db.prepare(
    `INSERT INTO workout_plans (id, user_id, title, summary, days_json, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?)`,
  ).run(id, userId, generated.title, generated.summary, JSON.stringify(generated.days), now, now);

  const saved = queryOne<WorkoutPlanRecord>('SELECT * FROM workout_plans WHERE id = ?', id);
  res.status(201).json({
    plan: serializePlan(saved),
    aiMode: generated.ai_mode,
  });
});

const adaptDaySchema = z.object({
  day_id: z.string().min(1),
  request: z.string().min(2).max(250),
});

workoutsRouter.post('/adapt-day', async (req: AuthenticatedRequest, res) => {
  const parsed = adaptDaySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Indica qué ajuste necesitas para este día.' });
    return;
  }

  const db = getDb();
  const userId = req.user!.id;
  const plan = queryOne<WorkoutPlanRecord>(
    'SELECT * FROM workout_plans WHERE user_id = ? AND active = 1 ORDER BY updated_at DESC LIMIT 1',
    userId,
  );

  if (!plan) {
    res.status(404).json({ error: 'No tienes un plan de entrenamiento activo.' });
    return;
  }

  const days = JSON.parse(plan.days_json) as WorkoutDayPlan[];
  const idx = days.findIndex((d) => d.id === parsed.data.day_id);
  if (idx === -1) {
    res.status(404).json({ error: 'Día de entrenamiento no encontrado.' });
    return;
  }

  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;
  const adapted = await adaptWorkoutDayWithGemini(profile, days[idx], parsed.data.request);
  days[idx] = adapted.day;

  const now = new Date().toISOString();
  db.prepare('UPDATE workout_plans SET days_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(days),
    now,
    plan.id,
  );

  const updated = queryOne<WorkoutPlanRecord>('SELECT * FROM workout_plans WHERE id = ?', plan.id);
  res.json({
    plan: serializePlan(updated),
    note: adapted.note,
    aiMode: adapted.ai_mode,
  });
});

const logSessionSchema = z.object({
  plan_id: z.string().nullable().optional(),
  day_id: z.string().min(1),
  day_name: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  duration_min: z.number().int().min(1).max(300).default(45),
  notes: z.string().max(400).default(''),
  exercises: z.array(
    z.object({
      exercise_id: z.string(),
      name: z.string(),
      sets: z.array(
        z.object({
          set_number: z.number().int().min(1),
          reps: z.number().int().min(0),
          weight_kg: z.number().min(0),
          completed: z.boolean(),
        }),
      ),
    }),
  ),
});

workoutsRouter.post('/sessions', (req: AuthenticatedRequest, res) => {
  const parsed = logSessionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos de sesión inválidos.', details: parsed.error.flatten() });
    return;
  }

  const data = parsed.data;
  let totalVolume = 0;
  for (const ex of data.exercises) {
    for (const set of ex.sets) {
      if (set.completed) {
        totalVolume += set.reps * Math.max(1, set.weight_kg);
      }
    }
  }

  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const date = data.date ?? getTodayISO();

  db.prepare(
    `INSERT INTO workout_sessions (
      id, user_id, plan_id, day_id, day_name, date, duration_min,
      notes, exercises_json, total_volume_kg, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    req.user!.id,
    data.plan_id ?? null,
    data.day_id,
    data.day_name,
    date,
    data.duration_min,
    data.notes,
    JSON.stringify(data.exercises),
    Math.round(totalVolume),
    now,
  );

  const saved = queryOne<WorkoutSessionRecord>('SELECT * FROM workout_sessions WHERE id = ?', id)!;
  res.status(201).json({ session: serializeSession(saved) });
});

workoutsRouter.get('/history', (req: AuthenticatedRequest, res) => {
  const sessions = queryAll<WorkoutSessionRecord>(
    'SELECT * FROM workout_sessions WHERE user_id = ? ORDER BY completed_at DESC LIMIT 30',
    req.user!.id,
  );

  const totalSessions = sessions.length;
  const totalVolumeKg = sessions.reduce((acc, s) => acc + s.total_volume_kg, 0);

  res.json({
    sessions: sessions.map(serializeSession),
    stats: {
      totalSessions,
      totalVolumeKg: Math.round(totalVolumeKg),
    },
  });
});

workoutsRouter.get('/activities', (req: AuthenticatedRequest, res) => {
  const activities = queryAll<ActivityLogRecord>(
    'SELECT * FROM activity_logs WHERE user_id = ? ORDER BY date DESC, created_at DESC LIMIT 30',
    req.user!.id,
  );
  res.json({ activities });
});

const createActivitySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  activity_type: z.enum(['strength_1on1', 'cycling', 'running', 'cardio', 'other']),
  title: z.string().min(2).max(120),
  duration_min: z.number().int().min(5).max(480).default(60),
  distance_km: z.number().min(0).max(300).nullable().optional(),
  effort_level: z.enum(['light', 'moderate', 'hard', 'drained']).default('moderate'),
  feeling_notes: z.string().max(300).optional().default(''),
});

workoutsRouter.post('/activities', (req: AuthenticatedRequest, res) => {
  const parsed = createActivitySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Datos de actividad inválidos.' });
    return;
  }

  const db = getDb();
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const d = parsed.data;

  db.prepare(
    `INSERT INTO activity_logs (
      id, user_id, date, activity_type, title, duration_min, distance_km, effort_level, feeling_notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    req.user!.id,
    d.date ?? getTodayISO(),
    d.activity_type,
    d.title.trim(),
    d.duration_min,
    d.distance_km ?? null,
    d.effort_level,
    d.feeling_notes.trim(),
    now,
  );

  const saved = queryOne<ActivityLogRecord>('SELECT * FROM activity_logs WHERE id = ?', id)!;
  res.status(201).json({ activity: saved });
});

const logWorkoutPhotoSchema = z.object({
  image_base64: z.string().min(10).max(9_000_000),
  image_mime_type: z.string().max(60).optional(),
  effort_level: z.enum(['light', 'moderate', 'hard', 'drained']).default('moderate'),
  feeling_notes: z.string().max(300).optional().default(''),
});

workoutsRouter.post('/log-from-photo', async (req: AuthenticatedRequest, res) => {
  const parsed = logWorkoutPhotoSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Adjunta una captura o foto válida de tu entrenamiento.' });
    return;
  }

  const db = getDb();
  const userId = req.user!.id;
  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', userId)!;

  const extracted = await extractWorkoutFromPhotoWithGemini(
    profile,
    {
      base64: parsed.data.image_base64.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, ''),
      mimeType: parsed.data.image_mime_type || 'image/jpeg',
    },
    parsed.data.feeling_notes,
    parsed.data.effort_level,
  );

  const loggedExercises: LoggedExercise[] = extracted.exercises.map((ex, idx) => ({
    exercise_id: `photo-ex-${idx + 1}`,
    name: ex.notes ? `${ex.name} (${ex.notes})` : ex.name,
    sets: Array.from({ length: ex.sets }, (_, sIdx) => ({
      set_number: sIdx + 1,
      reps: ex.reps,
      weight_kg: ex.weight_kg,
      completed: true,
    })),
  }));

  let totalVolume = 0;
  for (const ex of loggedExercises) {
    for (const s of ex.sets) {
      totalVolume += s.reps * Math.max(1, s.weight_kg);
    }
  }

  const sessionId = crypto.randomUUID();
  const now = new Date().toISOString();
  const sessionDate = extracted.date ?? getTodayISO();
  const notesSummary = [
    `${extracted.exercises.length} ejercicios (captura IA)`,
    `~${extracted.estimated_calories_burned} kcal`,
    parsed.data.feeling_notes ? parsed.data.feeling_notes : '',
  ]
    .filter(Boolean)
    .join(' • ');

  db.prepare(
    `INSERT INTO workout_sessions (
      id, user_id, plan_id, day_id, day_name, date, duration_min,
      notes, exercises_json, total_volume_kg, completed_at
    ) VALUES (?, ?, NULL, 'photo-import', ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    sessionId,
    userId,
    extracted.day_name,
    sessionDate,
    extracted.duration_min,
    notesSummary,
    JSON.stringify(loggedExercises),
    Math.round(totalVolume),
    now,
  );

  // Also store in activity_logs so nutrition/coach context sees effort level & distance if any
  const actType =
    extracted.activity_category === 'cycling'
      ? 'cycling'
      : extracted.activity_category === 'running'
        ? 'running'
        : extracted.activity_category === 'cardio'
          ? 'cardio'
          : 'strength_1on1';

  db.prepare(
    `INSERT INTO activity_logs (
      id, user_id, date, activity_type, title, duration_min, distance_km, effort_level, feeling_notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    crypto.randomUUID(),
    userId,
    sessionDate,
    actType,
    extracted.day_name,
    extracted.duration_min,
    extracted.distance_km,
    parsed.data.effort_level,
    parsed.data.feeling_notes || extracted.exercises.map((e) => `${e.name} ${e.sets}x${e.reps_label}`).join(', ').slice(0, 260),
    now,
  );

  const savedSession = queryOne<WorkoutSessionRecord>(
    'SELECT * FROM workout_sessions WHERE id = ?',
    sessionId,
  )!;

  res.status(201).json({
    session: serializeSession(savedSession),
    extracted,
    aiMode: extracted.ai_mode,
  });
});
