"use server";

import { revalidatePath } from "next/cache";
import type { ZodType } from "zod";
import { requireAdmin } from "@/lib/auth";
import { actionFailure, validationFailure } from "@/lib/sales/errors";
import { isUuid } from "@/lib/sales/params";
import type { ActionResult } from "@/lib/sales/types";
import { approveAction, dismissAction } from "@/lib/services/ai/actions";
import { completeSalesTask } from "@/lib/services/sales/tasks";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  customerEmailInputSchema,
  dismissInputSchema,
  followUpTaskInputSchema,
  opportunityNoteInputSchema,
  type CustomerEmailInput,
  type FollowUpTaskInput,
  type OpportunityNoteInput,
} from "@/lib/validations/ai-actions";

const NOT_FOUND: ActionResult<never> = { ok: false, message: "La acción no existe" };

function revalidateActions() {
  revalidatePath("/sales/ai-briefing");
  revalidatePath("/sales");
  revalidatePath("/sales/pending");
}

async function approve(id: string, schema: ZodType<Record<string, string>>, input: unknown, message: string): Promise<ActionResult> {
  await requireAdmin();
  if (!isUuid(id)) return NOT_FOUND;
  const parsed = schema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    await approveAction(await createServerSupabaseClient(), id, parsed.data);
    revalidateActions();
    return { ok: true, message };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function createFollowUpTaskAction(id: string, input: FollowUpTaskInput): Promise<ActionResult> {
  return approve(id, followUpTaskInputSchema, input, "Tarea creada");
}

export async function addOpportunityNoteAction(id: string, input: OpportunityNoteInput): Promise<ActionResult> {
  return approve(id, opportunityNoteInputSchema, input, "Nota añadida a la oportunidad");
}

export async function markEmailPreparedAction(id: string, input: CustomerEmailInput): Promise<ActionResult> {
  return approve(id, customerEmailInputSchema, input, "Correo marcado como preparado");
}

export async function dismissAiActionAction(id: string, reason: string): Promise<ActionResult> {
  await requireAdmin();
  if (!isUuid(id)) return NOT_FOUND;
  const parsed = dismissInputSchema.safeParse({ reason });
  // The reason is typed in a dialog without field errors, so the message itself is returned.
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Motivo no válido" };
  try {
    await dismissAction(await createServerSupabaseClient(), id, parsed.data.reason);
    revalidateActions();
    return { ok: true, message: "Acción descartada" };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function completeSalesTaskAction(id: string): Promise<ActionResult> {
  await requireAdmin();
  if (!isUuid(id)) return { ok: false, message: "La tarea no existe" };
  try {
    await completeSalesTask(await createServerSupabaseClient(), id);
    revalidatePath("/sales");
    revalidatePath("/sales/pending");
    return { ok: true, message: "Tarea marcada como hecha" };
  } catch (error) {
    return actionFailure(error);
  }
}
