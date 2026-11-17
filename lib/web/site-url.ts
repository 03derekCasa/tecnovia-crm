// Canonical site origin: NEXT_PUBLIC_SITE_URL, else Vercel's production URL, else the request host.
export function siteUrl(requestHost?: string): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  let url: string;
  if (configured) url = configured;
  else if (vercel) url = `https://${vercel}`;
  else if (requestHost) url = `${/^(localhost|127\.0\.0\.1)(:|$)/.test(requestHost) ? "http" : "https"}://${requestHost}`;
  else url = "http://localhost:3000";
  return url.replace(/\/+$/, "");
}

export function publicPageUrl(slug: string, requestHost?: string): string {
  return `${siteUrl(requestHost)}/p/${slug}`;
}

export function previewPageUrl(token: string, requestHost?: string): string {
  return `${siteUrl(requestHost)}/p/preview/${token}`;
}
