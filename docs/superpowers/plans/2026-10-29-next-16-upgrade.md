# Next.js 16 + Zod 4 Upgrade Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the CRM from Next 14.2.15 / React 18 / Zod 3 to Next 16.4.3 / React 19.3 / Zod 4.6.7 with no behavior change, clearing every `npm audit --omit=dev` advisory.

**Architecture:** One branch, one commit per area. Task 1 bumps every dependency and config at once, so `tsc` is red until Task 5; each later task removes the `tsc` errors of its own area and keeps `npm test` green.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript strict, `@supabase/ssr` 0.12, Zod 4, react-hook-form 7 + `@hookform/resolvers` 5, `@react-pdf/renderer` 4, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-10-29-next-16-upgrade-design.md`

## Global Constraints

- Exact versions: `next` 16.4.3, `react`/`react-dom` ^19.3.1, `@types/react`/`@types/react-dom` ^19.3.0, `zod` ^4.6.7, `@hookform/resolvers` ^5.9.2, `react-hook-form` ^7.55.0, `@supabase/ssr` ^0.12.7, `@supabase/supabase-js` ^2.118.0, `sonner` ^2.0.8.
- Do not upgrade `lucide-react`, `@react-pdf/renderer`, `date-fns`, `decimal.js`, Tailwind, `postcss`, `autoprefixer`, Vitest, PGlite.
- Remove `eslint`, `eslint-config-next` and the `lint` script.
- No behavior, UI, copy or design-token changes. Spanish user-facing strings stay byte-identical.
- Code, comments and commits in English; Conventional Commits; end each commit with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Never read or print `.env*` files. Env var names stay `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
- No `UnsafeUnwrapped` casts, `@next-codemod-error` comments or `as any` added to silence the migration.
- Out of scope: React Compiler, Cache Components, `getClaims()`, `updateTag`/`refresh`, Tailwind 4, lucide 1.x.
- Subagents never start a browser or dev server.

## Review Focus

1. Signed-out request to a protected route (`/sales/quotes`) must still redirect to `/login?redirectTo=/sales/quotes` - Task 3 test.
2. A session refreshed in the proxy must reach both the browser (response cookie) and the Server Components of the same request (request cookie) - Task 3 test.
3. Optional email fields must still accept `""` and reject malformed emails after `z.email()` - Task 5 test.
4. Fixed ids in `supabase/` seeds and `tests/` fixtures that are not RFC 9562 (for example `00000000-0000-0000-0000-000000000001`) would now fail `z.uuid()` - Task 5 step and test.
5. Missing optional keys with `.optional().default("")`, and coerced numbers sent as strings (`"30"`), must parse to the same output as on Zod 3 - Task 5 test.

---

### Task 1: Dependencies, Next config and lint removal

**Files:**
- Modify: `package.json`, `package-lock.json`, `next.config.js`
- Add (worktree first commit): `docs/superpowers/specs/2026-10-29-next-16-upgrade-design.md`, this plan

**Interfaces:**
- Produces: installed Next 16 / React 19 / Zod 4 toolchain; `next.config.js` with top-level `serverExternalPackages` and `outputFileTracingIncludes`.

- [ ] **Step 1: Commit spec and plan** - `docs(deps): add Next 16 upgrade spec and plan`.
- [ ] **Step 2: Update `package.json`** to the Global Constraints versions; delete `eslint`, `eslint-config-next` and the `"lint"` script. Run `npm install`. Expected: no `ERESOLVE` errors.
- [ ] **Step 3: Update `next.config.js`**: move `serverComponentsExternalPackages` to top-level `serverExternalPackages: ["@react-pdf/renderer"]`; move `outputFileTracingIncludes` (same four keys and comments) to top level; keep `experimental.serverActions.bodySizeLimit: "2mb"` and its comment. Keep CommonJS.
- [ ] **Step 4: Run `npx next typegen`** so `PageProps` / `LayoutProps` / `RouteContext` exist for later tasks. Confirm `next-env.d.ts` and `.gitignore` cover generated files (do not commit `.next/`).
- [ ] **Step 5: Verify** `npm audit --omit=dev` prints `found 0 vulnerabilities`. `npm test` may fail only on type-unrelated runtime errors; record any failures for the owning task.
- [ ] **Step 6: Commit** - `build(deps): upgrade to Next 16, React 19 and Zod 4`.

### Task 2: Async request APIs and Supabase server client

**Files:**
- Modify: `lib/supabase/server.ts`
- Modify: every file calling `createServerSupabaseClient()` (73 calls under `app/`, `lib/`)
- Modify: every `page.tsx` / `layout.tsx` / `route.ts` reading `params` or `searchParams` (about 21 files, including `app/(crm)/sales/quotes/[id]/pdf/route.ts`, `app/(crm)/sales/invoices/[id]/pdf/route.ts`, `app/api/opportunities/[id]/route.ts`)

**Interfaces:**
- Produces: `export async function createServerSupabaseClient(): Promise<SupabaseClient>`; `export type Db = Awaited<ReturnType<typeof createServerSupabaseClient>>`.

- [ ] **Step 1: Run the codemod** `npx @next/codemod@latest next-async-request-api .` and inspect the diff; revert any change outside `app/`, `lib/`, `components/`.
- [ ] **Step 2: Rewrite `server.ts`** with `const cookieStore = await cookies()` and the `cookies: { getAll, setAll }` adapter: `getAll()` returns `cookieStore.getAll()`; `setAll(cookiesToSet)` calls `cookieStore.set(name, value, options)` for each inside the existing try/catch (keep the Server Component comment, in English).
- [ ] **Step 3: Await every call site** (`const supabase = await createServerSupabaseClient()`). Server-only helpers that create the client become `async` if they are not already; update their callers.
- [ ] **Step 4: Await `params` / `searchParams`.** Use `PageProps<'/route'>` and `RouteContext<'/route'>` when the file currently types props inline; keep the existing `singleParam` / `dateParam` helpers from `lib/sales/params.ts` on the awaited values. Remove every codemod marker comment.
- [ ] **Step 5: Verify** `npx tsc --noEmit 2>&1 | grep -E "cookies|params|searchParams|createServerSupabaseClient|Db\b"` prints nothing, and `npm test` passes (`tests/unit/ai-briefings.test.ts` mocks a sync client; awaiting it still works - do not change the mock unless it fails).
- [ ] **Step 6: Commit** - `refactor(next): await request APIs and the Supabase server client`.

### Task 3: Proxy (was middleware)

**Files:**
- Delete: `middleware.ts`
- Create: `proxy.ts`
- Test: `tests/unit/proxy.test.ts`

**Interfaces:**
- Produces: `export async function proxy(request: NextRequest): Promise<NextResponse>`; `export const config` with the same 18-entry `matcher`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/proxy.test.ts`, mocking `@supabase/ssr`'s `createServerClient` to capture the `cookies` adapter and return `{ auth: { getUser } }`:
  - `redirects signed-out users to login with redirectTo`: request `http://localhost/sales/quotes`, `getUser` resolves `{ data: { user: null } }` -> `status` 307, `location` `http://localhost/login?redirectTo=%2Fsales%2Fquotes`.
  - `lets signed-in users through and forwards refreshed cookies`: `getUser` calls the captured `setAll([{ name: "sb-token", value: "new", options: {} }])` then resolves a user -> response is not a redirect, `response.cookies.get("sb-token")?.value === "new"`, and the request passed on carries `sb-token=new` (check `x-middleware-request-cookie` / overridden request headers as exposed by `NextResponse.next`).
  - `skips public routes`: request `/login` -> `createServerClient` not called.
- [ ] **Step 2: Run** `npx vitest run tests/unit/proxy.test.ts` - FAIL (module `@/proxy` not found).
- [ ] **Step 3: Implement `proxy.ts`** by moving `middleware.ts` unchanged except: function named `proxy`; adapter uses `getAll()` -> `request.cookies.getAll()` and `setAll(cookiesToSet)` -> set each on `request.cookies`, rebuild `response = NextResponse.next({ request })`, then set each on `response.cookies` (Supabase guide pattern; `response` becomes `let`). Keep `auth.getUser()`, `PROTECTED_PREFIXES`, redirect and `matcher`. Comments in English. Delete `middleware.ts`.
- [ ] **Step 4: Run** the test file - PASS; `npm test` - PASS.
- [ ] **Step 5: Commit** - `refactor(auth): move middleware to the Next 16 proxy convention`.

### Task 4: React 19

**Files:**
- Modify: `components/sales/product-form.tsx`, `components/sales/settings-form.tsx`
- Modify: any file `tsc` reports for React 19 types (`useRef()` without argument, global `JSX`, `ReactElement` props)

- [ ] **Step 1: Replace `useFormState` from `react-dom`** with `useActionState` from `react`, same generic parameters and initial `null`; use the returned `isPending` only if the component already tracks pending state another way (`components/forms/submit-button.tsx` uses `useFormStatus`, which stays in `react-dom`).
- [ ] **Step 2: Fix React 19 type errors**: `useRef<T>(null)` / `useRef<T | undefined>(undefined)`; `JSX.Element` -> `React.JSX.Element` (import type from `react`). Leave `forwardRef` in `components/ui/button.tsx`.
- [ ] **Step 3: Verify** `npx tsc --noEmit` shows no errors outside Zod / form-resolver files; `npm test` passes (`tests/unit/pdf.test.ts` renders the PDF templates with React 19).
- [ ] **Step 4: Commit** - `refactor(react): migrate to React 19 APIs`.

### Task 5: Zod 4

**Files:**
- Modify: `lib/validations/company.ts`, `contact.ts`, `publicRequest.ts`, `request.ts`, `sales.ts`, `lib/ai/schemas.ts`, `app/api/public/requests/route.ts`, any inline schema `tsc` reports, form components using `zodResolver`
- Test: `tests/unit/validations.test.ts`, `tests/unit/ai-schemas.test.ts`

- [ ] **Step 1: Write the failing/pinning tests** in `tests/unit/validations.test.ts` (import the contact, company and public-request schemas):
  - `company email accepts "" and rejects "bad"`: `companySchema` email `""` -> success; `"bad"` -> failure with message `"Email no válido"`.
  - `quote fills customerEmail with "" when missing`: valid quote without `customerEmail` -> `data.customerEmail === ""`.
  - `settings coerces day counts`: `companySettingsSchema` with `quoteValidityDays: "30"`, `invoiceDueDays: "0"` -> `30` and `0`; `"1.5"` -> message `"Debe ser un número entero"`.
  - `public request flattened errors keep the field shape`: `z.flattenError(publicRequestSchema.safeParse({}).error!).fieldErrors.email` contains `"El email es obligatorio"`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/validations.test.ts` - record which fail on Zod 4 before the migration.
- [ ] **Step 3: Check fixed ids**: `grep -rnoE "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}" supabase tests` and confirm each passes `z.uuid()` (version nibble 1-8, variant 8/9/a/b). If a real seeded id fails, use `z.guid()` for that field only and add a test with that id; otherwise keep `z.uuid()`.
- [ ] **Step 4: Migrate schemas**: `z.string().trim().email(msg)` -> `z.string().trim().pipe(z.email(msg))` only where `trim` must run first, else `z.email(msg)`; `z.string().uuid(...)` -> `z.uuid(...)`; `{ message }` -> `{ error }`; `parsed.error.flatten().fieldErrors` -> `z.flattenError(parsed.error).fieldErrors` (response JSON shape unchanged). For each `.default()`, keep it if the default matches the output type; use `.prefault()` only where a Step 1 test proves v3 behavior needs it.
- [ ] **Step 5: Fix resolver typing** in the 9 `useForm` / `zodResolver` call sites: use `useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>` only where `tsc` reports an input/output mismatch.
- [ ] **Step 6: Verify** `npx tsc --noEmit` - 0 errors; `npm test` - all pass.
- [ ] **Step 7: Commit** - `refactor(validation): migrate schemas to Zod 4`.

### Task 6: Build and final checks

**Files:**
- Modify: `next.config.js` / `package.json` scripts only if the build needs it; spec `Changes by area > 3` if Webpack fallback is used

- [ ] **Step 1: Run** `npm run build`. Expected: success with Turbopack; routes `/sales/quotes/[id]/pdf`, `/sales/invoices/[id]/pdf`, `/api/cron/daily-sales-agent` listed as dynamic, `Proxy` listed.
- [ ] **Step 2: If the build fails in `@react-pdf/renderer` or file tracing** under Turbopack, set `"build": "next build --webpack"`, rebuild, and add one line to the spec saying why.
- [ ] **Step 3: Confirm traced files**: `.next/server/app/sales/quotes/[id]/pdf/route.js.nft.json` lists `public/brand/tecnovia-logo.png`; the cron route's `.nft.json` lists `lib/ai/prompts/*.txt`.
- [ ] **Step 4: Run** `npx tsc --noEmit`, `npm test`, `npm audit --omit=dev` - 0 errors, all pass, 0 vulnerabilities.
- [ ] **Step 5: Commit** (only if Steps 2-3 changed files) - `build(next): <what changed>`.

Browser verification (main session, not a subagent): login, signed-out redirect, quote -> order -> invoice -> payment, both PDFs, AI briefing, public contact form.
