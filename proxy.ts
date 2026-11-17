import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Every private area of the workspace requires a session.
export const PROTECTED_PREFIXES = [
  "/dashboard",
  "/contacts",
  "/companies",
  "/requests",
  "/opportunities",
  "/team",
  "/payroll",
  "/employee-requests",
  "/calendar",
  "/me",
  "/documents",
  "/my-payroll",
  "/settings",
  "/sales",
  "/attendance",
  "/onboarding",
  "/evaluations",
  "/admissions",
  "/web-render",
  "/web-pages",
];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const isProtected = PROTECTED_PREFIXES.some((p) => request.nextUrl.pathname.startsWith(p));
  if (!isProtected) return response;

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          // Refreshed session: expose it to Server Components of this request...
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          // ...and to the browser, without letting CDNs cache the auth cookies.
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    }
  );

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirectTo", request.nextUrl.pathname);
    const redirect = NextResponse.redirect(loginUrl);
    // Keep the cookies cleared by the failed refresh and the no-cache headers that go with them.
    response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
    ["cache-control", "expires", "pragma"].forEach((name) => {
      const value = response.headers.get(name);
      if (value) redirect.headers.set(name, value);
    });
    return redirect;
  }
  return response;
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/contacts/:path*",
    "/companies/:path*",
    "/requests/:path*",
    "/opportunities/:path*",
    "/team/:path*",
    "/payroll/:path*",
    "/employee-requests/:path*",
    "/calendar/:path*",
    "/me/:path*",
    "/documents/:path*",
    "/my-payroll/:path*",
    "/settings/:path*",
    "/sales/:path*",
    "/attendance/:path*",
    "/onboarding/:path*",
    "/evaluations/:path*",
    "/admissions/:path*",
    "/web-render/:path*",
    "/web-pages/:path*",
  ],
};
