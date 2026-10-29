"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ActionResult } from "@/lib/sales/types";

export type MutationOptions<T> = {
  onFieldErrors?: (errors: Record<string, string>) => void;
  /** Replaces the refresh (e.g. navigates away with router.push); the mutation stays pending until the page changes. */
  onSuccess?: (result: Extract<ActionResult<T>, { ok: true }>) => void;
};

export type MutationEffects = {
  notify: { success: (message: string) => void; error: (message: string) => void };
  /** Clears the pending flag. */
  stop: () => void;
  /** Refreshes the page, clearing the pending flag when done. */
  refresh: () => void;
};

/**
 * Runs `action` and reports its outcome: error toast (and field errors) on failure, success toast and then
 * `onSuccess` or a refresh. Resolves true on success, so a ConfirmDialog stays open (with its reason) on failure.
 */
export async function executeMutation<T>(
  action: () => Promise<ActionResult<T>>,
  { onFieldErrors, onSuccess }: MutationOptions<T>,
  effects: MutationEffects,
): Promise<boolean> {
  try {
    const result = await action();
    if (!result.ok) {
      onFieldErrors?.(result.fieldErrors ?? {});
      effects.notify.error(result.message);
      effects.stop();
      return false;
    }
    effects.notify.success(result.message);
    if (onSuccess) onSuccess(result);
    else effects.refresh();
    return true;
  } catch (error) {
    effects.notify.error(error instanceof Error ? error.message : "No se pudo completar la acción.");
    effects.stop();
    return false;
  }
}

/** Sales mutations from client components. `pending` covers the action and the refresh (or navigation) after it. */
export function useSalesMutation() {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  // router.refresh() is a synchronous router update, so a transition does track it.
  const [refreshing, startRefresh] = useTransition();
  const pending = running || refreshing;

  // The manual flag keeps `pending` true from the click until the refresh transition starts, and lets failures clear it explicitly.
  async function run<T>(action: () => Promise<ActionResult<T>>, options: MutationOptions<T> = {}): Promise<boolean> {
    if (pending) return false;
    setRunning(true);
    return executeMutation(action, options, {
      notify: toast,
      stop: () => setRunning(false),
      refresh: () =>
        startRefresh(() => {
          setRunning(false);
          router.refresh();
        }),
    });
  }

  return { pending, run };
}
