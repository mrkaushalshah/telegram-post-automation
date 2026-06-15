# Project: Linkedin Post Automation (Telegram-Driven LinkedIn Creator)

## 1. System Architecture Overview
A stateful, interactive multi-agent pipeline orchestrated via a Node.js/TypeScript backend. It acts as a conversational partner on Telegram, handling internet scraping, image generation via `FLUX.1-schnell`, and publishing to your personal LinkedIn profile.

**Core Stack:**
* **Orchestration:** Node.js / TypeScript
* **Agent Framework:** Antigravity
* **Bot Interface:** Telegram Bot API (using `Telegraf` or `node-telegram-bot-api`)
* **State/Database:** MongoDB or Supabase (to track conversation history, post drafts, and approval states)
* **Image Generation:** Nvidia NIM API (`FLUX.1-schnell`)
* **Distribution:** LinkedIn Posts API (`w_member_social` permission, targeting `urn:li:person:<YOUR_ID>`)

## 2. The Interactive Workflow

### Step 1: The Daily Scout (Cron Trigger)
* **Action:** At a scheduled time, the backend triggers the Antigravity scraping agent.
* **Task:** Pulls data from tech/SaaS/AI RSS feeds or uses an open-source search tool (like DuckDuckGo via Langchain/Antigravity) to find trending news.
* **Drafting:** The Synthesizer agent drafts a LinkedIn post and an image generation prompt.

### Step 2: The Telegram Hand-off (Initial Draft)
* **Action:** The Art Director agent calls the Nvidia NIM API with the prompt and downloads the generated image.
* **Dispatch:** The Telegram Bot sends you a message containing:
    * The attached image.
    * The drafted post text.
* **Inline UI:** The bot attaches inline buttons beneath the message:
    * `[ ✅ Approve & Post ]`
    * `[ 🔄 Regenerate Image ]`

### Step 3: The Iteration Loop (Plain English Edits)
* **Action:** If you don't click Approve, you simply reply to the bot's message with plain English instructions (e.g., "Make the hook punchier," "Remove the emojis," "Change the angle to focus on SMBs").
* **State Management:** The Node.js backend receives the webhook, looks up the active draft state in MongoDB/Supabase, and passes your critique + the current draft back to the Antigravity agent.
* **Resolution:** The agent rewrites the text (or updates the image prompt) and sends the new version back to Telegram. This loop continues infinitely until you are satisfied.

### Step 4: Approval & Publishing
* **Action:** You tap the `[ ✅ Approve & Post ]` inline button.
* **Execution:** 1. The backend uploads the image to LinkedIn via the Images API to get an asset URN.
    2. The backend constructs the final payload and hits the LinkedIn Posts API.
* **Confirmation:** The Telegram bot sends a success message with the live LinkedIn post URL.

## 3. Execution Phases

### Phase 1: Infrastructure & API Setup (Week 1)
- [x] Initialize the Node.js/TypeScript repository.
- [x] Set up a Telegram Bot via BotFather and grab the token.
- [x] Register a LinkedIn Developer App. Request `r_liteprofile` and `w_member_social` permissions. Generate a long-lived OAuth 2.0 access token.
- [x] Retrieve your personal LinkedIn URN (`urn:li:person:ID`) via the `/v2/me` endpoint.
- [x] Set up MongoDB or Supabase to store "Draft Sessions" (Session ID, Telegram Chat ID, Current Text, Current Image URL, Status).

### Phase 2: Agent Engineering (Week 2)
- [x] Build the Antigravity workflow. 
- [x] **Agent 1 (Scout):** Configure to fetch and summarize internet data.
- [x] **Agent 2 (Writer):** Prompt engineered to write bold, structured text.
- [x] **Agent 3 (Artist):** Connects to Nvidia NIM to leverage `FLUX.1-schnell` for lightning-fast image generation based on context.

### Phase 3: The Telegram Conversational State (Week 3)
- [x] Build the webhook endpoint in Node.js to receive Telegram messages.
- [x] Implement the routing logic:
    * *If message is a cron trigger -> Start Draft.*
    * *If message is a text reply -> Pass to Agent as a revision request.*
    * *If message is callback_query (Approve) -> Trigger LinkedIn publish.*
- [x] Format the bot outputs so the text and image look clean in the chat.

### Phase 4: LinkedIn Integration & Polish (Week 4)
- [x] Write the function to upload the `FLUX` image to LinkedIn and retrieve the asset URN.
- [x] Write the function to push the final text + image URN to the LinkedIn Posts API.
- [x] Add basic error handling so the Telegram bot notifies you if the LinkedIn API fails or a token expires.