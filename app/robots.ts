import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { siteUrl } from "@/lib/web/site-url";
import { PROTECTED_PREFIXES } from "@/proxy";

// Only the public landings are meant to be crawled; previews are private links and the CRM needs a session.
export default async function robots(): Promise<MetadataRoute.Robots> {
  const host = (await headers()).get("host") ?? undefined;
  return {
    rules: {
      userAgent: "*",
      allow: ["/p/"],
      disallow: ["/p/preview/", ...PROTECTED_PREFIXES, "/api/", "/login"],
    },
    sitemap: `${siteUrl(host)}/sitemap.xml`,
  };
}
