import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { Server } from 'node:http';
import { createApp } from '../app.ts';
import { closeDatabase, initDatabase } from '../db/database.ts';

let server: Server;
let baseUrl = '';
let authToken = '';

before(async () => {
  initDatabase(':memory:');
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  closeDatabase();
});

async function api(path: string, options: RequestInit = {}) {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  const res = await fetch(`${baseUrl}${path}`, { ...options, headers });
  const body = await res.json();
  return { status: res.status, body };
}

describe('KairoFit Backend API', () => {
  it('responds on /health', async () => {
    const res = await api('/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
  });

  it('authenticates via demo Google login and returns JWT + profile', async () => {
    const res = await api('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ email: 'test@gmail.com', name: 'Sebastián Test' }),
    });
    assert.equal(res.status, 200);
    assert.ok(res.body.token);
    assert.equal(res.body.user.email, 'test@gmail.com');
    authToken = res.body.token;
  });

  it('updates onboarding profile and calculates macro targets', async () => {
    const res = await api('/api/profile', {
      method: 'PUT',
      body: JSON.stringify({
        age: 30,
        sex: 'male',
        height_cm: 178,
        weight_kg: 82,
        target_weight_kg: 76,
        goal: 'lose_fat',
        activity_level: 'moderate',
        training_days_per_week: 4,
        equipment: 'gym',
        diet_preferences: 'Alta en proteína',
        allergies: 'Ninguna',
      }),
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.profile.onboarding_completed, 1);
    assert.ok(res.body.profile.daily_calories > 1500);
    assert.ok(res.body.profile.protein_g >= 150);
  });

  it('logs a heavy meal and automatically rebalances tomorrow meal plan', async () => {
    const logRes = await api('/api/meals/log-ai', {
      method: 'POST',
      body: JSON.stringify({
        meal_type: 'dinner',
        raw_input: 'Me comí una pizza entera con papas fritas y bebida',
        auto_rebalance: true,
      }),
    });
    assert.equal(logRes.status, 201);
    assert.ok(logRes.body.meal.calories > 800);
    assert.ok(logRes.body.tomorrowPlan);
    assert.ok(Array.isArray(logRes.body.tomorrowPlan.meals));
    assert.equal(logRes.body.tomorrowPlan.meals.length, 4);

    const dayRes = await api('/api/meals');
    assert.equal(dayRes.status, 200);
    assert.equal(dayRes.body.meals.length, 1);
    assert.ok(dayRes.body.tomorrowPlan);
  });

  it('generates workout plan, adapts a day, and logs a completed session', async () => {
    const planRes = await api('/api/workouts/generate', { method: 'POST' });
    assert.equal(planRes.status, 201);
    assert.equal(planRes.body.plan.days.length, 4);

    const firstDay = planRes.body.plan.days[0];
    const adaptRes = await api('/api/workouts/adapt-day', {
      method: 'POST',
      body: JSON.stringify({ day_id: firstDay.id, request: 'Hoy solo tengo 25 minutos' }),
    });
    assert.equal(adaptRes.status, 200);
    assert.ok(adaptRes.body.note);

    const sessionRes = await api('/api/workouts/sessions', {
      method: 'POST',
      body: JSON.stringify({
        plan_id: planRes.body.plan.id,
        day_id: firstDay.id,
        day_name: firstDay.name,
        duration_min: 35,
        notes: 'Buen entrenamiento',
        exercises: [
          {
            exercise_id: firstDay.exercises[0].id,
            name: firstDay.exercises[0].name,
            sets: [
              { set_number: 1, reps: 10, weight_kg: 20, completed: true },
              { set_number: 2, reps: 10, weight_kg: 22.5, completed: true },
            ],
          },
        ],
      }),
    });
    assert.equal(sessionRes.status, 201);
    assert.equal(sessionRes.body.session.total_volume_kg, 425);
  });

  it('responds in 24/7 coach chat using live meals and workout context', async () => {
    const initial = await api('/api/chat/messages');
    assert.equal(initial.status, 200);
    assert.ok(initial.body.messages.length >= 1);

    const sent = await api('/api/chat/send', {
      method: 'POST',
      body: JSON.stringify({ message: 'Me pasé con la pizza hoy, ¿qué hago mañana?' }),
    });
    assert.equal(sent.status, 201);
    assert.ok(sent.body.assistantMessage.content.length > 20);
    assert.equal(sent.body.suggestedAction.type, 'rebalance_tomorrow');
  });

  it('accepts meal photo upload (base64) even without text description', async () => {
    const fakeJpegBase64 = Buffer.from('fake-jpeg-bytes').toString('base64');
    const res = await api('/api/meals/log-ai', {
      method: 'POST',
      body: JSON.stringify({
        meal_type: 'lunch',
        raw_input: '',
        image_base64: fakeJpegBase64,
        image_mime_type: 'image/jpeg',
        auto_rebalance: true,
      }),
    });
    assert.equal(res.status, 201);
    assert.ok(res.body.meal.calories > 0);
    assert.ok(res.body.tomorrowPlan);
  });

  it('tracks weight logs and recalculates profile macros', async () => {
    const initial = await api('/api/profile/weights');
    assert.equal(initial.status, 200);
    assert.equal(initial.body.logs.length, 1);

    const added = await api('/api/profile/weights', {
      method: 'POST',
      body: JSON.stringify({ weight_kg: 80.5, note: 'Semana 2 en ayunas' }),
    });
    assert.equal(added.status, 201);
    assert.equal(added.body.profile.weight_kg, 80.5);

    const after = await api('/api/profile/weights');
    assert.equal(after.status, 200);
    assert.equal(after.body.logs.length, 2);
    assert.equal(after.body.summary.current_kg, 80.5);
    assert.equal(after.body.summary.change_kg, -1.5);
  });

  it('recommends next meal for today, SOS post-workout protocol, and logs cycling/1:1 activities', async () => {
    const rec = await api('/api/meals/recommend-next', {
      method: 'POST',
      body: JSON.stringify({ next_meal_slot: 'Once / Cena', trains_later_today: true }),
    });
    assert.equal(rec.status, 200);
    assert.equal(rec.body.recommendation.options.length, 3);

    const sos = await api('/api/meals/emergency-snack', {
      method: 'POST',
      body: JSON.stringify({ feeling: 'Llegué drenada del gimnasio a las 10 PM' }),
    });
    assert.equal(sos.status, 200);
    assert.equal(sos.body.protocol.options.length, 3);
    assert.ok(sos.body.protocol.hydration_tip.length > 10);

    const act = await api('/api/workouts/activities', {
      method: 'POST',
      body: JSON.stringify({
        activity_type: 'cycling',
        title: 'Fondo bicicleta domingo',
        duration_min: 145,
        distance_km: 48,
        effort_level: 'hard',
        feeling_notes: 'Buen ritmo, piernas cansadas al final',
      }),
    });
    assert.equal(act.status, 201);
    assert.equal(act.body.activity.distance_km, 48);

    const list = await api('/api/workouts/activities');
    assert.equal(list.status, 200);
    assert.equal(list.body.activities.length, 1);

    const photoRes = await api('/api/workouts/log-from-photo', {
      method: 'POST',
      body: JSON.stringify({
        image_base64: Buffer.from('fake-workout-screenshot').toString('base64'),
        image_mime_type: 'image/jpeg',
        effort_level: 'hard',
        feeling_notes: 'Buen entreno',
      }),
    });
    assert.equal(photoRes.status, 201);
    assert.ok(photoRes.body.session.id);
    assert.ok(Array.isArray(photoRes.body.extracted.exercises));
  });

  it('automatically saves a breakfast meal in Hoy when mentioned in Coach AI chat', async () => {
    const before = await api('/api/meals');
    const countBefore = before.body.meals.length;

    const chatRes = await api('/api/chat/send', {
      method: 'POST',
      body: JSON.stringify({ message: 'en la mañana comi dos panes con palta y huevo' }),
    });
    assert.equal(chatRes.status, 201);
    assert.ok(chatRes.body.autoLogged);
    assert.equal(chatRes.body.autoLogged.meals.length, 1);
    assert.equal(chatRes.body.autoLogged.meals[0].meal_type, 'breakfast');

    const after = await api('/api/meals');
    assert.equal(after.body.meals.length, countBefore + 1);
    assert.equal(after.body.meals[0].meal_type, 'breakfast');
  });

  it('computes 7-day real progress analytics from meals + workouts and generates Gemini insight', async () => {
    const anRes = await api('/api/profile/analytics');
    assert.equal(anRes.status, 200);
    assert.equal(anRes.body.analytics.days.length, 7);
    assert.ok(anRes.body.analytics.summary.logged_days_count >= 1);
    assert.ok(anRes.body.analytics.summary.workouts_count_7d >= 1);
    assert.ok(anRes.body.analytics.summary.exercise_kcal_7d > 0);
    assert.equal(anRes.body.analytics.summary.cycling_km_7d, 48);

    const insRes = await api('/api/profile/progress-insight', { method: 'POST' });
    assert.equal(insRes.status, 200);
    assert.ok(insRes.body.insight.headline.length > 5);
    assert.ok(Array.isArray(insRes.body.insight.action_items));
  });
});
