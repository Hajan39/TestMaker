/**
 * Coarse sorting of a user agent for the edition access log. Only a label is
 * kept, never the user agent itself — enough for the teacher to tell "opened
 * in a phone browser" from "a link preview fetched it", too little to tell
 * one phone from another.
 *
 * The list is best effort: a robot that pretends to be a browser passes as a
 * browser here. That is why a human opening is not decided by the user agent
 * alone — it needs the page's own script to report from a visible tab
 * (`components/EditionNotice.tsx`).
 */

export type AgentSource = 'browser' | 'automated' | 'unknown'

/** Stored labels. Robots: what kind of tool; browsers: what kind of device. */
export type AgentLabel =
  | 'nahled-odkazu'
  | 'ai-asistent'
  | 'vyhledavac'
  | 'automaticky-nastroj'
  | 'mobil'
  | 'tablet'
  | 'pocitac'
  | 'neznamy'

export interface AgentClass {
  source: AgentSource
  agent: AgentLabel
}

/** Link previews: messengers and social networks fetch a pasted link to draw a card. */
const LINK_PREVIEW =
  /facebookexternalhit|facebookcatalog|meta-externalagent|whatsapp|telegrambot|twitterbot|slackbot|slack-imgproxy|discordbot|linkedinbot|skypeuripreview|microsoftpreview|teamsbot|viber|line-poker|snapchat|pinterest|redditbot|embedly|iframely|outbrain|vkshare|applebot|bingpreview|google-pagerenderer|googleother|zoominfobot|signal|mastodon|bluesky|cardyb/i

/** Tools that read a page on behalf of an AI assistant or to train one. */
const AI_ASSISTANT =
  /chatgpt|gptbot|oai-searchbot|openai|claude|anthropic|perplexity|cohere|gemini|google-extended|bard|copilot|youbot|ccbot|bytespider|diffbot|amazonbot|meta-externalfetcher|mistral|duckassist|petalbot/i

const SEARCH_ENGINE = /googlebot|bingbot|yandex|baiduspider|duckduckbot|seznambot|qwantify|ecosia|sogou|exabot/i

/** Libraries, headless browsers and anything that calls itself a bot. */
const AUTOMATED_TOOL =
  /headlesschrome|phantomjs|puppeteer|playwright|selenium|webdriver|lighthouse|curl\/|wget\/|python-|python\/|aiohttp|httpx|go-http-client|okhttp|java\/|libwww|node-fetch|undici|axios|postman|insomnia|scrapy|crawler|spider|\bbot\b|bot\/|preview|fetcher|monitor|uptime|check_http|scanner/i

/**
 * Sorts a user agent. A missing one is `unknown` — real browsers always send
 * it, but an empty header alone is no proof of a robot either.
 */
export function classifyAgent(userAgent: string | null | undefined): AgentClass {
  const ua = (userAgent ?? '').trim()
  if (!ua) return { source: 'unknown', agent: 'neznamy' }
  if (AI_ASSISTANT.test(ua)) return { source: 'automated', agent: 'ai-asistent' }
  if (LINK_PREVIEW.test(ua)) return { source: 'automated', agent: 'nahled-odkazu' }
  if (SEARCH_ENGINE.test(ua)) return { source: 'automated', agent: 'vyhledavac' }
  if (AUTOMATED_TOOL.test(ua)) return { source: 'automated', agent: 'automaticky-nastroj' }
  // Every browser in use announces itself as `Mozilla/5.0 (…)`.
  if (!/^Mozilla\/5\.0 \(/.test(ua)) return { source: 'unknown', agent: 'neznamy' }
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) return { source: 'browser', agent: 'tablet' }
  if (/Mobile|iPhone|iPod|Android/i.test(ua)) return { source: 'browser', agent: 'mobil' }
  return { source: 'browser', agent: 'pocitac' }
}
