import "server-only"

const CRAWLER_USER_AGENT_PATTERN =
  /bot|crawler|spider|crawling|googlebot|bingbot|slurp|duckduckbot|baiduspider|yandexbot|sogou|exabot|facebot|facebookexternalhit|ia_archiver|semrushbot|ahrefsbot|mj12bot|dotbot|petalbot|applebot|twitterbot|linkedinbot|pinterest|whatsapp|telegrambot|discordbot|slackbot|embedly|quora link preview|showyoubot|outbrain|w3c_validator/i

const CRAWLER_HEADER_NAMES = [
  "x-openai-searchbot",
  "x-bingbot",
  "x-googlebot",
] as const

type HeaderReader = Pick<Headers, "get">

export const isCrawlerUserAgent = (userAgent: string | null) => {
  if (!userAgent) {
    return false
  }

  return CRAWLER_USER_AGENT_PATTERN.test(userAgent)
}

export const isCrawlerRequest = (headers: HeaderReader) => {
  if (isCrawlerUserAgent(headers.get("user-agent"))) {
    return true
  }

  return CRAWLER_HEADER_NAMES.some((headerName) => {
    const headerValue = headers.get(headerName)

    return typeof headerValue === "string" && headerValue.length > 0
  })
}
