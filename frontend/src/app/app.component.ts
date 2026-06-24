import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';

export interface Article {
  title: string;
  link: string;
  pubDate?: string;
  contentSnippet?: string;
  source: string;
}

export interface Session {
  id: string;
  chatId: string;
  currentText: string;
  currentImagePrompt: string;
  currentImageBase64: string;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  status: 'pending' | 'approved' | 'posted';
  createdAt: string;
  sourceName?: string;
  sourceUrl?: string;
  sourcePubDate?: string;
  hookType?: string;
  ctaType?: string;
}

export interface QueueItem {
  id: string;
  topic: string;
  sourceName?: string;
  sourceUrl?: string;
  status: 'queued' | 'processing' | 'published' | 'failed';
  createdAt: string;
  publishedAt?: string;
  postUrl?: string;
  errorMessage?: string;
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent implements OnInit {
  title = 'DraftRoom';
  apiBaseUrl = '';

  // State
  articles: Article[] = [];
  activeSession: Session | null = null;
  sessionsHistory: Session[] = [];
  customTopic = '';
  critiqueText = '';
  queue: QueueItem[] = [];

  // Loading flags
  isLoadingScout = false;
  isLoadingGenerate = false;
  isLoadingRefine = false;
  isLoadingRegenImage = false;
  isLoadingPublish = false;
  isLoadingQueue = false;

  // Alerts
  successMessage = '';
  errorMessage = '';
  publishUrl = '';

  constructor(private http: HttpClient) {
    // Detect environment and configure base URL
    this.apiBaseUrl = window.location.origin.includes('localhost:4200') 
      ? 'http://localhost:3001/api' 
      : '/api';
  }

  ngOnInit() {
    this.checkActiveSession();
    this.loadHistory();
    this.scoutTrendingNews();
    this.loadQueue();
  }

  // Clear messages
  clearAlerts() {
    this.successMessage = '';
    this.errorMessage = '';
    this.publishUrl = '';
  }

  // 1. Scout trending articles
  scoutTrendingNews() {
    this.isLoadingScout = true;
    this.clearAlerts();
    this.http.get<{ success: boolean; articles: Article[] }>(`${this.apiBaseUrl}/scout`).subscribe({
      next: (res) => {
        if (res.success) {
          this.articles = res.articles;
        } else {
          this.errorMessage = 'Failed to load trending articles.';
        }
        this.isLoadingScout = false;
      },
      error: (err) => {
        console.error(err);
        this.errorMessage = 'Could not communicate with the backend server.';
        this.isLoadingScout = false;
      }
    });
  }

  // 2. Check if there is an active session
  checkActiveSession() {
    this.http.get<{ success: boolean; session: Session | null }>(`${this.apiBaseUrl}/session/active`).subscribe({
      next: (res) => {
        if (res.success && res.session) {
          this.activeSession = res.session;
        }
      },
      error: (err) => console.error('Active session check failed:', err)
    });
  }

  // 3. Load all history
  loadHistory() {
    this.http.get<{ success: boolean; sessions: Session[] }>(`${this.apiBaseUrl}/sessions`).subscribe({
      next: (res) => {
        if (res.success) {
          this.sessionsHistory = res.sessions;
        }
      },
      error: (err) => console.error('History load failed:', err)
    });
  }

  // 4. Generate draft from a selected trending article
  generateDraftFromArticle(article: Article) {
    this.isLoadingGenerate = true;
    this.clearAlerts();
    this.http.post<{ success: boolean; session: Session }>(`${this.apiBaseUrl}/generate`, { article }).subscribe({
      next: (res) => {
        if (res.success) {
          this.activeSession = res.session;
          this.loadHistory();
          // Scroll to workspace
          setTimeout(() => {
            document.getElementById('workspace')?.scrollIntoView({ behavior: 'smooth' });
          }, 100);
        } else {
          this.errorMessage = 'Failed to generate draft from article.';
        }
        this.isLoadingGenerate = false;
      },
      error: (err) => {
        console.error(err);
        this.errorMessage = err.error?.error || 'Error occurred during draft generation.';
        this.isLoadingGenerate = false;
      }
    });
  }

  // 5. Generate draft from a custom topic
  generateCustomDraft() {
    if (!this.customTopic.trim()) return;
    this.isLoadingGenerate = true;
    this.clearAlerts();
    this.http.post<{ success: boolean; session: Session }>(`${this.apiBaseUrl}/generate`, { topic: this.customTopic }).subscribe({
      next: (res) => {
        if (res.success) {
          this.activeSession = res.session;
          this.customTopic = '';
          this.loadHistory();
          // Scroll to workspace
          setTimeout(() => {
            document.getElementById('workspace')?.scrollIntoView({ behavior: 'smooth' });
          }, 100);
        } else {
          this.errorMessage = 'Failed to generate custom draft.';
        }
        this.isLoadingGenerate = false;
      },
      error: (err) => {
        console.error(err);
        this.errorMessage = err.error?.error || 'Error occurred during custom draft generation.';
        this.isLoadingGenerate = false;
      }
    });
  }

  // 6. Refine the active draft with critique instructions
  refineDraft() {
    if (!this.critiqueText.trim() || !this.activeSession) return;
    this.isLoadingRefine = true;
    this.clearAlerts();
    this.http.post<{ success: boolean; session: Session }>(`${this.apiBaseUrl}/session/refine`, { critique: this.critiqueText }).subscribe({
      next: (res) => {
        if (res.success) {
          this.activeSession = res.session;
          this.critiqueText = '';
          this.loadHistory();
        } else {
          this.errorMessage = 'Failed to refine draft.';
        }
        this.isLoadingRefine = false;
      },
      error: (err) => {
        console.error(err);
        this.errorMessage = err.error?.error || 'Error occurred during refinement.';
        this.isLoadingRefine = false;
      }
    });
  }

  // 7. Regenerate image
  regenImage() {
    if (!this.activeSession) return;
    this.isLoadingRegenImage = true;
    this.clearAlerts();
    this.http.post<{ success: boolean; session: Session }>(`${this.apiBaseUrl}/session/regen-image`, {}).subscribe({
      next: (res) => {
        if (res.success) {
          this.activeSession = res.session;
          this.loadHistory();
        } else {
          this.errorMessage = 'Failed to regenerate image.';
        }
        this.isLoadingRegenImage = false;
      },
      error: (err) => {
        console.error(err);
        this.errorMessage = err.error?.error || 'Error occurred during image regeneration.';
        this.isLoadingRegenImage = false;
      }
    });
  }

  // 8. Publish post to LinkedIn
  publishToLinkedIn() {
    if (!this.activeSession) return;
    this.isLoadingPublish = true;
    this.clearAlerts();
    this.http.post<{ success: boolean; postUrl: string }>(`${this.apiBaseUrl}/session/approve`, {}).subscribe({
      next: (res) => {
        if (res.success) {
          this.successMessage = 'Post published successfully to LinkedIn!';
          this.publishUrl = res.postUrl;
          this.activeSession = null;
          this.loadHistory();
          // Scroll to top
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          this.errorMessage = 'Failed to publish post.';
        }
        this.isLoadingPublish = false;
      },
      error: (err) => {
        console.error(err);
        this.errorMessage = err.error?.error || 'Error occurred while publishing to LinkedIn.';
        this.isLoadingPublish = false;
      }
    });
  }

  // 9. Cancel active session
  cancelDraft() {
    if (!this.activeSession) return;
    if (!confirm('Are you sure you want to discard this draft?')) return;
    this.clearAlerts();
    this.http.post<{ success: boolean }>(`${this.apiBaseUrl}/session/cancel`, {}).subscribe({
      next: (res) => {
        if (res.success) {
          this.activeSession = null;
          this.loadHistory();
        }
      },
      error: (err) => console.error('Cancel draft failed:', err)
    });
  }

  // Direct editing of draft text in workspace
  onTextChange(newText: string) {
    if (!this.activeSession) return;
    this.activeSession.currentText = newText;
    // Debounce or manually trigger save to backend if needed, or we just save on refine/publish.
    // For simplicity, we keep it in local state and send the edited text during refine/publish.
    // Let's add an explicit "Save Text Modifications" if we want, or automatically update on the backend:
    this.http.post(`${this.apiBaseUrl}/session/refine`, { critique: `Please update the post text strictly to the following text (do not change it, just drop it in): \n\n${newText}` }).subscribe({
      next: (res: any) => {
        if (res.success) {
          console.log('Text synced with server.');
        }
      }
    });
  }

  // Helper: get lines of current text
  getPostLines(): string[] {
    if (!this.activeSession) return [];
    return this.activeSession.currentText.split('\n');
  }

  // Helper: get characters count
  getCharCount(): number {
    return this.activeSession ? this.activeSession.currentText.length : 0;
  }

  // Helper: get above the fold characters
  getAboveFoldText(): string {
    if (!this.activeSession) return '';
    const lines = this.getPostLines();
    
    // LinkedIn fold: roughly first 140 characters, OR the first 3-4 lines before a line break
    // Let's display the first 2 lines as above the fold, and the rest as below fold
    if (lines.length > 2) {
      return lines.slice(0, 2).join('\n');
    }
    return this.activeSession.currentText.slice(0, 140);
  }

  // Helper: get below the fold characters
  getBelowFoldText(): string {
    if (!this.activeSession) return '';
    const lines = this.getPostLines();
    if (lines.length > 2) {
      return lines.slice(2).join('\n');
    }
    return this.activeSession.currentText.slice(140);
  }

  // 10. Load queue items
  loadQueue() {
    this.isLoadingQueue = true;
    this.http.get<{ success: boolean; queue: QueueItem[] }>(`${this.apiBaseUrl}/queue`).subscribe({
      next: (res) => {
        if (res.success) {
          this.queue = res.queue;
        }
        this.isLoadingQueue = false;
      },
      error: (err) => {
        console.error('Queue load failed:', err);
        this.isLoadingQueue = false;
      }
    });
  }

  // 11. Add custom topic to queue
  addTopicToQueue(topicText: string) {
    const text = topicText.trim();
    if (!text) return;
    this.isLoadingQueue = true;
    this.clearAlerts();
    this.http.post<{ success: boolean; item: QueueItem }>(`${this.apiBaseUrl}/queue`, { topic: text }).subscribe({
      next: (res) => {
        if (res.success) {
          this.successMessage = 'Topic successfully added to queue!';
          this.customTopic = ''; // Clear custom topic field
          this.loadQueue();
        } else {
          this.errorMessage = 'Failed to add topic to queue.';
        }
        this.isLoadingQueue = false;
      },
      error: (err) => {
        console.error(err);
        this.errorMessage = 'Error occurred adding topic to queue.';
        this.isLoadingQueue = false;
      }
    });
  }

  // 12. Add scouted article to queue
  addArticleToQueue(article: Article) {
    this.isLoadingQueue = true;
    this.clearAlerts();
    const payload = {
      topic: article.title,
      sourceName: article.source,
      sourceUrl: article.link
    };
    this.http.post<{ success: boolean; item: QueueItem }>(`${this.apiBaseUrl}/queue`, payload).subscribe({
      next: (res) => {
        if (res.success) {
          this.successMessage = 'Article topic successfully added to queue!';
          this.loadQueue();
        } else {
          this.errorMessage = 'Failed to add article topic to queue.';
        }
        this.isLoadingQueue = false;
      },
      error: (err) => {
        console.error(err);
        this.errorMessage = 'Error occurred adding article to queue.';
        this.isLoadingQueue = false;
      }
    });
  }

  // 13. Delete item from queue
  deleteFromQueue(itemId: string) {
    if (!confirm('Are you sure you want to remove this topic from the queue?')) return;
    this.isLoadingQueue = true;
    this.clearAlerts();
    this.http.delete<{ success: boolean }>(`${this.apiBaseUrl}/queue/${itemId}`).subscribe({
      next: (res) => {
        if (res.success) {
          this.successMessage = 'Item removed from queue.';
          this.loadQueue();
        } else {
          this.errorMessage = 'Failed to remove queue item.';
        }
        this.isLoadingQueue = false;
      },
      error: (err) => {
        console.error(err);
        this.errorMessage = 'Error occurred removing queue item.';
        this.isLoadingQueue = false;
      }
    });
  }

  // 14. Move queue item up
  moveQueueItemUp(index: number) {
    if (index <= 0 || index >= this.queue.length) return;
    this.isLoadingQueue = true;
    
    // Swap elements in state
    const temp = this.queue[index]!;
    this.queue[index] = this.queue[index - 1]!;
    this.queue[index - 1] = temp;

    // Send updated order of IDs to server
    const ids = this.queue.map(item => item.id);
    this.http.post<{ success: boolean }>(`${this.apiBaseUrl}/queue/reorder`, { ids }).subscribe({
      next: (res) => {
        if (res.success) {
          this.loadQueue();
        } else {
          this.errorMessage = 'Failed to reorder queue.';
          this.isLoadingQueue = false;
        }
      },
      error: (err) => {
        console.error(err);
        this.errorMessage = 'Error occurred reordering queue.';
        this.isLoadingQueue = false;
      }
    });
  }

  // 15. Move queue item down
  moveQueueItemDown(index: number) {
    if (index < 0 || index >= this.queue.length - 1) return;
    this.isLoadingQueue = true;

    // Swap elements in state
    const temp = this.queue[index]!;
    this.queue[index] = this.queue[index + 1]!;
    this.queue[index + 1] = temp;

    // Send updated order of IDs to server
    const ids = this.queue.map(item => item.id);
    this.http.post<{ success: boolean }>(`${this.apiBaseUrl}/queue/reorder`, { ids }).subscribe({
      next: (res) => {
        if (res.success) {
          this.loadQueue();
        } else {
          this.errorMessage = 'Failed to reorder queue.';
          this.isLoadingQueue = false;
        }
      },
      error: (err) => {
        console.error(err);
        this.errorMessage = 'Error occurred reordering queue.';
        this.isLoadingQueue = false;
      }
    });
  }

  // 16. Trigger next queue item immediately
  processNextQueueItem() {
    const pending = this.queue.filter(item => item.status === 'queued');
    if (pending.length === 0) {
      alert('The queue does not have any pending topics!');
      return;
    }
    this.isLoadingQueue = true;
    this.clearAlerts();
    this.http.post<{ success: boolean; message: string }>(`${this.apiBaseUrl}/queue/process`, {}).subscribe({
      next: (res) => {
        if (res.success) {
          this.successMessage = 'Queue execution triggered in the background. It will publish to LinkedIn in 1-2 minutes.';
          
          // Poll for updates in the queue list periodically for the next 60 seconds
          let count = 0;
          const interval = setInterval(() => {
            this.loadQueue();
            this.loadHistory();
            count++;
            if (count > 6) {
              clearInterval(interval);
            }
          }, 10000);
        } else {
          this.errorMessage = 'Failed to trigger queue processing.';
        }
        this.isLoadingQueue = false;
      },
      error: (err) => {
        console.error(err);
        this.errorMessage = 'Error occurred triggering queue processing.';
        this.isLoadingQueue = false;
      }
    });
  }
}
