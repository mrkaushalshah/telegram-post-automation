import http from 'http';
import { CONFIG, validateConfig } from './config.js';
import { connectDb } from './db.js';
import { TelegramBotService } from './services/telegram.js';

async function main() {
  console.log('==================================================');
  console.log('🚀 Starting LinkedIn Post Automation Pipeline');
  console.log('==================================================');

  // 1. Validate environment configuration
  validateConfig();

  // 2. Connect to Database (MongoDB with file-based fallback)
  await connectDb();

  // 3. Initialize and Start Telegram Bot
  const botService = new TelegramBotService();
  await botService.init();

  // 4. If default Telegram Chat ID is configured in env, start the cron job
  if (CONFIG.TELEGRAM_CHAT_ID && CONFIG.TELEGRAM_CHAT_ID !== 'your_chat_id_here') {
    botService.startCronJob(CONFIG.TELEGRAM_CHAT_ID);
  } else {
    console.log('[Cron] No TELEGRAM_CHAT_ID configured in .env. Cron job will start automatically when you send /start to the bot.');
  }

  // 5. Create a simple native HTTP server for health checks / port-binding requirements on cloud platforms
  const server = http.createServer((req, res) => {
    if (req.url === '/health' || req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'UP', timestamp: new Date().toISOString() }));
    } else {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not Found' }));
    }
  });

  server.listen(CONFIG.PORT, () => {
    console.log(`[HTTP] Health check server listening on port ${CONFIG.PORT}`);
  });

  // Graceful shutdown handling
  const shutdown = () => {
    console.log('[System] Shutting down health check server...');
    server.close(() => {
      console.log('[System] Server closed. Exit.');
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((err) => {
  console.error('[Fatal Error] Application failed to start:', err);
  process.exit(1);
});
