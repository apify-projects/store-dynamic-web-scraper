import { Actor } from 'apify';
import { HttpCrawler, log } from 'crawlee';
import { type Input, type PageContext } from './types.js';
import { callLlm } from './call-llm.js';
import { callRagStandby, generateRagUrl } from './tools.js';
import { DEFAULT_MAX_CANDIDATES_PER_PAGE, DEFAULT_MODEL, DEFAULT_TEMPERATURE } from './constants.js';

const EVENTS_NAME = {
    START_ACTOR: 'START_ACTOR',
    GPT_API_CALL: 'GPT_API_CALL',
    PUSHING_DATASET: 'PUSHING_DATASET',
};

await Actor.init();
await Actor.charge({ eventName: EVENTS_NAME.START_ACTOR, count: 1 });
const {
    startSources = [],
    prompt,
    maxDepth: maxDepthInput = 3,
    multipleTargets = false,
    model = DEFAULT_MODEL,
    temperature = DEFAULT_TEMPERATURE,
    maxCandidatesPerPage = DEFAULT_MAX_CANDIDATES_PER_PAGE,
} = await Actor.getInput<Input>() ?? {} as Input;

const solvedInputState = await Actor.useState<string[]>('solvedInputs', []);
const pushedUrls = await Actor.useState<Record<string, string[]>>('pushedUrls', {});

const httpCrawler = new HttpCrawler({
    log,
    requestHandlerTimeoutSecs: 60,
    requestHandler: async ({ request, crawler }) => {
        const { currentDepth = 0, inputSource, targetUrl } = request.userData;
        if (!multipleTargets && solvedInputState.includes(inputSource)) {
            return;
        }
        pushedUrls[inputSource] ??= [];

        const query = new URL(request.url).searchParams.get('query');
        log.info(`Evaluating ${query} with depth: ${currentDepth}...`);

        const results = await callRagStandby(request.url);

        if (('errorMessage' in results)) {
            throw new Error(`Found Error message ${results.errorMessage}`);
        }

        await Promise.all(results.map(async (result) => {
            const { markdown, metadata } = result;
            // Search-query start sources have no targetUrl, so use the page RAG found.
            const url: string = targetUrl ?? metadata.url;

            if (!markdown) {
                log.warning(`Skipping result with no markdown content for source: ${url}`);
                return;
            }

            const pageContext: PageContext = {
                title: metadata.title,
                description: metadata.description,
                url,
                depth: currentDepth,
                startSource: inputSource,
            };

            const llmResponse = await callLlm(
                prompt, markdown, inputSource, pageContext, multipleTargets, model, temperature,
            );
            // await Actor.charge({ eventName: EVENTS_NAME.GPT_API_CALL, count: 1 });

            if (llmResponse.answered) {
                log.info(`[depth:${currentDepth}] ✓ Goal reached — ${url}${llmResponse.reason ? ` | ${llmResponse.reason}` : ''}`);
            } else {
                log.warning(`[depth:${currentDepth}] ✗ Goal not reached — ${url}${llmResponse.reason ? ` | ${llmResponse.reason}` : ''}`);
            }

            if (llmResponse.answered) {
                const alreadyPushed = pushedUrls[inputSource].includes(url);
                if (!alreadyPushed) {
                    pushedUrls[inputSource].push(url);
                    const lines = markdown.split('\n');
                    const extractedContent = llmResponse.contentLines
                        ? lines.slice(llmResponse.contentLines.start, llmResponse.contentLines.end + 1).join('\n')
                        : markdown;
                    // eslint-disable-next-line @typescript-eslint/no-unused-vars
                    const { answered, bestUrls, contentLines, ...responseFields } = llmResponse;
                    await crawler.pushData({
                        url,
                        inputSource,
                        depth: currentDepth,
                        ...responseFields,
                        extractedContent: extractedContent?.trim(),
                    });
                    await Actor.charge({ eventName: EVENTS_NAME.PUSHING_DATASET, count: 1 });
                }

                if (!multipleTargets) {
                    solvedInputState.push(inputSource);
                    return;
                }
            }

            if (currentDepth >= maxDepthInput || (!multipleTargets && solvedInputState.includes(inputSource))) {
                return;
            }

            // Every queued page shares its parent's host, so this stays the start host; startSource may be a search query.
            const startHostname = new URL(url).hostname;
            type Candidate = { url: string; label?: string; reason?: string; confidence?: number };
            const candidates: Candidate[] = (llmResponse.bestUrls ?? [])
                .map((entry): Candidate | null => {
                    const raw = typeof entry === 'string' ? entry : (entry.url ?? '');
                    const label = typeof entry === 'string' ? undefined : entry.label;
                    const reason = typeof entry === 'string' ? undefined : entry.reason;
                    const confidence = typeof entry === 'string' ? undefined : entry.confidence;

                    try {
                        const absUrl = new URL(raw, pageContext.url).href;
                        return new URL(absUrl).hostname === startHostname
                            ? { url: absUrl, label, reason, confidence }
                            : null;
                    } catch { return null; }
                })
                .filter((e): e is Candidate => e !== null)
                .slice(0, maxCandidatesPerPage);

            if (candidates.length === 0) return;

            const requestsToAdd = candidates.map((c) => ({
                url: generateRagUrl(c.url),
                uniqueKey: `${c.url}::${inputSource}`,
                skipNavigation: true,
                userData: { currentDepth: currentDepth + 1, inputSource, targetUrl: c.url },
            }));

            const urlList = candidates
                .map((c) => `  - ${c.url}${c.label ? ` [${c.label}]` : ''}`
                    + `${typeof c.confidence === 'number' ? ` (confidence: ${c.confidence})` : ''}`
                    + `${c.reason ? ` | ${c.reason}` : ''}`)
                .join('\n');
            log.info(`[depth:${currentDepth}] Queuing ${requestsToAdd.length} candidate link(s):\n${urlList}`);
            await crawler.addRequests(requestsToAdd);
        }));
    },
});

await httpCrawler.run(startSources.map((startSource) => ({
    url: generateRagUrl(startSource),
    uniqueKey: `${startSource}::${startSource}`,
    skipNavigation: true,
    userData: {
        inputSource: startSource,
        targetUrl: URL.canParse(startSource) ? startSource : undefined,
        currentDepth: 0,
    },
})));

await Actor.exit();
