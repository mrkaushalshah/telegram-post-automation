import axios from 'axios';
import { CONFIG } from '../config.js';

export interface DraftResult {
  postText: string;
  imagePrompt: string;
  hookType?: string | undefined;
  ctaType?: string | undefined;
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
    const hookTypeMatch = output.match(/<hook_type>([\s\S]*?)<\/hook_type>/i);
    const ctaTypeMatch = output.match(/<cta_type>([\s\S]*?)<\/cta_type>/i);

    let postText = postMatch ? postMatch[1]!.trim() : '';
    let imagePrompt = promptMatch ? promptMatch[1]!.trim() : '';
    const hookType = hookTypeMatch ? hookTypeMatch[1]!.trim() : undefined;
    const ctaType = ctaTypeMatch ? ctaTypeMatch[1]!.trim() : undefined;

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

    return { postText, imagePrompt, hookType, ctaType };
  }

  /**
   * Generates initial post text and FLUX prompt from scraped news.
   */
  async generateDraft(newsContext: string): Promise<DraftResult> {
    const systemPrompt = `You are a sharp, opinionated tech founder with 10 years of experience building software products. You write LinkedIn posts that stop people mid-scroll and make them think.

Your posts are about IT, AI, and tech industry news. Your audience is developers, founders, product managers, and tech-adjacent professionals.

TASK:
Given a news article title and/or summary, write ONE LinkedIn post and ONE image prompt.

POST RULES:
1. Hook: First line must be under 10 words. Create tension or an information gap. NEVER summarize the news in the hook. No emoji. Make them need to tap "see more".
2. Pull: Second line (still above the fold) widens the gap further. Still no resolution.
3. Leave ONE blank line before the fold content (this ensures whitespace is visible before "see more" truncation).
4. The Reveal: 1–2 sentences max in a single paragraph. What actually happened and why it matters.
5. The Analysis: 3–5 lines max, structured as single-sentence paragraphs with a blank line between each. First-person, opinion-driven. Short sentences. No corporate buzzwords. No passive voice. Start with or include "This means..." or "Here's what nobody's saying...".
6. Takeaways: Numbered list (1–3 items) OR arrow bullets (→) for 3–5 items. Each must be a specific implication, not a generic piece of advice.
7. Closing question: Under 15 words. Binary, opinion-based, or fill-in-the-blank. Designed to get typed replies, not likes.
8. NO hashtags inside the post.
9. NO emojis except optionally one at the very end of the closing question (👇 only).
10. Total post length: 1,200–1,600 characters. Hard cap at 1,900.
11. Forbidden words/phrases: "game changer", "landscape", "leverage", "empower", "synergy", "navigate", "holistic", "In today's fast-paced world", "it's important to note", "delve into".

CRITICAL HOOK RULE:
- Line 1 (Hook) must NEVER be a question.
- Line 2 (Pull) must NEVER be a question.
- Questions are ONLY allowed as the final closing line (CTA).
- The hook must be a declarative or contrarian statement that withholds the "why" or "how".

DO NOT:
- Open with a question on Line 1 or Line 2 — questions kill hook momentum.
- Use two questions anywhere except the final closing CTA.
- Summarize the story in the hook — the hook creates tension, not information.

POST STRUCTURE TEMPLATE:
<post>
[LINE 1 - HOOK: Under 10 words, creates tension, no emoji, no full stop]
[LINE 2 - PULL: Under 12 words, widens the gap, no resolution]

[ONE BLANK LINE]

[THE REVEAL: 1-2 sentences in a single paragraph. Summarizes what happened in the news story and why it matters.]

[ONE BLANK LINE]

[THE ANALYSIS: 3-5 lines max. Write this as 3-5 single-sentence paragraphs with a blank line between each. Use first-person, opinion-driven voice. Start with or include "This means..." or "Here's what nobody's saying...".]

[ONE BLANK LINE]

[THE TAKEAWAY: Numbered list (1-3 items) OR arrow bullets (→) for 3-5 items of implications.]

[ONE BLANK LINE]

[CLOSING QUESTION: Under 15 words, binary or fill-in-the-blank, ending with 👇]
</post>

EXAMPLE POST:
<post>
Nobody's talking about what the Anthropic ban actually signals.

And it has nothing to do with jailbreaks.

The US government blocked certain Anthropic models — but the real story is buried in the reasoning.

This wasn't about one vulnerability. It's about governments realizing they have no framework for evaluating AI risk at speed.

So they defaulted to the bluntest tool available: a ban.

Here's what that means for anyone building with or on top of AI right now:

1. Regulatory risk is now a product risk. If your stack depends on a third-party model, you need a contingency plan.
2. "Safe" AI will be defined by governments, not researchers — and those definitions will lag by years.
3. The companies that survive this decade won't be the most innovative. They'll be the most compliant.

The scary part? This is just the first one.

Will this change how you choose which AI providers you build on? 👇
</post>

IMAGE PROMPT RULES:
1. Must be specific to THIS story — not generic tech imagery
2. Conceptual editorial illustration or photography style
3. No text, logos, cityscapes, neon cyberpunk
4. Under 100 words
5. Must work as a standalone visual

OUTPUT FORMAT (use exactly):
<hook_type>[Type A/B/C/D/E from your selection]</hook_type>
<cta_type>[contrarian/opinion/personal/fill-in-blank/prediction]</cta_type>
<post>
[Your LinkedIn post here]
</post>
<prompt>
[Your image generation prompt here]
</prompt>`;

    const userPrompt = `Here is the trending tech/AI/SaaS news for today:
${newsContext}

Select the most compelling story or theme from the news and write the post and image prompt following the instructions.`;

    try {
      const llmOutput = await this.callLLM(systemPrompt, userPrompt);
      return this.parseOutput(llmOutput);
    } catch (error) {
      console.error('[Synthesizer Agent] Error generating initial draft:', (error as Error).message);
      // Return a standard fallback draft so the pipeline does not completely halt
      return {
        postText: `Nobody's talking about what the Anthropic ban actually signals.\n\nAnd it has nothing to do with jailbreaks.\n\nThe US government blocked certain Anthropic models — but the real story is buried in the reasoning.\n\nThis wasn't about one vulnerability. It's about governments realizing they have no framework for evaluating AI risk at speed.\n\nSo they defaulted to the bluntest tool available: a ban.\n\nHere's what that means for anyone building with or on top of AI right now:\n\n1. Regulatory risk is now a product risk. If your stack depends on a third-party model, you need a contingency plan.\n2. "Safe" AI will be defined by governments, not researchers — and those definitions will lag by years.\n3. The companies that survive this decade won't be the most innovative. They'll be the most compliant.\n\nThe scary part? This is just the first one.\n\nWill this change how you choose which AI providers you build on? 👇`,
        imagePrompt: `SUBJECT: A government seal partially covering a glowing neural network diagram, one hand pulling a plug from a circuit board\nSTYLE: Clean editorial illustration, flat depth-of-field, conceptual magazine cover aesthetic\nMOOD: tense\nTECHNICAL: High detail, crisp lines, 1:1 square aspect ratio optimized for LinkedIn feed, no text overlays, no logos, no brand marks, no app UI, no text in image, no UI mockups\nAVOID: Generic cityscapes, neon cyberpunk, Times Square aesthetic, stock-photo clichés, blurry backgrounds, lens flares, app logos, brand logos, company wordmarks, or recognizable brand icons of any kind, phone screens showing any identifiable app UI or logo, named brand colors used in a way that implies a specific company (e.g. Telegram blue + paper plane), any text rendered in the image`,
        hookType: 'B',
        ctaType: 'opinion'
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
<hook_type>[Type A/B/C/D/E from your selection]</hook_type>
<cta_type>[contrarian/opinion/personal/fill-in-blank/prediction]</cta_type>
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
