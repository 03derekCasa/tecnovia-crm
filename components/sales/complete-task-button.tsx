"use client";

import { completeSalesTaskAction } from "@/app/(crm)/sales/ai-briefing/actions";
import { useSalesMutation } from "@/components/sales/use-sales-mutation";
import { Button } from "@/components/ui/button";

export function CompleteTaskButton({ taskId }: { taskId: string }) {
  const { pending, run } = useSalesMutation();
  return (
    <Button type="button" size="sm" variant="secondary" disabled={pending} aria-busy={pending} onClick={() => run(() => completeSalesTaskAction(taskId))}>
      {pending ? "Guardando…" : "Hecha"}
    </Button>
  );
}
