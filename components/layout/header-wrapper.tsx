"use client";
import { usePathname } from "next/navigation";
import { Header } from "@/components/layout/header";
import type { AppRole } from "@/lib/auth";

const TITLES: Record<string, string> = {
  "/dashboard": "Resumen",
  "/contacts": "Contactos",
  "/companies": "Empresas",
  "/requests": "Solicitudes web",
  "/opportunities": "Oportunidades",
  "/team": "Equipo",
  "/payroll": "Nóminas",
  "/employee-requests": "Solicitudes internas",
  "/calendar": "Calendario",
  "/me": "Mis datos",
  "/documents": "Mis documentos",
  "/my-payroll": "Mis nóminas",
  "/sales": "Ventas",
  "/settings": "Configuración",
};

export function HeaderWrapper({
  role,
  userEmail,
  userName,
  avatarUrl,
  onMenuClick,
}: {
  role: AppRole;
  userEmail?: string;
  userName?: string;
  avatarUrl?: string | null;
  onMenuClick?: () => void;
}) {
  const pathname = usePathname();
  const base = "/" + pathname.split("/")[1];
  return <Header title={TITLES[base] ?? "Workspace"} role={role} userEmail={userEmail} userName={userName} avatarUrl={avatarUrl} onMenuClick={onMenuClick} />;
}
