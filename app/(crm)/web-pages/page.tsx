import Link from "next/link";
import { headers } from "next/headers";
import { ExternalLink, Globe, Plus } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { StatusBadge } from "@/components/ui/badge";
import { formatDocumentDate } from "@/lib/sales/status";
import { listWebPages } from "@/lib/services/web/pages";
import { PALETTES } from "@/lib/web/palettes";
import { publicPageUrl } from "@/lib/web/site-url";
import { WEB_PAGE_STATUS_BADGES } from "@/lib/web/status";
import { TEMPLATES } from "@/lib/web/templates";

export default async function WebPagesPage() {
  const [pages, host] = await Promise.all([listWebPages(), headers().then((h) => h.get("host") ?? undefined)]);
  const newButton = (
    <Link href="/web-pages/new" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-[10px] bg-ink px-4 text-xs font-bold text-white hover:bg-ink-hover"><Plus size={15} /> Crear landing page</Link>
  );

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="crm-kicker">Web</p>
          <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-ink">Páginas web</h2>
          <p className="mt-1 text-xs text-secondary">Landing pages de campañas y servicios que convierten visitas en solicitudes.</p>
        </div>
        {newButton}
      </header>

      {pages.length === 0 ? (
        <EmptyState
          icon={<Globe size={20} />}
          title="Todavía no hay landing pages"
          description="Crea una landing eligiendo plantilla y paleta; empezará como borrador con contenido de ejemplo."
          action={newButton}
        />
      ) : (
        <div className="crm-card overflow-hidden rounded-2xl">
          <div className="border-b border-line-soft px-5 py-3.5">
            <p className="text-[10px] font-bold text-secondary">{pages.length} landing{pages.length === 1 ? "" : "s"}</p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left">
              <thead className="bg-card text-[9px] font-bold uppercase tracking-[.1em] text-muted">
                <tr>
                  <th className="px-5 py-3">Nombre</th>
                  <th className="px-4 py-3">Slug</th>
                  <th className="px-4 py-3">Plantilla</th>
                  <th className="px-4 py-3">Paleta</th>
                  <th className="px-4 py-3">Estado</th>
                  <th className="px-5 py-3">Actualizada</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {pages.map((page) => {
                  const badge = WEB_PAGE_STATUS_BADGES[page.status];
                  return (
                    <tr key={page.id} className="crm-table-row">
                      <td className="px-5 py-3.5 text-xs font-bold text-ink"><Link href={`/web-pages/${page.id}`} className="hover:underline">{page.internal_name}</Link></td>
                      <td className="px-4 py-3.5 text-xs text-secondary">
                        {page.status === "published" ? (
                          <a href={publicPageUrl(page.slug, host)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-bold text-ink hover:underline">
                            /p/{page.slug} <ExternalLink size={11} aria-label="Abrir la página pública" />
                          </a>
                        ) : `/p/${page.slug}`}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-ink">{TEMPLATES[page.template].label}</td>
                      <td className="px-4 py-3.5 text-xs text-ink">{PALETTES[page.palette].label}</td>
                      <td className="px-4 py-3.5"><StatusBadge status={badge.status} label={badge.label} /></td>
                      <td className="px-5 py-3.5 text-xs tabular-nums text-secondary">{formatDocumentDate(page.updated_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
