# LinkedIn Post Spec — Correction Patch v1.1
> Apply this ON TOP of LINKEDIN_POST_SPEC.md. These are targeted fixes based on the first generated post after the spec was applied.

---

## Issue 1: Hook Is Still Weak — Override the Question Hook Pattern

The synthesizer opened with:
> "Is banning Telegram a solution or a mistake?"

This fails for two reasons:
1. A question as Hook Line 1 is the **weakest hook type**. It doesn't create tension — it summarizes. The reader already knows the topic and has no reason to tap "see more".
2. Two questions back-to-back (Lines 1 + 2) kills momentum. A question should only appear as the **closing CTA**, never the opening hook.

### Fix: Ban Questions From Hook Lines 1 and 2

Add this rule to the synthesizer system prompt:

```
CRITICAL HOOK RULE:
- Line 1 (Hook) must NEVER be a question.
- Line 2 (Pull) must NEVER be a question.
- Questions are ONLY allowed as the final closing line (CTA).
- The hook must be a declarative or contrarian statement that withholds the "why" or "how".
```

### What the Hook Should Have Been for This Story

The story is: India bans Telegram → users rush to VPNs and rival apps.

The real tension here is the irony: a ban designed to control communication caused MORE chaotic, unmonitorable communication through VPNs.

Strong hook options (pick whichever fits the LLM's angle):

**Option A — Contrarian:**
> "India's Telegram ban didn't reduce harmful content."
> "It just made it invisible to regulators."

**Option B — Information Gap:**
> "The day India banned Telegram, VPN downloads spiked 300%."
> "That's not a win for the government."

**Option C — Hot Take:**
> "Banning Telegram was the worst thing India could have done for security."
> "Here's the irony nobody's reporting."

**Option D — Surprising Outcome:**
> "India banned Telegram to stop misinformation."
> "It created something far harder to monitor."

Notice: every option uses TWO SHORT DECLARATIVE LINES before the blank line fold. No questions. The reader is hooked by a statement that implies a story they haven't heard yet.

---

## Issue 2: Image Has App Logos / Brand Marks — Hard Ban

The generated image shows the **Telegram logo and wordmark** on a phone screen. This is a trademark violation risk and LinkedIn may flag it.

### Fix: Add Logo/Brand Exclusion to Art Director System Prompt

Add this line to the Art Director prompt's AVOID section and to the FLUX prompt structure:

```
AVOID (add to existing list):
- App logos, brand logos, company wordmarks, or recognizable brand icons of any kind
- Phone screens showing any identifiable app UI or logo
- Named brand colors used in a way that implies a specific company (e.g. Telegram blue + paper plane)
- Any text rendered in the image
```

### What the Image Should Have Been for This Story

The story's visual tension is: **a government trying to block something, but the block creating more pathways around it** — like squeezing water. A physical metaphor works best here.

Good image prompt for this specific story:

```
SUBJECT: A hand pressing down on a single stream of water, causing it to split into dozens of smaller streams flowing around the hand in all directions, shot from above on a dark slate surface
STYLE: Clean editorial photography aesthetic, high contrast
MOOD: Tense and ironic — the attempt to control making things worse
TECHNICAL: 1:1 square, crisp detail, no text, no logos, no UI elements, no brand marks
AVOID: Scales of justice, phone screens, app logos, neon cyberpunk, cityscapes, any recognizable brand imagery
```

This is story-specific, visually striking, and completely brand/logo-free.

---

## Issue 3: Synthesizer Must Explicitly Forbid Question Hooks — Updated Forbidden List

Add to the "DO NOT" section of the synthesizer system prompt:

```
- Open with a question on Line 1 or Line 2 — questions kill hook momentum
- Use two questions anywhere except the final closing CTA
- Summarize the story in the hook — the hook creates tension, not information
```

---

## Summary of Changes to Make in Code

| Location | Change |
|---|---|
| `synthesizer.ts` system prompt | Add the CRITICAL HOOK RULE block from Issue 1 above |
| `synthesizer.ts` DO NOT list | Add the 3 new forbidden patterns from Issue 3 |
| Art Director system prompt | Add logo/brand exclusion to the AVOID block |
| FLUX prompt template | Add "no logos, no brand marks, no app UI, no text in image" to every prompt |

---

## Quick Sanity Check Before Every Post Goes Live

The Telegram bot preview message can include a simple checklist (auto-generated, no user action needed):

```
⚠️ Pre-publish check:
Hook line 1: [X words] — [is it a question? YES/NO]
Hook line 2: [is it a question? YES/NO]
Image: logos detected? [flag if prompt contains brand names]
Character count: [X] / 1900 max
```

This catches the question-hook failure automatically before the user even reviews it.
