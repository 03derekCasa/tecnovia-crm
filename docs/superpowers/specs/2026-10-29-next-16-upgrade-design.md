# Next.js 16 + Zod 4 upgrade - design

Date: 2026-10-29
Branch: `feature/next-16-upgrade`

## Goal

Clear every advisory reported by `npm audit --omit=dev` (critical `next`, high `postcss`
nested in `next`, high `zod`). They are fixed only in `next@16.x` and `zod@4.x`, both
semver-major. The app must behave exactly as before: no new features, no design changes.

Success criteria:

- `npm audit --omit=dev` reports 0 vulnerabilities.
- `npx tsc --noEmit`, `npm test` and `npm run build` pass.
- Login, sales flow (quote -> order -> invoice -> payment), quote/invoice PDFs and the AI
  briefing work in the browser against the dev server.

## Approach

One jump from 14.2.15 to 16.4.3 on a single branch, one commit per area, using the official
codemods (`@next/codemod upgrade latest`, `next-async-request-api`) and then fixing by hand
whatever they leave. Two-stage (15.5 then 16) was rejected: double verification for no
extra safety, since 15.x does not clear the critical advisory.

## Target versions

| Package | From | To | Why |
|---|---|---|---|
| next | 14.2.15 | 16.4.3 | advisories |
| react, react-dom | ^18.3.1 | ^19.3.1 | required by Next 16 App Router |
| @types/react, @types/react-dom | ^18 | ^19.3.0 | match React 19 |
| zod | ^3.23.8 | ^4.6.7 | advisory |
| @hookform/resolvers | ^3.9.0 | ^5.9.2 | zod 4 support |
| react-hook-form | ^7.53.0 | ^7.55.0 (floor) | peer of resolvers 5 (7.88 already installed) |
| @supabase/ssr | ^0.5.2 | ^0.12.7 | current API, `getAll`/`setAll` |
| @supabase/supabase-js | ^2.45.4 | ^2.118.0 | peer of ssr 0.12 |
| sonner | ^1.5.0 | ^2.0.8 | React 19 peer |
| eslint, eslint-config-next | 8 / 14.2.15 | removed | see Lint |

Unchanged: `@react-pdf/renderer` 4.9 (already supports React 19), `lucide-react` 0.446 (peer
range includes React 19; avoids the 1.x icon renames), `date-fns`, `decimal.js`, Tailwind 3,
`postcss`/`autoprefixer` devDeps, Vitest, PGlite. Node 24 already meets the 20.9 minimum.

## Changes by area

### 1. Async request APIs

- `lib/supabase/server.ts`: `createServerSupabaseClient` becomes `async` and awaits
  `cookies()`. `Db` becomes `Awaited<ReturnType<typeof createServerSupabaseClient>>`.
- All 73 call sites become `await createServerSupabaseClient()`. Services that receive a
  `Db` are unaffected.
- Pages, layouts and route handlers that read `params` / `searchParams` (about 21 files,
  including both PDF routes and `app/api/opportunities/[id]/route.ts`) await them. Use the
  generated `PageProps<'/route'>` / `RouteContext<'/route'>` helpers (`next typegen`) where
  they fit the existing typing style; otherwise type the prop as a `Promise`.
- Any remaining `headers()` call is awaited. No `UnsafeUnwrapped` casts or codemod
  comments may remain.

### 2. Supabase cookies and proxy

- `server.ts` switches from `get`/`set`/`remove` (deprecated) to `getAll`/`setAll`; `setAll`
  keeps the try/catch for Server Components.
- `middleware.ts` becomes `proxy.ts` exporting `proxy` (Node runtime, the current
  convention). Same `PROTECTED_PREFIXES`, same `matcher`, same redirect to
  `/login?redirectTo=...`. `setAll` writes refreshed cookies to both the request and the
  response, per the Supabase guide. Keep `auth.getUser()` so authorization semantics do not
  change in this upgrade.
- `lib/supabase/client.ts` and `admin.ts`: no API change expected; only re-checked.
- Env var names are unchanged.

### 3. next.config.js

- `experimental.serverComponentsExternalPackages` -> top-level `serverExternalPackages`.
- `experimental.outputFileTracingIncludes` -> top-level `outputFileTracingIncludes` (same
  keys).
- `experimental.serverActions.bodySizeLimit` stays as is (still experimental in 16).
- Build uses Turbopack (the default). If `@react-pdf/renderer` or the traced files fail under
  Turbopack, fall back to `next build --webpack` and record why in this spec.

### 4. React 19

- `useFormState` (react-dom) -> `useActionState` (react) in
  `components/sales/product-form.tsx` and `components/sales/settings-form.tsx`.
- Fix whatever `@types/react` 19 reports (`useRef` without an argument, global `JSX`
  namespace, `ReactElement` props as `unknown`). `forwardRef` in `components/ui/button.tsx`
  still works; leave it.

### 5. Zod 4

Files: `lib/validations/*.ts`, `lib/ai/schemas.ts`, and any inline schema in `app/`.

- `z.string().email()` / `.uuid()` -> `z.email()` / `z.uuid()`. `z.uuid()` is RFC-strict:
  confirm that seed and fixture ids pass it; use `z.guid()` only if a real id fails.
- `parsed.error.flatten().fieldErrors` -> `z.flattenError(parsed.error).fieldErrors` in
  `app/api/public/requests/route.ts`. The response shape stays the same.
- `{ message: "..." }` -> `{ error: "..." }`; string shorthand arguments stay as they are.
- Review the 37 `.default()` calls: in v4 the default must match the output type and also
  applies inside optional fields. Switch to `.prefault()` only where the v3 behavior is
  needed.
- `z.coerce.number()` in `lib/validations/sales.ts` now has input type `unknown`; check
  that form typings still compile.
- `zodResolver` usage (9 places) keeps working with resolvers 5; fix inferred input/output
  types if `tsc` reports them.

### 6. Lint

The repo has no ESLint config, so `next lint` never ran real rules, and Next 16 removes the
command. Remove the `lint` script and the `eslint` / `eslint-config-next` devDependencies.

## Out of scope

Tailwind 4, `lucide-react` 1.x, React Compiler, Cache Components, `getClaims()`, renaming
env vars to the publishable key, `updateTag` / `refresh`.

## Testing and verification

- Existing suites (`tests/unit`, `tests/db`, 33 files) must pass unchanged, except where a
  test asserts on Zod internals that changed (for example error message shape). In that
  case update the assertion and say why in the commit.
- Add a unit test for any Zod schema whose behavior had to change (`.prefault`, `z.guid`).
- `npx tsc --noEmit`, `npm test`, `npm run build`, `npm audit --omit=dev`.
- One browser session against `next dev`: log in, visit a protected route signed out
  (redirect), create a quote, convert to order and invoice, record a payment, download both
  PDFs, generate the AI briefing, submit the public contact form.

## Rollback

Everything lives on `feature/next-16-upgrade`; `main` is untouched until Derek approves the
merge commit. Vercel keeps building `main` with 14.2.x until then.
