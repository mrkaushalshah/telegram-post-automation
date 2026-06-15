import axios from 'axios';
import { CONFIG } from '../config.js';

export interface DraftResult {
  postText: string;
  imagePrompt: string;
}

export class SynthesizerAgent {
  private apiKey: string;
  private model: string;
  private baseUrl: string;

  constructor() {
    this.apiKey = CONFIG.NVIDIA_NIM_API_KEY;
    this.model = CONFIG.LLM_MODEL;
    this.baseUrl = CONFIG.NVIDIA_LLM_URL;
  }

  /**
   * Helper to make the API call to LLM (either OpenAI or Nvidia NIM)
   */
  private async callLLM(systemPrompt: string, userPrompt: string, history: Array<{ role: 'user' | 'assistant', text: string }> = []): Promise<string> {
    const hasOpenAI = CONFIG.AI_API_KEY && CONFIG.AI_API_KEY !== '';
    const hasNvidia = CONFIG.NVIDIA_NIM_API_KEY && CONFIG.NVIDIA_NIM_API_KEY !== 'your_nvidia_api_key_here';

    if (!hasOpenAI && !hasNvidia) {
      throw new Error('Neither AI_API_KEY nor NVIDIA_NIM_API_KEY is configured in environment variables.');
    }

    const messages = [
      { role: 'system', content: systemPrompt },
      ...history.map(h => ({ role: h.role === 'user' ? 'user' as const : 'assistant' as const, content: h.text })),
      { role: 'user', content: userPrompt }
    ];

    let url = '';
    let headers = {};
    let body = {};

    if (hasOpenAI) {
      // Use OpenAI API
      url = 'https://api.openai.com/v1/chat/completions';
      headers = {
        'Authorization': `Bearer ${CONFIG.AI_API_KEY}`,
        'Content-Type': 'application/json'
      };
      
      // If model configuration is still set to the Nvidia model default, use gpt-4o-mini
      const model = CONFIG.LLM_MODEL.startsWith('meta/') ? 'gpt-4o-mini' : CONFIG.LLM_MODEL;
      console.log(`[Synthesizer Agent] Calling OpenAI API (${model})...`);
      body = {
        model: model,
        messages: messages,
        temperature: 0.7,
        max_tokens: 1500,
        top_p: 0.9,
      };
    } else {
      // Use Nvidia NIM API
      url = `${CONFIG.NVIDIA_LLM_URL}/chat/completions`;
      headers = {
        'Authorization': `Bearer ${CONFIG.NVIDIA_NIM_API_KEY}`,
        'Content-Type': 'application/json'
      };
      console.log(`[Synthesizer Agent] Calling Nvidia NIM LLM (${CONFIG.LLM_MODEL})...`);
      body = {
        model: CONFIG.LLM_MODEL,
        messages: messages,
        temperature: 0.7,
        max_tokens: 1500,
        top_p: 0.9,
      };
    }

    const response = await axios.post(url, body, { headers });

    const content = response.data?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('Invalid or empty response from LLM API.');
    }

    return content;
  }

  /**
   * Parse LLM output containing <post>...</post> and <prompt>...</prompt> tags
   */
  private parseOutput(output: string): DraftResult {
    const postMatch = output.match(/<post>([\s\S]*?)<\/post>/i);
    const promptMatch = output.match(/<prompt>([\s\S]*?)<\/prompt>/i);

    let postText = postMatch ? postMatch[1]!.trim() : '';
    let imagePrompt = promptMatch ? promptMatch[1]!.trim() : '';

    // Fallbacks if tags are missing
    if (!postText || !imagePrompt) {
      console.warn('[Synthesizer Agent] LLM output did not strictly contain <post> or <prompt> tags. Attempting fallback extraction.');
      
      if (!postText) {
        // If no tags, check if we can divide by some common headers or split
        const parts = output.split(/image prompt|flux prompt/i);
        postText = parts[0] ? parts[0].replace(/<[^>]*>/g, '').trim() : output;
        imagePrompt = parts[1] ? parts[1].replace(/<[^>]*>/g, '').trim() : 'A professional digital illustration representing artificial intelligence and SaaS technology.';
      }
    }

    // Clean up markdown tags that might wrap the content
    postText = postText.replace(/^```[a-zA-Z]*\n/, '').replace(/\n```$/, '');
    imagePrompt = imagePrompt.replace(/^```[a-zA-Z]*\n/, '').replace(/\n```$/, '');

    return { postText, imagePrompt };
  }

  /**
   * Generates initial post text and FLUX prompt from scraped news.
   */
  async generateDraft(newsContext: string): Promise<DraftResult> {
    const systemPrompt = `You are a Senior LinkedIn Content Creator and SaaS Marketing Architect. 
Your goal is to write high-impact, engaging, value-driven LinkedIn posts that read like first-hand expert analysis, rather than marketing fluff. 
Avoid clichés like "In today's fast-paced world" or "game changer". Use strong hooks, bulleted lists for readability, and actionable key takeaways. 
You also create professional, stylistic image generation prompts for FLUX.1-schnell to visually support the post (e.g., modern tech illustration, clean 3D render, vibrant vector graphics, minimal workspace, cyberpunk or futuristic elements).`;

    const userPrompt = `Here is the trending tech/AI/SaaS news for today:
${newsContext}

Select the most compelling story or theme from the news and write:
1. An engaging LinkedIn post that discusses this trend, sharing a bold perspective or actionable advice.
2. A detailed FLUX image generation prompt (1-2 sentences, describing style, mood, details, no text/labels) that aligns with this post.

You MUST wrap the output exactly as follows:
<post>
[Enter LinkedIn post text here]
</post>
<prompt>
[Enter FLUX image generation prompt here]
</prompt>`;

    try {
      const llmOutput = await this.callLLM(systemPrompt, userPrompt);
      return this.parseOutput(llmOutput);
    } catch (error) {
      console.error('[Synthesizer Agent] Error generating initial draft:', (error as Error).message);
      // Return a standard fallback draft so the pipeline does not completely halt
      return {
        postText: `🚀 The SaaS and AI landscape is evolving faster than ever. Keeping up with daily updates is no longer optional—it's critical for survival.\n\nHere are 3 shifts to watch:\n1️⃣ AI-native workflows are replacing traditional SaaS interfaces.\n2️⃣ Open-source LLMs are matching proprietary models in performance.\n3️⃣ Hyper-personalization is driving customer acquisition.\n\nWhat trend are you betting on this year? Let's discuss in the comments! 👇`,
        imagePrompt: `A vibrant digital workspace with neon holographic data visualizations and a futuristic interface, premium 3D render style, clean lighting, 8k resolution`
      };
    }
  }

  /**
   * Refines the current post and prompt based on the user's critique.
   */
  async refineDraft(
    currentText: string,
    currentPrompt: string,
    critique: string,
    history: Array<{ role: 'user' | 'assistant', text: string }>
  ): Promise<DraftResult> {
    const systemPrompt = `You are a professional LinkedIn Editor and Creative Director. 
Your job is to refine an existing LinkedIn post and its corresponding FLUX image generation prompt based on the user's instructions. 
Always respect the user's tone and formatting wishes (e.g. making it shorter, removing emojis, changing focus, etc.).`;

    const userPrompt = `Here is the current state of the post draft:
<current_post>
${currentText}
</current_post>

Here is the current image prompt draft:
<current_prompt>
${currentPrompt}
</current_prompt>

The user requested the following modifications:
"${critique}"

Please update the LinkedIn post and the FLUX prompt accordingly.
If the feedback is only about the post text, keep the image prompt mostly similar but refined if necessary.
If the feedback is about the image, modify the prompt to match.

Format the output exactly using:
<post>
[Updated post text]
</post>
<prompt>
[Updated FLUX image prompt]
</prompt>`;

    try {
      const llmOutput = await this.callLLM(systemPrompt, userPrompt, history);
      return this.parseOutput(llmOutput);
    } catch (error) {
      console.error('[Synthesizer Agent] Error refining draft:', (error as Error).message);
      return {
        postText: currentText,
        imagePrompt: currentPrompt
      };
    }
  }
}
