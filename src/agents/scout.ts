import Parser from 'rss-parser';

export interface Article {
  title: string;
  link: string;
  pubDate?: string;
  contentSnippet?: string;
  source: string;
}

const DEFAULT_FEEDS = [
  { name: 'TechCrunch', url: 'https://techcrunch.com/feed/' },
  { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
  { name: 'Wired', url: 'https://www.wired.com/feed/rss' },
  { name: 'Hacker News', url: 'https://news.ycombinator.com/rss' }
];

export class ScoutAgent {
  private parser: Parser;

  constructor() {
    this.parser = new Parser();
  }

  /**
   * Scrapes and compiles trending articles from the configured RSS feeds.
   * @param limitPerFeed Maximum number of articles to retrieve per feed.
   */
  async scoutTrendingNews(limitPerFeed: number = 3): Promise<Article[]> {
    console.log('[Scout Agent] Starting news scouting...');
    const allArticles: Article[] = [];

    for (const feed of DEFAULT_FEEDS) {
      try {
        console.log(`[Scout Agent] Fetching RSS feed from ${feed.name}: ${feed.url}`);
        const feedData = await this.parser.parseURL(feed.url);
        
        const items = feedData.items.slice(0, limitPerFeed);
        for (const item of items) {
          if (item.title && item.link) {
            const article: Article = {
              title: item.title.trim(),
              link: item.link.trim(),
              contentSnippet: item.contentSnippet?.trim() || item.content?.trim()?.slice(0, 150) || '',
              source: feed.name
            };
            if (item.pubDate) {
              article.pubDate = item.pubDate;
            }
            allArticles.push(article);
          }
        }
      } catch (error) {
        console.error(`[Scout Agent] Failed to parse feed ${feed.name} at ${feed.url}:`, (error as Error).message);
      }
    }

    console.log(`[Scout Agent] Scouting complete. Gathered ${allArticles.length} articles.`);
    return allArticles;
  }

  /**
   * Compiles the list of articles into a single text block suitable for prompt injection.
   */
  formatArticlesForLLM(articles: Article[]): string {
    if (articles.length === 0) {
      return "No trending articles found at the moment.";
    }

    return articles.map((art, idx) => {
      return `--- ARTICLE ${idx + 1} ---
Source: ${art.source}
Title: ${art.title}
Link: ${art.link}
Summary: ${art.contentSnippet || 'N/A'}
`;
    }).join('\n');
  }
}
