# Web pages - Phase 1 (foundation, templates, list and wizard) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A user with the new "Páginas web" permission can open the module, see the list, run the 4-step wizard
with realistic previews of the 3 templates x 3 palettes, and get a draft landing whose preview renders.

**Architecture:** Migration `0016` adds the flag, all module tables and RLS plus a `create_web_page` RPC.
Templates, palettes and the landing document are TypeScript constants and Zod schemas under `lib/web/`; the three
templates are server components under `components/web/templates/` rendered by one `<Landing>` entry point. Previews
render in an iframe served by `/web-render/*`, a protected route outside the CRM shell.

**Tech Stack:** Next.js 16 App Router, React 19, Tailwind 3.4, Zod 4, Supabase (RLS + RPC), `next/font/google`
(Inter, Bebas Neue), Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-11-16-web-pages-design.md` (read sections 2-10 and 16 before any task).
Visual references: `docs/web-pages/references/{services,product,campaign}-reference.md`.

## Global Constraints

- Exactly 3 templates (`services`, `product`, `campaign`) and 3 palettes (`corporate_blue`, `natural_earth`,
  `creative_pulse`); palette HEX values exactly as in spec section 6 / the prompt; no colour picker.
- Template components use only CSS variables `--web-<token>` set from the palette; no hex in template code.
- Colour roles from spec section 7: links use `primary`; `accent` only as a fill with `onAccent` text or non-text
  mark; no `textMuted` on `secondary`; form/control boundaries use `textMuted`; focus ring `accent` on light and
  `onPrimary` on dark sections.
- No brand names, logos, copy, photos, icons or proprietary fonts from Uber, Apple or Nike anywhere (code, demo
  content, assets, comments). Fonts: Inter (all), `system-ui` first for `product`, Bebas Neue for `campaign` display.
- No HTML in documents; all text rendered as React text. Links allowed: `https:`, `http:`, `mailto:`, `tel:`, `#anchor`.
- CRM screens use only existing components (`components/ui/*`) and existing Tailwind colour tokens.
- Nothing hard-coded to Tecnovia: company name comes from `company_settings.trade_name`.
- SQL functions: `security definer` only where needed, `set search_path = ''`, `set statement_timeout = '5s'`,
  execute revoked from `public, anon`.
- English code and comments, Spanish UI copy, Conventional Commits ending with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Full `npm test` and `npx tsc --noEmit` pass before each commit.

## Review Focus

- Slug with uppercase, spaces, accents, leading/trailing hyphen, or `preview`: rejected with a Spanish message, never
  a 500 (Task 1 DB test + Task 8 action test).
- Employee without `can_manage_web` opening `/web-pages` or `/web-render/*` directly: redirected, no data leaked
  (Task 7 and Task 8 tests).
- Very long titles and texts at mobile width: templates wrap without horizontal scroll (Tasks 4-6 limits in schema;
  browser check).
- Every one of the 9 combinations meets the role contrast rules, including dark sections (Task 2 test).
- A demo document for each template passes the document schema and the template's section rules (Task 3 test).

---

### Task 1: Migration 0016 - flag, tables, RLS, create RPC

**Files:**
- Create: `supabase/migrations/0016_web_pages.sql`
- Modify: `tests/db/harness.ts` (add `"can_manage_web"` to `Flag`)
- Test: `tests/db/web-pages.test.ts`

**Interfaces:**
- Produces: column `profiles.can_manage_web boolean not null default false`; SQL `public.can_manage_web()` (true
  for ADMIN or flag); tables `web_pages`, `web_page_revisions`, `web_media`, `web_page_events`,
  `web_form_submissions` with columns from spec section 10; RPC
  `public.create_web_page(p_internal_name text, p_public_name text, p_objective text, p_campaign text, p_slug text,
  p_template text, p_palette text, p_document jsonb) returns uuid` (inserts page with `draft_version = 1`,
  `status = 'draft'`, plus one `saved` revision; raises `Ya existe una landing con ese slug` on duplicate).

- [ ] **Step 1: Write the failing tests** in `tests/db/web-pages.test.ts` (reuse `createTestDb`, users: admin,
  web editor `{ can_manage_web: true }`, plain employee):
  - `lets web editors and admins create a draft and denies plain employees` (employee call raises; editor gets an id;
    page row has `status = 'draft'`, `draft_version = 1`, one revision with `kind = 'saved'`).
  - `rejects invalid slugs` for `'Hola'`, `'a b'`, `'-x'`, `'x-'`, `'ñandu'`, `'preview'`, `'ab'` (min 3) and a
    61-char slug; accepts `'campana-verano-2026'`.
  - `rejects a duplicate slug with a Spanish message` matching `/Ya existe una landing con ese slug/`.
  - `rejects unknown template or palette` (`'blog'`, `'neon'`).
  - `hides every web table from plain employees and anon` (count 0 / permission denied on all five tables).
  - `keeps revisions immutable` (editor `update`/`delete` on `web_page_revisions` affects 0 rows or raises).
- [ ] **Step 2: Run** `npx vitest run tests/db/web-pages.test.ts` - expected FAIL (no migration).
- [ ] **Step 3: Write `0016_web_pages.sql`** following `0008` style (header comment, idempotent). Slug check:
  `slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 60 and slug <> 'preview'`. Template and
  palette as `check (... in (...))`. RLS: select/insert/update for `can_manage_web()` on `web_pages` and
  `web_media`; select-only on revisions/events/submissions for `can_manage_web()`; no update/delete policies on
  revisions; anon select policy on `web_page_revisions` only where the row is the `published_revision_id` of a page
  with `status = 'published'` (used in phase 2). Grants: none to anon except that select.
- [ ] **Step 4: Run** the test file, then `npm test` - expected PASS, output pristine.
- [ ] **Step 5: Commit** `feat(web): add web pages schema, permission flag and create RPC`.

### Task 2: Palettes, colour roles and contrast matrix

**Files:**
- Create: `lib/web/palettes.ts`, `lib/web/contrast.ts`
- Test: `tests/unit/web-palettes.test.ts`

**Interfaces:**
- Produces: `type PaletteKey = "corporate_blue" | "natural_earth" | "creative_pulse"`;
  `type PaletteToken = "primary" | "primaryStrong" | "accent" | "secondary" | "background" | "surface" | "text" |
  "textMuted" | "border" | "onPrimary" | "onAccent"`; `type Palette = { key: PaletteKey; label: string;
  tokens: Record<PaletteToken, string> }`; `PALETTES: Record<PaletteKey, Palette>` (labels `Azul corporativo`,
  `Tierra natural`, `Pulso creativo`); `PALETTE_KEYS`; `paletteCssVars(palette): Record<\`--web-${string}\`,
  string>` (kebab-case, e.g. `--web-primary-strong`); `contrastRatio(fg: string, bg: string): number` (WCAG 2.x
  relative luminance); `COLOR_ROLE_PAIRS: { fg: PaletteToken; bg: PaletteToken; kind: "text" | "large" | "ui";
  use: string }[]` - the only pairs templates may use.

- [ ] **Step 1: Write failing tests:** `contrastRatio("#FFFFFF", "#000000")` is 21 (to 2 decimals);
  `contrastRatio("#2F6FED", "#F4F7FB")` is 4.23 (proves the spec measurement); palette HEX equal to spec values
  for all 33 tokens; `paletteCssVars` emits 11 vars; `every role pair passes for all 9 combinations`: for each
  palette and each `COLOR_ROLE_PAIRS` entry, ratio >= 4.5 for `text`, >= 3 for `large` and `ui`.
  `COLOR_ROLE_PAIRS` must include at least: text/background, text/surface, text/secondary, textMuted/background,
  textMuted/surface, primary/background (link), primary/surface (link), onPrimary/primary, onPrimary/primaryStrong,
  onAccent/accent, secondary/primaryStrong (text on dark), textMuted/surface (ui: field boundary),
  accent/surface (ui: focus on light), onPrimary/primaryStrong (ui: focus on dark).
- [ ] **Step 2: Run** `npx vitest run tests/unit/web-palettes.test.ts` - FAIL.
- [ ] **Step 3: Implement** both files.
- [ ] **Step 4: Run** - PASS.
- [ ] **Step 5: Commit** `feat(web): add palettes and contrast-checked colour roles`.

### Task 3: Landing document schema, template registry and demo content

**Files:**
- Create: `lib/web/document.ts`, `lib/web/templates.ts`, `lib/web/demo-content.ts`, `lib/web/slug.ts`,
  `public/web-demo/*.svg` (abstract geometric placeholder illustrations authored for this repo, palette-neutral
  greys, one per demo image slot; no people photos, no brand shapes)
- Test: `tests/unit/web-document.test.ts`

**Interfaces:**
- Produces:
  - `type TemplateKey = "services" | "product" | "campaign"`; `TEMPLATE_KEYS`.
  - `type MediaRef = { source: "demo"; key: string } | { source: "upload"; id: string }`;
    `type ImageField = { media: MediaRef | null; alt: string; mobileMedia?: MediaRef | null }`;
    `type LinkField = { label: string; href: string }`.
  - `type SectionType = "header" | "hero" | "value" | "cards" | "steps" | "stats" | "gallery" | "testimonials" |
    "plans" | "schedule" | "faq" | "cta" | "form" | "footer"`; `type Section` discriminated union on `type`, each
    with `id: string` (uuid) and `hidden: boolean`.
  - `webDocumentSchema` (Zod) and `type WebDocument = { schemaVersion: 1; meta: { seoTitle: string;
    seoDescription: string; ogImage: MediaRef | null; favicon: MediaRef | null; privacyUrl: string };
    sections: Section[] }`.
  - `isSafeHref(href: string, anchors: string[]): boolean`.
  - `type SectionRule = { type: SectionType; label: string; required: boolean; single: boolean; movable: boolean;
    duplicable: boolean }`; `type TemplateDef = { key: TemplateKey; label: string; description: string;
    reference: string; sections: SectionRule[] }`; `TEMPLATES: Record<TemplateKey, TemplateDef>` with labels
    `Servicios profesionales`, `Producto premium`, `Campaña dinámica`.
  - `checkSections(template: TemplateKey, doc: WebDocument): string[]` (Spanish issue messages; empty = valid).
  - `demoDocument(template: TemplateKey, publicName: string): WebDocument` (fresh uuids each call).
  - `slugSchema` (Zod, same rule as SQL plus a reserved list: `preview`, `admin`, `api`, `login`, `new`) and
    `slugify(text: string): string` (strips accents, lowercases, hyphenates, trims to 60).

Section fields (all strings trimmed with max lengths: titles 120, eyebrows 40, body texts 600, item texts 300,
labels 40, items max 12): `header {brand, links: LinkField[] (max 5), cta: LinkField | null}`;
`hero {eyebrow, title, text, primaryCta: LinkField | null, secondaryCta: LinkField | null, image: ImageField}`;
`value {title, text, cta: LinkField | null}`; `cards {title, intro, items: {title, text, image?: ImageField,
link?: LinkField}[]}`; `steps {title, items: {title, text}[]}` (max 6); `stats {title, items: {value, label}[]}`
(max 6); `gallery {title, items: ImageField[]}`; `testimonials {title, items: {quote, author, role,
image?: ImageField}[]}`; `plans {title, items: {name, price, features: string[] (max 8), cta: LinkField |
null, featured: boolean}[]}` (max 3); `schedule {title, items: {time, title, text}[]}`; `faq {title,
items: {question, answer}[]}`; `cta {title, text, cta: LinkField}`; `form {title, text, submitLabel}`;
`footer {text, links: LinkField[], legal}`.

Template section rules (order = default order; header, hero, footer required, single, not movable; `form` single;
list sections duplicable): `services`: header, hero, cards, steps, stats, testimonials, faq, form, footer.
`product`: header, hero, value, cards, gallery, steps, plans (not required), faq, cta, footer.
`campaign`: header, hero, value, cards, gallery, schedule, testimonials, form, faq, footer.

- [ ] **Step 1: Write failing tests:** `demo documents validate for every template` (schema + `checkSections`
  empty); `rejects a section type the template does not allow` (gallery in services); `rejects a document
  without hero`; `rejects two forms`; `keeps HTML-looking content as plain text` - schema accepts
  `"<b>x</b>"` as a string (rendering escapes it; asserted in Task 4); `isSafeHref` accepts
  `https://a.es`, `mailto:a@b.es`, `tel:+34600000000`, `#faq` when `faq` is an anchor, rejects
  `javascript:alert(1)`, `data:text/html,x`, `//evil.com`, `#missing`; `slugify("Campaña de Verano 2026!")` is
  `campana-de-verano-2026`; `slugSchema` rejects `preview`, `admin`; text over max length rejected.
- [ ] **Step 2: Run** `npx vitest run tests/unit/web-document.test.ts` - FAIL.
- [ ] **Step 3: Implement** the four modules and the SVG assets. Demo copy is neutral Spanish placeholder copy
  about a generic company ("Tu empresa"), uses `publicName` in hero title and header brand.
- [ ] **Step 4: Run** - PASS; then `npm test`.
- [ ] **Step 5: Commit** `feat(web): add landing document schema, template rules and demo content`.

### Task 4: Landing renderer, fonts and the `services` template

**Files:**
- Create: `components/web/landing.tsx`, `lib/web/fonts.ts`, `lib/web/media.ts`,
  `components/web/templates/services/*.tsx` (one file per section type it uses + `index.tsx`),
  `components/web/templates/shared/*.tsx` (only truly shared bits: safe link, image, section anchor)
- Create: `app/web-render/layout.tsx`, `app/web-render/demo/[template]/[palette]/page.tsx`
- Modify: `proxy.ts` (add `/web-render` to `PROTECTED_PREFIXES`), `tests/unit/proxy.test.ts`
- Test: `tests/unit/web-landing-render.test.tsx`

**Interfaces:**
- Consumes: Task 2 `PALETTES`, `paletteCssVars`; Task 3 types, `TEMPLATES`, `demoDocument`, `isSafeHref`.
- Produces: `type MediaResolver = (ref: MediaRef | null | undefined, variant: "desktop" | "mobile") => string | null`;
  `demoMediaResolver: MediaResolver` (`/web-demo/<key>.svg`); `<Landing document template palette
  resolveMedia companyName />` (server component; root element carries `data-template`, `data-palette`, the CSS
  variables and the template font classes; skips `hidden` sections; each section gets `id` anchor = section type
  or `type-n` for duplicates); `TEMPLATE_RENDERERS: Record<TemplateKey, (props) => JSX.Element>`;
  `getWebRenderAccess()` in `app/web-render/layout.tsx` (requires user with web permission, else redirect).

Visual rules for `services` from `services-reference.md` (structure, not brand): geometric bold sentence-case
headings (Inter 700, 52/36/24 px desktop, scaled down on mobile with their own sizes, not CSS scale), pill buttons
(radius 999px), 16px card radius, light `background`/`surface` with dark bands on `primaryStrong` for stats and
footer, 4:3 images, soft-fill inputs with `textMuted` boundary, one primary CTA per band, container ~1200px,
gutters 32px desktop / 16px mobile, nav collapses to a menu button below 768px (CSS-only `details` element, no
client JS). The form section renders the fields of spec section 11 (Nombre, Apellidos, Email, Teléfono opcional,
Empresa opcional, Mensaje, consent checkbox) disabled in render mode until phase 5.

- [ ] **Step 1: Write failing tests** (render with `react-dom/server` `renderToStaticMarkup`):
  `renders the services demo with exactly one h1`; `escapes text` (`"<b>x</b>"` appears as `&lt;b&gt;`);
  `drops unsafe links` (a `javascript:` href renders as plain text, no `href`); `skips hidden sections`;
  `uses only palette variables` (rendered markup and `components/web/templates/services/*.tsx` sources contain no
  `#rrggbb` literal - read files with `fs`); `sets data-palette and the 11 css variables`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/web-landing-render.test.tsx` - FAIL.
- [ ] **Step 3: Implement.** `fonts.ts` exports `interFont` and `bebasFont` from `next/font/google`
  (`display: "swap"`, CSS variables `--web-font-sans`, `--web-font-display`). The demo page renders
  `<Landing>` with `demoDocument(template, "Tu empresa")` and returns `notFound()` for unknown keys.
- [ ] **Step 4: Run** tests, `npm test`, `npx tsc --noEmit` - PASS.
- [ ] **Step 5: Commit** `feat(web): render landings and add the services template`.

### Task 5: `product` template

**Files:**
- Create: `components/web/templates/product/*.tsx`
- Modify: `components/web/landing.tsx` (register renderer)
- Test: extend `tests/unit/web-landing-render.test.tsx`

**Interfaces:** Consumes Task 4 `Landing`, shared components, `MediaResolver`.

Visual rules from `product-reference.md`: `system-ui` then Inter, headings 600 with slight negative tracking
(56/40/34 px desktop -> 40/34/28 mobile), body 17px/1.47, full-bleed tiles with no radius alternating
`background`/`surface` and dark tiles on `primaryStrong` (colour change is the divider, no borders), 80px vertical
rhythm (48px mobile), product image as hero protagonist with the single soft image shadow
`0 5px 30px rgb(0 0 0 / 0.22)`, pill CTAs (`primary` fill + outline secondary), no chrome shadows, minimal nav,
plans section as 1-3 cards (radius 18px, `border` hairline), centred content max ~980px for text.

- [ ] **Step 1: Failing tests:** `renders the product demo with one h1`; `product sources contain no hex
  literals`; `plans section can be absent`.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** tests + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): add the product template`.

### Task 6: `campaign` template

**Files:**
- Create: `components/web/templates/campaign/*.tsx`
- Modify: `components/web/landing.tsx`
- Test: extend `tests/unit/web-landing-render.test.tsx`

Visual rules from `campaign-reference.md`: full-bleed hero photo with the headline in Bebas Neue uppercase over it
(96/64/48 px desktop/tablet/mobile, line-height 0.9), legibility guaranteed by a solid `primaryStrong` band behind
the headline block (no gradients), `<picture>` art direction (16:9 desktop, 4:5 mobile, using `mobileMedia` when
set), flat zero-radius cards, pill CTAs on `text`/`primary` fill, on-image CTA as `surface` pill, 48px rhythm
(32 tablet, 24 mobile), editorial gallery mixing one full-width tile with a 2-up row, schedule as a hairline list.

- [ ] **Step 1: Failing tests:** `renders the campaign demo with one h1`; `uses a picture element with a mobile
  source when mobileMedia is set`; `campaign sources contain no hex literals`.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** tests + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): add the campaign template`.

### Task 7: Permission, navigation entry and employee toggle

**Files:**
- Create: `lib/web/permissions.ts`, `app/(crm)/team/[id]/web-permission-form.tsx`
- Modify: `lib/auth.ts` (`CurrentProfile.can_manage_web: boolean`, fallback `false`), `lib/navigation/sections.ts`,
  `components/layout/sidebar.tsx` (icon map: `web` -> lucide `Globe`), `components/layout/*` call sites of
  `buildNav`/`tabsFor`, `app/(crm)/layout.tsx`, `app/(crm)/team/[id]/actions.ts`, `app/(crm)/team/[id]/page.tsx`,
  `proxy.ts` (add `/web-pages`)
- Test: `tests/unit/navigation-sections.test.ts`, `tests/unit/proxy.test.ts`, `tests/unit/sidebar-render.test.ts`

**Interfaces:**
- Produces: `getWebPermissions(profile: CurrentProfile): { isAdmin: boolean; canManageWeb: boolean; canPublish:
  boolean }` (`canPublish` = admin); `requireWebPermission(flag: "canManageWeb" | "canPublish" = "canManageWeb")`
  (redirects to `/dashboard`); `buildNav(role, sales, web: { canManageWeb: boolean })` - new group
  `{ key: "web", label: "Web", entries: [single("web-pages", "Páginas web", "web", "/web-pages")] }` placed after
  Ventas for admins and after the last group for employees with the flag; `tabsFor` gains the same parameter;
  `updateWebPermissionAction(id: string, formData: FormData)` (admin, field `canManageWeb`).

- [ ] **Step 1: Failing tests:** nav shows "Páginas web" for admin and for an employee with the flag, not for
  one without; group order for admin `workspace, crm, sales, web, team` when selling, `workspace, crm, web, team`
  otherwise; proxy protects `/web-pages` and `/web-render`.
- [ ] **Step 2: Run** the three files - FAIL. **Step 3: Implement**; the team page shows a "Páginas web" card
  with one checkbox below the sales permissions card, reusing that form's components and styles.
- [ ] **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): add the web pages permission and navigation entry`.

### Task 8: List, wizard and draft preview

**Files:**
- Create: `lib/validations/web.ts`, `lib/services/web/pages.ts`, `app/(crm)/web-pages/page.tsx`,
  `app/(crm)/web-pages/actions.ts`, `app/(crm)/web-pages/new/page.tsx`, `app/(crm)/web-pages/new/wizard.tsx`
  (client), `app/(crm)/web-pages/[id]/page.tsx`, `app/web-render/draft/[id]/page.tsx`
- Test: `tests/unit/web-pages-actions.test.ts`

**Interfaces:**
- Consumes: Task 1 RPC; Tasks 2-3 constants, `demoDocument`, `slugSchema`, `slugify`; Task 4 `Landing`,
  `demoMediaResolver`; Task 7 `requireWebPermission`.
- Produces: `createWebPageSchema` (Zod: internalName 3-80, publicName 3-80, objective max 300, campaign max 80,
  slug `slugSchema`, template enum, palette enum); `createWebPageAction(input) : Promise<{ ok: true; id: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string[]> }>`; `listWebPages(): Promise<WebPageRow[]>`
  (excludes `archived`, newest first); `getWebPage(id): Promise<WebPageDetail | null>`.

Screens (CRM components only):
- `/web-pages`: header "Páginas web" + primary button "Crear landing page"; table with Nombre, Slug `/p/<slug>`,
  Plantilla, Paleta, Estado (Badge: Borrador, Publicada, Despublicada), Actualizada; `EmptyState` when none.
- `/web-pages/new`: 4 steps with a step indicator; step 1 fields (slug prefilled live from public name with
  `slugify` until edited; "Empresa" read-only from `company_settings.trade_name`); step 2 three cards, each with an
  iframe of `/web-render/demo/<template>/<current palette or corporate_blue>` scaled to fit and the template's
  description; step 3 three palette swatches with a large iframe of the chosen template in that palette; step 4
  summary + "Crear borrador". "Atrás" on every step keeps entered values.
- `/web-pages/[id]`: name, status, slug, template, palette, and an iframe of `/web-render/draft/<id>` with
  device buttons (desktop 1280, tablet 768, mobile 390 widths); editing arrives in phase 3.
- `/web-render/draft/[id]`: renders `draft_document` with `demoMediaResolver` (uploads arrive in phase 4).

- [ ] **Step 1: Failing tests** (mock the Supabase server client as existing action tests do, e.g.
  `absence-review-action.test.ts`): `rejects invalid slugs with a Spanish field error`; `maps the duplicate slug
  error to the slug field`; `creates with the demo document of the chosen template`; `refuses users without the
  web permission`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/web-pages-actions.test.ts` - FAIL.
- [ ] **Step 3: Implement** services, actions and screens.
- [ ] **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): add landing list, creation wizard and draft preview`.

## Main-session verification (after Task 8)

Dry-run `0016` with ROLLBACK, Derek applies it, then in the browser as admin: list empty state; wizard all steps
and back navigation; each of the 9 combinations previewed; draft created and previewed at 1280, 768 and 390 px with
no horizontal scroll; employee toggle saves; with a test employee holding the flag the entry appears, without it
`/web-pages` redirects.
