# Web pages module (landing page builder) - design

Date: 2026-11-16. Source request: `PROMPT_MODULO_ERP_CONSTRUCTOR_LANDING_PAGES.md` plus three visual references
(`Uber-Inspired-design-analysis`, `Apple-design-analysis`, `Nike-design-analysis`), all outside the repo.
Scope decisions below were taken with Derek in conversation and override the prompt where they differ.

## 1. Intent

The ERP is meant to be sold to any company; today it runs for Tecnovia. Each company gets its own installation
(own Supabase project and Vercel deployment). This module lets non-technical staff of that company build and publish
one-page marketing landings (campaigns, services, launches) from a deliberately tiny design space, and turn visitors
into CRM requests and opportunities through the lead pipeline that already exists.

Success: an employee with the new permission creates a landing in minutes, cannot break its design, an admin
publishes it at `/p/<slug>`, and form submissions show up in Solicitudes/Oportunidades tagged with their origin.

## 2. Goals, non-goals, anti-goals

Goals (MVP):
- Exactly 3 templates x 3 palettes = 9 combinations, palette independent of template.
- One page per landing. Create wizard, controlled editor, responsive preview, publish/unpublish, history, rollback.
- Media upload with real-type validation, WebP optimisation, template-ratio cropping, optional mobile image.
- Essential SEO, sitemap, favicon, pre-publish checks, concurrent-edit warning.
- Form submissions enter the existing lead intake.

Non-goals (decided out): review workflow and the "En revisión" state; reusable cross-landing media library;
editing directly on the canvas (all editing happens in a side panel); everything the prompt lists for later phases
(AI, A/B tests, analytics, real-time collaboration, marketplace, custom palettes/code, multipage, blog, shop,
multilanguage, custom domains).

Anti-goals (a failure even if it works):
- A fourth template or palette, a free colour picker, or any free HTML/CSS/JS entry point.
- Copying any brand asset, copy text, logo, photo, icon or proprietary font from the three references.
- The draft changing what the public sees before a new publish.
- A mobile view that is just the desktop view scaled down.
- Anything hard-coded to "Tecnovia": company name, logo and contact data come from `company_settings`.

## 3. Constraints

- Stack and conventions of this repo: Next.js 16 App Router, React 19, Tailwind 3.4, Supabase Postgres with RLS,
  Zod 4 at every boundary, server actions + `security definer` RPCs for state changes, Vitest + PGlite DB tests,
  English code and docs, Spanish UI copy.
- Single tenant per installation: isolation between companies is given by the deployment, not by a `tenant_id`.
  Inside an installation, access is by permission (section 9).
- The ERP's own screens (list, wizard, editor chrome) use only the CRM's existing components, colours and type.
  The three templates are the only place with their own visual language, and only inside the rendered landing.
- Every DB query in production runs with a time limit (functions set `statement_timeout`, as `0015` does).
- Migrations are tested inside a transaction ending in ROLLBACK before Derek applies them.
- WCAG 2.2 AA for every one of the 9 combinations, validated by automated tests (section 7).

## 4. Approaches considered

- **A. Own editor built from CRM pieces (chosen by Derek).** Section list + live iframe preview + properties panel,
  over a Zod-validated JSON document. Full control, CRM look, no external editor dependency. More code to write.
- B. Puck (`@puckeditor/core` 0.22). Ready panels, drag, undo, viewports, JSON data. Rejected: pre-1.0 with a
  recent package rename, its own UI clashes with the CRM-only-components rule, and its core value (free composition)
  is exactly what fixed templates forbid.
- C. GrapesJS. Rejected: HTML/CSS-centric (the prompt forbids free HTML/CSS as source), not React, heavy lock-down.

## 5. Design references -> templates

| Reference (front matter `name`) | Template key | UI name | Kept principles |
|---|---|---|---|
| Uber-Inspired-design-analysis | `services` | Servicios profesionales | Bold geometric sentence-case headings, pill CTAs, 16px cards, light canvas with dark promo bands, 4:3 editorial images, simple soft-fill inputs, one primary CTA per viewport |
| Apple-design-analysis | `product` | Producto premium | Large tight headings, 17px body, edge-to-edge tiles alternating light/dark with the colour change as divider, product image as hero with the single image shadow, pill CTAs, no chrome shadows, generous 80px rhythm |
| Nike-design-analysis | `campaign` | Campaña dinámica | Full-bleed campaign photo with large condensed uppercase display headline, flat zero-radius cards, high-contrast pill CTAs, 48px rhythm, art-direction crops (16:9 desktop, 4:5 mobile) |

Fonts (open, self-hosted with `next/font`): Inter for all three (weights per template), `system-ui` first in the
`product` stack; Bebas Neue for the `campaign` display tier only. No proprietary fonts.

Each template is a set of server components plus its own Tailwind-scoped styles; structure, sizes, radii, spacing
and breakpoints live in the template, never in the document.

### Section types per template (minimum structure from the prompt)

- `services`: header (logo, anchor nav, CTA) - hero (title, text, CTA, image 4:3) - services (cards) - process or
  benefits - trust figures - testimonials - faq - contact form - footer.
- `product`: minimal nav - product hero (image) - value proposition - feature tiles - gallery - three steps -
  plans/compare or buy CTA (optional section) - faq - final CTA - footer.
- `campaign`: compact header - photo hero - main message + CTA - highlights - editorial gallery - programme or
  collection - testimonials or sponsors - registration form or CTA - faq - footer.

Rules: header, hero and footer are required, single, not movable. Other sections can be reordered, hidden,
duplicated (list-like sections only: cards, tiles, gallery, testimonials, faq) and deleted. A template change after
edits asks for confirmation; content is carried over for section types both templates share (hero, faq,
testimonials, form, footer, CTA texts) and the rest is listed as lost before confirming.

Each template ships demo content (neutral copy, licence-free placeholder illustrations bundled in the repo) used
by the wizard preview and as the initial draft.

## 6. Palettes and tokens

Three palettes exactly as given (HEX unchanged): `corporate_blue` (Azul corporativo), `natural_earth`
(Tierra natural), `creative_pulse` (Pulso creativo), each with `primary, primaryStrong, accent, secondary,
background, surface, text, textMuted, border, onPrimary, onAccent`. Applied as CSS custom properties on the landing
root; templates use only these variables (no hex in components). Palettes and templates are code constants, so
"administering" them is a code change, not a UI.

## 7. Colour accessibility: role mapping

Measured contrast (WCAG ratio) shows four failures if tokens were used naively. Fixed by role assignment, no HEX
change:

| Problem | Ratio | Rule applied in all templates |
|---|---|---|
| `accent` as text on `background` (blue 4.23) and on light surfaces (pulse 3.01 / 2.77) | < 4.5 | Text links use `primary` (6.76-10.95 on light surfaces). `accent` is used only as a fill with `onAccent` text (4.55 / 5.86 / 5.96) and for non-text marks |
| `textMuted` on `secondary` (blue 3.64, earth 4.20, pulse 3.98) | < 4.5 | Muted text never sits on `secondary`; text on `secondary` uses `text` |
| `border` vs `surface` (1.33-1.58) | < 3 for UI boundaries | `border` only for decorative dividers; form field and control boundaries use `textMuted` (>= 5.06) |
| `accent` as focus ring on `primaryStrong` (blue 2.89, earth 1.80) and on light surfaces (pulse 2.77 on `background`) | < 3 | Focus ring is `primary` on light sections (`background`, `surface`, `secondary`) and `onPrimary` on dark sections |
| Navigation link lists (header nav, mobile menu and footer link lists) read as UI, not inline text links | - | Navigation link lists may use `text` (`text` on `surface`/`background`; `onPrimary` when the list sits on a dark `primaryStrong` band) instead of `primary`; inline prose links still use `primary` |

A unit test computes every role pair the templates use for all 9 combinations and fails below 4.5 (normal text)
or 3 (large text, UI boundaries, focus). Errors and states are never colour-only (icon + text).

## 8. User flow and screens

Wizard (steps can go back until the draft exists): name -> template (realistic preview with demo content) ->
palette (preview on the chosen template) -> confirm -> draft created.

```
/web-pages                  list: name, slug, template, palette, status, updated, actions; "Crear landing page"
/web-pages/new              wizard: 1 datos (nombre interno, nombre publico, objetivo, campana, slug provisional)
                            2 plantilla (3 previews) 3 paleta (3 previews on the template) 4 confirmar
/web-pages/[id]/edit        top bar: back, name, save state, undo, redo, device (desktop/tablet/mobile),
                            history, preview link, Publicar (admin) / Despublicar
                            left: sections (drag or up/down, hide, duplicate, delete, add allowed)
                            centre: iframe rendering the draft with the real template at the chosen width
                            right: fields of the selected section or page settings (SEO, favicon, form)
/web-pages/[id]/history     revisions: date, author, kind; restore; published marker; roll back publish
/p/[slug]                   public page from the published snapshot
/p/preview/[token]          private preview of the current draft, noindex
```

"Empresa" in the wizard is shown read-only from `company_settings.trade_name` (single tenant).

## 9. Permissions

New profile flag `can_manage_web` (set by admins on the employee record, like the sales flags). ADMIN implies all.

| Action | Flag holder | ADMIN |
|---|---|---|
| See list, create, edit content, manage sections and images, save versions, create preview link | yes | yes |
| Publish, unpublish, roll back publish, restore a version into the draft, archive | no | yes |

Enforced in RLS, in RPCs (`security definer`, `set search_path = ''`, statement timeout) and in server actions.
Navigation entry "Páginas web" in `lib/navigation/sections.ts`; `/web-pages` added to `PROTECTED_PREFIXES`.

## 10. Data model (migration `0016`)

- `web_pages`: id, internal_name, public_name, objective, campaign, slug (unique, lowercase, `[a-z0-9-]`, reserved
  words rejected), template, palette, status (`draft`, `published`, `unpublished`, `archived`), draft_document jsonb,
  draft_version int (optimistic concurrency), published_revision_id, previous_published_revision_id,
  preview_token (random, nullable, rotatable), created_by/updated_by, timestamps.
- `web_page_revisions`: id, page_id, document jsonb, template, palette, kind (`saved`, `published`, `restored`),
  created_by, created_at. Immutable. A published snapshot is a revision; the public page reads only that row.
- `web_media`: id, page_id, original storage path, variants (jsonb: per ratio and width WebP paths), mime, width,
  height, bytes, created_by, created_at. Documents reference media by id, never Base64 or raw URLs.
- `web_page_events`: audit of publish, unpublish, rollback, restore, archive, slug change (actor, at, revision).
- `web_form_submissions`: page_id, revision_id, request_id (existing `requests`), template, palette, campaign,
  created_at.

Document (`draft_document`, Zod schema in `lib/web/document.ts`): `schemaVersion`, `meta` (seo title,
description, og image media id, favicon media id, privacy policy URL), `sections[]` (id, type, hidden, fields
typed per section type: plain strings with length limits, link objects, media refs with alt, crop and optional
mobile media ref). No HTML anywhere: text is rendered as text.

Storage: private bucket `web-media` for originals and draft variants (signed URLs in the editor). On publish the
variants referenced by the snapshot are copied to public bucket `web-public/<pageId>/<mediaId>/<variantKey>-<width>.webp`
(the Open Graph image also as `<variantKey>-1200.jpg`). Keys are content-addressed, so files are immutable and a
rollback needs no per-revision folders; the public page only links there.

## 11. Server contracts (server actions + RPCs)

- `createWebPage(input)` -> id. Validates, creates page + first revision from template demo content.
- `saveDraft(id, document, expectedVersion)` -> newVersion | conflict. Autosave (2 s debounce) and manual save;
  conflict returns the other author and time, the editor warns instead of overwriting.
- `saveRevision(id)` -> revision (manual "Guardar versión"). `restoreRevision(id, revisionId)` admin.
- `changeTemplate(id, template, confirm)` / `changePalette(id, palette)`.
- `uploadMedia(pageId, file)` -> media. Max 10 MB; JPEG/PNG/WebP only (no SVG); real type from bytes via `sharp`;
  strips metadata; generates WebP variants per template ratio (desktop and mobile widths). `cropMedia(mediaId, ratio,
  rect)` regenerates the variant.
- `validateForPublish(id)` -> issues (blocking: invalid slug, missing required text, invalid links; warnings: images
  without alt, empty optional sections). Links allowed: `https:`, `http:`, `mailto:`, `tel:`, in-page anchors that
  exist.
- `publishWebPage(id, expectedVersion)` admin: validate, copy media, create `published` revision, set pointers and
  status in one RPC transaction, audit, `revalidatePath('/p/<slug>')`.
- `unpublishWebPage(id)`, `rollbackPublish(id)` admin.
- Public `POST /api/public/web-forms/[slug]`: honeypot, existing rate limiter, consent required, Zod schema (name,
  email, optional phone and company, message, consent); calls `processPublicRequest` with subject
  `Landing: <public name>` and records `web_form_submissions`. Same-origin only.

## 12. Rendering, SEO and publication

Public route renders server-side from the snapshot (static, revalidated on publish). One H1 (hero title) by
construction; heading levels fixed per section type. `generateMetadata`: title, description, canonical
(`<site url>/p/<slug>`), Open Graph and social image, favicon (page media; otherwise the app icon, company logo fallback deferred). `app/sitemap.ts`
lists published pages. Preview route is `noindex` and requires the token. Unpublished or archived slugs return 404.
Old published snapshots stay for rollback.

## 13. Security

XSS: no HTML input, React escaping, URL scheme allow-list, `rel="noopener noreferrer"` on external links.
Files: size limit, allow-list, type from bytes, re-encode via `sharp` (drops payloads and EXIF), no SVG. SSRF: no
remote image import. CSRF: server actions (Next origin checks) and same-origin public form route. Slugs:
strict pattern, reserved list, unique index. Spam: honeypot, rate limit, consent. Concurrency: `draft_version`.
Publication: admin-only RPC checks. Known limit: the existing rate limiter is in-memory per instance (best effort
on Vercel), accepted for the MVP.

## 14. Phases (each usable and verified in the browser before the next)

1. Foundation: migration `0016`, flag, RLS, RPCs; palettes, contrast test; document schema; nav entry; list and
   wizard with previews; draft creation.
2. Templates and publishing: the 3 templates with all section types and demo content, responsive per template;
   `/p/[slug]`, preview link, publish/unpublish, SEO, sitemap, favicon.
3. Editor: three-pane editor, fields per section, section management, undo/redo, autosave, conflict warning, device
   preview, template/palette change with confirmation.
4. Media: upload, validation, WebP variants, crop, mobile image, alt text.
5. Forms: landing form into the lead intake, submissions record, consent.
6. History and checks: revisions, restore, rollback, pre-publish validation panel.

## 15. Tests

Unit: document schema, link and slug validation, contrast matrix (9 combinations), template-change content mapping,
undo/redo reducer. DB (PGlite): RLS per role and flag, RPC state transitions, publish atomicity and snapshot
immutability, concurrency conflict, anon access limited to published snapshots. Integration: server actions with
validation errors, media pipeline with real fixture files (fake MIME rejected). Browser verification per phase by
the main session (desktop, tablet, mobile) in place of an automated E2E suite.

## 16. Decisions settled after the builder review (designer's calls, Derek may override)

1. **Lead origin.** `processPublicRequest` gains optional `source` and `sourceRef` inputs; landing submissions use
   `source = 'landing'` (the `requests.source` text column already exists, default `public_form`) and the subject
   `Landing: <public name>`. It returns the request so the route records `web_form_submissions` (page, revision,
   template, palette, campaign). The request detail page shows "Origen: landing <name>" with a link to the landing.
   The landing form asks Nombre and Apellidos separately (like `/contact`), mapped to `firstName` / `lastName`.
2. **Submission atomicity.** The request is the record that matters. If recording `web_form_submissions` fails
   after the request exists, the error is logged and the visitor still sees success.
3. **Public rendering.** `/p/[slug]` renders on the server from the published snapshot, cached and invalidated
   with `revalidatePath` on publish, unpublish and rollback, so changes are immediate. It reads through the anon
   client: an RLS policy lets `anon` select only revisions that are some page's `published_revision_id` while that
   page is `published`. Media URLs point to the public bucket `web-public`. `/p` is not in `PROTECTED_PREFIXES`;
   it uses the root layout (global CSS and `Toaster` only) and sets an absolute title so the CRM title template
   does not apply.
4. **Site URL.** Canonical, Open Graph and sitemap URLs use `NEXT_PUBLIC_SITE_URL` when set, else Vercel's
   `VERCEL_PROJECT_PRODUCTION_URL`, else the request host.
5. **Undo, autosave, revisions.** Undo/redo works on the in-memory document (content, sections, palette); a
   template change is confirmed and clears the undo stack. Autosave only updates `draft_document`; revisions are
   created only by "Guardar versión", publish and restore.
6. **Media lifecycle.** Media rows and files stay while the page exists (pages are archived, never hard-deleted in
   the MVP); public copies in `web-public` are content-addressed and stay for rollback. Storage is accessed server-side with
   the service-role client, as payroll and avatars do; `web-media` is private, `web-public` is public-read.
   `sharp` is a new dependency (prebuilt binaries for Windows and Vercel).
7. **Versioned writes.** `saveDraft`, `restoreRevision`, `changeTemplate` and `changePalette` all take
   `expectedVersion` and bump `draft_version`, so other open editors get the conflict warning.
8. **Slug.** Editable while the page has never been published; locked after the first publish (changing it means
   creating a new landing). No redirects needed.
9. **Consent.** Consent wording is fixed per template, in Spanish, linking to the page's privacy policy URL. A
   page with a form section cannot be published without that URL (blocking check).
10. **Test users.** Browser checks use the existing admin account and a test employee with `can_manage_web`
    created during phase 1 verification.

## 17. Left to the builder

Exact copy of demo content; exact section field lists within the prompt's structure; WebP widths; crop UI library
choice (small, maintained, React 19 compatible); exact list of reserved slugs.
