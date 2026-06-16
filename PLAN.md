# Plan & Specification: LinkedIn Post Automation (Telegram-Driven Creator)

This document provides a complete technical specification of the LinkedIn Post Automation system. Any developer or AI model reading this document will understand the architecture, data structures, endpoints, commands, and deployment instructions from start to finish.

---

## 1. System Architecture Overview

The system is built as a stateful, interactive multi-agent pipeline orchestrated using a Node.js and TypeScript backend. It uses a Telegram Bot as the human-in-the-loop control center to preview, edit, and publish content to LinkedIn.

```mermaid
graph TD
    UserCommand[Telegram Command: /generate] --> Scout[Scout Agent: RSS Parser]
    UserCommandCustom[Telegram Command: /generate <topic>] --> Synthesizer[Synthesizer Agent: OpenAI/Nvidia LLM]
    
    Scout --> |Scrapes Tech News| TopicList[Telegram Topic Selector UI]
    TopicList --> |User selects topic #| Synthesizer
    
    Synthesizer --> |Post Draft + Image Prompt| ArtDirector[Art Director Agent: Nvidia NIM]
    
    ArtDirector --> |Base64 Image / Optional| DB[(MongoDB or local JSON Fallback)]
    DB --> Telegram[Telegram Bot: Telegraf]
    Telegram --> |Draft Preview + Source Metadata| UserChat[Telegram Chat ID]
    
    UserChat --> |Text Critique / Revision Request| Telegram
    Telegram --> Synthesizer
    
    UserChat --> |Approve & Post| LinkedInService[LinkedIn Service]
    LinkedInService --> |UGC Posts API| LinkedInFeed[LinkedIn Member Profile]
```

### Core Technology Stack
* **Orchestration**: Node.js, TypeScript (Targeting ES Modules)
* **Telegram Interface**: Telegraf framework (running on polling mode)
* **State / Database**: MongoDB (default) with a file-based fallback (`temp/db.json`) if MongoDB is offline or disconnected
* **Scouter**: `rss-parser` to ingest raw article streams
* **AI Synthesizer**: OpenAI API / Nvidia NIM (utilizing LLM model e.g. `meta/llama-3.1-70b-instruct` or GPT-4o-mini)
* **Image Generation**: Nvidia NIM API (`FLUX.1-schnell` model via NGC Build API keys)
* **Distribution**: LinkedIn Developer API (UGC Posts endpoint, requesting `w_member_social` permission)

---

## 2. Scraping Sources & Data Collection

The **Scout Agent** regularly pulls fresh technology, AI, and startup news from these verified RSS feeds:
1. **TechCrunch**: `https://techcrunch.com/feed/` (General Tech, Startups, VC)
2. **The Verge**: `https://www.theverge.com/rss/index.xml` (Consumer Tech, Gadgets, Culture)
3. **Wired**: `https://www.wired.com/feed/rss` (Long-form Tech, Security, Business)
4. **Hacker News**: `https://news.ycombinator.com/rss` (Developer projects, Tech trends)

### Extracted Data Structure
For each scraped article, the system extracts:
```typescript
export interface Article {
  title: string;          // Headline
  link: string;           // URL of original article
  pubDate?: string;       // Date and time published
  contentSnippet?: string;// Paragraph summary
  source: string;         // Feed name (e.g. TechCrunch)
}
```

---

## 3. Core Features & Custom Flows

### A. Flexible Topic Choices
When generating a post, the user can choose a topic in two ways:
1. **Scouting (RSS Listing)**: Sending `/generate` with no parameters fetches news, maps the top 6 articles into an in-memory cache, and displays a numbered list of headlines, publication times, and sources in Telegram with inline buttons `[ 1 ]` to `[ 6 ]`. Clicking a button triggers the synthesis of that topic.
2. **Custom Input**: Sending `/generate <custom topic>` (e.g., `/generate TypeScript 5.5 release`) bypasses RSS feeds and immediately writes a draft post based on the user's input.

### B. Image Generation Toggle (`ENABLE_IMAGE_GENERATION`)
To support test modes, conserve API credits, or publish text-only posts:
* `.env` contains `ENABLE_IMAGE_GENERATION=true|false`.
* **If Disabled (`false`)**:
  * The bot skips FLUX.1-schnell generation.
  * The Telegram preview is cleaner, hiding the image prompt and the `🔄 Regen Image` button.
  * Approving the post publishes a native text-only update (`ShareMediaCategory: NONE`) on LinkedIn.

### C. Source & Creation-Time Verification
To maintain transparency and know when the content was researched, the Telegram draft attaches a **SOURCE INFO** footer:
* **For RSS Posts**: Includes original feed source, article hyperlink, publication date, and the exact timestamp the draft was synthesized.
* **For Custom Input**: Displays "User Custom Topic", custom topic title, and creation timestamp.

---

## 4. Post Synthesis & Format Specification

The **Synthesizer Agent** writes the LinkedIn post and designs the accompanying visual concept using an LLM (either OpenAI's API or Nvidia NIM, default: `meta/llama-3.1-70b-instruct` or `gpt-4o-mini`).

### A. Post Formatting & Architecture
To maximize engagement on LinkedIn, the draft post is structured as follows:
* **The Hook**: A single, punchy, high-interest statement (headline) introducing the trend or news.
* **The Expert Analysis**: 1-2 paragraphs of expert-level, commentary-style breakdown. The LLM is directed to avoid corporate clichés (e.g., "In today's fast-paced world", "game changer") and write in a first-person, authentic voice.
* **Actionable Takeaways**: A clean, bulleted list detailing key implications or actionable steps.
* **Call to Action**: A closing question directed at the audience to drive comment section engagement.
* **Hashtags**: 3-5 hyper-relevant tags.

### B. Output Parsing Mechanism
The agent instructs the LLM to wrap its output in XML-style tags so that the backend can reliably separate the post text from the image prompt:
```xml
<post>
[The structured LinkedIn post commentary]
</post>
<prompt>
[The stylized image generation prompt for FLUX.1-schnell]
</prompt>
```
The parser uses regex matches (`/<post>([\s\S]*?)<\/post>/i` and `/<prompt>([\s\S]*?)<\/prompt>/i`) to extract these fields, falling back to basic header split logic if the tags are malformed.

---

## 5. Image Generation & FLUX Integration

The **Art Director Agent** generates high-fidelity illustrations matching the synthesized post using `FLUX.1-schnell` via the Nvidia NIM endpoints.

### A. Request Payload
The agent makes a POST request to the Nvidia NIM image endpoint (`https://ai.api.nvidia.com/v1/genai/blackforestlabs/flux-1-schnell` or similar) with the following JSON configuration:
```json
{
  "prompt": "User visual prompt created by Synthesizer",
  "width": 1024,
  "height": 1024,
  "seed": 874251, // Random integer (0-1000000) for variation
  "steps": 4      // Optimized step count specifically for FLUX.1-schnell
}
```

### B. Response Parsing
The response is parsed sequentially to support different NIM and OpenAI-compatible API schemas:
1. **NVIDIA NIM Artifacts Format**: Retrieves base64 string from `response.data.artifacts[0].base64`.
2. **OpenAI Compatibility Schema**: Retrieves base64 string from `response.data.data[0].b64_json`.
3. **Raw Data URI format**: Extracts from raw string prefix `data:image/...;base64,`.

The retrieved base64 string is stored in the session database and converted to a binary buffer on the fly to send via Telegram or upload to LinkedIn's temporary media endpoints.

---

## 6. Database Schema (Sessions Collection)

The database collections / files store active drafts and revision histories:
```typescript
export interface Session {
  id: string;                      // Randomly generated session UUID
  chatId: string;                  // Telegram chat identifier
  currentText: string;             // Active drafted post content
  currentImagePrompt: string;      // Current prompt used for FLUX
  currentImageBase64: string;      // Base64 string of the image (empty if image is disabled)
  history: Array<{                 // Revision loop history
    role: 'user' | 'assistant'; 
    text: string; 
  }>;
  status: 'pending' | 'approved' | 'posted';
  createdAt: Date;
  sourceName?: string;             // RSS Source name (or "User Custom Topic")
  sourceUrl?: string;              // Article URL (or custom topic text)
  sourcePubDate?: string;          // Article original publication date
}
```

---

## 7. Step-by-Step Interactive Workflow

### Phase 1: Topic Request
* User issues `/generate` (optionally with a custom topic).
* If custom, passes context to the Synthesizer.
* If general, Scout fetches RSS feeds and prints a list with inline buttons `1-6`. User clicks a button to select.

### Phase 2: Synthesis & Image (Optional)
* The Synthesizer writes a structured, hook-driven post and a prompt.
* If image generation is enabled, the Art Director generates a `1024x1024` PNG via `FLUX.1-schnell`, returns base64, and saves it in the database.
* The bot sends the draft and inline buttons: `[ ✅ Approve & Post ]`, `[ 🔄 Regen Image ]` (if enabled), and `[ ❌ Cancel Draft ]`.

### Phase 3: The Revision Loop
* The user replies to the draft with modifications (e.g. *"remove emojis and make it punchier"*).
* The bot reads the active session, feeds the critique and history back to the Synthesizer, regenerates the image (if the prompt changes and image generation is enabled), and serves the updated draft.

### Phase 4: Publishing to LinkedIn
Upon clicking `✅ Approve & Post`:
* **With Image**:
  1. Registers the upload via `https://api.linkedin.com/v2/assets?action=registerUpload` using `feedshare-image`.
  2. Uploads binary data to the temporary `uploadUrl`.
  3. Creates UGC Post via `https://api.linkedin.com/v2/ugcPosts` referencing the image's URN.
* **Text-Only**:
  1. Directly calls `/ugcPosts` with `shareMediaCategory: NONE` containing the commentary body only.
* Returns a live share link `https://www.linkedin.com/feed/update/urn:li:share:<id>` to the user on Telegram.

---

## 8. Commands Reference

* `/generate` - Lists trending tech news with buttons to select.
* `/generate <custom topic>` - Instantly drafts a post on the user's custom topic.
* `/active` - Displays details of the current pending session.
* `/cancel` - Discards the current active session.
* `/help` - Lists bot usage instructions.

---

## 9. Setup & Run Instructions

1. **Configure Environment (`.env`)**:
   ```env
   PORT=3000
   TELEGRAM_BOT_TOKEN=8556257073:AAGKjkKAsa...
   TELEGRAM_CHAT_ID=1353792776
   NVIDIA_NIM_API_KEY=nvapi-...
   AI_API_KEY=sk-proj-...
   LINKEDIN_ACCESS_TOKEN=AQU-vRX4...
   LINKEDIN_PERSON_URN=urn:li:person:azOWG1NuGD
   MONGO_URI=mongodb://localhost:27017/post_automation
   ENABLE_IMAGE_GENERATION=true
   ```
2. **Commands**:
   * Build the project: `npm run build`
   * Run the service: `npm start`
   * Production run: `npm run serve`