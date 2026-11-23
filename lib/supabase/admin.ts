import "server-only";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/database.types";

// Aborts each request after `ms`, keeping any signal the caller passed (storage-js only accepts a signal on a few
// methods, so the limit is applied to the client's fetch).
function timedFetch(ms: number): typeof fetch {
  return (input, init) => {
    const timeout = AbortSignal.timeout(ms);
    return fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout });
  };
}

// Cliente ADMIN: usa la service role key y SALTA RLS.
// import "server-only" evita que este módulo pueda acabar en un bundle de cliente.
// Úsalo EXCLUSIVAMENTE dentro de Route Handlers / Server Actions de confianza,
// nunca lo expongas a través de una API que reciba input sin validar antes.
// `timeoutMs` limita cada petición del cliente (base de datos y Storage).
export function createAdminClient({ timeoutMs }: { timeoutMs?: number } = {}) {
  return createClient<any>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: { autoRefreshToken: false, persistSession: false },
      ...(timeoutMs ? { global: { fetch: timedFetch(timeoutMs) } } : {}),
    }
  );
}
