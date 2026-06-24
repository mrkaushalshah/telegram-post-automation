import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { CONFIG } from '../config.js';

export class ArtDirectorAgent {
  private apiKey: string;
  private invokeUrl: string;

  constructor() {
    this.apiKey = CONFIG.NVIDIA_NIM_API_KEY;
    this.invokeUrl = CONFIG.NVIDIA_IMAGE_URL;
  }

  /**
   * Helper to make the API call to LLM (either OpenAI or Nvidia NIM)
   */
  private async callLLM(systemPrompt: string, userPrompt: string): Promise<string> {
    const hasOpenAI = CONFIG.AI_API_KEY && CONFIG.AI_API_KEY !== '';
    const hasNvidia = CONFIG.NVIDIA_NIM_API_KEY && CONFIG.NVIDIA_NIM_API_KEY !== 'your_nvidia_api_key_here';

    if (!hasOpenAI && !hasNvidia) {
      throw new Error('Neither AI_API_KEY nor NVIDIA_NIM_API_KEY is configured in environment variables.');
    }

    const messages = [
      { role: 'system', content: systemPrompt },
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
      
      const model = CONFIG.LLM_MODEL.startsWith('meta/') ? 'gpt-4o-mini' : CONFIG.LLM_MODEL;
      console.log(`[Art Director Agent] Calling OpenAI API (${model})...`);
      body = {
        model: model,
        messages: messages,
        temperature: 0.7,
        max_tokens: 500,
        top_p: 0.9,
      };
    } else {
      // Use Nvidia NIM API
      url = `${CONFIG.NVIDIA_LLM_URL}/chat/completions`;
      headers = {
        'Authorization': `Bearer ${CONFIG.NVIDIA_NIM_API_KEY}`,
        'Content-Type': 'application/json'
      };
      console.log(`[Art Director Agent] Calling Nvidia NIM LLM (${CONFIG.LLM_MODEL})...`);
      body = {
        model: CONFIG.LLM_MODEL,
        messages: messages,
        temperature: 0.7,
        max_tokens: 500,
        top_p: 0.9,
      };
    }

    const response = await axios.post(url, body, { headers });
    const content = response.data?.choices?.[0]?.message?.content;
    if (!content) {
      throw new Error('Invalid or empty response from LLM API.');
    }

    return content.trim();
  }

  /**
   * Generates a prompt for FLUX using LLM with Art Director instructions
   */
  async generatePrompt(storySummary: string, postHook: string): Promise<string> {
    const systemPrompt = `You are an editorial art director for a tech-focused LinkedIn publication. Your job is to create one image prompt for FLUX.1-schnell that visually represents this news story.

Rules:
- The image must be SPECIFIC to this story, not generic tech imagery.
- It must work as a standalone visual — someone should understand the topic without reading any text.
- DO NOT use: cityscapes, neon cyberpunk, stock photo clichés, text overlays, logos, hacker-in-hoodie.
- Format your output EXACTLY as the structured block below. Do not output a paragraph, do not output any markdown formatting, do not wrap in code blocks.
- Crucial Safety Rule: Avoid all words depicting physical conflict, violence, coercion, force, trap, gripping, struggling, or physical restraint (like "gripping", "struggling", "force", "trap", "fight", "attack", "threat", "choke", "grab") as these trigger API content filters. Instead, represent tension and conflict through neutral, abstract, or symbolic physical mechanisms (e.g. scales, balanced weights, closed locks, divergent paths, light and shadow, sand glass, gears).

Structure the image prompt in this exact format (no markdown, no quotes):
SUBJECT: [What is literally depicted — specific, not abstract. Use neutral, concrete visual metaphors.]
STYLE: Clean editorial illustration, flat depth-of-field, conceptual magazine cover aesthetic
MOOD: [Pick one: tense / uncertain / optimistic / critical / investigative] — expressed through cool/warm color temperature
TECHNICAL: High detail, crisp lines, 1:1 square aspect ratio optimized for LinkedIn feed, no text overlays, no logos, no brand marks, no app UI, no text in image, no UI mockups
AVOID: Generic cityscapes, neon cyberpunk, Times Square aesthetic, stock-photo clichés, blurry backgrounds, lens flares, app logos, brand logos, company wordmarks, or recognizable brand icons of any kind, phone screens showing any identifiable app UI or logo, named brand colors used in a way that implies a specific company (e.g. Telegram blue + paper plane), any text rendered in the image

Story summary: ${storySummary}
Post hook: ${postHook}`;

    const userPrompt = `Create the FLUX.1-schnell image prompt for the story summary and post hook provided above in the exact requested format. Respond with ONLY the formatted prompt and nothing else.`;

    try {
      const generatedPrompt = await this.callLLM(systemPrompt, userPrompt);
      // Clean up markdown quotes or tags if LLM wraps it
      return generatedPrompt.replace(/^"|"$/g, '').trim();
    } catch (error) {
      console.error('[Art Director Agent] Error generating prompt with LLM:', (error as Error).message);
      // Fallback
      return `SUBJECT: Clean editorial illustration representing: ${storySummary}. Conceptual magazine cover aesthetic.
STYLE: Clean editorial illustration, flat depth-of-field, conceptual magazine cover aesthetic
MOOD: tense
TECHNICAL: High detail, crisp lines, 1:1 square aspect ratio optimized for LinkedIn feed, no text overlays, no logos, no brand marks, no app UI, no text in image, no UI mockups
AVOID: Generic cityscapes, neon cyberpunk, Times Square aesthetic, stock-photo clichés, blurry backgrounds, lens flares, app logos, brand logos, company wordmarks, or recognizable brand icons of any kind, phone screens showing any identifiable app UI or logo, named brand colors used in a way that implies a specific company (e.g. Telegram blue + paper plane), any text rendered in the image`;
    }
  }

  /**
   * Generates an image using FLUX.1-schnell via Nvidia NIM.
   * Returns a base64 encoded string representing the image.
   */
  async generateImage(prompt: string): Promise<string> {
    if (!this.apiKey) {
      throw new Error('NVIDIA_NIM_API_KEY is not configured in environment variables.');
    }

    console.log(`[Art Director Agent] Requesting image generation for prompt: "${prompt}"`);

    // NVIDIA NIM's black-forest-labs/flux.1-schnell endpoint strictly limits steps to [1, 4].
    // If using the schnell endpoint, we cap steps at 4. Otherwise, use 8.
    const isSchnell = this.invokeUrl.includes('flux.1-schnell');
    const steps = isSchnell ? 4 : 8;

    const payload = {
      prompt: prompt,
      width: 1024,
      height: 1024,
      seed: Math.floor(Math.random() * 1000000), // Randomize seed for variation
      steps: steps
    };

    const response = await axios.post(
      this.invokeUrl,
      payload,
      {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json'
        }
      }
    );

    const responseData = response.data;
    let base64String = '';

    // Check standard Nvidia NIM artifacts response structure
    if (responseData.artifacts && responseData.artifacts[0] && responseData.artifacts[0].base64) {
      base64String = responseData.artifacts[0].base64;
    } 
    // Fallback: Check OpenAI-compatible standard b64_json format
    else if (responseData.data && responseData.data[0] && responseData.data[0].b64_json) {
      base64String = responseData.data[0].b64_json;
    }
    // Fallback: check if the response data directly contains base64 string
    else if (typeof responseData === 'string' && responseData.startsWith('data:image')) {
      base64String = responseData.split(',')[1] || '';
    } else {
      console.error('[Art Director Agent] Unexpected response payload structure:', JSON.stringify(responseData).slice(0, 500));
      throw new Error('Failed to find image base64 data in the Nvidia NIM response.');
    }

    console.log('[Art Director Agent] Image generated successfully.');
    return base64String;
  }

  /**
   * Saves the generated base64 image data to a file in the temp directory.
   * Returns the absolute file path.
   */
  saveImageToFile(base64Data: string, filename: string): string {
    if (!fs.existsSync(CONFIG.TEMP_DIR)) {
      fs.mkdirSync(CONFIG.TEMP_DIR, { recursive: true });
    }

    const filePath = path.join(CONFIG.TEMP_DIR, filename);
    const buffer = Buffer.from(base64Data, 'base64');
    fs.writeFileSync(filePath, buffer);
    console.log(`[Art Director Agent] Saved image locally to ${filePath}`);
    return filePath;
  }
}
