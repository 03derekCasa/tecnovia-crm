import type { ZodError } from "zod";
import type { ActionResult } from "@/lib/sales/types";

/** Maps a Supabase/PostgREST error to a user-facing Spanish message. */
export function dbErrorMessage(error: { code?: string; message: string }): string {
  // RPC functions raise Spanish, user-ready messages with this code.
  if (error.code === "P0001") return error.message;
  if (error.code === "23505") return "Ya existe un registro con ese valor (referencia, SKU o código de barras).";
  if (error.code === "42501") return "No tienes permiso para realizar esta acción.";
  return "Error de base de datos: " + error.message;
}

/** Failed action result for an unexpected error, with a user-facing fallback message. */
export function actionFailure(error: unknown, fallback = "No se pudo completar la acción."): ActionResult<never> {
  return { ok: false, message: error instanceof Error ? error.message : fallback };
}

/** Failed action result carrying the first validation message of each field; nested fields use dotted keys ("lines.0.quantity"). */
export function validationFailure(error: ZodError): ActionResult<never> {
  const fieldErrors: Record<string, string> = {};
  for (const issue of error.issues) fieldErrors[issue.path.join(".")] ??= issue.message;
  return { ok: false, message: "Revisa los campos marcados.", fieldErrors };
}
