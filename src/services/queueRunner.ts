import { SynthesizerAgent } from '../agents/synthesizer.js';
import { ArtDirectorAgent } from '../agents/artDirector.js';
import { LinkedInService } from './linkedin.js';
import { CONFIG } from '../config.js';
import {
  getNextQueuedItem,
  updateQueueItem,
  createSession,
  updateSession,
  closeSession
} from '../db.js';

const WEB_USER_CHAT_ID = 'web-user';

export class QueueRunner {
  private synthesizer: SynthesizerAgent;
  private artDirector: ArtDirectorAgent;
  private linkedin: LinkedInService;

  constructor() {
    this.synthesizer = new SynthesizerAgent();
    this.artDirector = new ArtDirectorAgent();
    this.linkedin = new LinkedInService();
  }

  /**
   * Processes the next queued topic, generates content/visuals, and posts it to LinkedIn.
   */
  async processNextQueueItem(): Promise<void> {
    const item = await getNextQueuedItem();
    if (!item) {
      console.log('[Queue Runner] Queue is empty. No topics to process.');
      return;
    }

    console.log(`[Queue Runner] Processing topic: "${item.topic}"`);
    await updateQueueItem(item.id, { status: 'processing' });

    try {
      let contentContext = '';
      if (item.sourceName && item.sourceUrl) {
        contentContext = `Article Source: ${item.sourceName}
Title: ${item.topic}
Link: ${item.sourceUrl}
Summary: ${item.topic}`;
      } else {
        contentContext = `The user requested a custom topic: "${item.topic}". Write a high-impact LinkedIn post covering this exact topic.`;
      }

      console.log('[Queue Runner] Generating post draft...');
      const draft = await this.synthesizer.generateDraft(contentContext);
      const firstLine = draft.postText.split('\n')[0] || '';

      if (CONFIG.ENABLE_IMAGE_GENERATION) {
        console.log('[Queue Runner] Generating custom image prompt...');
        try {
          draft.imagePrompt = await this.artDirector.generatePrompt(item.topic, firstLine);
        } catch (err) {
          console.error('[Queue Runner] Failed to generate custom image prompt:', err);
        }
      }

      let imageBase64 = '';
      if (CONFIG.ENABLE_IMAGE_GENERATION && draft.imagePrompt) {
        console.log('[Queue Runner] Generating image via FLUX...');
        try {
          imageBase64 = await this.artDirector.generateImage(draft.imagePrompt);
          const filename = `queue_draft_${item.id}_${Date.now()}.png`;
          this.artDirector.saveImageToFile(imageBase64, filename);
        } catch (imgErr) {
          console.error('[Queue Runner] Image generation failed:', imgErr);
        }
      }

      // Create a database session to record this run in history
      const session = await createSession(
        WEB_USER_CHAT_ID,
        draft.postText,
        draft.imagePrompt || '',
        imageBase64,
        item.sourceName || 'Topic Queue',
        item.sourceUrl || '',
        new Date().toUTCString(),
        draft.hookType,
        draft.ctaType
      );

      console.log('[Queue Runner] Publishing to LinkedIn...');
      const postUrl = await this.linkedin.publishPost(session.currentText, session.currentImageBase64);

      // Approve the session and close it
      await updateSession(session.id, { status: 'approved' });
      await closeSession(WEB_USER_CHAT_ID);

      // Update queue item
      await updateQueueItem(item.id, {
        status: 'published',
        publishedAt: new Date(),
        postUrl: postUrl
      });

      console.log(`[Queue Runner] Successfully published post for topic "${item.topic}"! Link: ${postUrl}`);
    } catch (err: any) {
      console.error(`[Queue Runner] Failed to process queue item ${item.id}:`, err);
      await updateQueueItem(item.id, {
        status: 'failed',
        errorMessage: err.message
      });
    }
  }
}
