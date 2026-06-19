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

  // Loading flags
  isLoadingScout = false;
  isLoadingGenerate = false;
  isLoadingRefine = false;
  isLoadingRegenImage = false;
  isLoadingPublish = false;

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
}
