import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { LOGO_EXTENSIONS } from "@/lib/sales/logo";
import { getSalesPermissions, type SalesPermissions } from "@/lib/sales/permissions";
import { getCompanyLogoBytes } from "@/lib/services/sales/settings";

// Bundled into the PDF route functions through experimental.outputFileTracingIncludes (next.config.js).
const FALLBACK_LOGO = path.join(process.cwd(), "public", "brand", "tecnovia-logo.png");

/** 401 without a session, 403 without the permission; null when the user may continue. */
export async function pdfAccessError(flag: keyof SalesPermissions): Promise<NextResponse | null> {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!profile || !getSalesPermissions(profile)[flag]) return NextResponse.json({ error: "Sin permisos" }, { status: 403 });
  return null;
}

export function pdfNotFound(): NextResponse {
  return NextResponse.json({ error: "Documento no encontrado" }, { status: 404 });
}

/** The uploaded company logo, or the bundled Tecnovia logo when none is set or a legacy WebP one cannot be embedded. */
export async function getPdfLogo(): Promise<{ data: Uint8Array; mime: string }> {
  const logo = await getCompanyLogoBytes();
  if (logo && LOGO_EXTENSIONS[logo.mime]) return logo;
  return { data: new Uint8Array(await readFile(FALLBACK_LOGO)), mime: "image/png" };
}

/** `<number>.pdf` as a download, or inline (browser preview) with `?inline=1`; never cached. */
export function pdfResponse(request: NextRequest, buffer: Buffer, number: string): NextResponse {
  const disposition = request.nextUrl.searchParams.get("inline") === "1" ? "inline" : "attachment";
  // Numbers are prefix + year + sequence; keep the header safe whatever prefix an admin configured.
  const filename = `${number.replace(/[^A-Za-z0-9._-]/g, "_")}.pdf`;
  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${disposition}; filename="${filename}"`,
      "Content-Length": String(buffer.length),
      "Cache-Control": "no-store",
    },
  });
}
