import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { Landing } from "@/components/web/landing";
import { publicMediaResolver, publicMetaImages } from "@/lib/services/web/media-resolvers";
import { getPublishedPage } from "@/lib/services/web/public";
import { publicPageUrl } from "@/lib/web/site-url";

type Props = { params: Promise<{ slug: string }> };

// Social image and favicon come from the page's published media; without them Open Graph has no image and the app
// icon is used.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = await getPublishedPage(slug);
  if (!page) notFound();
  const host = (await headers()).get("host") ?? undefined;
  const url = publicPageUrl(page.slug, host);
  // null, not undefined: otherwise the CRM description of the root layout would be inherited.
  const description = page.document.meta.seoDescription || null;
  const { ogImage, icons } = publicMetaImages(page.pageId, page.document.meta);
  return {
    // Absolute: the CRM title template of the root layout does not apply to public landings.
    title: { absolute: page.title },
    description,
    alternates: { canonical: url },
    openGraph: {
      title: page.title,
      description: description ?? undefined,
      url,
      type: "website",
      ...(page.companyName ? { siteName: page.companyName } : {}),
      ...(ogImage ? { images: [ogImage] } : {}),
    },
    ...(icons.length > 0 ? { icons: { icon: icons } } : {}),
  };
}

// Published snapshot of the landing; publish and unpublish revalidate /p/<slug>.
export default async function PublicLandingPage({ params }: Props) {
  const { slug } = await params;
  const page = await getPublishedPage(slug);
  if (!page) notFound();
  return (
    <Landing
      document={page.document}
      template={page.template}
      palette={page.palette}
      resolveMedia={publicMediaResolver(page.pageId)}
      // Neutral wording when no trade name was set at publish, so the consent text stays whole.
      companyName={page.companyName}
      form={{ kind: "live", slug: page.slug }}
    />
  );
}
