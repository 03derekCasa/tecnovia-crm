import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { listPublishedSlugs } from "@/lib/services/web/public";
import { publicPageUrl } from "@/lib/web/site-url";

// Published landings only; publish and unpublish revalidate /sitemap.xml.
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const host = (await headers()).get("host") ?? undefined;
  const pages = await listPublishedSlugs();
  return pages.map((page) => ({ url: publicPageUrl(page.slug, host), lastModified: page.publishedAt }));
}
