import express from 'express';
import path from 'path';
import { CONFIG } from '../config.js';
import { ScoutAgent, type Article } from '../agents/scout.js';
import { SynthesizerAgent } from '../agents/synthesizer.js';
import { ArtDirectorAgent } from '../agents/artDirector.js';
import { LinkedInService } from './linkedin.js';
import {
  createSession,
  getActiveSession,
  getSession,
  updateSession,
  closeSession,
  getSessions,
  getQueue,
  addToQueue,
  removeFromQueue,
  updateQueueItem
} from '../db.js';
import { QueueRunner } from './queueRunner.js';

export function startApiServer() {
  const app = express();
  
  // Set limits high to support base64 payload uploads/downloads
  app.use(express.json({ limit: '50mb' }));
  app.use(express.urlencoded({ limit: '50mb', extended: true }));

  // Custom CORS middleware for development
  app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization');
    res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, DELETE');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  const scout = new ScoutAgent();
  const synthesizer = new SynthesizerAgent();
  const artDirector = new ArtDirectorAgent();
  const linkedin = new LinkedInService();
  const queueRunner = new QueueRunner();
  const WEB_USER_CHAT_ID = 'web-user';

  // 1. Scout trending articles
  app.get('/api/scout', async (req, res) => {
    try {
      console.log('[API] Scouting news...');
      const articles = await scout.scoutTrendingNews(6);
      res.json({ success: true, articles });
    } catch (err: any) {
      console.error('[API] Scout failed:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2. Get active session
  app.get('/api/session/active', async (req, res) => {
    try {
      const active = await getActiveSession(WEB_USER_CHAT_ID);
      res.json({ success: true, session: active });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 3. Generate draft (either from selected article or custom topic)
  app.post('/api/generate', async (req, res) => {
    try {
      const { article, topic } = req.body;
      
      let contentContext = '';
      let sourceName = 'User Custom Topic';
      let sourceUrl = topic || '';
      let pubDate = new Date().toUTCString();
      let promptSubject = topic || '';

      if (article) {
        const art = article as Article;
        sourceName = art.source;
        sourceUrl = art.link;
        pubDate = art.pubDate || new Date().toUTCString();
        promptSubject = art.contentSnippet || art.title;
        contentContext = `Article Source: ${art.source}
Title: ${art.title}
Link: ${art.link}
Summary: ${art.contentSnippet || 'N/A'}`;
      } else if (topic) {
        contentContext = `The user requested a custom topic: "${topic}". Write a high-impact LinkedIn post covering this exact topic.`;
      } else {
        return res.status(400).json({ success: false, error: 'Must provide either article or topic' });
      }

      console.log(`[API] Synthesizing post for topic: ${promptSubject.slice(0, 50)}...`);
      const draft = await synthesizer.generateDraft(contentContext);
      
      const firstLine = draft.postText.split('\n')[0] || '';
      
      if (CONFIG.ENABLE_IMAGE_GENERATION) {
        console.log('[API] Generating custom image prompt...');
        try {
          draft.imagePrompt = await artDirector.generatePrompt(promptSubject, firstLine);
        } catch (err) {
          console.error('[API] Failed to generate custom image prompt:', err);
        }
      }

      let imageBase64 = '';
      if (CONFIG.ENABLE_IMAGE_GENERATION && draft.imagePrompt) {
        console.log('[API] Generating image via FLUX...');
        try {
          imageBase64 = await artDirector.generateImage(draft.imagePrompt);
          
          // Save image locally
          const filename = `web_draft_${Date.now()}.png`;
          artDirector.saveImageToFile(imageBase64, filename);
        } catch (imgErr) {
          console.error('[API] Image generation failed:', imgErr);
        }
      }

      const session = await createSession(
        WEB_USER_CHAT_ID,
        draft.postText,
        draft.imagePrompt || '',
        imageBase64,
        sourceName,
        sourceUrl,
        pubDate,
        draft.hookType,
        draft.ctaType
      );

      res.json({ success: true, session });
    } catch (err: any) {
      console.error('[API] Draft generation failed:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 4. Refine active draft
  app.post('/api/session/refine', async (req, res) => {
    try {
      const { critique } = req.body;
      if (!critique) {
        return res.status(400).json({ success: false, error: 'Critique is required' });
      }

      const active = await getActiveSession(WEB_USER_CHAT_ID);
      if (!active) {
        return res.status(404).json({ success: false, error: 'No active session found' });
      }

      console.log(`[API] Refining draft based on critique: "${critique}"`);
      const history = active.history || [];
      const result = await synthesizer.refineDraft(
        active.currentText,
        active.currentImagePrompt,
        critique,
        history
      );

      const updatedHistory = [
        ...history,
        { role: 'user' as const, text: critique },
        { role: 'assistant' as const, text: `Post: ${result.postText}\nPrompt: ${result.imagePrompt}` }
      ];

      let imageBase64 = active.currentImageBase64;
      const promptChanged = result.imagePrompt.toLowerCase().trim() !== active.currentImagePrompt.toLowerCase().trim();

      if (CONFIG.ENABLE_IMAGE_GENERATION && (promptChanged || critique.toLowerCase().includes('image') || critique.toLowerCase().includes('picture') || critique.toLowerCase().includes('visual'))) {
        console.log('[API] Regenerating image due to visual critique or prompt change...');
        try {
          imageBase64 = await artDirector.generateImage(result.imagePrompt);
          const filename = `web_refine_${active.id}_${Date.now()}.png`;
          artDirector.saveImageToFile(imageBase64, filename);
        } catch (imgErr) {
          console.error('[API] Image regeneration failed:', imgErr);
        }
      }

      await updateSession(active.id, {
        currentText: result.postText,
        currentImagePrompt: result.imagePrompt,
        currentImageBase64: imageBase64,
        history: updatedHistory,
        hookType: result.hookType || active.hookType,
        ctaType: result.ctaType || active.ctaType
      });

      const updatedSession = await getSession(active.id);
      res.json({ success: true, session: updatedSession });
    } catch (err: any) {
      console.error('[API] Refinement failed:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 5. Regenerate image
  app.post('/api/session/regen-image', async (req, res) => {
    try {
      const active = await getActiveSession(WEB_USER_CHAT_ID);
      if (!active) {
        return res.status(404).json({ success: false, error: 'No active session found' });
      }

      console.log('[API] Regenerating image for session...');
      const newImageBase64 = await artDirector.generateImage(active.currentImagePrompt);
      
      const filename = `web_regen_${active.id}_${Date.now()}.png`;
      artDirector.saveImageToFile(newImageBase64, filename);

      await updateSession(active.id, { currentImageBase64: newImageBase64 });
      
      const updatedSession = await getSession(active.id);
      res.json({ success: true, session: updatedSession });
    } catch (err: any) {
      console.error('[API] Image regeneration failed:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 6. Approve and post to LinkedIn
  app.post('/api/session/approve', async (req, res) => {
    try {
      const active = await getActiveSession(WEB_USER_CHAT_ID);
      if (!active) {
        return res.status(404).json({ success: false, error: 'No active session found' });
      }

      console.log('[API] Publishing draft to LinkedIn...');
      const postUrl = await linkedin.publishPost(active.currentText, active.currentImageBase64);

      await updateSession(active.id, { status: 'approved' });
      await closeSession(WEB_USER_CHAT_ID);

      res.json({ success: true, postUrl });
    } catch (err: any) {
      console.error('[API] Publishing failed:', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 7. Cancel active draft
  app.post('/api/session/cancel', async (req, res) => {
    try {
      const active = await getActiveSession(WEB_USER_CHAT_ID);
      if (active) {
        await closeSession(WEB_USER_CHAT_ID);
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 8. Get session history
  app.get('/api/sessions', async (req, res) => {
    try {
      const list = await getSessions();
      res.json({ success: true, sessions: list });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 9. Get queue items
  app.get('/api/queue', async (req, res) => {
    try {
      const queue = await getQueue();
      res.json({ success: true, queue });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 10. Add item to queue
  app.post('/api/queue', async (req, res) => {
    try {
      const { topic, sourceName, sourceUrl } = req.body;
      if (!topic) {
        return res.status(400).json({ success: false, error: 'Topic is required' });
      }
      const item = await addToQueue(topic, sourceName, sourceUrl);
      res.json({ success: true, item });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 11. Delete item from queue
  app.delete('/api/queue/:id', async (req, res) => {
    try {
      const { id } = req.params;
      await removeFromQueue(id);
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 12. Reorder queue
  app.post('/api/queue/reorder', async (req, res) => {
    try {
      const { ids } = req.body;
      if (!Array.isArray(ids)) {
        return res.status(400).json({ success: false, error: 'Must provide an array of IDs' });
      }
      const now = Date.now();
      for (let i = 0; i < ids.length; i++) {
        await updateQueueItem(ids[i], {
          createdAt: new Date(now + i * 10000)
        });
      }
      res.json({ success: true });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // 13. Process next queue item immediately
  app.post('/api/queue/process', async (req, res) => {
    try {
      console.log('[API] Triggering immediate processing of next queue item...');
      queueRunner.processNextQueueItem().catch(err => {
        console.error('[API Queue Trigger] Error running next queue item:', err);
      });
      res.json({ success: true, message: 'Processing started' });
    } catch (err: any) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // Serve static assets of Angular App
  const frontendPath = path.join(process.cwd(), 'frontend/dist/frontend/browser');
  app.use(express.static(frontendPath));

  // Fallback to Angular SPA routing
  app.use((req, res, next) => {
    if (!req.url.startsWith('/api/')) {
      res.sendFile(path.join(frontendPath, 'index.html'));
    } else {
      res.status(404).json({ error: 'Not Found' });
    }
  });

  app.listen(CONFIG.PORT, () => {
    console.log(`[HTTP Server] API and Client listening on port ${CONFIG.PORT}`);
  });
}
