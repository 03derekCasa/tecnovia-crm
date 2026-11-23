import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { History, PenLine } from "lucide-react";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { DEVICE_KEYS, DEVICES, deviceSwitchClass, type Device } from "../devices";
import { ScaledFrame } from "../scaled-frame";
import { singleParam } from "@/lib/sales/params";
import { referencedMediaRows } from "@/lib/services/web/media";
import { getWebPage } from "@/lib/services/web/pages";
import { PALETTES } from "@/lib/web/palettes";
import { requireWebPermission } from "@/lib/web/permissions";
import { checkForPublish } from "@/lib/web/publish-checks";
import { previewPageUrl, publicPageUrl } from "@/lib/web/site-url";
import { WEB_PAGE_STATUS_BADGES } from "@/lib/web/status";
import { TEMPLATES } from "@/lib/web/templates";
import { PreviewLinkCard, PublishPanel } from "./publish-panel";
import { WebPageSettingsForm } from "./settings-form";
import { UnsavedSettingsProvider } from "./unsaved-settings";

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
  const media = await referencedMediaRows(page.id, page.draft_document);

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
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/web-pages/${page.id}/history`}
            className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] border border-line-strong bg-white px-4 text-xs font-bold text-secondary hover:bg-card hover:text-ink"
          >
            <History size={15} aria-hidden="true" /> Historial
          </Link>
          {page.status !== "archived" && (
            <Link
              href={`/web-pages/${page.id}/edit`}
              className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] bg-ink px-4 text-xs font-bold text-white hover:bg-ink-hover"
            >
              <PenLine size={15} aria-hidden="true" /> Editar contenido
            </Link>
          )}
        </div>
      </header>

      <UnsavedSettingsProvider>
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
              issues={checkForPublish({
                document: page.draft_document,
                template: page.template,
                slug: page.slug,
                mediaIds: media.map((row) => row.id),
              })}
            />
            <PreviewLinkCard
              key={page.previewToken}
              pageId={page.id}
              url={page.previewToken ? previewPageUrl(page.previewToken, host) : null}
            />
          </div>
        </div>
      </UnsavedSettingsProvider>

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
          {DEVICE_KEYS.map((key) => {
            const { label, icon: Icon, width } = DEVICES[key];
            return (
              <Link
                key={key}
                href={`/web-pages/${page.id}?device=${key}`}
                aria-current={key === device ? "page" : undefined}
                className={deviceSwitchClass(key === device)}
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
