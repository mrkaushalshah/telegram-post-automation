import { Telegraf, Markup } from 'telegraf';
import cron from 'node-cron';
import { CONFIG } from '../config.js';
import { ScoutAgent } from '../agents/scout.js';
import { SynthesizerAgent } from '../agents/synthesizer.js';
import { ArtDirectorAgent } from '../agents/artDirector.js';
import { LinkedInService } from './linkedin.js';
import type { Session } from '../db.js';
import {
  createSession,
  getActiveSession,
  getSession,
  updateSession,
  closeSession
} from '../db.js';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export class TelegramBotService {
  private bot: Telegraf | null = null;
  private scout: ScoutAgent;
  private synthesizer: SynthesizerAgent;
  private artDirector: ArtDirectorAgent;
  private linkedin: LinkedInService;
  private defaultChatId: string | null = null;

  constructor() {
    this.scout = new ScoutAgent();
    this.synthesizer = new SynthesizerAgent();
    this.artDirector = new ArtDirectorAgent();
    this.linkedin = new LinkedInService();
  }

  /**
   * Initializes and starts the Telegram Bot.
   */
  async init(): Promise<void> {
    if (!CONFIG.TELEGRAM_BOT_TOKEN || CONFIG.TELEGRAM_BOT_TOKEN === 'your_bot_token_here') {
      console.warn('[Telegram Bot] TELEGRAM_BOT_TOKEN is not configured. Telegram bot service will not start.');
      return;
    }

    this.bot = new Telegraf(CONFIG.TELEGRAM_BOT_TOKEN);

    // Register handlers
    this.setupCommands();
    this.setupActions();
    this.setupMessageHandler();

    // Start bot
    try {
      console.log('[Telegram Bot] Starting Telegram bot polling...');
      this.bot.launch();
      console.log('[Telegram Bot] Bot is running.');
      
      // Enable graceful stop
      process.once('SIGINT', () => this.bot?.stop('SIGINT'));
      process.once('SIGTERM', () => this.bot?.stop('SIGTERM'));
    } catch (error) {
      console.error('[Telegram Bot] Failed to launch bot:', (error as Error).message);
    }
  }

  /**
   * Starts the cron job for scheduled daily post generation.
   */
  startCronJob(chatId: string): void {
    this.defaultChatId = chatId;
    console.log(`[Cron] Scheduling daily scout cron job: "${CONFIG.CRON_SCHEDULE}" to chatId: ${chatId}`);
    
    cron.schedule(CONFIG.CRON_SCHEDULE, async () => {
      console.log('[Cron] Triggering daily automated post draft...');
      try {
        await this.generateNewDraft(chatId);
      } catch (error) {
        console.error('[Cron] Daily draft generation failed:', error);
      }
    });
  }

  /**
   * Setup command handlers (/start, /generate, etc.)
   */
  private setupCommands(): void {
    if (!this.bot) return;

    this.bot.start((ctx) => {
      const chatId = ctx.chat.id.toString();
      this.defaultChatId = chatId;
      ctx.replyWithHTML(
        `👋 <b>Welcome to the LinkedIn Post Automation Bot!</b>\n\n` +
        `I am your conversational partner for writing and publishing LinkedIn posts.\n\n` +
        `ℹ️ <b>Here is how it works:</b>\n` +
        `1. Send /generate to scrape the web, draft a post, and generate a FLUX image.\n` +
        `2. I'll send you the draft post text and the image.\n` +
        `3. Reply directly in plain English to edit the text or change the image.\n` +
        `4. Click <b>Approve & Post</b> to publish it directly to your LinkedIn feed!\n\n` +
        `🔧 <b>Commands:</b>\n` +
        `/generate - Create a new trending draft\n` +
        `/active - View the current active draft\n` +
        `/cancel - Close and discard current active draft\n` +
        `/help - Show this help message\n\n` +
        `Your Chat ID is: <code>${chatId}</code> (Save this in your configs if needed)`
      );
    });

    this.bot.command('help', (ctx) => {
      ctx.replyWithHTML(
        `🔧 <b>Available Commands:</b>\n` +
        `/generate - Scrapes feeds, drafts a post, and generates an image.\n` +
        `/active - Displays the details of the active draft session.\n` +
        `/cancel - Cancels the active draft and allows starting a new one.\n\n` +
        `💬 To refine a draft, simply reply with text (e.g. "make it shorter", "no emojis").`
      );
    });

    this.bot.command('generate', async (ctx) => {
      const chatId = ctx.chat.id.toString();
      ctx.reply('🔍 Scouting the web for trending tech/AI/SaaS news... Please wait.');
      try {
        await this.generateNewDraft(chatId);
      } catch (error) {
        console.error('[Telegram Bot] Generate command failed:', error);
        ctx.reply(`❌ Failed to generate draft: ${(error as Error).message}`);
      }
    });

    this.bot.command('active', async (ctx) => {
      const chatId = ctx.chat.id.toString();
      const active = await getActiveSession(chatId);
      if (!active) {
        return ctx.reply('No active draft session. Type /generate to start a new one.');
      }

      await ctx.reply('Send current active draft details...');
      await this.sendDraftToUser(chatId, active);
    });

    this.bot.command('cancel', async (ctx) => {
      const chatId = ctx.chat.id.toString();
      const active = await getActiveSession(chatId);
      if (!active) {
        return ctx.reply('No active draft session to cancel.');
      }

      await closeSession(chatId);
      ctx.reply('❌ Active draft session has been discarded.');
    });
  }

  /**
   * Setup callback query actions (Approve, Regen Image, Cancel)
   */
  private setupActions(): void {
    if (!this.bot) return;

    // Approve & Post Action
    this.bot.action(/^approve:(.+)$/, async (ctx) => {
      const sessionId = ctx.match[1];
      if (!sessionId) return ctx.reply('Invalid session.');

      await ctx.answerCbQuery('Publishing to LinkedIn...');
      await ctx.reply('🚀 Publishing post to LinkedIn... Please hold.');

      try {
        const session = await getSession(sessionId);
        if (!session) {
          return ctx.reply('Draft session not found.');
        }

        if (session.status !== 'pending') {
          return ctx.reply(`This draft has already been ${session.status}.`);
        }

        // Hit LinkedIn service
        const postUrl = await this.linkedin.publishPost(session.currentText, session.currentImageBase64);
        
        // Update session
        await updateSession(sessionId, { status: 'approved' });
        await closeSession(session.chatId);

        await ctx.replyWithHTML(
          `🎉 <b>Success!</b> Your post has been published to LinkedIn.\n\n` +
          `🔗 <b>Live Post:</b> <a href="${postUrl}">${postUrl}</a>`
        );
      } catch (error) {
        console.error('[Telegram Bot] Failed to publish post:', error);
        await ctx.reply(`❌ Publishing failed: ${(error as Error).message}\n\nPlease try again or check your LinkedIn API token.`);
      }
    });

    // Regenerate Image Action
    this.bot.action(/^regen_image:(.+)$/, async (ctx) => {
      const sessionId = ctx.match[1];
      if (!sessionId) return ctx.reply('Invalid session.');

      await ctx.answerCbQuery('Regenerating image...');
      await ctx.reply('🎨 Contacting FLUX.1-schnell to generate a new image... (usually takes ~5s)');

      try {
        const session = await getSession(sessionId);
        if (!session) {
          return ctx.reply('Draft session not found.');
        }

        // Generate new image
        const newImageBase64 = await this.artDirector.generateImage(session.currentImagePrompt);
        
        // Save image to DB
        await updateSession(sessionId, { currentImageBase64: newImageBase64 });
        
        // Fetch updated session
        const updatedSession = await getSession(sessionId);
        if (updatedSession) {
          await this.sendDraftToUser(session.chatId, updatedSession);
        }
      } catch (error) {
        console.error('[Telegram Bot] Image regeneration failed:', error);
        await ctx.reply(`❌ Image regeneration failed: ${(error as Error).message}`);
      }
    });

    // Cancel Action
    this.bot.action(/^cancel:(.+)$/, async (ctx) => {
      const sessionId = ctx.match[1];
      if (!sessionId) return ctx.reply('Invalid session.');

      await ctx.answerCbQuery('Cancelling draft...');
      const session = await getSession(sessionId);
      if (session) {
        await closeSession(session.chatId);
      }
      await ctx.reply('❌ Draft has been discarded.');
    });
  }

  /**
   * Setup plain English critique message handler
   */
  private setupMessageHandler(): void {
    if (!this.bot) return;

    this.bot.on('text', async (ctx) => {
      const chatId = ctx.chat.id.toString();
      const active = await getActiveSession(chatId);

      // If no active session, ignore text or reply with help
      if (!active) {
        return ctx.reply('No active draft session. Type /generate to start a new one.');
      }

      const critique = ctx.message.text.trim();
      
      // Ignore command inputs
      if (critique.startsWith('/')) return;

      await ctx.reply('🔄 Analyzing your instructions and refining the draft...');

      try {
        // 1. Refine text and prompt using LLM Synthesizer
        const history = active.history || [];
        const result = await this.synthesizer.refineDraft(
          active.currentText,
          active.currentImagePrompt,
          critique,
          history
        );

        // Update history
        const updatedHistory = [
          ...history,
          { role: 'user' as const, text: critique },
          { role: 'assistant' as const, text: `Post: ${result.postText}\nPrompt: ${result.imagePrompt}` }
        ];

        // 2. Determine if image needs to be regenerated
        // If image prompt changed, generate a new image
        let imageBase64 = active.currentImageBase64;
        const promptChanged = result.imagePrompt.toLowerCase().trim() !== active.currentImagePrompt.toLowerCase().trim();

        if (promptChanged || critique.toLowerCase().includes('image') || critique.toLowerCase().includes('picture') || critique.toLowerCase().includes('visual')) {
          await ctx.reply('🎨 Regenerating the image based on the refined prompt...');
          try {
            imageBase64 = await this.artDirector.generateImage(result.imagePrompt);
          } catch (imgErr) {
            console.error('[Telegram Bot] Image regeneration during refinement failed:', imgErr);
            await ctx.reply('⚠️ Image generation failed. Keeping the previous image.');
          }
        }

        // 3. Update active session state
        await updateSession(active.id, {
          currentText: result.postText,
          currentImagePrompt: result.imagePrompt,
          currentImageBase64: imageBase64,
          history: updatedHistory
        });

        // 4. Send updated draft to user
        const updatedSession = await getSession(active.id);
        if (updatedSession) {
          await this.sendDraftToUser(chatId, updatedSession);
        }
      } catch (error) {
        console.error('[Telegram Bot] Draft refinement failed:', error);
        await ctx.reply(`❌ Failed to refine draft: ${(error as Error).message}`);
      }
    });
  }

  /**
   * Business Logic: Orchestrate news scouting -> synthesis -> image generation -> send draft
   */
  private async generateNewDraft(chatId: string): Promise<void> {
    // 1. Scout RSS feeds
    const articles = await this.scout.scoutTrendingNews();
    const formattedNews = this.scout.formatArticlesForLLM(articles);

    // 2. Synthesize draft post + image prompt
    if (this.bot) {
      await this.bot.telegram.sendMessage(chatId, '🤖 Synthesizing LinkedIn post and visual concept...');
    }
    const draft = await this.synthesizer.generateDraft(formattedNews);

    // 3. Generate visual using FLUX
    if (this.bot) {
      await this.bot.telegram.sendMessage(chatId, '🎨 Generating image using FLUX.1-schnell...');
    }
    const imageBase64 = await this.artDirector.generateImage(draft.imagePrompt);

    // 4. Store in database
    const session = await createSession(chatId, draft.postText, draft.imagePrompt, imageBase64);

    // 5. Send to user
    await this.sendDraftToUser(chatId, session);
  }

  /**
   * Helper to send draft text, image, and inline buttons to user.
   */
  private async sendDraftToUser(chatId: string, session: Session): Promise<void> {
    if (!this.bot) return;

    try {
      // 1. Send the image first
      const imageBuffer = Buffer.from(session.currentImageBase64, 'base64');
      await this.bot.telegram.sendPhoto(chatId, { source: imageBuffer });

      // 2. Send the text separately to avoid caption length limitations (1024 chars max for caption)
      const captionText = 
        `📝 <b>DRAFT LINKEDIN POST:</b>\n\n` +
        `${escapeHtml(session.currentText)}\n\n` +
        `🎨 <b>IMAGE PROMPT:</b>\n` +
        `<i>"${escapeHtml(session.currentImagePrompt)}"</i>`;

      // Create inline buttons
      const keyboard = Markup.inlineKeyboard([
        [
          Markup.button.callback('✅ Approve & Post', `approve:${session.id}`),
          Markup.button.callback('🔄 Regen Image', `regen_image:${session.id}`)
        ],
        [
          Markup.button.callback('❌ Cancel Draft', `cancel:${session.id}`)
        ]
      ]);

      await this.bot.telegram.sendMessage(chatId, captionText, {
        parse_mode: 'HTML',
        ...keyboard
      });
    } catch (error) {
      console.error('[Telegram Bot] Failed to send draft to user:', error);
      // Fallback: send text only in case image formatting failed
      await this.bot.telegram.sendMessage(
        chatId, 
        `⚠️ Failed to send image. Here is the draft post text:\n\n${session.currentText}`,
        Markup.inlineKeyboard([
          Markup.button.callback('✅ Approve & Post', `approve:${session.id}`),
          Markup.button.callback('❌ Cancel Draft', `cancel:${session.id}`)
        ])
      );
    }
  }
}
