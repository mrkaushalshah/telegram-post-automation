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
   * Generates an image using FLUX.1-schnell via Nvidia NIM.
   * Returns a base64 encoded string representing the image.
   */
  async generateImage(prompt: string): Promise<string> {
    if (!this.apiKey) {
      throw new Error('NVIDIA_NIM_API_KEY is not configured in environment variables.');
    }

    console.log(`[Art Director Agent] Requesting image generation for prompt: "${prompt}"`);

    const payload = {
      prompt: prompt,
      width: 1024,
      height: 1024,
      seed: Math.floor(Math.random() * 1000000), // Randomize seed for variation
      steps: 4 // FLUX.1-schnell is optimized for 4 steps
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
