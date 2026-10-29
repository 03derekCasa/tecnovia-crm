import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { getSalesPermissions } from "@/lib/sales/permissions";
import { SEARCH_TYPES, searchEntities, type SearchType } from "@/lib/services/sales/search";

export async function GET(request: NextRequest) {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!profile || !getSalesPermissions(profile).canSell) {
    return NextResponse.json({ error: "Sin permisos" }, { status: 403 });
  }

  const type = request.nextUrl.searchParams.get("type") as SearchType | null;
  if (!type || !SEARCH_TYPES.includes(type)) {
    return NextResponse.json({ error: "Tipo de búsqueda no válido" }, { status: 400 });
  }

  try {
    const results = await searchEntities(type, request.nextUrl.searchParams.get("q") ?? "");
    return NextResponse.json({ results });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "No se pudo realizar la búsqueda" }, { status: 500 });
  }
}
