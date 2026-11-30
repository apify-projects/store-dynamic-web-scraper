import OpenAI from 'openai';
import { Actor } from 'apify';
import { jsonrepair } from 'jsonrepair';
import type { PageContext } from './types.js';

const openai = new OpenAI({
    baseURL: 'https://openrouter.apify.actor/api/v1',
    apiKey: 'no-key-required-but-must-not-be-empty',
    defaultHeaders: {
        Authorization: `Bearer ${Actor.getEnv().token}`,
    },
});

/**
 * Requests an LLM via OpenRouter to perform an analysis on the provided webpage (passed in a markdown formatted string)
 */
export async function callLlm(
    prompt: string,
    markdownString: string,
    source: string,
    pageContext: PageContext,
    multipleTargets: boolean,
    model: string,
    temperature: number,
): Promise<LLMResponse> {
    const promptPresentation = `Find a respond for this user-prompt: "${prompt}" in a close relation to this source ${source}.`;

    const pageMetadata = `Current page metadata:
- URL: ${pageContext.url}
- Page title: ${pageContext.title}
- Page description: ${pageContext.description}
- Navigation depth: ${pageContext.depth} (0 = start/home page, higher = deeper into the site)
- Start source: ${pageContext.startSource}
- Current datetime (UTC): ${new Date().toISOString()}`;

    const numberedMarkdown = markdownString
        .split('\n')
        .map((line, i) => `${i}: ${line}`)
        .join('\n');

    const contentLinesInstruction = ` Also include "contentLines": { "start": <line_number>, "end": <line_number> } `
        + `with the 0-indexed line range of the PRIMARY body content only — the main text of the page. `
        + `Exclude navigation, ads, footer, sidebars or `
        + `"you might also like" sections. When evaluating whether the goal is met, base your judgment `
        + `on the primary body content only — ignore mentions of the topic in related content previews `
        + `or sidebar links.Use contentLines to reference the content by line numbers only.`;

    const reasonInstruction = ` Always include "reason": "<one sentence in ENGLISH explaining specifically why the goal `
        + `is or is not met — e.g. 'The page does not mention X at all', 'The page covers Y but lacks required field Z', `
        + `'Found the requested data about X on this page'. Be concrete: name the missing or present element, `
        + `not just 'goal not met' or 'criteria not satisfied'. Always write this in English regardless of the page language>".`;

    const bestUrlsSchema = `"bestUrls": array of objects, each with: `
        + `"url": string, `
        + `"label": short English description of the linked page, `
        + `"reason": a statement of what EXPLICIT, DIRECTLY STATED content about the goal you expect on this page — `
        + `based only on the link title, anchor text, or immediately surrounding sentence. `
        + `Do NOT infer from geopolitical context, topic adjacency, or indirect relevance. `
        + `"confidence": integer 0–10 — how certain you are the linked page will contain explicit goal-relevant content `
        + `(10 = near-certain, 7–9 = genuinely confident, below 7 = uncertain or tangential). `
        + `Self-check before including any URL: does the link title or anchor text EXPLICITLY reference the goal topic? `
        + `If your reason contains ANY of these phrases — "does not", "not primarily", "unclear", "may not", "appears not", `
        + `"does not appear", "could", "might", "may", "possibly", "potentially", "geopolitical", "relevant to", `
        + `"related to", "interests" — then confidence is automatically < 7 and you MUST exclude the URL. `
        + `ONLY include a URL if confidence >= 7.`;

    const positiveResponseStructure = multipleTargets
        ? `Return "answered": true ONLY if ALL goal criteria in the user-prompt are fully satisfied on this page. `
            + `If ANY criterion is not met — even partially — you MUST return "answered": false. `
            + `Do NOT return "answered": true merely to indicate you understood the page or can describe it. `
            + `When all criteria are met, include any fields the user-prompt asks for as top-level JSON properties `
            + `(do NOT nest them inside a "response" field) and ${bestUrlsSchema}`
            + `${contentLinesInstruction} ${reasonInstruction}`
        : `Return "answered": true ONLY if ALL goal criteria in the user-prompt are fully satisfied on this page. `
            + `If ANY criterion is not met — even partially — you MUST return "answered": false. `
            + `Do NOT return "answered": true merely to indicate you understood the page or can describe it. `
            + `When all criteria are met, include any fields the user-prompt asks for as top-level JSON properties `
            + `(do NOT nest them inside a "response" field). `
            + `${contentLinesInstruction} ${reasonInstruction}`;

    const negativeResponseStructure = `If you are not able to respond, you should provide a list of text document absolute URLs (extracted from the markdown)`
        + ` that based on their label and url leads to the goal of the user-prompt (current url is ${pageContext.url} try to stick with the domain).`
        + ` Important: some links may have no visible text (empty anchors). Do not ignore these — infer their topic from the nearest preceding sentence, `
        + `heading, or surrounding text and use that context to judge their relevance. CRITICAL: Apply the same strict subject-matter filter you would `
        + `use to decide "answered": true. Only include a URL if the anchor text, surrounding context, or URL path strongly indicates the linked page `
        + `will specifically satisfy ALL criteria in the user-prompt — not merely touch the same general region, field, or political context. `
        + `If the link is only tangentially related (e.g. same region but different country, same topic but different subject), exclude it. `
        + `You should structure this response in a JSON format with these properties: "answered": false, `
        + `${bestUrlsSchema} ${reasonInstruction}`;

    const markdownPresentation = `Try find the answer in this document (lines are numbered for reference):\n${numberedMarkdown}`;

    const content = [
        promptPresentation,
        pageMetadata,
        positiveResponseStructure,
        negativeResponseStructure,
        markdownPresentation,
    ].join('\n\n');

    const completion = await openai.chat.completions.create({
        messages: [{ role: 'user', content }],
        model,
        // GPT-5 reasoning models reject any temperature other than the default 1.
        ...(model.startsWith('openai/gpt-5') ? {} : { temperature }),
        store: false,
        response_format: { type: 'json_object' },
    });
    const raw = completion.choices[0].message.content;
    if (!raw) throw new Error('Empty response from LLM');
    try {
        return JSON.parse(jsonrepair(raw));
    } catch (e) {
        const key = `llm-parse-error-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        await Actor.setValue(key, {
            url: pageContext.url,
            model,
            error: (e as Error).message,
            rawLlmResponse: raw,
        });
        throw e;
    }
}

export interface LLMResponse {
    answered: boolean,
    reason?: string,
    bestUrls?: Array<{ url: string; label?: string; reason?: string; confidence?: number }>,
    contentLines?: { start: number, end: number },
    [key: string]: unknown, // user-prompt fields (title, publishedAt, etc.) land here directly
}
