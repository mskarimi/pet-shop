export const DEFAULT_POST_LOGIN_REDIRECT = "/account/profile"

/**
 * Accepts only same-origin relative callback paths and rejects protocol-relative,
 * backslash, or control-character bypasses.
 */
export const getSafeCallbackUrl = (callbackUrl: string | null): string | null => {
  if (
    !callbackUrl ||
    !callbackUrl.startsWith("/") ||
    callbackUrl.startsWith("//") ||
    callbackUrl.includes("\\") ||
    /[\t\n\r]/.test(callbackUrl)
  ) {
    return null
  }

  return callbackUrl
}

/**
 * Resolves the single post-login navigation target, prioritizing a valid
 * callback URL before falling back to the server-provided or default path.
 */
export const resolvePostLoginRedirect = (
  callbackUrl: string | null,
  fallbackRedirect?: string | null,
): string =>
  getSafeCallbackUrl(callbackUrl) ??
  getSafeCallbackUrl(fallbackRedirect ?? null) ??
  DEFAULT_POST_LOGIN_REDIRECT
