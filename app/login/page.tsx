"use client";

import { Suspense, useState } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { toast } from "sonner";
import { ArrowRight, Eye, EyeOff, ShieldCheck } from "lucide-react";

function LoginContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = createClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (loading) return;
    setError("");
    setLoading(true);
    const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
    setLoading(false);
    if (authError) {
      setError("No hemos podido iniciar sesión. Revisa el email y la contraseña e inténtalo de nuevo.");
      toast.error("No se ha podido iniciar sesión");
      return;
    }
    toast.success("Sesión iniciada");
    router.push(searchParams.get("redirectTo") || "/dashboard");
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-[#EFEFE4] p-4 sm:p-6">
      <div className="mx-auto grid min-h-[calc(100vh-32px)] max-w-6xl overflow-hidden rounded-[28px] border border-[#D2D1DD] bg-white shadow-soft lg:grid-cols-[1.05fr_.95fr]">
        <section className="relative hidden overflow-hidden bg-[#111116] p-10 text-white lg:flex lg:flex-col lg:justify-between">
          <div className="absolute -right-32 -top-32 h-80 w-80 rounded-full bg-brand-500/20 blur-3xl" />
          <div className="absolute -bottom-40 -left-24 h-96 w-96 rounded-full bg-attention-500/10 blur-3xl" />
          <div className="relative z-10 flex items-center gap-3">
            <Image src="/brand/tecnovia-mark.png" alt="Tecnovia" width={40} height={40} className="h-10 w-10 rounded-xl" />
            <div>
              <p className="text-sm font-bold">Tecnovia</p>
              <p className="text-[9px] uppercase tracking-[.18em] text-[#8A8996]">CRM Workspace</p>
            </div>
          </div>
          <div className="relative z-10 max-w-md">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1.5 text-[10px] font-semibold text-brand-300">
              <ShieldCheck size={13} /> Área privada y segura
            </span>
            <h1 className="mt-5 text-4xl font-bold tracking-[-.05em]">Clientes, equipo y oportunidades en un solo lugar.</h1>
            <p className="mt-4 text-sm leading-6 text-[#CFCEDB]">Un espacio sencillo para organizar la actividad comercial y de RRHH sin perder contexto.</p>
          </div>
          <p className="relative z-10 text-[10px] text-[#8A8996]">© 2026 Tecnovia</p>
        </section>

        <section className="flex items-center justify-center p-6 sm:p-10">
          <div className="w-full max-w-sm">
            <div className="mb-8 lg:hidden"><Image src="/brand/tecnovia-mark.png" alt="Tecnovia" width={40} height={40} className="h-10 w-10 rounded-xl" /></div>
            <Image src="/brand/tecnovia-logo.png" alt="Tecnovia" width={150} height={150} priority className="mb-4 h-auto w-[150px]" />
            <p className="crm-kicker">Bienvenido</p>
            <h2 className="mt-2 text-2xl font-bold tracking-[-.04em] text-[#111116]">Acceder al CRM</h2>
            <p className="mt-2 text-xs leading-5 text-[#55545F]">Usa tu cuenta interna de Tecnovia para continuar.</p>

            <form onSubmit={handleSubmit} className="mt-7 space-y-4" noValidate>
              <div>
                <label htmlFor="login-email" className="crm-label crm-label-required">Email</label>
                <input id="login-email" type="email" required autoComplete="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="tu@tecnovia.es" className="crm-field min-h-11 text-sm" />
              </div>
              <div>
                <label htmlFor="login-password" className="crm-label crm-label-required">Contraseña</label>
                <div className="relative">
                  <input id="login-password" type={showPassword ? "text" : "password"} required autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} className="crm-field min-h-11 pr-11 text-sm" />
                  <button type="button" onClick={() => setShowPassword(v => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-[#8A8996] hover:bg-[#F4F4F8] hover:text-[#111116]" aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}>
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              {error && <p role="alert" className="crm-error rounded-xl bg-clay-50 px-3 py-2.5">{error}</p>}
              <button type="submit" disabled={loading} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[#111116] px-4 text-sm font-semibold text-white transition hover:bg-[#2a2a31] disabled:cursor-not-allowed disabled:opacity-60">
                {loading ? "Entrando…" : "Entrar"}<ArrowRight size={15} />
              </button>
              <p className="crm-help">Los campos marcados con * son obligatorios.</p>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}

function LoginFallback() {
  return (
    <div className="min-h-screen bg-[#EFEFE4] p-4 sm:p-6">
      <div className="mx-auto flex min-h-[calc(100vh-32px)] max-w-6xl items-center justify-center overflow-hidden rounded-[28px] border border-[#D2D1DD] bg-white shadow-soft">
        <div className="text-center">
          <div className="mx-auto h-9 w-9 animate-spin rounded-full border-2 border-[#D2D1DD] border-t-[#111116]" />
          <p className="mt-4 text-sm font-medium text-[#55545F]">Cargando acceso…</p>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<LoginFallback />}>
      <LoginContent />
    </Suspense>
  );
}
