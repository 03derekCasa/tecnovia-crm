import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { clsx } from "clsx";
import { Monitor, Smartphone, Tablet } from "lucide-react";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { ScaledFrame } from "../scaled-frame";
import { singleParam } from "@/lib/sales/params";
import { getWebPage } from "@/lib/services/web/pages";
import { PALETTES } from "@/lib/web/palettes";
import { requireWebPermission } from "@/lib/web/permissions";
import { checkForPublish } from "@/lib/web/publish-checks";
import { previewPageUrl, publicPageUrl } from "@/lib/web/site-url";
import { WEB_PAGE_STATUS_BADGES } from "@/lib/web/status";
import { TEMPLATES } from "@/lib/web/templates";
import { PreviewLinkCard, PublishPanel } from "./publish-panel";
import { WebPageSettingsForm } from "./settings-form";

// Real viewport widths; desktop is shown scaled down to fit the CRM content area.
const DEVICES = {
  desktop: { label: "Escritorio", icon: Monitor, width: 1280, height: 900, scale: 0.7 },
  tablet: { label: "Tableta", icon: Tablet, width: 768, height: 900, scale: 1 },
  mobile: { label: "Móvil", icon: Smartphone, width: 390, height: 800, scale: 1 },
} as const;
type Device = keyof typeof DEVICES;

export default async function WebPageDetailPage(props: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ device?: string | string[] }>;
}) {
  const { permissions } = await requireWebPermission();
  const [{ id }, searchParams] = await Promise.all([props.params, props.searchParams]);
  const [page, host] = await Promise.all([getWebPage(id), headers().then((h) => h.get("host") ?? undefined)]);
  if (!page) notFound();
  const requested = singleParam(searchParams.device);
  const device: Device = requested && Object.hasOwn(DEVICES, requested) ? (requested as Device) : "desktop";
  const frame = DEVICES[device];
  const badge = WEB_PAGE_STATUS_BADGES[page.status];

  return (
    <div className="space-y-5">
      <Breadcrumbs items={[{ label: "Páginas web", href: "/web-pages" }, { label: page.internal_name }]} />
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="crm-kicker">Web</p>
          <h2 className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-bold tracking-[-.04em] text-ink">
            {page.internal_name}
            <StatusBadge status={badge.status} label={badge.label} />
          </h2>
          <p className="mt-1 text-xs text-secondary">La edición del contenido llegará próximamente.</p>
        </div>
      </header>

      <div className="grid gap-5 lg:grid-cols-2">
        <WebPageSettingsForm
          key={page.draftVersion}
          pageId={page.id}
          draftVersion={page.draftVersion}
          meta={page.meta}
          slug={page.slug}
          slugLocked={page.everPublished}
        />
        <div className="space-y-5">
          <PublishPanel
            pageId={page.id}
            draftVersion={page.draftVersion}
            status={page.status}
            canPublish={permissions.canPublish}
            publicUrl={page.status === "published" ? publicPageUrl(page.slug, host) : null}
            issues={checkForPublish({ document: page.draft_document, template: page.template, slug: page.slug })}
          />
          <PreviewLinkCard
            key={page.previewToken}
            pageId={page.id}
            url={page.previewToken ? previewPageUrl(page.previewToken, host) : null}
          />
        </div>
      </div>

      <Card className="p-5">
        <dl className="grid gap-x-6 gap-y-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Nombre público", page.public_name],
            ["Dirección", `/p/${page.slug}`],
            ["Plantilla", TEMPLATES[page.template].label],
            ["Paleta", PALETTES[page.palette].label],
          ].map(([term, value]) => (
            <div key={term}>
              <dt className="font-bold text-secondary">{term}</dt>
              <dd className="mt-0.5 break-words text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card className="space-y-4 p-5">
        <nav aria-label="Dispositivo" className="flex flex-wrap gap-2">
          {(Object.keys(DEVICES) as Device[]).map((key) => {
            const { label, icon: Icon, width } = DEVICES[key];
            return (
              <Link
                key={key}
                href={`/web-pages/${page.id}?device=${key}`}
                aria-current={key === device ? "page" : undefined}
                className={clsx(
                  "inline-flex min-h-9 items-center gap-2 rounded-[10px] px-3 text-xs font-semibold",
                  key === device ? "bg-ink text-white" : "border border-line-strong bg-white text-secondary hover:bg-card hover:text-ink",
                )}
              >
                <Icon size={14} aria-hidden="true" /> {label} <span className="tabular-nums opacity-70">{width}px</span>
              </Link>
            );
          })}
        </nav>
        <div className="overflow-x-auto">
          <ScaledFrame
            src={`/web-render/draft/${page.id}`}
            title={`Vista previa del borrador en ${frame.label.toLowerCase()}`}
            width={frame.width}
            height={frame.height}
            scale={frame.scale}
            className="mx-auto"
          />
        </div>
      </Card>
    </div>
  );
}
