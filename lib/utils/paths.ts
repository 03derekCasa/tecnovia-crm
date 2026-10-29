/**
 * Stored urls are only linked when they are in-app paths: "/x", not "//host" or "/\host" (both protocol-relative in
 * browsers) nor "javascript:".
 */
export const isInternalPath = (url: string | null): url is string =>
  !!url && url.startsWith("/") && !url.startsWith("//") && !url.startsWith("/\\");
