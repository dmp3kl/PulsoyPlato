import { createApp } from './app.ts';
import { config, isGeminiConfigured } from './config.ts';
import { initDatabase } from './db/database.ts';

initDatabase(config.databasePath);

const app = createApp();

app.listen(config.port, '0.0.0.0', () => {
  console.log(`\n🚀 KairoFit Backend escuchando en http://0.0.0.0:${config.port}`);
  console.log(`   • Gemini API: ${isGeminiConfigured() ? `ACTIVO (${config.geminiModel})` : 'MODO DEMO (agrega GEMINI_API_KEY en apps/backend/.env)'}`);
  console.log(`   • Google Sign-In Demo: ${config.allowDevAuth ? 'HABILITADO' : 'SOLO OAUTH REAL'}`);
  console.log(`   • Base de datos SQLite: ${config.databasePath}\n`);
});
