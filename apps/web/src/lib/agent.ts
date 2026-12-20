/**
 * Coarse sorting of a user agent for the edition access log. Only a label is
 * kept, never the user agent itself — enough for the teacher to tell "opened
 * in a phone browser" from "a link preview fetched it", too little to tell
 * one phone from another.
 *
 * The list is best effort and only a hint: a robot that pretends to be a
 * browser passes as a browser here, and an unusual browser may land among the
 * unknown. That is why a human opening is not decided by the user agent
 * alone — it needs the page's own script to report from a visible tab
 * (`AccessConfirmation.tsx`) — and why the teacher's view calls the sorting
 * approximate.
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
  /facebookexternalhit|facebookcatalog|meta-externalagent|telegrambot|twitterbot|slackbot|slack-imgproxy|discordbot|linkedinbot|skypeuripreview|microsoftpreview|teamsbot|line-poker|redditbot|embedly|iframely|outbrain|vkshare|applebot|bingpreview|google-pagerenderer|googleother|zoominfobot|cardyb/i

/**
 * Apps that announce themselves by name both when fetching a preview and when
 * a person opens the link in the app's built-in browser. Only the bare form
 * (`WhatsApp/2.23`) is a preview; inside a full browser user agent the name
 * means a pupil scanned the code in that app, which is an opening.
 */
const APP_PREVIEW = /whatsapp|viber|snapchat|pinterest|signal|mastodon|bluesky/i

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
  // Every browser in use announces itself as `Mozilla/5.0 (…)`.
  const browserShaped = /^Mozilla\/5\.0 \(/.test(ua)
  if (LINK_PREVIEW.test(ua) || (!browserShaped && APP_PREVIEW.test(ua))) {
    return { source: 'automated', agent: 'nahled-odkazu' }
  }
  if (SEARCH_ENGINE.test(ua)) return { source: 'automated', agent: 'vyhledavac' }
  if (AUTOMATED_TOOL.test(ua)) return { source: 'automated', agent: 'automaticky-nastroj' }
  if (!browserShaped) return { source: 'unknown', agent: 'neznamy' }
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) return { source: 'browser', agent: 'tablet' }
  if (/Mobile|iPhone|iPod|Android/i.test(ua)) return { source: 'browser', agent: 'mobil' }
  return { source: 'browser', agent: 'pocitac' }
}
