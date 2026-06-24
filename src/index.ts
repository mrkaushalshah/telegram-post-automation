import { startApiServer } from './services/apiServer.js';
import { CONFIG, validateConfig } from './config.js';
import { connectDb } from './db.js';
import { TelegramBotService } from './services/telegram.js';
import cron from 'node-cron';
import { QueueRunner } from './services/queueRunner.js';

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

  // 4b. Start the automated Queue Runner cron job
  const queueRunner = new QueueRunner();
  console.log(`[Queue Cron] Scheduling automated queue publishing: "${CONFIG.CRON_SCHEDULE}"`);
  cron.schedule(CONFIG.CRON_SCHEDULE, async () => {
    console.log('[Queue Cron] Triggering automated queue runner post generation and publication...');
    try {
      await queueRunner.processNextQueueItem();
    } catch (err) {
      console.error('[Queue Cron] Error running scheduled queue item:', err);
    }
  });

  // 5. Start the Express API and Static File Server
  startApiServer();
}

main().catch((err) => {
  console.error('[Fatal Error] Application failed to start:', err);
  process.exit(1);
});
