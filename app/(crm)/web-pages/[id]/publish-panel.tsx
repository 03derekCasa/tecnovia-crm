"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Copy, ExternalLink, XCircle } from "lucide-react";
import { toast } from "sonner";
import { StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { PublishIssue } from "@/lib/web/publish-checks";
import { WEB_PAGE_STATUS_BADGES, type WebPageStatus } from "@/lib/web/status";
import { createPreviewLinkAction, publishWebPageAction, unpublishWebPageAction } from "../actions";
import { useUnsavedSettings } from "./unsaved-settings";

export function PreviewLinkCard({ pageId, url: initialUrl }: { pageId: string; url: string | null }) {
  const router = useRouter();
  const [url, setUrl] = useState(initialUrl);
  const [pending, startTransition] = useTransition();

  const create = () =>
    startTransition(async () => {
      const result = await createPreviewLinkAction(pageId);
      if (!result.ok) return void toast.error(result.message);
      setUrl(result.data!.url);
      toast.success(result.message);
      router.refresh();
    });

  const copy = async () => {
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Enlace copiado");
    } catch {
      toast.error("No se pudo copiar el enlace.");
    }
  };

  return (
    <Card className="p-5 sm:p-6">
      <section className="crm-form-section">
        <h3 className="crm-form-title">Vista previa privada</h3>
        <p className="crm-form-copy">Comparte el borrador actual sin publicarlo. Al cambiar el enlace, el anterior deja de funcionar.</p>
        {url && (
          <div className="mt-4 flex gap-2">
            <label htmlFor="preview-url" className="sr-only">Enlace de vista previa</label>
            <input id="preview-url" readOnly value={url} className="crm-field" onFocus={(e) => e.target.select()} />
            <Button type="button" variant="secondary" onClick={copy}><Copy size={14} aria-hidden="true" /> Copiar</Button>
          </div>
        )}
        <div className="mt-4">
          <Button type="button" variant="secondary" disabled={pending} onClick={create}>
            {pending ? "Creando…" : url ? "Cambiar enlace" : "Crear enlace"}
          </Button>
        </div>
      </section>
    </Card>
  );
}

export function PublishPanel({ pageId, draftVersion, status, canPublish, publicUrl, issues }: {
  pageId: string;
  draftVersion: number;
  status: WebPageStatus;
  canPublish: boolean;
  /** Only set while the page is published. */
  publicUrl: string | null;
  issues: PublishIssue[];
}) {
  const router = useRouter();
  const badge = WEB_PAGE_STATUS_BADGES[status];
  const published = status === "published";
  const { dirty } = useUnsavedSettings();
  const blocked = dirty || issues.some((issue) => issue.level === "error");
  const publishLabel = published ? "Publicar cambios" : "Publicar";

  // Throwing keeps the dialog open with the server message (conflicts, blocking issues) shown as is.
  const publish = async () => {
    const result = await publishWebPageAction(pageId, draftVersion);
    router.refresh();
    if (!result.ok) throw new Error(result.message);
    const warnings = result.data?.issues.filter((issue) => issue.level === "warning").length ?? 0;
    toast.success(warnings > 0 ? `${result.message} con ${warnings} aviso${warnings === 1 ? "" : "s"}` : result.message);
  };

  const unpublish = async () => {
    const result = await unpublishWebPageAction(pageId);
    router.refresh();
    if (!result.ok) throw new Error(result.message);
    toast.success(result.message);
  };

  return (
    <Card className="p-5 sm:p-6">
      <section className="crm-form-section">
        <h3 className="crm-form-title">Publicación</h3>
        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
          <StatusBadge status={badge.status} label={badge.label} />
          {publicUrl && (
            <a href={publicUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 break-all font-bold text-ink underline">
              {publicUrl} <ExternalLink size={12} aria-hidden="true" />
            </a>
          )}
        </div>

        {issues.length > 0 && (
          <ul className="mt-4 space-y-1.5" aria-label="Revisión antes de publicar">
            {issues.map((issue, index) => (
              <li key={index} className={issue.level === "error" ? "crm-error flex items-start gap-1.5" : "crm-help flex items-start gap-1.5"}>
                {issue.level === "error"
                  ? <XCircle size={13} className="mt-0.5 shrink-0" role="img" aria-label="Error" />
                  : <AlertTriangle size={13} className="mt-0.5 shrink-0" role="img" aria-label="Aviso" />}
                {/* Archived pages cannot be edited, so their issues stay plain text. */}
                {issue.sectionId && status !== "archived" ? (
                  <Link href={`/web-pages/${pageId}/edit?section=${encodeURIComponent(issue.sectionId)}`} className="underline">
                    {issue.message}
                  </Link>
                ) : issue.message}
              </li>
            ))}
          </ul>
        )}

        {canPublish && dirty && status !== "archived" && <p className="crm-help mt-4">Guarda los ajustes antes de publicar.</p>}

        {!canPublish ? (
          <p className="crm-help mt-4">Solo un administrador puede publicar.</p>
        ) : status !== "archived" && (
          <div className="mt-4 flex flex-wrap gap-2">
            {blocked ? (
              <Button type="button" variant="accent" disabled>{publishLabel}</Button>
            ) : (
              <ConfirmDialog
                trigger={<Button type="button" variant="accent">{publishLabel}</Button>}
                title={published ? "Publicar cambios" : "Publicar landing"}
                description={published
                  ? "La versión pública se sustituirá por el borrador actual."
                  : "La landing será visible para cualquiera en su dirección pública."}
                confirmLabel={publishLabel}
                confirmVariant="accent"
                onConfirm={publish}
              />
            )}
            {published && (
              <ConfirmDialog
                trigger={<Button type="button" variant="secondary">Despublicar</Button>}
                title="Despublicar landing"
                description="La dirección pública dejará de mostrar la landing. El borrador se conserva."
                confirmLabel="Despublicar"
                onConfirm={unpublish}
              />
            )}
          </div>
        )}
      </section>
    </Card>
  );
}
