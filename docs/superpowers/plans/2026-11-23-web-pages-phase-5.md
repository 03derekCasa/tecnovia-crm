# Web pages - Phase 5 (landing form into the lead intake) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A visitor of a published landing fills the contact/registration form and it becomes a request in
Solicitudes with origin "landing <name>" plus a `web_form_submissions` row; the private preview lets the form be
tried without creating anything; the editor and wizard keep it disabled.

**Architecture:** A public route `POST /api/public/web-forms/[slug]` (same-origin, rate limit, Zod, honeypot)
resolves the published page with the service-role client, calls the existing `processPublicRequest` with a new
origin argument (`source = 'landing'`, `sourceRef = pageId`) and then records the submission; if that second insert
fails the error is logged and the visitor still sees success. `requests.source_ref` (migration `0021`) keeps the page
link even when the submission row is missing. `LeadForm` becomes a client component with three modes
(`disabled`, `preview`, `live`) chosen by the route that renders the landing.

**Tech Stack:** Next.js 16 route handler, Supabase service-role client, Zod 4, react-hook-form 7 +
`@hookform/resolvers/zod` (same pattern as `app/contact/page.tsx`), Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-11-16-web-pages-design.md` (sections 11, 13, 16 items 1, 2, 9). Phases 1-4
are merged (migrations `0016`-`0020`).

## Design (approved by Derek on 2026-11-23)

- Approaches considered: (a) definer RPC callable by anon that inserts request + submission atomically; (b) route
  handler using the service-role client and the existing `processPublicRequest`. Picked (b): it reuses the intake
  that `/contact` already uses, needs no anon grants, and the spec accepts non-atomic submission recording
  (item 16.2). (a) would duplicate the intake in SQL and widen the anon surface.
- Migration `0021` adds only `requests.source_ref`; no RLS or grant changes (service role keeps its default grants
  on `web_form_submissions`; anon keeps none).
- Preview never creates leads twice over: the preview form does not call the network, and the route only accepts
  slugs of **published** pages whose published snapshot has a visible form section.
- Consent text stays the single fixed wording already shared by the three templates (`Acepto que <empresa> trate
  mis datos para responder a mi solicitud.` + privacy link); the checkbox becomes required. Publish already blocks a
  visible form without `meta.privacyUrl` (`lib/web/publish-checks.ts`).
- Request detail shows `Origen: landing <public name>` linking to `/p/<slug>` (new tab).

## Global Constraints

- Never run `npm install` inside the worktree (node_modules is a junction). Run tests with `npm test` and types
  with `npx tsc --noEmit` from the worktree root.
- English code and comments; UI copy in Spanish, exactly:
  - success: `Gracias. Hemos recibido tu solicitud y te responderemos pronto.`
  - preview submit: `Vista previa: el formulario funciona, pero no se ha enviado.`
  - rate limit (429): `Demasiadas solicitudes. Inténtalo de nuevo en unos minutos.`
  - generic failure (500 / network): `No se pudo enviar la solicitud. Inténtalo más tarde.`
  - forbidden origin (403): `Origen no permitido`
  - unknown page (404): `Formulario no disponible`
  - invalid data (400): `Datos no válidos` with `details` = `z.flattenError(...).fieldErrors`
  - Zod messages: `El nombre es obligatorio`, `Los apellidos son obligatorios`, `El email es obligatorio`,
    `Email no válido`, `El mensaje es obligatorio`,
    `Debes aceptar el tratamiento de datos para enviar el formulario.`
- Field names (form, schema and JSON body): `firstName`, `lastName`, `email`, `phone`, `companyName`, `message`,
  `consent` (boolean), honeypot `website`. Limits as in `lib/validations/publicRequest.ts`.
- Subject of the request: `` `Landing: ${publicName}` `` (truncate to 200 chars, the subject max).
- Every new Supabase query carries `.abortSignal(AbortSignal.timeout(5000))` (project rule: time limit on
  production queries).
- Only the project's existing colours, typography and components; the form keeps the per-template
  `LeadFormClasses`.

## Review Focus

1. A POST with a valid body to the slug of an unpublished, archived or form-less page -> 404, no request created.
   Pinned in Task 2 (`getWebFormTarget` tests + route 404 test).
2. Missing `Origin` header or another site's origin -> 403 before any parsing. Pinned in Task 2 route tests.
3. Submission row insert fails after the request exists -> 200 with `requestId`, error logged. Pinned in Task 2.
4. Preview mode submit never calls `fetch`. Pinned in Task 3 (`submitLeadForm` test).
5. A request with `source = 'landing'` whose page lookup returns nothing (page row unreadable) still renders the
   detail page with `Origen: landing` and no link. Pinned in Task 4.

---

### Task 1: Migration 0021, intake origin and the web form schema

**Files:**
- Create: `supabase/migrations/0021_request_source_ref.sql`
- Create: `lib/validations/webForm.ts`
- Modify: `lib/services/leadIntake.ts`
- Test: `tests/db/web-forms.test.ts`, `tests/unit/validations.test.ts` (add a `webFormSchema` describe)

**Interfaces:**
- Produces:
  - `requests.source_ref uuid null references public.web_pages(id) on delete set null`, constraint
    `requests_source_ref_landing_check check (source_ref is null or source = 'landing')`, partial index
    `requests_source_ref_idx on requests (source_ref) where source_ref is not null`. Idempotent
    (`add column if not exists`, `drop constraint if exists` before add, `create index if not exists`).
  - `webFormSchema` and `type WebFormInput = z.infer<typeof webFormSchema>` in `lib/validations/webForm.ts`
    (no `server-only`; the client form uses it). Built as
    `publicRequestSchema.omit({ subject: true }).extend({ lastName: required trimmed 1..100, consent: boolean
    refined to true with the consent message })`.
  - `type RequestOrigin = { source: "public_form" } | { source: "landing"; sourceRef: string }` exported from
    `lib/services/leadIntake.ts`;
    `processPublicRequest(input: Omit<PublicRequestInput, "website">, origin: RequestOrigin = { source: "public_form" })`
    inserts `source` and `source_ref` (null for `public_form`) and keeps returning `{ request }`. Add the 5 s
    abort signal. The existing `/api/public/requests` call site keeps working unchanged.

- [ ] **Step 1: Write failing DB tests** in `tests/db/web-forms.test.ts` (use the harness like
  `tests/db/web-pages.test.ts`): after all migrations, (a) inserting a request with `source = 'landing'` and a
  page id as `source_ref` succeeds; (b) `source_ref` with `source = 'public_form'` violates
  `requests_source_ref_landing_check`; (c) deleting the referenced page sets `source_ref` to null; (d) as `anon`,
  `insert into web_form_submissions` and `select from requests` both fail with permission denied; (e) as
  `service_role`, inserting a `web_form_submissions` row for that request succeeds.
- [ ] **Step 2: Write failing unit tests** for `webFormSchema`: valid body parses (`consent: true`); `consent: false`
  and missing consent fail on `consent` with the consent message; empty `lastName` fails with
  `Los apellidos son obligatorios`; `subject` is not required; optional `phone`/`companyName` default to `""`.
  Add a test for `processPublicRequest` (mock `@/lib/supabase/admin`) asserting the inserted row has
  `source: "landing", source_ref: <id>` for a landing origin and `source: "public_form", source_ref: null` by default.
- [ ] **Step 3: Run** `npx vitest run tests/db/web-forms.test.ts tests/unit/validations.test.ts` -> FAIL.
- [ ] **Step 4: Implement** the migration (header comment in the style of `0020`), the schema and the intake change.
- [ ] **Step 5: Run** the same command -> PASS; then `npm test` and `npx tsc --noEmit` -> all green
  (`tests/db/existing-migrations.test.ts` must still pass).
- [ ] **Step 6: Commit** `feat(web): request source reference and landing form schema`.

### Task 2: Landing form service and public route

**Files:**
- Create: `lib/services/web/forms.ts`
- Create: `app/api/public/web-forms/[slug]/route.ts`
- Test: `tests/unit/web-forms-service.test.ts`, `tests/unit/web-form-route.test.ts`

**Interfaces:**
- Consumes: `processPublicRequest`, `RequestOrigin` (Task 1), `webFormSchema`, `WebFormInput` (Task 1),
  `checkRateLimit(key)` from `lib/utils/rateLimit.ts`, `createAdminClient` from `lib/supabase/admin.ts`,
  `webDocumentSchema`/section types from `lib/web/document.ts` (parse the snapshot like `lib/services/web/public.ts`
  does).
- Produces (`lib/services/web/forms.ts`, `import "server-only"`):
  - `type WebFormTarget = { pageId: string; revisionId: string; publicName: string; template: TemplateKey; palette: PaletteKey; campaign: string | null }`
  - `getWebFormTarget(slug: string): Promise<WebFormTarget | null>` - service-role read of `web_pages`
    (`id, public_name, status, published_revision_id, campaign`) by slug with `status = 'published'`, then the
    published revision (`document, template, palette`); returns null unless the snapshot has a form section with
    `hidden === false`. Template and palette come from the revision (what the visitor saw).
  - `submitWebForm(target: WebFormTarget, input: WebFormInput): Promise<{ requestId: string }>` - calls
    `processPublicRequest({ firstName, lastName, email, phone, companyName, message, subject }, { source: "landing", sourceRef: target.pageId })`,
    then inserts `web_form_submissions { page_id, revision_id, request_id, template, palette, campaign }`; an
    insert error (returned or thrown) is `console.error`-logged and swallowed. Errors from
    `processPublicRequest` propagate.
- Produces (route): `POST` only. Order: origin check -> rate limit -> JSON parse -> Zod -> honeypot -> target
  lookup -> submit. Origin check: `Origin` header required and `new URL(origin).host` must equal the `host`
  header (invalid URL counts as mismatch). Rate limit key `` `web-form:${ip}` `` with the IP taken as in
  `app/api/public/requests/route.ts`, 429 with `Retry-After`. Honeypot non-empty -> `200 { success: true }`
  without lookup or submit. Success -> `200 { success: true, requestId }`. No CORS headers and no `OPTIONS`
  handler (same-origin only).

- [ ] **Step 1: Write failing service tests** (mock `server-only` and `@/lib/supabase/admin`, mock
  `@/lib/services/leadIntake`): `getWebFormTarget` returns null for no page row, for a published snapshot whose form
  section is hidden, and for a template without a form section; returns the target with the revision's template
  and palette otherwise. `submitWebForm` passes subject `Landing: Campaña de otoño` and origin
  `{ source: "landing", sourceRef: pageId }`; inserts the submission row with all six columns; when that insert
  returns an error it still resolves `{ requestId }` and `console.error` was called; when `processPublicRequest`
  rejects, it rejects and no submission insert happens.
- [ ] **Step 2: Write failing route tests** (mock `@/lib/services/web/forms` and `@/lib/utils/rateLimit`, build
  `NextRequest`s with `host: localhost:3000`): no Origin -> 403; `Origin: https://evil.example` -> 403; invalid
  JSON -> 400; `consent: false` -> 400 with `details.consent`; honeypot filled -> 200 and neither service function
  called; `getWebFormTarget` null -> 404 `Formulario no disponible`; rate limited -> 429 with `Retry-After`;
  success -> 200 `{ success: true, requestId }` and `submitWebForm` called with the target and parsed data;
  `submitWebForm` rejects -> 500 with the generic message.
- [ ] **Step 3: Run** `npx vitest run tests/unit/web-forms-service.test.ts tests/unit/web-form-route.test.ts` -> FAIL.
- [ ] **Step 4: Implement** the service and the route.
- [ ] **Step 5: Run** the same command -> PASS; `npx tsc --noEmit` -> clean.
- [ ] **Step 6: Commit** `feat(web): public landing form endpoint into the lead intake`.

### Task 3: Interactive LeadForm with preview and live modes

**Files:**
- Create: `lib/web/form-submit.ts`
- Modify: `components/web/templates/shared/lead-form.tsx` (becomes `"use client"`), `components/web/templates/shared/types.ts`,
  `components/web/landing.tsx`, `app/p/[slug]/page.tsx`, `app/p/preview/[token]/page.tsx`
- Test: `tests/unit/web-form-submit.test.ts`, `tests/unit/web-landing-render.test.tsx` (update the
  "renders the contact form fields disabled" case and add live/preview cases)

**Interfaces:**
- Consumes: `webFormSchema`, `WebFormInput` (Task 1); the route contract of Task 2.
- Produces:
  - `type LeadFormMode = { kind: "disabled" } | { kind: "preview" } | { kind: "live"; slug: string }` in
    `components/web/templates/shared/types.ts`; `RenderContext` gains `form: LeadFormMode`.
  - `Landing` gains optional prop `form?: LeadFormMode` (default `{ kind: "disabled" }`) and puts it in the ctx.
    `/p/[slug]` passes `{ kind: "live", slug: page.slug }`; `/p/preview/[token]` passes `{ kind: "preview" }`;
    `/web-render/*` keep the default.
  - `type SubmitResult = { status: "sent" } | { status: "preview" } | { status: "error"; message: string; fieldErrors?: Record<string, string[]> }`
  - `submitLeadForm(mode: LeadFormMode, values: WebFormInput, fetchImpl: typeof fetch = fetch): Promise<SubmitResult>`
    in `lib/web/form-submit.ts`: `preview` -> `{ status: "preview" }` without calling `fetchImpl`; `disabled` ->
    throws (never wired); `live` -> `POST /api/public/web-forms/${encodeURIComponent(slug)}` with JSON body and
    `Content-Type: application/json`; 200 -> sent; 400 -> error with `fieldErrors` from `details`; 429 -> rate
    limit copy; anything else or a network error -> generic failure copy.
- `LeadForm` behaviour: `disabled` renders exactly as today (fieldset disabled, note
  `El envío del formulario todavía no está disponible.`). `preview`/`live`: fieldset enabled, `required` on
  Nombre, Apellidos, Email, Mensaje and consent, react-hook-form with `zodResolver(webFormSchema)`, field errors
  under each field (`aria-invalid`, `aria-describedby`), a visually hidden honeypot input `website`
  (`tabIndex={-1}`, `autoComplete="off"`, wrapper `aria-hidden`), submit button disabled while sending. On `sent`
  the form is replaced by the success copy in a `role="status"` element; on `preview` the preview copy is shown in
  `role="status"` and the values stay; on `error` the message is shown in `role="alert"`. The `note` class styles
  these messages. Rename the field `company` to `companyName`.

- [ ] **Step 1: Write failing tests** for `submitLeadForm`: preview -> `{ status: "preview" }` and the fetch mock
  was not called; live 200 -> sent and the fetch mock was called once with
  `/api/public/web-forms/campana-de-otono`, method POST and the JSON body; live 400 with
  `details: { consent: ["..."] }` -> error with those `fieldErrors`; 429 -> rate limit copy; fetch rejects ->
  generic copy.
- [ ] **Step 2: Update render tests**: default (no `form` prop) still renders the disabled fieldset and note;
  `form={{ kind: "live", slug: "x" }}` renders a fieldset without `disabled`, a `name="website"` input and a
  `required` consent checkbox; `form={{ kind: "preview" }}` renders enabled controls; all three templates with a
  form render the `companyName` input.
- [ ] **Step 3: Run** `npx vitest run tests/unit/web-form-submit.test.ts tests/unit/web-landing-render.test.tsx`
  -> FAIL.
- [ ] **Step 4: Implement** the helper, the client `LeadForm`, the ctx/Landing prop and the two route pages.
  Keep the server-rendered template components unchanged except for passing `ctx` (they already pass it).
- [ ] **Step 5: Run** the same command, then `npm test` and `npx tsc --noEmit` -> all green.
- [ ] **Step 6: Commit** `feat(web): live and preview modes for the landing form`.

### Task 4: Landing origin on the request detail page

**Files:**
- Create: `lib/services/web/request-origin.ts` (or add to an existing `lib/services/requests.ts` if it already
  holds request reads; prefer that file)
- Modify: `app/(crm)/requests/[id]/page.tsx` (around line 100, the source label)
- Test: `tests/unit/request-origin.test.ts` (or extend the closest existing request test)

**Interfaces:**
- Consumes: `requests.source`, `requests.source_ref` (Task 1).
- Produces: `getRequestLandingOrigin(pageId: string): Promise<{ publicName: string; slug: string } | null>` -
  reads `web_pages (public_name, slug)` with the user's server client (admins pass `can_manage_web()`; requests are
  admin-only), 5 s abort, null on error or no row. A pure `requestOriginLabel(source: string): string` maps
  `public_form` -> `Formulario web`, `landing` -> `Landing`, anything else -> the raw value.
- Page behaviour: when `request.source === "landing"` show `Origen: landing <publicName>` where the name is a link
  to `/p/<slug>` (`target="_blank" rel="noopener noreferrer"`, existing link styles of the page); without a
  `source_ref` or when the lookup is null show `Origen: landing` with no link. Other sources keep today's label.
  Check `app/(crm)/requests/page.tsx` and any other `"public_form"` usage (`git grep public_form`) and route them
  through `requestOriginLabel` so the list shows `Landing` too.

- [ ] **Step 1: Write failing tests**: `requestOriginLabel` for the three cases; `getRequestLandingOrigin` returns
  the row mapped to `{ publicName, slug }`, and null on a Supabase error (mock the server client).
- [ ] **Step 2: Run** the test -> FAIL.
- [ ] **Step 3: Implement** the helpers and the page change.
- [ ] **Step 4: Run** `npm test` and `npx tsc --noEmit` -> all green.
- [ ] **Step 5: Commit** `feat(requests): show the landing origin of a request`.
