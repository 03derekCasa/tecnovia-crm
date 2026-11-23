"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { WebActionResult } from "@/lib/web/status";
import { restoreRevisionAction, rollbackPublishAction } from "../../actions";

// Throwing keeps the dialog open with the server message (conflicts, invalid revisions) shown as is.
function useConfirmedAction() {
  const router = useRouter();
  return async (run: () => Promise<WebActionResult<unknown>>) => {
    const result = await run();
    router.refresh();
    if (!result.ok) throw new Error(result.message);
    toast.success(result.message);
  };
}

export function RestoreRevisionButton({ pageId, revisionId, draftVersion }: { pageId: string; revisionId: string; draftVersion: number }) {
  const confirmed = useConfirmedAction();
  return (
    <ConfirmDialog
      trigger={<Button type="button" variant="secondary">Restaurar en el borrador</Button>}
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
