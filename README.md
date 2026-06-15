# LinkedIn Post Automation (Telegram-Driven LinkedIn Creator)

An interactive, multi-agent AI pipeline built with Node.js and TypeScript. It acts as a conversational creator partner on Telegram—automatically scraping tech news, synthesizing professional LinkedIn drafts, generating artwork via `FLUX.1-schnell` on Nvidia NIM, and publishing directly to your LinkedIn feed.

---

## 🛠️ System Architecture

```mermaid
graph TD
    Cron[Daily Cron / /generate] --> Scout[Scout Agent: RSS Feeds]
    Scout --> |News Summary| Synthesizer[Synthesizer Agent: Nvidia LLM]
    Synthesizer --> |Post Draft + Image Prompt| ArtDirector[Art Director: FLUX.1-schnell]
    ArtDirector --> |Generated Base64 Image| DB[(MongoDB / File Fallback)]
    DB --> Telegram[Telegram Bot Service]
    Telegram --> |Draft Message + Inline UI| User[User Telegram Chat]
    
    User --> |Text Critique| Telegram
    Telegram --> |Critique + Context| Synthesizer
    Synthesizer --> |Updated Drafts| ArtDirector
    
    User --> |Click Approve & Post| Telegram
    Telegram --> |Upload Image Buffer| LinkedIn[LinkedIn API]
    LinkedIn --> |Image Asset URN| Post[Publish Post]
```

- **Scout Agent:** Aggregates and extracts headlines and summaries from RSS feeds (TechCrunch, Wired, Hacker News, The Verge).
- **Synthesizer Agent:** Leverages Nvidia NIM (e.g. `meta/llama-3.1-70b-instruct`) to write engaging posts and visual prompts.
- **Art Director Agent:** Hits `FLUX.1-schnell` via Nvidia NIM to generate base64-encoded illustrations matching the post's theme.
- **LinkedIn Service:** Registers image uploads, uploads binary media buffers, and publishes posts via the UGC Posts API.
- **Telegram Bot Service:** Orchestrates commands, interactive buttons, and handles incoming text revisions to update drafts.
- **Database Fallback:** Runs on MongoDB as standard, but transparently falls back to a local file database (`temp/db.json`) if MongoDB is unavailable.

---

## ⚙️ Configuration (`.env`)

Create a `.env` file in the root directory and populate it with the following:

```env
# Server Port
PORT=3000

# Telegram Credentials
TELEGRAM_BOT_TOKEN=your_bot_token_here
TELEGRAM_CHAT_ID=your_chat_id_here

# Nvidia NIM Credentials
NVIDIA_NIM_API_KEY=your_nvidia_api_key_here
LLM_MODEL=meta/llama-3.1-70b-instruct

# LinkedIn Credentials
LINKEDIN_ACCESS_TOKEN=your_linkedin_token_here
LINKEDIN_PERSON_URN=urn:li:person:YOUR_ID_HERE

# Database URI (Defaults to localhost, falls back to file DB automatically)
MONGO_URI=mongodb://localhost:27017/post_automation

# Optional Cron Schedule (Default: Daily at 9:00 AM)
CRON_SCHEDULE=0 9 * * *
```

---

## 🚀 Setup & Installation

### 1. Installation
```bash
npm install
```

### 2. Configure Telegram Bot
1. Chat with [@BotFather](https://t.me/BotFather) on Telegram and create a new bot to get your `TELEGRAM_BOT_TOKEN`.
2. Start the bot by pressing **/start** in Telegram. The bot will print your personal **Chat ID** (use this to set `TELEGRAM_CHAT_ID` in `.env` if you want automated cron posts to target your chat on boot).

### 3. Configure LinkedIn Developer Portal
1. Register a new application at the [LinkedIn Developer Portal](https://developer.linkedin.com/).
2. Request the `w_member_social` permission (usually part of the *Share on LinkedIn* product).
3. Generate a long-lived OAuth access token.
4. Retrieve your personal URN (`urn:li:person:YOUR_ID`) by making a request to `/v2/me` (or checking your token scopes on the developer token generator). Put it as `LINKEDIN_PERSON_URN` in your `.env`.

### 4. Nvidia NIM API Key
1. Generate an NGC API key from [NVIDIA NGC Build](https://build.nvidia.com/).
2. Assign it to `NVIDIA_NIM_API_KEY` in your `.env`.

---

## 💻 Commands

### Development
```bash
# Run the application directly from TypeScript source files
npm start
```

### Production Build
```bash
# Build the TypeScript files
npm run build

# Start the compiled project
npm run serve
```

---

## 💬 Bot Conversational Commands

- **/generate** - Manually triggers the pipeline: scrapes news, generates a post, and creates a FLUX image.
- **/active** - Re-sends the current active draft and its approval/regenerated options.
- **/cancel** - Discards the current active draft session so a new one can be generated.
- **/help** - Explains the bot commands.

### Revision Loop
If the post or image is not perfect, simply message the bot with instructions:
- *"Make the hook punchier and remove the emojis"*
- *"Rewrite this focusing on the implications for early-stage SaaS founders"*
- *"Regenerate the image to look like a high-tech corporate office"*

The bot will automatically update the text and prompt, regenerate the image, and send it back to you with the same interactive buttons until you click **Approve & Post**.