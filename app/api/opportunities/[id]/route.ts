import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUserAndProfile } from "@/lib/auth";
import { moveOpportunity, deleteOpportunity, OPPORTUNITY_STAGES } from "@/lib/services/opportunities";

async function authorize() {
  const { user, profile } = await getCurrentUserAndProfile();
  if (!user) return { error: NextResponse.json({ error: "No autenticado" }, { status: 401 }) };
  if (profile?.role !== "ADMIN") return { error: NextResponse.json({ error: "Sin permisos" }, { status: 403 }) };
  return { user };
}

export async function PATCH(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await authorize();
  if (auth.error) return auth.error;

  let body: { stage?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  if (!body.stage || !OPPORTUNITY_STAGES.includes(body.stage as any)) {
    return NextResponse.json({ error: "Etapa no válida" }, { status: 400 });
  }

  try {
    const opportunity = await moveOpportunity(params.id, body.stage as any);
    return NextResponse.json({ success: true, opportunity });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "No se pudo mover la oportunidad" }, { status: 500 });
  }
}

export async function DELETE(_request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await authorize();
  if (auth.error) return auth.error;

  try {
    await deleteOpportunity(params.id);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error(error);
    return NextResponse.json({ error: "No se pudo eliminar la oportunidad" }, { status: 500 });
  }
}
