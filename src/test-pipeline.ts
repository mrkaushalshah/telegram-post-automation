import { connectDb, createSession, getSession } from './db.js';
import { SynthesizerAgent } from './agents/synthesizer.js';
import { ArtDirectorAgent } from './agents/artDirector.js';
import { validateConfig } from './config.js';
import fs from 'fs';

async function runTests() {
  console.log('==================================================');
  console.log('🧪 Starting Pipeline Validation on 3 Story Types');
  console.log('==================================================');

  // Load and validate configurations
  validateConfig();
  await connectDb();

  const synthesizer = new SynthesizerAgent();
  const artDirector = new ArtDirectorAgent();

  const testStories = [
    {
      type: 'regulation',
      summary: 'The European Union AI Act has officially come into force, introducing strict compliance penalties of up to 7% of global annual turnover for companies failing to govern their high-risk AI models correctly. Startups are scrambling to adjust compliance workflows.'
    },
    {
      type: 'product launch',
      summary: 'OpenAI has released GPT-5 (internally named Project Orion), featuring advanced autonomous agentic planning, 10M token context window, and native real-time multimodal reasoning. Developers can now build agents that operate continuously for days.'
    },
    {
      type: 'security breach',
      summary: 'A major security breach has exposed that a popular package on npm was compromised via social engineering of a key maintainer. The malicious update injected backdoors into thousands of production servers across top enterprise software providers.'
    }
  ];

  for (const story of testStories) {
    console.log(`\n--------------------------------------------------`);
    console.log(`📝 Testing Story Type: [${story.type.toUpperCase()}]`);
    console.log(`--------------------------------------------------`);
    console.log(`Context:\n"${story.summary}"\n`);

    console.log('🤖 Invoking Synthesizer Agent...');
    const draft = await synthesizer.generateDraft(story.summary);

    console.log('✅ Synthesizer Response:');
    console.log(`Hook Type: ${draft.hookType || 'N/A'}`);
    console.log(`CTA Type: ${draft.ctaType || 'N/A'}`);
    console.log(`Post length: ${draft.postText.length} characters`);
    console.log(`\nGenerated Post Text:\n"""\n${draft.postText}\n"""\n`);
    
    // Check if post text has hashtags inside the post (should not have any according to the new rules)
    const hashtagsInPost = draft.postText.match(/#\w+/g) || [];
    if (hashtagsInPost.length > 0) {
      console.log(`⚠️ Warning: Post contains hashtags inside the body: ${hashtagsInPost.join(', ')}`);
    } else {
      console.log('✅ Post body has no hashtags inside (conforms to rules).');
    }

    console.log('\n🎨 Invoking Art Director Prompt Generation...');
    const firstLine = draft.postText.split('\n')[0] || '';
    const generatedPrompt = await artDirector.generatePrompt(story.summary, firstLine);
    console.log(`✅ Art Director Editorial Prompt:\n"${generatedPrompt}"\n`);

    // Extract hashtags simulation
    console.log('⚙️ Testing hashtag extraction/comment generation simulation...');
    const hashtagRegex = /#\w+/g;
    const extractedHashtags = draft.postText.match(hashtagRegex) || [];
    console.log(`Extracted Hashtags: ${extractedHashtags.length > 0 ? extractedHashtags.join(' ') : 'None'}`);

    console.log('🖼️ Generating image using FLUX.1-schnell via Nvidia NIM...');
    let imageBase64 = '';
    try {
      imageBase64 = await artDirector.generateImage(generatedPrompt);
      const filename = `test_pipeline_${story.type}_${Date.now()}.png`;
      const localPath = artDirector.saveImageToFile(imageBase64, filename);
      const sizeBytes = fs.statSync(localPath).size;
      console.log(`Saved image to: ${localPath} (${sizeBytes} bytes)`);
      if (sizeBytes < 15000) {
        console.error('❌ WARNING: Image size is extremely small. It might be a solid black image!');
      } else {
        console.log('✅ SUCCESS: Image generated successfully and has a healthy file size.');
      }
    } catch (err: any) {
      console.error('❌ ERROR: Image generation failed:', err.message);
    }

    console.log('💾 Storing session in DB...');
    const session = await createSession(
      'test_chat_id',
      draft.postText,
      generatedPrompt,
      imageBase64,
      `Test - ${story.type}`,
      `http://example.com/test-${story.type}`,
      new Date().toUTCString(),
      draft.hookType,
      draft.ctaType
    );

    console.log(`Session Created: ID=${session.id}`);

    // Verify session retrieval and saved fields
    const retrieved = await getSession(session.id);
    if (retrieved) {
      console.log(`✅ DB verification: hookType=${retrieved.hookType}, ctaType=${retrieved.ctaType}, imageBase64Length=${retrieved.currentImageBase64?.length || 0}`);
      if (retrieved.hookType === draft.hookType && retrieved.ctaType === draft.ctaType) {
        console.log('🎉 DB Verification Passed successfully!');
      } else {
        console.error('❌ DB Verification Failed: Stored values do not match generated values.');
      }
    } else {
      console.error('❌ Failed to retrieve session from DB.');
    }
  }

  console.log('\n==================================================');
  console.log('🎉 All 3 story type tests completed!');
  console.log('==================================================');
  process.exit(0);
}

runTests().catch((err) => {
  console.error('[Test Error] Testing pipeline failed:', err);
  process.exit(1);
});
