# Web pages - Phase 4 (media: upload, WebP, crop, mobile image, social image, favicon) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the editor an editor uploads an image (JPEG/PNG/WebP up to 10 MB) or reuses one already uploaded to the
same landing, frames it with the ratio the template slot requires, picks a different image for mobile where the
template supports it, sets alt text, and sets the page's social image and favicon; drafts and previews show the
images, and publishing serves optimised WebP from a public bucket.

**Architecture:** Files never pass through a Vercel function (4.5 MB request limit): the server issues a signed
upload URL to the private bucket `web-media`, the browser uploads the original directly, then a server action
validates the real type from the bytes with `sharp`, normalises it (auto-rotate, strip metadata, max 2560 px long
side, WebP) and records a `web_media` row. A *variant* is the source cropped to a slot ratio and rendered at fixed
widths; its key is derived from ratio + crop, so variants are immutable and content-addressed. Drafts and previews
read variants through short-lived signed URLs; publishing copies the referenced variants to the public bucket
`web-public` at the same path and the public page builds plain public URLs without a database read.

**Tech Stack:** `sharp` 0.35 (server only), `react-easy-crop` 6.2 (editor only), Supabase Storage
(`createSignedUploadUrl` / `uploadToSignedUrl`, `createSignedUrls`, `copy`), Next.js 16, Zod 4, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-11-16-web-pages-design.md` (sections 5, 10, 11, 12, 13, 16 item 6).
Phases 1-3 are merged (`lib/web/*`, `lib/web/editor/*`, `components/web/*`, migrations `0016`-`0019`).

## Global Constraints

- Accepted input: JPEG, PNG, WebP only, decided from the bytes (sharp metadata), never from the file name or the
  browser MIME; no SVG; max 10 MB (bucket limit and server re-check); max 8000 px per side and 40 megapixels.
  Messages in Spanish: `Formato no admitido. Sube una imagen JPG, PNG o WebP.`, `La imagen supera los 10 MB.`,
  `La imagen es demasiado grande (máximo 8000 px por lado).`
- Storage paths are built only on the server: originals `web-media/<pageId>/originals/<uuid>`, normalised source
  `web-media/<pageId>/<mediaId>/source.webp`, variants `<pageId>/<mediaId>/<variantKey>-<width>.webp` in
  `web-media` (draft) and, after publish, the same path in `web-public`. The original is deleted after
  normalisation. No remote URL import (no SSRF surface).
- Variant widths: 640, 1280, 1920 (never larger than the source width); og image adds 1200; favicon renders 192
  and 512 square. Variant key = `<ratio>-<cropHash>` where `ratio` is one of `4x3`, `16x9`, `1x1`, `4x5`,
  `1.91x1` and `cropHash` is a short hash of the crop rectangle rounded to 4 decimals (no crop = centred
  default crop for the ratio).
- Permissions: upload, list, crop, assign need `canManageWeb` for that page; publish copy runs inside the
  admin-only publish action. Service-role storage access only on the server (`server-only`), every storage
  call with an abort timeout of 15 s (project rule: every production query has a time limit).
- Documents store references only (media id + variant key + crop), never URLs or Base64 (spec 10).
- CRM screens use only existing components/classes/colour tokens; Spanish UI; English code; no dead code;
  accessible controls (labels, keyboard, focus); the crop dialog has a slider labelled `Zoom` and keyboard
  nudge support provided by the library.
- Full `npm test` and `npx tsc --noEmit` pass before each commit. Commits end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- A `.jpg` file whose bytes are an HTML page or an SVG: rejected with the Spanish format message, nothing stored
  (Task 2 + Task 4 tests).
- A finalize call whose path belongs to another page or outside `<pageId>/originals/`: rejected without reading
  the object (Task 4).
- Publishing a page whose draft references a variant that was never generated: the publish action generates it or
  blocks with a clear message; the public page never shows a broken image (Task 4).
- Deleting an image from the document and undoing: the reference comes back and still renders (variants are
  immutable; Task 3/4).
- A 6000x4000 photo: the stored source is at most 2560 px wide and the variants exist at 640/1280/1920 only up to
  the source width (Task 2).

---

### Task 1: Migration 0020 - buckets and media row rules

**Files:**
- Create: `supabase/migrations/0020_web_media_storage.sql`
- Modify (only if needed for the stub): `tests/db/supabase-stub.sql`
- Test: `tests/db/web-media.test.ts`

**Interfaces:**
- Produces: buckets `web-media` (private, `file_size_limit` 10485760, `allowed_mime_types` jpeg/png/webp) and
  `web-public` (public, same mime list, no explicit size limit) created with `insert ... on conflict (id) do update`
  so limits are enforced on re-run; no `storage.objects` policies for `anon`/`authenticated` (all storage access is
  server-side with the service role, as `0002` does for HR buckets); `web_media` keeps the 0016 RLS (select/insert/
  update for `can_manage_web()`); add `alt text not null default ''` (default alt suggested when reusing) and
  `original_name text` (max 200) to `web_media` idempotently.

- [ ] **Step 1: Failing DB tests:** both buckets exist with the right `public` flag, size limit and mime list;
  re-running 0020 keeps them; web editor can insert and select a `web_media` row for a page; plain employee and anon
  cannot select or insert; `alt` and `original_name` columns exist with their defaults/limits.
- [ ] **Step 2: Run** `npx vitest run tests/db/web-media.test.ts` - FAIL.
- [ ] **Step 3: Implement** in the style of `0019`.
- [ ] **Step 4: Run** the file, all `tests/db`, `npm test`, `npx tsc --noEmit` - PASS.
- [ ] **Step 5: Commit** `feat(web): add media buckets and media columns`.

### Task 2: Image processing with sharp

**Files:**
- Create: `lib/web/media/processing.ts`, `lib/web/media/variants.ts`
- Modify: `package.json` (add `sharp`), `next.config.js` (only if sharp needs `serverExternalPackages`)
- Test: `tests/unit/web-media-processing.test.ts`

**Interfaces:**
- Produces:
  - `type ImageRatio = "4x3" | "16x9" | "1x1" | "4x5" | "1.91x1"`; `RATIO_VALUES: Record<ImageRatio, number>`;
    `type Crop = { x: number; y: number; width: number; height: number }` (fractions 0..1 of the source).
  - `variantKey(ratio: ImageRatio, crop: Crop | null): string`; `defaultCrop(ratio, sourceWidth, sourceHeight):
    Crop` (largest centred rectangle with that ratio); `variantWidths(ratio, sourceWidth): number[]` (640, 1280,
    1920 filtered by source width, always at least one; plus 1200 for `1.91x1`; 192 and 512 for favicon handled by
    `faviconWidths`).
  - `inspectImage(bytes: Buffer): Promise<{ format: "jpeg" | "png" | "webp"; width: number; height: number }>`
    (throws `MediaError` with the Spanish messages above for other formats, oversize dimensions, unreadable data).
  - `normaliseSource(bytes: Buffer): Promise<{ data: Buffer; width: number; height: number }>` (rotate by EXIF,
    strip metadata, resize to max 2560 long side without enlargement, WebP quality 82).
  - `renderVariant(source: Buffer, ratio: ImageRatio, crop: Crop | null, width: number): Promise<Buffer>` (extract
    the crop, resize to width x width/ratio, WebP quality 80).
  - `class MediaError extends Error` with Spanish user messages.

- [ ] **Step 1: Failing tests** (generate images in the test with sharp, no binary fixtures): JPEG, PNG and WebP
  accepted with correct dimensions; an SVG buffer, an HTML buffer renamed `.jpg` and random bytes rejected with the
  format message; 9000x10 rejected with the dimension message; a 6000x4000 JPEG normalises to 2560x1707 WebP with no
  EXIF; EXIF-rotated input comes out upright; `defaultCrop` for each ratio is centred and has the exact ratio;
  `variantKey` is stable for equal crops and differs for different crops; `renderVariant` output has the exact
  width and ratio height; `variantWidths(…, 800)` is `[640]` and never empty.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement** (add `sharp` to dependencies with `npm install sharp`).
- [ ] **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): process landing images with sharp`.

### Task 3: Document references, resolver contract and field ratios

**Files:**
- Modify: `lib/web/document.ts`, `lib/web/media.ts`, `components/web/templates/shared/web-image.tsx`,
  `components/web/templates/campaign/*` (picture sources), `lib/web/editor/fields.ts`, `lib/web/editor/field-edit.ts`
- Test: `tests/unit/web-document.test.ts`, `tests/unit/web-landing-render.test.tsx`, `tests/unit/web-editor-fields.test.ts`

**Interfaces:**
- Produces:
  - `MediaRef` upload variant becomes `{ source: "upload"; id: string; variant: string }`; `ImageField` gains
    `crop?: Crop | null` and `mobileCrop?: Crop | null`; `meta.ogImage`/`meta.favicon` become
    `{ media: MediaRef | null; crop?: Crop | null }`-compatible image refs (keep backwards compatibility with stored
    phase-1..3 documents: existing demo refs and `null` must still parse).
  - `type ResolvedImage = { src: string; srcSet?: string; width?: number; height?: number }`;
    `type MediaResolver = (ref: MediaRef | null | undefined, slot: "desktop" | "mobile") => ResolvedImage | null`;
    `demoMediaResolver` returns `{ src }`; `WebImage` renders `srcSet` and `sizes="100vw"` when present; campaign
    `<picture>` uses the mobile resolved image for its `<source>`.
  - `FieldDescriptor` for `image` gains `ratio: ImageRatio` and optional `mobileRatio: ImageRatio` (only where the
    template renders `mobileMedia`: campaign hero `4x5`); ratios per slot: services images `4x3`; product hero
    `16x9`, product cards/gallery `1x1`; campaign hero `16x9`, campaign cards/gallery `4x5`; testimonials `1x1`;
    meta og image `1.91x1`, favicon `1x1`. `SECTION_FIELDS` and a new `META_IMAGE_FIELDS` carry them.
  - `field-edit.ts`: `setImage(doc, sectionId, path, value: { media: MediaRef | null; crop?: Crop | null },
    slot: "desktop" | "mobile")`.

- [ ] **Step 1: Failing tests:** schema accepts upload refs with `variant`, rejects upload refs without it and
  rejects URLs/Base64 strings as media; stored phase-3 documents (demo refs, null media) still parse; descriptors
  carry the ratios above; `WebImage` renders `srcset` when given; campaign hero renders a mobile `<source>` from the
  resolver; `setImage` sets desktop and mobile refs immutably.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): reference uploaded images with crop and ratio-aware variants`.

### Task 4: Media services, upload actions, resolvers and publish copy

**Files:**
- Create: `lib/services/web/media.ts` (`server-only`), `lib/web/media/storage-paths.ts`
- Modify: `app/(crm)/web-pages/actions.ts`, `lib/services/web/pages.ts`, `lib/services/web/public.ts`,
  `app/web-render/draft/[id]/page.tsx`, `app/p/[slug]/page.tsx`, `app/p/preview/[token]/page.tsx`,
  `lib/web/publish-checks.ts`
- Test: `tests/unit/web-media-actions.test.ts`, `tests/unit/web-public-page.test.tsx` (extend)

**Interfaces:**
- Produces:
  - `createMediaUploadAction(pageId: string, input: { fileName: string; size: number }): Promise<ActionResult<{
    path: string; token: string }>>` (refuses size > 10 MB before issuing; path under `<pageId>/originals/`).
  - `finalizeMediaUploadAction(pageId: string, input: { path: string; fileName: string }): Promise<ActionResult<{
    media: WebMediaItem }>>` (checks the path prefix, downloads with a 15 s abort, `inspectImage`,
    `normaliseSource`, uploads `source.webp`, deletes the original, inserts the row; on any failure deletes the
    original and returns the Spanish message).
  - `listPageMediaAction(pageId: string): Promise<ActionResult<{ items: WebMediaItem[] }>>` (newest first, with a
    signed thumbnail URL).
  - `ensureVariantAction(pageId: string, input: { mediaId: string; ratio: ImageRatio; crop: Crop | null }):
    Promise<ActionResult<{ ref: MediaRef }>>` (generates missing widths, records them in `web_media.variants`,
    returns `{ source: "upload", id, variant }`).
  - `type WebMediaItem = { id: string; width: number; height: number; alt: string; originalName: string | null;
    thumbnailUrl: string }`.
  - `createDraftMediaResolver(pageId: string, document: WebDocument): Promise<MediaResolver>` (one
    `createSignedUrls` call for every referenced variant width, 1 h expiry) used by the draft and preview routes;
    `publicMediaResolver(pageId: string): MediaResolver` (public URLs from `web-public`, no DB read) used by `/p`.
  - Publish (existing `publishWebPageAction`): before the RPC, collect upload refs, verify each media row belongs to
    the page and each variant exists (generate if missing), copy every variant width to `web-public` when not already
    there; block with `No se pudieron preparar las imágenes para publicar.` if a copy fails.
  - `checkForPublish` gains a warning for upload refs missing alt (already exists for demo) and an error for upload
    refs whose media is not in the page's media list (pass the media ids in).
  - Metadata: `/p/[slug]` `generateMetadata` sets `openGraph.images` (absolute URL of the 1200-wide `1.91x1`
    variant) and `icons` (favicon variant 192 and 512) when set.

- [ ] **Step 1: Failing tests** (mock storage and Supabase like existing action tests): upload URL refused for 11 MB
  and for users without permission; finalize refuses a path outside `<pageId>/originals/`; finalize with HTML bytes
  returns the format message and deletes the original; finalize happy path stores the row and the source; ensure
  variant generates only missing widths and returns the ref; draft resolver signs all referenced widths in one call;
  public resolver builds deterministic URLs; publish copies variants and blocks when a copy fails; metadata includes
  og image and icons.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): upload, frame and publish landing images`.

### Task 5: Editor image picker, crop dialog and page images

**Files:**
- Create: `app/(crm)/web-pages/[id]/edit/image-picker.tsx`, `app/(crm)/web-pages/[id]/edit/crop-dialog.tsx`,
  `app/(crm)/web-pages/[id]/media-picker.tsx` (shared by the editor and the settings form)
- Modify: `app/(crm)/web-pages/[id]/edit/field-editor.tsx`, `app/(crm)/web-pages/[id]/settings-form.tsx`,
  `package.json` (add `react-easy-crop`), the editor's draft image thumbnails (use the draft resolver URLs)
- Test: `tests/unit/web-editor-media.test.tsx`

**Interfaces:**
- Consumes: Task 4 actions, Task 3 descriptors (`ratio`, `mobileRatio`), `setImage`, `ConfirmDialog`/`Modal`.

Behaviour: an image field shows the current thumbnail, alt text (existing), and buttons `Cambiar imagen`,
`Ajustar encuadre`, `Quitar imagen` (only if the slot allows null; required slots keep a demo image). `Cambiar
imagen` opens the media picker: `Subir imagen` (file input accepting `image/jpeg,image/png,image/webp`, shows
progress and the Spanish errors) and the list of this landing's images (`Imágenes de esta landing`). Choosing or
uploading an image opens the crop dialog at the slot ratio (`react-easy-crop`, `Zoom` slider, `Aplicar encuadre`,
`Cancelar`), then calls `ensureVariantAction` and dispatches `setImage` (one undoable change). Where the descriptor
has `mobileRatio`, a second block `Imagen para móvil` offers the same controls plus `Usar la misma que en
escritorio`. The settings form gains `Imagen para redes sociales` (`1.91x1`) and `Icono de la pestaña (favicon)`
(`1x1`) using the same picker and crop dialog, saved with the existing settings action. Upload uses the browser
Supabase client's `uploadToSignedUrl(path, token, file)`.

- [ ] **Step 1: Failing tests:** image field renders the three buttons with labels and hides `Quitar imagen` on
  required slots; the mobile block appears only for slots with `mobileRatio`; the picker lists images and the file
  input accepts only the three types; a pure helper that turns a `react-easy-crop` `croppedArea` (percentages) into
  a `Crop` (fractions) is exact and clamps to 0..1; settings form renders the two new image fields.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement** (`npm install react-easy-crop`).
- [ ] **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): pick, upload and frame images in the landing editor`.

## Main-session verification (after Task 5)

Dry-run `0020` with ROLLBACK, Derek applies it. Browser as admin on "Prueba fase 1": upload a JPEG and a PNG, try
a renamed non-image (rejected), reuse an uploaded image in another section, adjust framing, set a mobile hero image,
set social image and favicon, check the preview, publish and inspect `/p/...` (images from `web-public`, `srcset`,
og:image and icon tags), unpublish. Check the Storage buckets in Supabase show `originals/` empty after uploads.
