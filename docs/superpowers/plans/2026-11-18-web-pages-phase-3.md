# Web pages - Phase 3 (content editor) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An editor opens `/web-pages/<id>/edit`, edits texts, links, buttons, form copy and image alt text of every
section in a side panel, reorders/duplicates/hides/deletes/adds allowed sections, undoes and redoes, sees the change
in a live device preview after autosave, is warned instead of overwriting when someone else saved, and can switch
template or palette (template switch confirmed, listing what is lost).

**Architecture:** Two versioned definer RPCs in migration `0019` write the draft (`save_web_page_draft`) and the
design (`change_web_page_design`). All editor logic that can be pure lives in `lib/web/editor/*` (history reducer,
section operations, template switch mapping, field descriptors) and is unit-tested. The editor page is one client
component tree under `app/(crm)/web-pages/[id]/edit/`; the preview is the existing `/web-render/draft/<id>` iframe,
reloaded after each successful save and scrolled to the selected section's anchor. Image replacement is phase 4; in
this phase image fields edit only alt text.

**Tech Stack:** Next.js 16 App Router, React 19 client components, Zod 4, Supabase RPCs, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-11-16-web-pages-design.md` (sections 5, 7, 8, 9, 10, 11, 16 items 5 and 7).
Phases 1-2 are merged (`lib/web/*`, `components/web/*`, migrations `0016`-`0018`, `/web-pages/*`, `/p/*`).

## Global Constraints

- No free HTML/CSS/JS anywhere; only the fields of `webDocumentSchema`; structure, sizes, colours and spacing stay in
  the templates. Links must pass `isSafeHref` (anchors must exist).
- Section rules from `TEMPLATES[template].sections`: header, hero, footer required, single, not movable, not
  removable, not hideable; non-duplicable types at most once; only types allowed by the template can be added.
- Writes: authenticated users keep no direct writes on `web_pages`; RPCs are `security definer`,
  `set search_path = ''`, `set statement_timeout = '5s'`, revoked from `public, anon`, permission
  `can_manage_web()`, take `p_expected_version`, bump `draft_version`, raise the shared conflict message
  `Otra persona ha modificado esta landing. Recarga para ver los cambios.` on mismatch, refuse `archived` pages.
- Server actions validate the document with `webDocumentSchema` and `checkSections` before calling the RPC and
  return `ActionResult` with Spanish messages; invalid documents are never stored.
- Autosave: 2 s after the last change; never two saves in flight; the save state shows "Guardando...",
  "Guardado", "Sin guardar" or the error. Undo/redo work on the in-memory document (max 50 steps) and include palette
  changes; a template change is confirmed and clears the undo history (spec 16.5).
- CRM screens use only existing components, `crm-*` classes and colour tokens; Spanish UI copy; English code; no dead
  code. Every new control has a label; keyboard reachable; focus visible.
- Full `npm test` and `npx tsc --noEmit` pass before each commit. Commits end with
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- Deleting a section that other sections link to (`#faq`): the save is refused with the broken-link message, not
  stored (Task 3 action test).
- Fast typing: autosave never sends two overlapping saves and never sends an older document after a newer one
  (Task 4 test on the save queue).
- Conflict: after a conflict the editor stops autosaving and offers "Recargar", it does not retry with a stale
  version (Task 4).
- Template switch from `services` to `product`: shared section types keep their content, the form section is listed
  as lost, required sections exist in the result (Task 2).
- Undo after a successful autosave restores the previous document and the next autosave stores it (Task 2 reducer +
  Task 4 wiring).

---

### Task 1: Migration 0019 - draft and design RPCs

**Files:**
- Create: `supabase/migrations/0019_web_pages_editor.sql`
- Test: `tests/db/web-pages-editor.test.ts`

**Interfaces:**
- Produces: `public.save_web_page_draft(p_page_id uuid, p_expected_version int, p_document jsonb) returns int`
  (new version; replaces `draft_document` entirely; no event row); `public.change_web_page_design(p_page_id uuid,
  p_expected_version int, p_template text, p_palette text, p_document jsonb) returns int` (sets template, palette and
  `draft_document` together; logs a `web_page_events` row with action `design` and details
  `{template:{from,to},palette:{from,to}}`; extend the events action check constraint idempotently to include
  `design`).

- [ ] **Step 1: Failing DB tests:** editor saves and gets version + 1 and the stored document; stale version raises
  the conflict message and changes nothing; plain employee and anon cannot execute either RPC; archived page refused
  (message `No se puede editar una landing archivada.`); design change updates template, palette, document and logs
  the event; invalid template/palette rejected by the existing check constraints; published revision unchanged by
  either RPC; re-running 0019 is idempotent.
- [ ] **Step 2: Run** `npx vitest run tests/db/web-pages-editor.test.ts` - FAIL.
- [ ] **Step 3: Implement** in the style of `0018` (header comment, idempotent, `notify pgrst`).
- [ ] **Step 4: Run** the file, all `tests/db`, `npm test`, `npx tsc --noEmit` - PASS.
- [ ] **Step 5: Commit** `feat(web): add draft and design RPCs for the editor`.

### Task 2: Pure editor logic - history, section operations, template switch

**Files:**
- Create: `lib/web/editor/history.ts`, `lib/web/editor/sections.ts`, `lib/web/editor/template-switch.ts`
- Test: `tests/unit/web-editor-logic.test.ts`

**Interfaces:**
- Consumes: `WebDocument`, `Section`, `SectionType` (`lib/web/document.ts`), `TEMPLATES`, `TemplateKey`,
  `checkSections` (`lib/web/templates.ts`), `demoDocument` (`lib/web/demo-content.ts`), `PaletteKey`.
- Produces:
  - `type EditorSnapshot = { document: WebDocument; palette: PaletteKey }`; `type History = { past:
    EditorSnapshot[]; present: EditorSnapshot; future: EditorSnapshot[] }`; `createHistory(snapshot): History`;
    `historyReducer(state: History, action: { type: "change"; snapshot: EditorSnapshot } | { type: "undo" } |
    { type: "redo" } | { type: "reset"; snapshot: EditorSnapshot }): History` (max 50 in `past`; a change clears
    `future`; reset clears both).
  - `sectionActions(template: TemplateKey, doc: WebDocument, sectionId: string): { canMoveUp: boolean; canMoveDown:
    boolean; canDuplicate: boolean; canHide: boolean; canRemove: boolean }`; `moveSection(doc, id, direction: -1 |
    1): WebDocument` (never crosses header/hero at the top or footer at the bottom); `duplicateSection(doc, id)`
    (fresh uuids for the section; inserted after the original); `toggleSectionHidden(doc, id)`; `removeSection(doc,
    id)`; `addableSections(template, doc): SectionType[]`; `addSection(template, doc, type): WebDocument` (content
    copied from `demoDocument(template, ...)` for that type, inserted before the footer). All return new objects and
    throw on a forbidden operation.
  - `switchTemplate(doc: WebDocument, from: TemplateKey, to: TemplateKey, publicName: string): { document:
    WebDocument; lost: SectionType[] }`: starts from `demoDocument(to, publicName)`, replaces each section whose type
    exists in the source with the source content (first occurrence for single types; all for duplicable types),
    keeps `meta`, lists source types (visible or hidden) that `to` does not allow; the result passes
    `checkSections(to, ...)`.

- [ ] **Step 1: Failing tests:** reducer change/undo/redo/reset and the 50 cap; undo then change clears redo; every
  `sectionActions` flag for header, hero, footer, a list section and a single optional section; move never passes
  fixed sections; duplicate gives new ids and keeps content; remove of a required section throws; `addableSections`
  excludes present non-duplicable types and types the template does not allow; `addSection` inserts before footer and
  the result passes `checkSections`; `switchTemplate` services -> product keeps hero, faq, testimonials, cards content,
  lists `form`, `stats` as lost, result valid; product -> campaign keeps `value` and `gallery`; every pair of the 3
  templates produces a valid document.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): add editor history, section operations and template switch`.

### Task 3: Field descriptors and editor server actions

**Files:**
- Create: `lib/web/editor/fields.ts`
- Modify: `lib/services/web/pages.ts`, `app/(crm)/web-pages/actions.ts`
- Test: `tests/unit/web-editor-fields.test.ts`, `tests/unit/web-pages-actions.test.ts` (extend)

**Interfaces:**
- Produces:
  - `type FieldDescriptor = { key: string; label: string; kind: "text" | "textarea" | "link" | "image" | "items";
    max?: number; optional?: boolean; itemLabel?: string; itemFields?: FieldDescriptor[]; maxItems?: number }`;
    `SECTION_FIELDS: Record<SectionType, FieldDescriptor[]>` (Spanish labels; `max`/`maxItems` read from or kept
    equal to the schema limits in `lib/web/document.ts`); `SECTION_LABELS: Record<SectionType, string>` if
    `TEMPLATES` labels are per template only.
  - `saveDraftAction(id: string, expectedVersion: number, document: unknown): Promise<ActionResult<{ version:
    number }>>` and `changeDesignAction(id: string, expectedVersion: number, input: { template: TemplateKey;
    palette: PaletteKey; document: unknown }): Promise<ActionResult<{ version: number }>>`: `canManageWeb`; validate
    with `webDocumentSchema` and `checkSections` (first issue as `message`, no RPC call on failure); call the RPCs;
    `revalidatePath` of the detail page only (the editor itself keeps its own state).

- [ ] **Step 1: Failing tests:** every section type of every template has descriptors whose keys exist in its schema
  and whose `max` equals the schema limit (derive the check from parsing a too-long value with the section schema);
  save refuses users without the permission, refuses an invalid document and a document with a broken `#anchor`
  without calling the RPC, passes the conflict message through, returns the new version; design change calls the
  RPC with template, palette and document.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): add editor field descriptors and save actions`.

### Task 4: Editor shell - layout, sections panel, autosave, undo/redo, preview

**Files:**
- Create: `app/(crm)/web-pages/[id]/edit/page.tsx` (server: permission, load page, notFound),
  `app/(crm)/web-pages/[id]/edit/editor.tsx` (client root), `app/(crm)/web-pages/[id]/edit/sections-panel.tsx`,
  `app/(crm)/web-pages/[id]/edit/preview-pane.tsx`, `lib/web/editor/save-queue.ts`
- Test: `tests/unit/web-editor-save-queue.test.ts`, `tests/unit/web-editor-shell.test.tsx`

**Interfaces:**
- Consumes: Task 2 reducer and section operations, Task 3 actions, `getWebPage`, `ConfirmDialog`,
  `ScaledFrame` (`app/(crm)/web-pages/scaled-frame.tsx`), `sectionAnchors`.
- Produces: `createSaveQueue(save: (doc, version) => Promise<ActionResult<{ version: number }>>, initialVersion:
  number, onState: (state: SaveState) => void)` with `schedule(snapshot)` (debounce 2000 ms, one save in flight, the
  latest snapshot wins, stops after a conflict) and `flush()`; `type SaveState = "saved" | "dirty" | "saving" |
  { error: string } | "conflict"`. The properties panel slot is a prop filled in Task 5.

Layout: top bar (back to `/web-pages/<id>`, page name, save state text, Deshacer, Rehacer, device buttons as in the
detail page, Plantilla y paleta button); left: sections list (name, hidden marker, up/down, duplicate, hide/show,
delete with `ConfirmDialog`, "Añadir sección" menu with `addableSections`); centre: iframe of
`/web-render/draft/<id>` reloaded after each successful save (cache-busting query), scrolled to the selected
section's anchor; right: properties slot. Keyboard: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z outside text inputs. Conflict:
banner with the server message and "Recargar" (`router.refresh()` + reset history), autosave stopped. Leaving with
unsaved changes: `beforeunload` prompt while state is `dirty` or `saving`.

- [ ] **Step 1: Failing tests:** save queue debounces, never overlaps, sends the newest snapshot, updates the version
  from each success, stops after conflict, reports error and retries on the next schedule; shell renders the sections
  list with disabled buttons per `sectionActions`, undo/redo disabled states, and the conflict banner.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): add the landing editor shell with autosave and undo`.

### Task 5: Properties panel and design switch

**Files:**
- Create: `app/(crm)/web-pages/[id]/edit/properties-panel.tsx`, `app/(crm)/web-pages/[id]/edit/field-editor.tsx`,
  `app/(crm)/web-pages/[id]/edit/design-dialog.tsx`
- Modify: `app/(crm)/web-pages/[id]/edit/editor.tsx` (fill the slot, wire the dialog)
- Test: `tests/unit/web-editor-properties.test.tsx`

**Interfaces:**
- Consumes: `SECTION_FIELDS`, `switchTemplate`, `changeDesignAction`, `isSafeHref`, `sectionAnchors`, `PALETTES`,
  `TEMPLATES`.

Behaviour: the panel shows the selected section's fields from its descriptors: text/textarea with counters
(`n/max`); link = label + destination with an inline error when `isSafeHref` fails (anchors offered as a select of
existing section anchors plus free URL); image = preview thumbnail (read-only in this phase), alt text with counter,
note "Podrás cambiar la imagen en la siguiente versión."; items = list with add (respect `maxItems`), remove,
move up/down, each item with its fields. Every edit dispatches a reducer `change`. Design dialog: three template
cards and three palette swatches (reuse the wizard's preview approach: iframe of `/web-render/demo/...`); palette
change applies immediately as an undoable change and saves through `changeDesignAction`; template change lists the
lost sections from `switchTemplate` and needs confirmation, then saves through `changeDesignAction` and resets
history.

- [ ] **Step 1: Failing tests:** panel renders labelled inputs with counters for hero; editing a field dispatches the
  expected document; an unsafe link shows `Enlace no permitido` and is not dispatched as valid; items add/remove
  respect limits; design dialog lists lost sections for services -> product and requires confirmation.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): edit section fields and switch template or palette`.

### Task 6: Detail page entry point and unsaved-settings guard

**Files:**
- Modify: `app/(crm)/web-pages/[id]/page.tsx`, `app/(crm)/web-pages/[id]/settings-form.tsx`,
  `app/(crm)/web-pages/[id]/publish-panel.tsx` (shared dirty state through a small client wrapper or context in the
  same folder)
- Test: `tests/unit/web-page-detail.test.tsx` (extend)

Behaviour: primary button "Editar contenido" linking to `/web-pages/<id>/edit` for `canManageWeb` users (replaces
the text "La edición del contenido llegará próximamente."); while the settings form has unsaved changes the publish
buttons are disabled with the note "Guarda los ajustes antes de publicar."

- [ ] **Step 1: Failing tests:** button present for editors with the right href; the old notice is gone; publish
  disabled with the note when the settings form reports dirty.
- [ ] **Step 2: Run** - FAIL. **Step 3: Implement.** **Step 4: Run** + `npm test` + tsc - PASS.
- [ ] **Step 5: Commit** `feat(web): open the editor from the landing page and guard unsaved settings`.

## Main-session verification (after Task 6)

Dry-run `0019` with ROLLBACK, Derek applies it. Browser as admin on "Prueba fase 1": open the editor, edit hero
title and a FAQ item, watch autosave and the preview update, undo/redo, reorder/duplicate/hide/delete/add sections,
broken anchor refused, change palette (undo it), switch template with confirmation, conflict simulated with a second
tab, then publish from the detail page and check `/p/...`; unpublish afterwards. Mobile width of the editor is not a
goal (desktop tool); check it degrades without horizontal page scroll at 1024 px.
