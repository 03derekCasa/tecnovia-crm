import type { LeadFormMode } from "@/components/web/templates/shared/types";
import type { WebFormInput } from "@/lib/validations/webForm";

export type SubmitResult =
  | { status: "sent" }
  | { status: "preview" }
  | { status: "error"; message: string; fieldErrors?: Record<string, string[]> };

const INVALID_MESSAGE = "Datos no válidos";
const RATE_LIMIT_MESSAGE = "Demasiadas solicitudes. Inténtalo de nuevo en unos minutos.";
const GENERIC_MESSAGE = "No se pudo enviar la solicitud. Inténtalo más tarde.";

// Sends the landing form. Preview never leaves the browser; live posts to the public endpoint of the page.
// Forbidden origin, unknown page, server and network failures all read as the same generic failure.
export async function submitLeadForm(
  mode: LeadFormMode,
  values: WebFormInput,
  fetchImpl: typeof fetch = fetch,
): Promise<SubmitResult> {
  if (mode.kind === "disabled") throw new Error("A disabled landing form cannot be submitted");
  if (mode.kind === "preview") return { status: "preview" };

  let response: Response;
  try {
    response = await fetchImpl(`/api/public/web-forms/${encodeURIComponent(mode.slug)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(values),
    });
  } catch {
    return { status: "error", message: GENERIC_MESSAGE };
  }

  if (response.ok) return { status: "sent" };
  if (response.status === 429) return { status: "error", message: RATE_LIMIT_MESSAGE };
  if (response.status === 400) {
    const body: { details?: Record<string, string[]> } | null = await response.json().catch(() => null);
    return body?.details
      ? { status: "error", message: INVALID_MESSAGE, fieldErrors: body.details }
      : { status: "error", message: INVALID_MESSAGE };
  }
  return { status: "error", message: GENERIC_MESSAGE };
}
