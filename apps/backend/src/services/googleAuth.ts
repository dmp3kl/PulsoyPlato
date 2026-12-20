import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import { config } from '../config.ts';
import { getDb, queryOne, type ProfileRecord, type UserRecord } from '../db/database.ts';
import { calculateMacroTargets } from './nutrition.ts';

export interface GoogleIdentity {
  googleSub: string;
  email: string;
  name: string;
  avatarUrl: string | null;
}

const oauthClient = new OAuth2Client();

export async function verifyGoogleCredentials(params: {
  idToken?: string;
  accessToken?: string;
}): Promise<GoogleIdentity> {
  if (params.idToken) {
    const ticket = await oauthClient.verifyIdToken({
      idToken: params.idToken,
      audience: config.googleClientIds.length > 0 ? config.googleClientIds : undefined,
    });
    const payload = ticket.getPayload();
    if (!payload || !payload.sub || !payload.email) {
      throw new Error('Token de Google inválido: faltan datos de identidad.');
    }
    return {
      googleSub: payload.sub,
      email: payload.email,
      name: payload.name || payload.email.split('@')[0],
      avatarUrl: payload.picture ?? null,
    };
  }

  if (params.accessToken) {
    const resp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${params.accessToken}` },
    });
    if (!resp.ok) {
      throw new Error('No se pudo validar el token de acceso de Google.');
    }
    const info = (await resp.json()) as {
      sub?: string;
      email?: string;
      name?: string;
      picture?: string;
    };
    if (!info.sub || !info.email) {
      throw new Error('Respuesta de Google incompleta.');
    }
    return {
      googleSub: info.sub,
      email: info.email,
      name: info.name || info.email.split('@')[0],
      avatarUrl: info.picture ?? null,
    };
  }

  throw new Error('Debes enviar idToken o accessToken de Google.');
}

export function upsertUserWithProfile(identity: GoogleIdentity): {
  user: UserRecord;
  profile: ProfileRecord;
} {
  const db = getDb();
  const now = new Date().toISOString();

  let user = queryOne<UserRecord>(
    'SELECT id, google_sub, email, name, avatar_url, created_at FROM users WHERE google_sub = ?',
    identity.googleSub,
  );

  if (!user) {
    const id = crypto.randomUUID();
    db.prepare(
      'INSERT INTO users (id, google_sub, email, name, avatar_url, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, identity.googleSub, identity.email, identity.name, identity.avatarUrl, now);

    user = {
      id,
      google_sub: identity.googleSub,
      email: identity.email,
      name: identity.name,
      avatar_url: identity.avatarUrl,
      created_at: now,
    };
  } else {
    db.prepare('UPDATE users SET name = ?, email = ?, avatar_url = ? WHERE id = ?').run(
      identity.name,
      identity.email,
      identity.avatarUrl,
      user.id,
    );
    user = { ...user, name: identity.name, email: identity.email, avatar_url: identity.avatarUrl };
  }

  let profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', user.id);

  if (!profile) {
    const defaults = calculateMacroTargets({
      age: 28,
      sex: 'male',
      height_cm: 175,
      weight_kg: 78,
      goal: 'lose_fat',
      activity_level: 'moderate',
    });

    db.prepare(
      `INSERT INTO profiles (
        user_id, age, sex, height_cm, weight_kg, target_weight_kg,
        goal, activity_level, training_days_per_week, equipment,
        diet_preferences, allergies, daily_calories, protein_g, carbs_g, fat_g,
        onboarding_completed, updated_at
      ) VALUES (?, 28, 'male', 175, 78, 74, 'lose_fat', 'moderate', 4, 'gym', 'Omnívora equilibrada', 'Ninguna', ?, ?, ?, ?, 0, ?)`,
    ).run(
      user.id,
      defaults.daily_calories,
      defaults.protein_g,
      defaults.carbs_g,
      defaults.fat_g,
      now,
    );

    profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', user.id)!;
  }

  return { user, profile };
}
