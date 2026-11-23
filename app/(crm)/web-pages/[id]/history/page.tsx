import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { StatusBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { getWebPage, listWebPageRevisions } from "@/lib/services/web/pages";
import { formatRevisionDate, REVISION_KIND_LABELS } from "@/lib/web/history";
import { PALETTES } from "@/lib/web/palettes";
import { requireWebPermission } from "@/lib/web/permissions";
import { TEMPLATES } from "@/lib/web/templates";
import { RestoreRevisionButton, RollbackPublishButton } from "./history-list";

export default async function WebPageHistoryPage(props: { params: Promise<{ id: string }> }) {
  const { permissions } = await requireWebPermission();
  const { id } = await props.params;
  // The page first: getWebPage returns null for a non-UUID id, which the revisions RPC would reject with an error.
  const page = await getWebPage(id);
  if (!page) notFound();
  const revisions = await listWebPageRevisions(id);
  const canRollback = permissions.canPublish && page.status === "published" && page.previousPublishedRevisionId !== null;

  return (
    <div className="space-y-5">
      <Breadcrumbs
        items={[
          { label: "Páginas web", href: "/web-pages" },
          { label: page.internal_name, href: `/web-pages/${page.id}` },
          { label: "Historial" },
        ]}
      />
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="crm-kicker">Web</p>
          <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-ink">Historial</h2>
        </div>
        {canRollback && <RollbackPublishButton pageId={page.id} />}
      </header>

      <Card className="p-5">
        {revisions.length === 0 ? (
          <p className="crm-help">Todavía no hay versiones.</p>
        ) : (
          <ul className="divide-y divide-line">
            {revisions.map((revision) => (
              <li
                key={revision.id}
                data-revision={revision.id}
                className="flex flex-col gap-3 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <p className="flex flex-wrap items-center gap-2 font-bold text-ink">
                    {formatRevisionDate(revision.createdAt)}
                    <span className="font-normal text-secondary">{REVISION_KIND_LABELS[revision.kind]}</span>
                    {revision.id === page.publishedRevisionId && <StatusBadge status="ACTIVE" label={page.status === "published" ? "Publicada ahora" : "Última publicada"} />}
                    {revision.id === page.previousPublishedRevisionId && <StatusBadge status="PENDING" label="Publicada anterior" />}
                  </p>
                  <p className="text-secondary">
                    {revision.authorName ?? "—"} · {TEMPLATES[revision.template].label} · {PALETTES[revision.palette].label}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/web-render/revision/${revision.id}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Ver la versión del ${formatRevisionDate(revision.createdAt)} (se abre en una pestaña nueva)`}
                    className="inline-flex min-h-10 items-center justify-center rounded-[10px] border border-line-strong bg-white px-4 text-xs font-bold text-secondary hover:bg-card hover:text-ink"
                  >
                    Ver
                  </a>
                  {permissions.canPublish && page.status !== "archived" && (
                    <RestoreRevisionButton pageId={page.id} revisionId={revision.id} draftVersion={page.draftVersion} createdAt={revision.createdAt} />
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
