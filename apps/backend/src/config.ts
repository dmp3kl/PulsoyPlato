import 'dotenv/config';

export const config = {
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: process.env.JWT_SECRET || 'kairofit-dev-jwt-secret-change-me',
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
  googleClientIds: (process.env.GOOGLE_CLIENT_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  allowDevAuth: (process.env.ALLOW_DEV_AUTH ?? 'true').toLowerCase() !== 'false',
  databasePath: process.env.DATABASE_PATH || './data/kairofit.db',
};

export const isGeminiConfigured = (): boolean => config.geminiApiKey.length > 0;
