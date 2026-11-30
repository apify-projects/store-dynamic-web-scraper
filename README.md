## What does Dynamic Web Scraper do?
Dynamic Web Scraper is an open-source Apify Actor that gathers information online by simulating user browsing behavior on the web. It reduces the time and amount of scraped web pages by using an LLM (via OpenRouter) to make decisions regarding browser navigation and results evaluation.

Dynamic Web Scraper takes as input a prompt and a list of initial URLs or Google queries. The model then decides which URLs should be visited in order to provide the best answer to the prompt.

After you start this Actor, you will see additional Runs of [RAG Web Browser Actor](https://apify.com/apify/rag-web-browser) as it is used to scrape the required informations.

## Example

### An example of the JSON INPUT for the Actor:
```json
{
    "maxDepth": 3,
    "prompt": "Why do people enjoy this beverage so much? Return the answer in an \"answer\" field, max 10 words.",
    "startSources": [
        "coca-cola",
        "https://en.wikipedia.org/wiki/Nestea"
    ],
    "model": "openai/gpt-4o-mini",
    "multipleTargets": false
}
```

### Input options
- `startSources` – URLs or Google queries to start from.
- `prompt` – what to find. Name the fields you want in the output (e.g. `"answer"`, `"title"`, `"publishedAt"`).
- `maxDepth` (default `3`) – how many links deep to follow from each start source.
- `multipleTargets` (default `false`) – keep crawling after a match to collect multiple results per source (e.g. all news articles about a topic).
- `model` (default `openai/gpt-4o-mini`) – LLM used via OpenRouter.
- `temperature` (default `0`) – LLM sampling temperature. Ignored for GPT-5 models.
- `maxCandidatesPerPage` (default `10`) – max links queued from each page.

### An example of the JSON results produced by the Actor:
Fields you ask for in the prompt (here `answer`) are added at the top level of each item.
`depth` is the number of links followed from the start source (`0` = start page).
Sources where nothing was found produce no item.
```json
[
    {
        "url": "https://www.coca-colacompany.com/",
        "inputSource": "coca-cola",
        "depth": 0,
        "reason": "The page describes Coca-Cola's refreshing taste and role in shared moments.",
        "answer": "Coca-Cola is refreshing, sweet, and brings joyful moments universally.",
        "extractedContent": "# The Coca-Cola Company\n..."
    },
    {
        "url": "https://en.wikipedia.org/wiki/Nestea",
        "inputSource": "https://en.wikipedia.org/wiki/Nestea",
        "depth": 0,
        "reason": "The article explains Nestea's flavors and wide availability.",
        "answer": "Refreshing, flavorful, convenient, and widely available iced tea option.",
        "extractedContent": "# Nestea\n..."
    }
]
```

## Development
If you are interested in the development check out the [GitHub Repository](https://github.com/apify-projects/store-dynamic-web-scraper).
Feel free to inspire yourself or contribute with your own ideas!

This Actor calls LLMs through the Apify OpenRouter proxy using the [openai](https://www.npmjs.com/package/openai) package. It authenticates with your Apify token, so no OpenAI or OpenRouter key is needed. For local development, log in with `apify login` (or set `APIFY_TOKEN`).

## Why scrape websites dynamically?
Dynamic web scraping allows for more efficient data extraction by automating the browsing process. It can help gather specific information from websites that may not be easily accessible through traditional scraping methods.

## How to use Dynamic Web Scraper
To use Dynamic Web Scraper, follow these steps:
1. Click on Try for free.
2. Enter the prompt and a list of initial URLs or Google queries.
3. Click on Run.
4. Once the actor has finished, preview or download your data from the Dataset tab.

## How much will it cost to use Dynamic Web Scraper?
Apify provides $5 free usage credits every month on the Apify Free plan. For more extensive data extraction needs, consider upgrading to a paid Apify subscription.

## Tips for using Dynamic Web Scraper
- Ensure that your prompt is clear and specific to get accurate results.
- Monitor the actor's progress to ensure it is navigating the web effectively.

## Is it legal to use Dynamic Web Scraper?
It is important to be aware of legal considerations when scraping websites, especially regarding data privacy regulations such as GDPR. Ensure that you have a legitimate reason for scraping and consult legal advice if needed.
For more information on the legality of web scraping, read our blog post: [Is Web Scraping Legal?](https://blog.apify.com/is-web-scraping-legal/)
