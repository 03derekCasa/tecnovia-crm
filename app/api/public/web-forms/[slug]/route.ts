import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getWebFormTarget, submitWebForm } from "@/lib/services/web/forms";
import { checkRateLimit } from "@/lib/utils/rateLimit";
import { describeError } from "@/lib/utils/safeError";
import { webFormSchema } from "@/lib/validations/webForm";

const MAX_BODY_BYTES = 16 * 1024;

// Same-origin only: the form is posted by the landing itself, so there is no CORS and no OPTIONS handler.
function isSameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === request.headers.get("host");
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  if (!isSameOrigin(request)) {
    return NextResponse.json({ error: "Origen no permitido" }, { status: 403 });
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
  const { allowed, retryAfterMs } = checkRateLimit(`web-form:${ip}`);
  if (!allowed) {
    return NextResponse.json(
      { error: "Demasiadas solicitudes. Inténtalo de nuevo en unos minutos." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((retryAfterMs ?? 60000) / 1000)) } },
    );
  }

  // A declared length is rejected up front; the text length check covers a missing or lying content-length.
  const tooLarge = () => NextResponse.json({ error: "Datos no válidos" }, { status: 413 });
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) return tooLarge();

  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) return tooLarge();
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const parsed = webFormSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Datos no válidos", details: z.flattenError(parsed.error).fieldErrors },
      { status: 400 },
    );
  }

  // Honeypot antispam: bots get a success without anything being stored.
  if (parsed.data.website) return NextResponse.json({ success: true });

  try {
    const target = await getWebFormTarget((await params).slug);
    if (!target) return NextResponse.json({ error: "Formulario no disponible" }, { status: 404 });
    const { requestId } = await submitWebForm(target, parsed.data);
    return NextResponse.json({ success: true, requestId });
  } catch (err) {
    console.error("Error procesando formulario de landing:", describeError(err));
    return NextResponse.json({ error: "No se pudo enviar la solicitud. Inténtalo más tarde." }, { status: 500 });
  }
}
