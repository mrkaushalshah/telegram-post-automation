import { Telegraf, Markup } from 'telegraf';
import cron from 'node-cron';
import { CONFIG } from '../config.js';
import { ScoutAgent } from '../agents/scout.js';
import type { Article } from '../agents/scout.js';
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
  private articleCache: Map<string, Article[]> = new Map();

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

    const options: any = {
      telegram: {}
    };

    if (CONFIG.TELEGRAM_API_ROOT) {
      options.telegram.apiRoot = CONFIG.TELEGRAM_API_ROOT;
    }

    if (CONFIG.TELEGRAM_PROXY) {
      console.log(`[Telegram Bot] Configuring proxy agent: ${CONFIG.TELEGRAM_PROXY}`);
      try {
        const { HttpsProxyAgent } = await import('https-proxy-agent');
        options.telegram.agent = new HttpsProxyAgent(CONFIG.TELEGRAM_PROXY);
      } catch (err: any) {
        console.error('[Telegram Bot] Failed to load https-proxy-agent library:', err.message);
      }
    }

    this.bot = new Telegraf(CONFIG.TELEGRAM_BOT_TOKEN, options);

    // Register handlers
    this.setupCommands();
    this.setupActions();
    this.setupMessageHandler();

    // Start bot
    try {
      console.log('[Telegram Bot] Starting Telegram bot polling...');
      this.bot.launch().catch(error => {
        console.error('[Telegram Bot] Asynchronous launch failed (Telegram API is likely blocked or unreachable):', error.message);
      });
      console.log('[Telegram Bot] Bot polling request initiated.');
      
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
      const text = ctx.message.text.trim();
      const match = text.match(/^\/generate\s+(.+)$/i);
      const customTopic = match ? match[1]?.trim() : '';

      if (customTopic) {
        ctx.reply(`🤖 Generating draft post for custom topic: "${customTopic}"...`);
        try {
          await this.generateCustomDraft(chatId, customTopic);
        } catch (error) {
          console.error('[Telegram Bot] Custom topic generation failed:', error);
          ctx.reply(`❌ Failed to generate draft: ${(error as Error).message}`);
        }
      } else {
        ctx.reply('🔍 Scouting the web for trending tech/AI/SaaS news... Please wait.');
        try {
          await this.scoutAndPresentTopics(chatId);
        } catch (error) {
          console.error('[Telegram Bot] Scout and present failed:', error);
          ctx.reply(`❌ Failed to retrieve trending topics: ${(error as Error).message}`);
        }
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

  private setupActions(): void {
    if (!this.bot) return;

    // Select Article Action
    this.bot.action(/^select_article:(.+)$/, async (ctx) => {
      const index = parseInt(ctx.match[1] || '', 10);
      const chatId = ctx.chat?.id.toString();
      if (!chatId) return;

      const articles = this.articleCache.get(chatId);
      if (!articles || !articles[index]) {
        await ctx.answerCbQuery('Cache expired.');
        return ctx.reply('⚠️ News cache expired or invalid. Please type /generate to fetch the latest topics again.');
      }

      const selected = articles[index]!;
      await ctx.answerCbQuery(`Selected option ${index + 1}`);
      await ctx.reply(`🤖 Selected Topic:\n<b>${escapeHtml(selected.title)}</b>\n(Source: ${escapeHtml(selected.source)})\n\nGenerating draft post...`);

      try {
        await this.generateDraftFromArticle(chatId, selected);
      } catch (error) {
        console.error('[Telegram Bot] Article generation failed:', error);
        await ctx.reply(`❌ Failed to generate post: ${(error as Error).message}`);
      }
    });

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

      if (!CONFIG.ENABLE_IMAGE_GENERATION) {
        await ctx.answerCbQuery('Image generation is disabled.');
        return ctx.reply('⚠️ Image generation is currently disabled in your configuration.');
      }

      await ctx.answerCbQuery('Regenerating image...');
      await ctx.reply('🎨 Contacting FLUX.1-schnell to generate a new image... (usually takes ~5s)');

      try {
        const session = await getSession(sessionId);
        if (!session) {
          return ctx.reply('Draft session not found.');
        }

        // Generate new image
        const newImageBase64 = await this.artDirector.generateImage(session.currentImagePrompt);
        
        // Save image locally
        if (newImageBase64) {
          const filename = `regen_${session.id}_${Date.now()}.png`;
          const localPath = this.artDirector.saveImageToFile(newImageBase64, filename);
          console.log(`[Telegram Bot] Saved regenerated image locally to: ${localPath}`);
        }
        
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
        // If image prompt changed and image gen is enabled, generate a new image
        let imageBase64 = active.currentImageBase64;
        const promptChanged = result.imagePrompt.toLowerCase().trim() !== active.currentImagePrompt.toLowerCase().trim();

        if (CONFIG.ENABLE_IMAGE_GENERATION && (promptChanged || critique.toLowerCase().includes('image') || critique.toLowerCase().includes('picture') || critique.toLowerCase().includes('visual'))) {
          await ctx.reply('🎨 Regenerating the image based on the refined prompt...');
          try {
            imageBase64 = await this.artDirector.generateImage(result.imagePrompt);
            // Save image locally
            if (imageBase64) {
              const filename = `refine_${active.id}_${Date.now()}.png`;
              const localPath = this.artDirector.saveImageToFile(imageBase64, filename);
              console.log(`[Telegram Bot] Saved refined image locally to: ${localPath}`);
            }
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
          history: updatedHistory,
          hookType: result.hookType || active.hookType,
          ctaType: result.ctaType || active.ctaType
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
   * Used as the automated daily Cron fallback. Picks the first trending article automatically.
   */
  private async generateNewDraft(chatId: string): Promise<void> {
    const articles = await this.scout.scoutTrendingNews();
    if (articles.length === 0) {
      throw new Error('No articles found in feeds.');
    }
    const topArticle = articles[0]!;
    await this.generateDraftFromArticle(chatId, topArticle);
  }

  /**
   * Scout latest tech feeds and present a list of topics with numbered buttons to choose from.
   */
  private async scoutAndPresentTopics(chatId: string): Promise<void> {
    if (!this.bot) return;

    const articles = await this.scout.scoutTrendingNews();
    if (articles.length === 0) {
      throw new Error('No articles found in RSS feeds.');
    }

    // Cache the top 6 articles for this user session
    const topArticles = articles.slice(0, 6);
    this.articleCache.set(chatId, topArticles);

    let messageText = `📰 <b>TODAY'S TRENDING TOPICS:</b>\n\n`;
    const buttons: any[] = [];

    topArticles.forEach((art, idx) => {
      const num = idx + 1;
      const pubDateFormatted = art.pubDate ? new Date(art.pubDate).toLocaleString() : 'N/A';
      messageText += `${num}️⃣ <b>${escapeHtml(art.title)}</b>\n`;
      messageText += `   • <i>Source:</i> ${escapeHtml(art.source)}\n`;
      messageText += `   • <i>Published:</i> ${escapeHtml(pubDateFormatted)}\n\n`;

      buttons.push(Markup.button.callback(`${num}`, `select_article:${idx}`));
    });

    messageText += `👉 <i>Click a button below to generate a draft post, or type /generate followed by your own topic (e.g. <code>/generate React 19 features</code>) to write a custom post!</i>`;

    // Arrange buttons in rows of 3
    const keyboardRows: any[][] = [];
    for (let i = 0; i < buttons.length; i += 3) {
      keyboardRows.push(buttons.slice(i, i + 3));
    }

    await this.bot.telegram.sendMessage(chatId, messageText, {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard(keyboardRows)
    });
  }

  /**
   * Generate draft post based on a specific RSS article.
   */
  private async generateDraftFromArticle(chatId: string, article: Article): Promise<void> {
    const contentContext = `Article Source: ${article.source}
Title: ${article.title}
Link: ${article.link}
Summary: ${article.contentSnippet || 'N/A'}`;

    if (this.bot) {
      await this.bot.telegram.sendMessage(chatId, '🤖 Synthesizing LinkedIn post and visual concept...');
    }
    const draft = await this.synthesizer.generateDraft(contentContext);

    // Call Art Director to generate prompt using the new template
    const firstLine = draft.postText.split('\n')[0] || '';
    const storySummary = article.contentSnippet || article.title;
    
    if (CONFIG.ENABLE_IMAGE_GENERATION) {
      if (this.bot) {
        await this.bot.telegram.sendMessage(chatId, '🎨 Designing custom image prompt...');
      }
      try {
        draft.imagePrompt = await this.artDirector.generatePrompt(storySummary, firstLine);
      } catch (err) {
        console.error('[Telegram Bot] Failed to generate custom image prompt:', err);
      }
    }

    let imageBase64 = '';
    if (CONFIG.ENABLE_IMAGE_GENERATION) {
      if (this.bot) {
        await this.bot.telegram.sendMessage(chatId, '🎨 Generating image using FLUX.1-schnell...');
      }
      try {
        imageBase64 = await this.artDirector.generateImage(draft.imagePrompt);
        // Save image locally
        if (imageBase64) {
          const filename = `draft_${Date.now()}.png`;
          const localPath = this.artDirector.saveImageToFile(imageBase64, filename);
          console.log(`[Telegram Bot] Saved draft image locally to: ${localPath}`);
        }
      } catch (imgErr) {
        console.error('[Telegram Bot] Image generation failed:', imgErr);
      }
    }

    const session = await createSession(
      chatId,
      draft.postText,
      draft.imagePrompt,
      imageBase64,
      article.source,
      article.link,
      article.pubDate,
      draft.hookType,
      draft.ctaType
    );

    await this.sendDraftToUser(chatId, session);
  }

  /**
   * Generate draft post based on a custom user topic.
   */
  private async generateCustomDraft(chatId: string, customTopic: string): Promise<void> {
    const customContext = `The user requested a custom topic: "${customTopic}". Write a high-impact LinkedIn post covering this exact topic.`;
    
    if (this.bot) {
      await this.bot.telegram.sendMessage(chatId, '🤖 Synthesizing LinkedIn post and visual concept...');
    }
    const draft = await this.synthesizer.generateDraft(customContext);

    // Call Art Director to generate prompt using the new template
    const firstLine = draft.postText.split('\n')[0] || '';
    if (CONFIG.ENABLE_IMAGE_GENERATION) {
      if (this.bot) {
        await this.bot.telegram.sendMessage(chatId, '🎨 Designing custom image prompt...');
      }
      try {
        draft.imagePrompt = await this.artDirector.generatePrompt(customTopic, firstLine);
      } catch (err) {
        console.error('[Telegram Bot] Failed to generate custom image prompt:', err);
      }
    }

    let imageBase64 = '';
    if (CONFIG.ENABLE_IMAGE_GENERATION) {
      if (this.bot) {
        await this.bot.telegram.sendMessage(chatId, '🎨 Generating image using FLUX.1-schnell...');
      }
      try {
        imageBase64 = await this.artDirector.generateImage(draft.imagePrompt);
        // Save image locally
        if (imageBase64) {
          const filename = `custom_${Date.now()}.png`;
          const localPath = this.artDirector.saveImageToFile(imageBase64, filename);
          console.log(`[Telegram Bot] Saved custom topic image locally to: ${localPath}`);
        }
      } catch (imgErr) {
        console.error('[Telegram Bot] Image generation failed:', imgErr);
      }
    }

    const session = await createSession(
      chatId,
      draft.postText,
      draft.imagePrompt,
      imageBase64,
      'User Custom Topic',
      customTopic,
      new Date().toUTCString(),
      draft.hookType,
      draft.ctaType
    );

    await this.sendDraftToUser(chatId, session);
  }

  /**
   * Helper to send draft text, metadata, image, and inline buttons to user.
   */
  private async sendDraftToUser(chatId: string, session: Session): Promise<void> {
    if (!this.bot) return;

    try {
      const showImage = CONFIG.ENABLE_IMAGE_GENERATION && session.currentImageBase64 && session.currentImageBase64.trim() !== '';

      // Build message text with metadata header
      let captionText = `📝 <b>DRAFT LINKEDIN POST:</b>\n\n${escapeHtml(session.currentText)}`;
      
      // Append Source Info
      captionText += `\n\n📰 <b>SOURCE INFO:</b>\n`;
      if (session.sourceName === 'User Custom Topic') {
        captionText += `• <i>Source:</i> User Custom Topic\n`;
        captionText += `• <i>Topic:</i> "${escapeHtml(session.sourceUrl || '')}"\n`;
      } else {
        captionText += `• <i>Source:</i> ${escapeHtml(session.sourceName || 'Unknown RSS Feed')}\n`;
        if (session.sourceUrl) {
          captionText += `• <i>Original Article:</i> <a href="${escapeHtml(session.sourceUrl)}">Link</a>\n`;
        }
      }

      if (session.sourcePubDate) {
        const dateFormatted = new Date(session.sourcePubDate).toLocaleString();
        captionText += `• <i>Published:</i> ${escapeHtml(dateFormatted)}\n`;
      }
      
      captionText += `• <i>Draft Created:</i> ${escapeHtml(session.createdAt.toLocaleString())}`;

      if (showImage) {
        captionText += `\n\n🎨 <b>IMAGE PROMPT:</b>\n<i>"${escapeHtml(session.currentImagePrompt)}"</i>`;
      }

      // Pre-publish check checklist
      const lines = session.currentText.split('\n').map(l => l.trim()).filter(l => l.length > 0);
      const hookLine1 = lines[0] || '';
      const hookLine2 = lines[1] || '';
      const isHook1Question = hookLine1.endsWith('?') ? 'YES' : 'NO';
      const isHook2Question = hookLine2.endsWith('?') ? 'YES' : 'NO';
      const hook1WordCount = hookLine1.split(/\s+/).filter(w => w.length > 0).length;
      
      const brandKeywords = ['telegram', 'linkedin', 'facebook', 'twitter', 'apple', 'google', 'microsoft', 'amazon', 'meta', 'tiktok', 'instagram', 'whatsapp', 'slack', 'discord', 'x.com', 'openai', 'anthropic'];
      const imagePromptLower = session.currentImagePrompt.toLowerCase();
      const detectedBrands = brandKeywords.filter(brand => imagePromptLower.includes(brand));
      const logosDetected = detectedBrands.length > 0 ? `YES (${detectedBrands.join(', ')})` : 'NO';
      const charCount = session.currentText.length;

      captionText += `\n\n⚠️ <b>Pre-publish check:</b>\n`;
      captionText += `• Hook line 1: ${hook1WordCount} words — is it a question? <b>${isHook1Question}</b>\n`;
      captionText += `• Hook line 2: is it a question? <b>${isHook2Question}</b>\n`;
      captionText += `• Image: logos detected? <b>${logosDetected}</b>\n`;
      captionText += `• Character count: <b>${charCount}</b> / 1900 max`;

      const buttons = [
        Markup.button.callback('✅ Approve & Post', `approve:${session.id}`)
      ];
      if (showImage) {
        buttons.push(Markup.button.callback('🔄 Regen Image', `regen_image:${session.id}`));
      }

      const keyboard = Markup.inlineKeyboard([
        buttons,
        [
          Markup.button.callback('❌ Cancel Draft', `cancel:${session.id}`)
        ]
      ]);

      // Send the text draft first so the user is never blocked by a slow or blocked image upload
      await this.bot.telegram.sendMessage(chatId, captionText, {
        parse_mode: 'HTML',
        ...keyboard,
        link_preview_options: { is_disabled: true }
      });

      // Send the image preview asynchronously with a timeout to handle ISP/network blockages gracefully
      if (showImage) {
        const imageBuffer = Buffer.from(session.currentImageBase64, 'base64');
        
        const sendPhotoWithTimeout = async () => {
          const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Telegram image upload timed out (5s limit)')), 5000)
          );
          
          return Promise.race([
            this.bot!.telegram.sendPhoto(chatId, { source: imageBuffer }),
            timeoutPromise
          ]);
        };

        try {
          console.log('[Telegram Bot] Attempting to send photo preview...');
          await sendPhotoWithTimeout();
          console.log('[Telegram Bot] Photo preview sent successfully.');
        } catch (photoErr) {
          console.warn('[Telegram Bot] Could not send image preview to Telegram:', (photoErr as Error).message);
          await this.bot.telegram.sendMessage(
            chatId,
            `⚠️ <i>Visual preview could not be loaded (stalled upload). The generated image is saved in the database and also saved locally in the <code>temp/</code> folder. It will publish correctly to LinkedIn upon approval.</i>`,
            { parse_mode: 'HTML' }
          );
        }
      }
    } catch (error) {
      console.error('[Telegram Bot] Failed to send draft to user:', error);
      await this.bot.telegram.sendMessage(
        chatId, 
        `⚠️ Failed to format draft preview. Here is the draft post text:\n\n${session.currentText}`,
        Markup.inlineKeyboard([
          Markup.button.callback('✅ Approve & Post', `approve:${session.id}`),
          Markup.button.callback('❌ Cancel Draft', `cancel:${session.id}`)
        ])
      );
    }
  }
}
