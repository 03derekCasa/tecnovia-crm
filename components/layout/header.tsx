"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Menu, LogOut, ChevronDown, ShieldCheck, UserRound } from "lucide-react";
import type { AppRole } from "@/lib/auth";

function initials(name?: string, email?: string) {
  if (name?.trim()) {
    return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join("");
  }
  return (email?.[0] || "T").toUpperCase();
}

export function Header({
  title,
  role,
  userEmail,
  userName,
  avatarUrl,
  onMenuClick,
}: {
  title: string;
  role: AppRole;
  userEmail?: string;
  userName?: string;
  avatarUrl?: string | null;
  onMenuClick?: () => void;
}) {
  const router = useRouter();
  const supabase = createClient();
  const [menuOpen, setMenuOpen] = useState(false);

  async function handleLogout() {
    await supabase.auth.signOut();
    router.push("/login");
    router.refresh();
  }

  return (
    <header className="relative z-30 flex h-[68px] shrink-0 items-center justify-between border-b border-[#E3E2EC] bg-white/95 px-4 backdrop-blur sm:px-5 lg:px-7">
      <div className="flex min-w-0 items-center gap-3">
        <button onClick={onMenuClick} aria-label="Abrir menú" className="rounded-xl p-2 text-[#55545F] hover:bg-[#F4F4F8] md:hidden">
          <Menu size={19} />
        </button>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-[9px] font-bold uppercase tracking-[.15em] text-[#8A8996]">Tecnovia Workspace</p>
            <span className="hidden rounded-full bg-[#F4F4F8] px-2 py-0.5 text-[8px] font-bold uppercase tracking-[.08em] text-[#55545F] sm:inline-flex">
              {role === "ADMIN" ? "Admin" : "Empleado"}
            </span>
          </div>
          <h1 className="truncate text-[15px] font-bold tracking-[-.02em] text-[#111116] sm:text-base">{title}</h1>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <div className="relative">
          <button
            onClick={() => setMenuOpen(v => !v)}
            className="flex items-center gap-2 rounded-xl p-1.5 pr-2 transition-colors hover:bg-[#F4F4F8]"
            aria-expanded={menuOpen}
          >
            {avatarUrl
              ? <img src={avatarUrl} alt={`Foto de ${userName || userEmail}`} className="h-8 w-8 rounded-[10px] object-cover" />
              : <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-[#111116] text-[10px] font-bold text-white">{initials(userName, userEmail)}</span>}
            <span className="hidden max-w-40 truncate text-xs font-semibold text-[#55545F] sm:block">{userName || userEmail || "Usuario"}</span>
            <ChevronDown size={14} className="hidden text-[#8A8996] sm:block" />
          </button>
          {menuOpen && (
            <div className="absolute right-0 mt-2 w-60 rounded-2xl border border-[#E3E2EC] bg-white p-2 shadow-soft">
              <div className="px-3 py-2">
                <div className="flex items-center gap-2">
                  {role === "ADMIN" ? <ShieldCheck size={14} className="text-brand-600" /> : <UserRound size={14} className="text-brand-600" />}
                  <p className="text-[10px] font-bold uppercase tracking-[.12em] text-[#8A8996]">{role === "ADMIN" ? "Administrador" : "Empleado"}</p>
                </div>
                <p className="mt-1 truncate text-xs font-semibold text-[#55545F]">{userName || userEmail}</p>
                {userName && <p className="truncate text-[10px] text-[#8A8996]">{userEmail}</p>}
              </div>
              <div className="my-1 h-px bg-[#F4F4F8]" />
              <button onClick={handleLogout} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-[#55545F] hover:bg-[#F4F4F8] hover:text-[#111116]">
                <LogOut size={15} /> Cerrar sesión
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
