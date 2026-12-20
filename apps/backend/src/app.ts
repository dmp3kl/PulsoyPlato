import cors from 'cors';
import express from 'express';
import { config, isGeminiConfigured } from './config.ts';
import { authRouter } from './routes/auth.ts';
import { chatRouter } from './routes/chat.ts';
import { mealsRouter } from './routes/meals.ts';
import { profileRouter } from './routes/profile.ts';
import { workoutsRouter } from './routes/workouts.ts';

export function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'kairofit-backend',
      geminiConfigured: isGeminiConfigured(),
      geminiModel: config.geminiModel,
      allowDevAuth: config.allowDevAuth,
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/profile', profileRouter);
  app.use('/api/meals', mealsRouter);
  app.use('/api/workouts', workoutsRouter);
  app.use('/api/chat', chatRouter);

  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[Backend Error]', err);
    res.status(500).json({ error: 'Error interno del servidor.' });
  });

  return app;
}
