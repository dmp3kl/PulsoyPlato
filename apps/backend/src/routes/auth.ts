import { Router } from 'express';
import { z } from 'zod';
import { config, isGeminiConfigured } from '../config.ts';
import { queryOne, type ProfileRecord } from '../db/database.ts';
import { requireAuth, signSessionToken, type AuthenticatedRequest } from '../middleware/auth.ts';
import { upsertUserWithProfile, verifyGoogleCredentials } from '../services/googleAuth.ts';

export const authRouter = Router();

const googleAuthSchema = z.object({
  idToken: z.string().min(10).optional(),
  accessToken: z.string().min(10).optional(),
});

authRouter.post('/google', async (req, res) => {
  const parsed = googleAuthSchema.safeParse(req.body);
  if (!parsed.success || (!parsed.data.idToken && !parsed.data.accessToken)) {
    res.status(400).json({ error: 'Se requiere idToken o accessToken de Google.' });
    return;
  }

  try {
    const identity = await verifyGoogleCredentials(parsed.data);
    const { user, profile } = upsertUserWithProfile(identity);
    const token = signSessionToken(user);

    res.json({
      token,
      user,
      profile,
      aiConfigured: isGeminiConfigured(),
      geminiModel: config.geminiModel,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Error al verificar Google Sign-In.';
    res.status(401).json({ error: message });
  }
});

const demoAuthSchema = z.object({
  email: z.string().email().optional(),
  name: z.string().min(1).max(80).optional(),
});

authRouter.post('/demo', (req, res) => {
  if (!config.allowDevAuth) {
    res.status(403).json({ error: 'El modo demo está deshabilitado en este servidor.' });
    return;
  }

  const parsed = demoAuthSchema.safeParse(req.body ?? {});
  const email = parsed.success && parsed.data.email ? parsed.data.email : 'usuario.demo@gmail.com';
  const name = parsed.success && parsed.data.name ? parsed.data.name : 'Sebastián (Demo Google)';

  const { user, profile } = upsertUserWithProfile({
    googleSub: `demo:${email.toLowerCase()}`,
    email,
    name,
    avatarUrl: null,
  });

  const token = signSessionToken(user);
  res.json({
    token,
    user,
    profile,
    aiConfigured: isGeminiConfigured(),
    geminiModel: config.geminiModel,
    isDemo: true,
  });
});

authRouter.get('/me', requireAuth, (req: AuthenticatedRequest, res) => {
  const profile = queryOne<ProfileRecord>('SELECT * FROM profiles WHERE user_id = ?', req.user!.id)!;

  res.json({
    user: req.user,
    profile,
    aiConfigured: isGeminiConfigured(),
    geminiModel: config.geminiModel,
  });
});
