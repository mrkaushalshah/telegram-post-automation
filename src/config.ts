import dotenv from 'dotenv';
import path from 'path';

// Load environment variables
dotenv.config();

export const CONFIG = {
  PORT: process.env.PORT ? parseInt(process.env.PORT, 10) : 3000,
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN || '',
  TELEGRAM_API_ROOT: process.env.TELEGRAM_API_ROOT || 'https://api.telegram.org',
  TELEGRAM_PROXY: process.env.TELEGRAM_PROXY || process.env.HTTPS_PROXY || process.env.HTTP_PROXY || '',
  NVIDIA_NIM_API_KEY: process.env.NVIDIA_NIM_API_KEY || '',
  LINKEDIN_ACCESS_TOKEN: process.env.LINKEDIN_ACCESS_TOKEN || '',
  LINKEDIN_PERSON_URN: process.env.LINKEDIN_PERSON_URN || '',
  MONGO_URI: process.env.MONGO_URI || 'mongodb://localhost:27017/post_automation',
  TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID || '',
  AI_API_KEY: process.env.AI_API_KEY || '',
  ENABLE_IMAGE_GENERATION: process.env.ENABLE_IMAGE_GENERATION !== 'false',
  
  // Customizable defaults
  LLM_MODEL: process.env.LLM_MODEL || 'meta/llama-3.1-70b-instruct',
  NVIDIA_LLM_URL: 'https://integrate.api.nvidia.com/v1',
  NVIDIA_IMAGE_URL: 'https://ai.api.nvidia.com/v1/genai/black-forest-labs/flux.1-schnell',
  
  // Cron schedule for automatic daily post generation (default: 9:00 AM)
  CRON_SCHEDULE: process.env.CRON_SCHEDULE || '0 9 * * *',
  
  // Local downloads folder for generated images
  TEMP_DIR: path.join(process.cwd(), 'temp')
};

// Validate required config and log warnings
export function validateConfig() {
  const missing: string[] = [];
  if (!CONFIG.TELEGRAM_BOT_TOKEN || CONFIG.TELEGRAM_BOT_TOKEN === 'your_bot_token_here') {
    missing.push('TELEGRAM_BOT_TOKEN');
  }
  
  // Need at least one LLM API key
  const hasNvidia = CONFIG.NVIDIA_NIM_API_KEY && CONFIG.NVIDIA_NIM_API_KEY !== 'your_nvidia_api_key_here';
  const hasOpenAI = CONFIG.AI_API_KEY && CONFIG.AI_API_KEY !== '';
  if (!hasNvidia && !hasOpenAI) {
    missing.push('NVIDIA_NIM_API_KEY or AI_API_KEY');
  }

  if (!CONFIG.LINKEDIN_ACCESS_TOKEN || CONFIG.LINKEDIN_ACCESS_TOKEN === 'your_linkedin_token_here') {
    missing.push('LINKEDIN_ACCESS_TOKEN');
  }
  if (!CONFIG.LINKEDIN_PERSON_URN || CONFIG.LINKEDIN_PERSON_URN === 'urn:li:person:YOUR_ID_HERE') {
    missing.push('LINKEDIN_PERSON_URN');
  }

  if (missing.length > 0) {
    console.warn(`[Config Warning] The following essential configuration variables are missing or default in .env: ${missing.join(', ')}.`);
    console.warn('[Config Warning] The application will start, but features depending on these APIs will fail.');
  } else {
    console.log('[Config] All required environment variables are set.');
  }
}
