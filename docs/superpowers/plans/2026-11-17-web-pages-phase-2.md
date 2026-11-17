# Web pages - Phase 2 (page settings, preview link, publishing, public page, SEO) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the landing detail page, an editor sets SEO data, privacy URL and (until first publish) the slug,
shares a private preview link, and an admin publishes or unpublishes; the published snapshot is public at
`/p/<slug>` with correct metadata and appears in the sitemap.

**Architecture:** Migration `0018` adds the anon `slug` grant, a `company_name` column on revisions (snapshotted at
publish, since anon cannot read `company_settings`) and four `security definer` RPCs (settings, preview token,
publish, unpublish). Pure validation in `lib/web/publish-checks.ts` runs in the publish action before the RPC.
`/p/[slug]` renders the published revision through a cookie-less anon client and is revalidated on publish and
unpublish; `/p/preview/[token]` renders the current draft through the service-role client, `noindex`.

**Tech Stack:** Next.js 16 App Router (`generateMetadata`, `app/sitemap.ts`, `revalidatePath`), Supabase
(`@supabase/supabase-js` anon + service role), Zod 4, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-11-16-web-pages-design.md` (sections 8, 9, 11, 12, 13, 16). Phase 1 is merged
(`lib/web/*`, `components/web/*`, migration `0016`, `/web-pages`, `/web-render`).

## Global Constraints

- Publish, unpublish: ADMIN only (`can_manage_web()` is not enough). Settings and preview link: `can_manage_web()`.
- Authenticated users still have no direct writes on `web_pages`; every write is a definer RPC with
  `set search_path = ''`, `set statement_timeout = '5s'`, execute revoked from `public, anon`.
- Anon surface after this phase: `web_pages (status, published_revision_id, slug)` and published revisions only.
  The migration comment from `0016` stating the anon surface must be updated to list `slug`.
- Slug editable only while the page has never been published (`published_revision_id is null` and no
  `published` revision exists); locked afterwards (spec 16.8). Same rule as SQL check from `0016`.
- Versioned writes take `expectedVersion` and bump `draft_version`; mismatch raises
  `Otra persona ha modificado esta landing. Recarga para ver los cambios.` (spec 16.7).
- Blocking publish checks: document valid, `checkSections` empty, every href safe, slug valid, a visible `form`
  section requires `meta.privacyUrl` (https only). Warnings: images with media but empty alt, empty SEO title or
  description. Messages in Spanish.
- Public pages: one H1, absolute `<title>` (not the CRM title template), canonical
  `<site url>/p/<slug>`, Open Graph title/description/url/type `website`; preview route `robots: noindex, nofollow`.
  Site URL: `NEXT_PUBLIC_SITE_URL`, else `https://${VERCEL_PROJECT_PRODUCTION_URL}`, else request host.
- Unpublished, archived or unknown slugs return 404. Changes to the draft never appear at `/p/<slug>` until a new
  publish.
- CRM screens use only existing components and colour tokens; Spanish UI copy; English code; no dead code.
- Full `npm test` and `npx tsc --noEmit` pass before each commit. Commits end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- An editor (non-admin) calling `publish_web_page` or the publish action: rejected, nothing changes (Task 1, Task 3).
- Two editors with the same page open: the second settings save gets the conflict message, not a silent overwrite
  (Task 1).
- After publishing, editing settings, and not republishing: `/p/<slug>` still shows the old snapshot (Task 1 DB test
  on snapshot immutability + Task 4 render test reading the revision, not the draft).
- A preview token for another page or a rotated/old token: 404 (Task 4).
- Changing the slug after the first publish through the RPC directly: rejected (Task 1).

---

### Task 1: Migration 0018 - anon slug, revision company name, settings/preview/publish/unpublish RPCs

**Files:**
- Create: `supabase/migrations/0018_web_pages_publishing.sql`
- Test: `tests/db/web-pages-publishing.test.ts`

**Interfaces:**
- Produces:
  - `grant select (slug) on public.web_pages to anon` (with the updated surface comment).
  - `web_page_revisions.company_name text` (nullable; set on `published` revisions).
  - `public.update_web_page_settings(p_page_id uuid, p_expected_version int, p_meta jsonb, p_slug text) returns int`
    (new `draft_version`): `can_manage_web()`; replaces `draft_document->'meta'` with `p_meta`; changes slug only if
    `p_slug` differs and the page was never published, else raises `El slug no se puede cambiar después de
    publicar.`; logs a `web_page_events` row (`action = 'settings'`, `details` with old/new slug when it changed).
  - `public.create_web_page_preview_token(p_page_id uuid) returns text`: `can_manage_web()`; sets and returns a new
    random token (32 bytes hex via `extensions.gen_random_bytes` or `gen_random_uuid()` concatenation, whichever the
    existing migrations already use); calling again rotates it.
  - `public.publish_web_page(p_page_id uuid, p_expected_version int, p_company_name text) returns uuid` (revision
    id): ADMIN only (`El usuario no puede publicar.`); refuses `archived`; inserts a `published` revision copying
    `draft_document`, template, palette and `p_company_name`; sets `previous_published_revision_id` to the old
    pointer, `published_revision_id` to the new one, `status = 'published'`; logs `publish` event; all in the
    function's transaction.
  - `public.unpublish_web_page(p_page_id uuid) returns void`: ADMIN only; only from `published`; sets
    `status = 'unpublished'` (pointers kept for a later re-publish); logs `unpublish` event.

- [ ] **Step 1: Write failing DB tests** (reuse `tests/db/harness.ts`; admin, web editor, plain employee):
  `editor updates meta and slug before publish and gets version + 1`; `stale expected version raises the conflict
  message`; `employee cannot update settings`; `preview token is returned, stored and rotated`; `editor cannot
  publish` (message), `admin publishes: published revision with company_name, pointers and status set, event
  logged`; `republish moves the old pointer to previous_published_revision_id`; `slug change after publish is
  rejected`; `draft changes after publish do not alter the published revision`; `anon reads slug and the published
  revision only while published`; `unpublish hides the revision from anon`; `editor cannot unpublish`; `archived
  page cannot be published`.
- [ ] **Step 2: Run** `npx vitest run tests/db/web-pages-publishing.test.ts` - FAIL.
- [ ] **Step 3: Implement** the migration (idempotent, header comment, style of `0016`). If `0016` constrains
  `web_page_events.action`, extend the allowed values (`settings`, `preview_link`, `publish`, `unpublish`) here.
- [ ] **Step 4: Run** the file, all `tests/db`, `npm test`, `npx tsc --noEmit` - PASS.
- [ ] **Step 5: Commit** `feat(web): add publishing, settings and preview token RPCs`.

### Task 2: Publish checks and site URL helpers

**Files:**
- Create: `lib/web/publish-checks.ts`, `lib/web/site-url.ts`
- Test: `tests/unit/web-publish-checks.test.ts`

**Interfaces:**
- Consumes: `webDocumentSchema`, `isSafeHref`, `sectionAnchors`, `sectionLinks` (`lib/web/document.ts`),
  `checkSections`, `TemplateKey` (`lib/web/templates.ts`), `slugSchema` (`lib/web/slug.ts`).
- Produces: `type PublishIssue = { level: "error" | "warning"; message: string; sectionId?: string }`;
  `checkForPublish(input: { document: unknown; template: TemplateKey; slug: string }): PublishIssue[]`;
  `webPageMetaSchema` (Zod: `seoTitle` max 70, `seoDescription` max 160, `privacyUrl` empty or `https:` URL max 300,
  `ogImage`/`favicon` media refs unchanged from the document schema); `siteUrl(requestHost?: string): string`
  (no trailing slash); `publicPageUrl(slug: string, requestHost?: string): string`.

- [ ] **Step 1: Failing tests:** demo documents of all 3 templates with a privacy URL produce no errors;
  services demo without privacy URL gives the error `Añade la URL de la política de privacidad para publicar el
  formulario.`; hidden form section does not require it; an unsafe href becomes an error naming its section; empty
  alt on a media image is a warning, not an error; empty SEO title is a warning; invalid slug is an error;
  `siteUrl` prefers `NEXT_PUBLIC_SITE_URL`, then `VERCEL_PROJECT_PRODUCTION_URL` with `https://`, then the host,
  and strips trailing slashes; `webPageMetaSchema` rejects `http:` privacy URLs and a 71-char SEO title.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): add publish checks and site URL helpers`.

### Task 3: Server actions and services for settings, preview link, publish, unpublish

**Files:**
- Modify: `lib/services/web/pages.ts`, `app/(crm)/web-pages/actions.ts`, `lib/validations/web.ts`
- Test: `tests/unit/web-pages-actions.test.ts` (extend)

**Interfaces:**
- Consumes: Task 1 RPCs, Task 2 `checkForPublish`, `webPageMetaSchema`, `requireWebPermission`
  (`lib/web/permissions.ts`), `getCompanyName`, `ActionResult` + `validationFailure`/`actionFailure`
  (`lib/sales/types.ts`, `lib/sales/errors.ts`).
- Produces: `updateWebPageSettingsAction(id: string, expectedVersion: number, input: { meta: unknown; slug: string })
  : Promise<ActionResult<{ version: number }>>`; `createPreviewLinkAction(id: string): Promise<ActionResult<{ url:
  string }>>`; `publishWebPageAction(id: string, expectedVersion: number): Promise<ActionResult<{ issues:
  PublishIssue[] }>>` (refuses with the error issues when any `error` exists, returns warnings on success, calls
  `revalidatePath("/p/<slug>")` and `revalidatePath("/sitemap.xml")`); `unpublishWebPageAction(id: string):
  Promise<ActionResult>` (same revalidation). `WebPageDetail` gains `draftVersion`, `meta`, `everPublished`,
  `previewToken`.

- [ ] **Step 1: Failing tests** (mock the Supabase server client as the existing tests in that file do): settings
  validation errors map to field errors; conflict message passes through as `message`; publish refused for a
  non-admin web editor (`canPublish`) before any RPC call; publish with a blocking issue returns it and does not
  call the RPC; successful publish calls the RPC with the company name and revalidates the public path;
  unpublish refused for non-admin; preview action returns `<site url>/p/preview/<token>`.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): add settings, preview link and publishing actions`.

### Task 4: Public page, preview page, metadata and sitemap

**Files:**
- Create: `lib/supabase/public.ts` (cookie-less anon client, `server-only`), `lib/services/web/public.ts`,
  `app/p/[slug]/page.tsx`, `app/p/preview/[token]/page.tsx`, `app/sitemap.ts`, `app/robots.ts`
- Test: `tests/unit/web-public-page.test.tsx`

**Interfaces:**
- Consumes: `<Landing>` and `demoMediaResolver` (phase 1; uploads arrive in phase 4), `webDocumentSchema`,
  Task 2 `siteUrl`, `publicPageUrl`.
- Produces: `getPublishedPage(slug: string): Promise<{ slug; template; palette; document: WebDocument;
  companyName: string; publishedAt: string } | null>` (anon client: page by slug with status `published`, then its
  `published_revision_id` revision; null when missing or invalid document); `getPreviewPage(token: string)` (service
  role client: page by `preview_token` exact match, any status except `archived`; null otherwise);
  `listPublishedSlugs(): Promise<{ slug: string; publishedAt: string }[]>`.

Rules: `/p/[slug]` `generateMetadata` returns `title: { absolute: seoTitle || public name }`, `description`,
`alternates.canonical`, `openGraph` (title, description, url, type `website`, siteName = company name when set);
`notFound()` when null. Preview page: `robots: { index: false, follow: false }`, a small fixed banner
"Vista previa del borrador" using only template-neutral styles inside the page (no CRM shell), `notFound()` when
null. `app/sitemap.ts` lists `publicPageUrl(slug)` with `lastModified`. `app/robots.ts` allows `/p/`, disallows
`/p/preview/` and CRM paths, points to the sitemap. `/p` must not be added to `PROTECTED_PREFIXES`. Social image and favicon come from media uploads (phase 4); until
then the metadata omits `openGraph.images` and the app icon is used.

- [ ] **Step 1: Failing tests:** `getPublishedPage` returns null for unpublished and for a missing revision
  (mocked anon client); the page renders the revision document (not the draft) with one H1; metadata has absolute
  title, canonical and OG url; preview metadata is noindex; preview with unknown token is null; sitemap lists only
  published slugs; robots disallows `/p/preview/`.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): serve published landings with SEO metadata and sitemap`.

### Task 5: Detail page: settings form, preview link, publish and unpublish

**Files:**
- Create: `app/(crm)/web-pages/[id]/settings-form.tsx`, `app/(crm)/web-pages/[id]/publish-panel.tsx` (client)
- Modify: `app/(crm)/web-pages/[id]/page.tsx`, `app/(crm)/web-pages/page.tsx` (public link when published)
- Test: `tests/unit/web-pages-detail.test.tsx`

**Interfaces:**
- Consumes: Task 3 actions and `WebPageDetail` fields, `getWebPermissions`, `ConfirmDialog`
  (`components/ui/confirm-dialog.tsx`), existing form styles (`crm-*` classes) and components.

Screens:
- Card "Ajustes de la página": Título SEO (counter /70), Descripción SEO (/160), URL de la política de privacidad,
  Dirección (slug, read-only with a note once published), "Guardar ajustes"; conflict shows the server message.
- Card "Vista previa privada": "Crear enlace" / "Cambiar enlace" and the URL with a copy button.
- Card "Publicación" (shown to everyone, actions only for admins): status, public URL link when published, issues
  list (errors block, warnings shown), "Publicar" / "Publicar cambios" / "Despublicar" with `ConfirmDialog`;
  non-admins see "Solo un administrador puede publicar."

- [ ] **Step 1: Failing tests** (render with `renderToStaticMarkup` like other `.test.tsx` files): non-admin sees
  no publish buttons and the notice; admin sees "Publicar" for a draft and "Despublicar" for a published page;
  slug input is read-only once published; list shows the public link only for published pages.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): manage settings, preview link and publishing from the landing page`.

## Main-session verification (after Task 5)

Dry-run `0018` with ROLLBACK, Derek applies it. Browser as admin: set SEO and privacy URL on "Prueba fase 1",
create a preview link and open it (noindex banner), publish, open `/p/campana-de-otono` (title, canonical, one H1,
no CRM chrome), change a setting without republishing and confirm the public page is unchanged, publish changes,
unpublish (404), `/sitemap.xml` and `/robots.txt`. Mobile width check of `/p/...`.
