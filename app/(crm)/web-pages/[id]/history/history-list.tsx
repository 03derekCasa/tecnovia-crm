"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { formatRevisionDate } from "@/lib/web/history";
import type { WebActionResult } from "@/lib/web/status";
import { restoreRevisionAction, rollbackPublishAction } from "../../actions";

// Throwing keeps the dialog open with the server message (conflicts, invalid revisions) shown as is.
function useConfirmedAction() {
  const router = useRouter();
  return async (run: () => Promise<WebActionResult<unknown>>) => {
    const result = await run();
    // Refreshes on failure too: a version conflict must reload draftVersion so the next attempt can succeed.
    router.refresh();
    if (!result.ok) throw new Error(result.message);
    toast.success(result.message);
  };
}

export function RestoreRevisionButton({ pageId, revisionId, draftVersion, createdAt }: { pageId: string; revisionId: string; draftVersion: number; createdAt: string }) {
  const confirmed = useConfirmedAction();
  return (
    <ConfirmDialog
      trigger={<Button type="button" variant="secondary" aria-label={`Restaurar la versión del ${formatRevisionDate(createdAt)} en el borrador`}>Restaurar en el borrador</Button>}
      title="Restaurar en el borrador"
      description="El borrador actual se guardará en el historial y se sustituirá por esta versión, con su plantilla y paleta."
      confirmLabel="Restaurar en el borrador"
      confirmVariant="accent"
      onConfirm={() => confirmed(() => restoreRevisionAction(pageId, revisionId, draftVersion))}
    />
  );
}

export function RollbackPublishButton({ pageId }: { pageId: string }) {
  const confirmed = useConfirmedAction();
  return (
    <ConfirmDialog
      trigger={<Button type="button" variant="secondary">Volver a la versión publicada anterior</Button>}
      title="Volver a la versión publicada anterior"
      description="La página pública mostrará otra vez la versión publicada anterior."
      confirmLabel="Volver a la versión publicada anterior"
      confirmVariant="accent"
      onConfirm={() => confirmed(() => rollbackPublishAction(pageId))}
    />
  );
}
