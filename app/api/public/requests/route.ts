import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { publicRequestSchema } from "@/lib/validations/publicRequest";
import { processPublicRequest } from "@/lib/services/leadIntake";
import { checkRateLimit } from "@/lib/utils/rateLimit";

const allowedOrigins = [
  "http://127.0.0.1:5500",
  "http://localhost:5500",
  ...(process.env.PUBLIC_SITE_ORIGINS?.split(",").map((value) => value.trim()).filter(Boolean) ?? []),
];

function getCorsHeaders(request: NextRequest): Record<string, string> {
  const origin = request.headers.get("origin");

  if (origin && allowedOrigins.includes(origin)) {
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
    };
  }

  return {};
}

// El navegador hace esta petición automáticamente antes del POST
export async function OPTIONS(request: NextRequest) {
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(request),
  });
}

export async function POST(request: NextRequest) {
  const corsHeaders = getCorsHeaders(request);

  const origin = request.headers.get("origin");

  // Rechaza peticiones desde webs que no estén autorizadas
  if (origin && !allowedOrigins.includes(origin)) {
    return NextResponse.json(
      { error: "Origen no permitido" },
      {
        status: 403,
        headers: corsHeaders,
      }
    );
  }

  const ip =
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    "unknown";

  const { allowed, retryAfterMs } = checkRateLimit(ip);

  if (!allowed) {
    return NextResponse.json(
      {
        error:
          "Demasiadas solicitudes. Inténtalo de nuevo en unos minutos.",
      },
      {
        status: 429,
        headers: {
          ...corsHeaders,
          "Retry-After": String(
            Math.ceil((retryAfterMs ?? 60000) / 1000)
          ),
        },
      }
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "JSON inválido" },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }

  const parsed = publicRequestSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Datos no válidos",
        details: z.flattenError(parsed.error).fieldErrors,
      },
      {
        status: 400,
        headers: corsHeaders,
      }
    );
  }

  // Honeypot antispam
  if (parsed.data.website && parsed.data.website.length > 0) {
    return NextResponse.json(
      { success: true },
      { headers: corsHeaders }
    );
  }

  try {
    const result = await processPublicRequest(parsed.data);

    return NextResponse.json(
      {
        success: true,
        requestId: result.request.id,
      },
      {
        headers: corsHeaders,
      }
    );
  } catch (err) {
    console.error("Error procesando solicitud pública:", err);

    return NextResponse.json(
      {
        error:
          "No se pudo procesar la solicitud. Inténtalo más tarde.",
      },
      {
        status: 500,
        headers: corsHeaders,
      }
    );
  }
}