"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/sales/types";

/**
 * Runs a server action that returns an ActionResult: error toast (and field errors) on failure,
 * success toast and router.refresh() on success. `pending` covers both the action and the refresh.
 */
export function useSalesMutation() {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  // router.refresh() is a synchronous router update, so a transition does track it.
  const [refreshing, startRefresh] = useTransition();
  const pending = running || refreshing;

  // React 18.3 does not track async transitions, so the action itself uses a manual flag.
  async function run<T>(
    action: () => Promise<ActionResult<T>>,
    onFieldErrors?: (errors: Record<string, string>) => void,
  ): Promise<boolean> {
    if (pending) return false;
    setRunning(true);
    try {
      const result = await action();
      if (!result.ok) {
        onFieldErrors?.(result.fieldErrors ?? {});
        toast.error(result.message);
        setRunning(false);
        return false;
      }
      toast.success(`✓ ${result.message}`);
      startRefresh(() => {
        setRunning(false);
        router.refresh();
      });
      return true;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "No se pudo completar la acción.");
      setRunning(false);
      return false;
    }
  }

  return { pending, run };
}
