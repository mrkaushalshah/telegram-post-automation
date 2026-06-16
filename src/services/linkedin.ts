import axios from 'axios';
import { CONFIG } from '../config.js';

export class LinkedInService {
  private accessToken: string;
  private personUrn: string;

  constructor() {
    this.accessToken = CONFIG.LINKEDIN_ACCESS_TOKEN;
    this.personUrn = CONFIG.LINKEDIN_PERSON_URN;
  }

  /**
   * Main orchestrator function: uploads an image and creates a LinkedIn post.
   * If no image is provided, publishes a text-only post instead.
   * @param text The body text of the LinkedIn post.
   * @param imageBase64 The base64-encoded image data.
   */
  async publishPost(text: string, imageBase64?: string): Promise<string> {
    if (!this.accessToken || !this.personUrn) {
      throw new Error('LINKEDIN_ACCESS_TOKEN and LINKEDIN_PERSON_URN are required to publish posts.');
    }

    if (!imageBase64 || imageBase64.trim() === '') {
      console.log('[LinkedIn Service] No image provided. Publishing a text-only post...');
      return this.createTextOnlyPost(text);
    }

    console.log('[LinkedIn Service] Initializing LinkedIn post publishing with image...');

    // 1. Convert base64 to buffer
    const imageBuffer = Buffer.from(imageBase64, 'base64');

    // 2. Register media upload
    const { uploadUrl, assetUrn } = await this.registerImageUpload();

    // 3. Upload binary image to the upload URL
    await this.uploadImageBinary(uploadUrl, imageBuffer);

    // 4. Create the final post referencing the uploaded image asset
    const postUrl = await this.createUgcPost(text, assetUrn);

    console.log('[LinkedIn Service] Post published successfully!');
    return postUrl;
  }

  /**
   * Step 1: Register the image upload with LinkedIn to get the upload URL and asset URN.
   */
  private async registerImageUpload(): Promise<{ uploadUrl: string; assetUrn: string }> {
    console.log('[LinkedIn Service] Registering image upload with LinkedIn...');
    
    const url = 'https://api.linkedin.com/v2/assets?action=registerUpload';
    const body = {
      registerUploadRequest: {
        recipes: ['urn:li:digitalmediaRecipe:feedshare-image'],
        owner: this.personUrn,
        supportedUploadMechanism: ['SYNCHRONOUS_UPLOAD'],
        serviceRelationships: [
          {
            relationshipType: 'OWNER',
            identifier: 'urn:li:userGeneratedContent'
          }
        ]
      }
    };

    try {
      const response = await axios.post(url, body, {
        headers: {
          'Authorization': `Bearer ${this.accessToken}`,
          'X-Restli-Protocol-Version': '2.0.0',
          'Content-Type': 'application/json'
        }
      });

      const value = response.data?.value;
      if (!value) {
        throw new Error('No upload data returned from LinkedIn registerUpload.');
      }

      const uploadUrl = value.uploadMechanism?.['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest']?.uploadUrl;
      const assetUrn = value.asset;

      if (!uploadUrl || !assetUrn) {
        throw new Error('Failed to parse uploadUrl or asset URN from registerUpload response.');
      }

      console.log(`[LinkedIn Service] Registered upload. Asset URN: ${assetUrn}`);
      return { uploadUrl, assetUrn };
    } catch (error: any) {
      console.error('[LinkedIn Service] registerUpload failed:', error.response?.data || error.message);
      throw new Error(`LinkedIn Image Registration Failed: ${error.response?.data?.message || error.message}`);
    }
  }

  /**
   * Step 2: Upload the binary image buffer to LinkedIn's temporary upload URL.
   */
  private async uploadImageBinary(uploadUrl: string, imageBuffer: Buffer): Promise<void> {
    console.log('[LinkedIn Service] Uploading binary image data to LinkedIn...');
    
    try {
      await axios.put(uploadUrl, imageBuffer, {
        headers: {
          'Content-Type': 'image/jpeg',
          'Authorization': `Bearer ${this.accessToken}`
        }
      });
      console.log('[LinkedIn Service] Binary image uploaded successfully.');
    } catch (error: any) {
      console.error('[LinkedIn Service] Binary upload failed:', error.response?.data || error.message);
      throw new Error(`LinkedIn Image Binary Upload Failed: ${error.response?.data?.message || error.message}`);
    }
  }

  /**
   * Step 3: Publish the post on LinkedIn containing the text and the uploaded image asset.
   */
  private async createUgcPost(text: string, assetUrn: string): Promise<string> {
    console.log('[LinkedIn Service] Creating UGC post on LinkedIn...');
    
    const url = 'https://api.linkedin.com/v2/ugcPosts';
    const body = {
      author: this.personUrn,
      lifecycleState: 'PUBLISHED',
      specificContent: {
        'com.linkedin.ugc.ShareContent': {
          shareCommentary: {
            text: text
          },
          shareMediaCategory: 'IMAGE',
          media: [
            {
              status: 'READY',
              description: {
                text: 'Generated Automation Image'
              },
              media: assetUrn
            }
          ]
        }
      },
      visibility: {
        'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC'
      }
    };

    try {
      const response = await axios.post(url, body, {
        headers: {
          'Authorization': `Bearer ${this.accessToken}`,
          'X-Restli-Protocol-Version': '2.0.0',
          'Content-Type': 'application/json'
        }
      });

      const postId = response.data?.id;
      // Format a friendly URL. For shares, you can construct a post view link if you have the ID.
      // Typical format: https://www.linkedin.com/feed/update/urn:li:share:<id>
      // The ugcPost id is usually in the format: urn:li:ugcPost:12345
      const shareId = postId ? postId.replace('urn:li:ugcPost:', '') : '';
      const postUrl = shareId ? `https://www.linkedin.com/feed/update/urn:li:share:${shareId}` : 'https://www.linkedin.com';

      console.log(`[LinkedIn Service] Created post. URN ID: ${postId}`);
      return postUrl;
    } catch (error: any) {
      console.error('[LinkedIn Service] ugcPost creation failed:', error.response?.data || error.message);
      throw new Error(`LinkedIn UGC Post Creation Failed: ${error.response?.data?.message || error.message}`);
    }
  }

  /**
   * Helper: Publish a text-only UGC post.
   */
  private async createTextOnlyPost(text: string): Promise<string> {
    console.log('[LinkedIn Service] Creating text-only UGC post on LinkedIn...');
    
    const url = 'https://api.linkedin.com/v2/ugcPosts';
    const body = {
      author: this.personUrn,
      lifecycleState: 'PUBLISHED',
      specificContent: {
        'com.linkedin.ugc.ShareContent': {
          shareCommentary: {
            text: text
          },
          shareMediaCategory: 'NONE'
        }
      },
      visibility: {
        'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC'
      }
    };

    try {
      const response = await axios.post(url, body, {
        headers: {
          'Authorization': `Bearer ${this.accessToken}`,
          'X-Restli-Protocol-Version': '2.0.0',
          'Content-Type': 'application/json'
        }
      });

      const postId = response.data?.id;
      const shareId = postId ? postId.replace('urn:li:ugcPost:', '') : '';
      const postUrl = shareId ? `https://www.linkedin.com/feed/update/urn:li:share:${shareId}` : 'https://www.linkedin.com';

      console.log(`[LinkedIn Service] Created text-only post. URN ID: ${postId}`);
      return postUrl;
    } catch (error: any) {
      console.error('[LinkedIn Service] ugcPost creation failed:', error.response?.data || error.message);
      throw new Error(`LinkedIn UGC Post Creation Failed: ${error.response?.data?.message || error.message}`);
    }
  }
}
