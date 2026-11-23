# Web pages - Phase 6 (history, restore, rollback, checks) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Editors save named points in a landing's history ("Guardar versión"), everyone with the web flag sees the
history and can open any version; admins restore a version into the draft without losing the current one and roll
back the public page to the previously published version; publish issues link straight to the offending section;
conflict warnings say who changed the landing and when.

**Architecture:** Migration `0022` adds definer RPCs for saving a revision, restoring one, rolling back a publish,
listing revisions with author names and reading the last change (authors come from `profiles`, which flag holders
cannot read directly). Server actions in `app/(crm)/web-pages/actions.ts` wrap them with the existing permission,
validation and revalidation helpers. A new `/web-pages/[id]/history` page lists revisions; a new
`/web-render/revision/[revisionId]` route renders one. The editor top bar gains "Guardar versión" and "Historial".

**Tech Stack:** Next.js 16 App Router, Supabase Postgres RPCs (plpgsql, security definer), Zod 4, Vitest + PGlite.

**Spec:** `docs/superpowers/specs/2026-11-16-web-pages-design.md` (sections 8, 9, 10, 11, 14 item 6, 16 items 5, 7).
Phases 1-5 are merged (migrations `0016`-`0021`).

## Design (approved by Derek on 2026-11-23)

- Restore (admin, versioned) first keeps the current draft as a `saved` revision (skipped when the draft, template
  and palette equal the newest revision), then copies the chosen revision's document, template and palette into the
  draft, records a `restored` revision and a `restore` event. The server normalises the document before the RPC
  (seoTitle truncated to 70, then `webDocumentSchema`). Nothing is ever deleted; there is no delete for revisions.
- Rollback (admin, page must be `published`) publishes `previous_published_revision_id` and clears it (one step);
  `rollback` event; revalidates `/p/<slug>`. Media needs no copy: public files are content-addressed and kept.
- "Guardar versión" (flag holders) snapshots the current draft as `saved` after the editor flushed its autosave;
  it does not change `draft_version`.
- Approaches considered: rollback as pointer swap (repeatable toggle, confusing) vs one-step with cleared pointer
  (picked: matches "volver a la versión anterior publicada"; further back = restore + publish). Restore document
  normalised in SQL vs in the server action (picked server: the Zod schema is the single source of truth).
- Out of scope: archiving pages, deleting revisions or test data.

## Global Constraints

- Never run `npm install` inside the worktree (node_modules is a junction). Tests: `npm test`; types:
  `npx tsc --noEmit`, both from the worktree root.
- Every RPC: `security definer`, `set search_path = ''`, `set statement_timeout = '5s'`, `revoke execute ... from
  public, anon`, `grant execute ... to authenticated`; Spanish error messages with `errcode = 'P0001'`. Every new
  Supabase query in TypeScript carries `.abortSignal(AbortSignal.timeout(5000))`.
- Permissions: list/view/save revisions need `can_manage_web()`; restore and rollback need `is_admin()` (spec 9).
  Server actions use `requireWebPermission()` / `requireWebPermission("canPublish")`.
- The existing conflict text stays the fallback: `Otra persona ha modificado esta landing. Recarga para ver los
  cambios.` (`PAGE_CONFLICT_MESSAGE`).
- UI copy (Spanish, exact): kind labels `Guardada`, `Publicada`, `Restaurada`; markers `Publicada ahora`,
  `Publicada anterior`; buttons `Guardar versión`, `Historial`, `Ver`, `Restaurar en el borrador`,
  `Volver a la versión publicada anterior`; toasts `Versión guardada`, `Versión restaurada en el borrador`,
  `Landing devuelta a la versión publicada anterior`; restore dialog text `El borrador actual se guardará en el
  historial y se sustituirá por esta versión, con su plantilla y paleta.`; rollback dialog text `La página pública
  mostrará otra vez la versión publicada anterior.`; empty history `Todavía no hay versiones.`; RPC errors
  `La versión no pertenece a esta landing.`, `No hay una versión publicada anterior.`,
  `Solo se puede volver atrás con la landing publicada.`, `Esta versión no se puede restaurar porque su contenido
  ya no es válido.`.
- Conflict with known author: `<Nombre> ha modificado esta landing <cuándo>. Recarga para ver los cambios.` where
  `<cuándo>` is `a las HH:mm` for today or `el dd/MM a las HH:mm` otherwise, Europe/Madrid (reuse the
  `Intl.DateTimeFormat("es-ES", { timeZone: "Europe/Madrid", ... })` style of `lib/ai/briefing-view.ts`).
- Dates in the history list: `dd/MM/yyyy HH:mm` Europe/Madrid.
- Only existing colours, typography and components (`Card`, `Button`, `ConfirmDialog`, `StatusBadge`, crm-* classes).

## Review Focus

1. Restoring while another editor has the page open -> that editor gets the conflict on its next save (draft_version
   bumped). Pinned in Task 1 DB test (version check + bump).
2. A non-admin flag holder calling restore or rollback (action or RPC) -> refused. Pinned in Task 1 and Task 2.
3. Restoring a phase-1 revision with an 80-char seoTitle -> succeeds with the title cut to 70. Pinned in Task 2.
4. Rollback twice in a row -> second one refused with `No hay una versión publicada anterior.`. Pinned in Task 1.
5. Restore never loses the current draft: a `saved` revision of it exists afterwards unless identical to the newest
   revision. Pinned in Task 1.

---

### Task 1: Migration 0022 (revision RPCs)

**Files:**
- Create: `supabase/migrations/0022_web_pages_history.sql`
- Test: `tests/db/web-pages-history.test.ts` (harness and fixtures as in `tests/db/web-pages-publishing.test.ts`)

**Interfaces (produces):**
- `private.profile_display_name(p_user_id uuid) returns text` - `coalesce(nullif(btrim(concat_ws(' ', first_name,
  last_name)), ''), email)` from `public.profiles`; execute revoked from public/anon, granted to authenticated.
- `public.save_web_page_revision(p_page_id uuid, p_expected_version int) returns uuid` - can_manage_web; page exists,
  not archived, version matches; inserts `saved` revision of `draft_document`, `template`, `palette`; no event; does
  not change `draft_version`.
- `public.restore_web_page_revision(p_page_id uuid, p_revision_id uuid, p_expected_version int, p_document jsonb)
  returns int` (new draft_version) - is_admin; lock page; not archived; version matches; revision belongs to page
  (`La versión no pertenece a esta landing.`); `p_document` is a jsonb object; insert `saved` revision of the current
  draft unless the newest revision of the page has the same document, template and palette; update `draft_document
  = p_document`, `template`/`palette` from the revision, `draft_version + 1`, `updated_by`; insert `restored` revision
  (p_document, revision template/palette); event `restore` with `revision_id = p_revision_id`.
- `public.rollback_web_page_publish(p_page_id uuid) returns uuid` (newly published revision id) - is_admin; lock;
  status `published` else `Solo se puede volver atrás con la landing publicada.`; previous not null else
  `No hay una versión publicada anterior.`; set `published_revision_id = previous`, `previous = null`, `updated_by`;
  event `rollback` with the new published id.
- `public.list_web_page_revisions(p_page_id uuid) returns table (id uuid, kind text, template text, palette text,
  created_at timestamptz, author_name text)` - can_manage_web; newest first; `limit 200`; stable.
- `public.web_page_last_change(p_page_id uuid) returns table (author_name text, updated_at timestamptz)` -
  can_manage_web; stable.
- Header comment and idempotency in the style of `0020`/`0021`; end with `notify pgrst, 'reload schema';`.

- [ ] **Step 1: Write failing DB tests:** save creates a `saved` row and leaves draft_version; save with a stale
  version fails with the conflict text; restore as admin: draft/template/palette replaced, version +1, one `saved`
  (old draft) and one `restored` row, `restore` event; restore right after a save of the same draft adds no extra
  `saved` row; restore of another page's revision fails; restore as a flag-holder employee fails; rollback after two
  publishes points at the first published revision, clears previous, logs `rollback`; second rollback fails with
  `No hay una versión publicada anterior.`; rollback on an unpublished page fails; list returns newest first with
  author names (profile name, or email when names are empty); `web_page_last_change` returns the last editor; anon
  cannot execute any of the five functions.
- [ ] **Step 2: Run** `npx vitest run tests/db/web-pages-history.test.ts` -> FAIL.
- [ ] **Step 3: Implement** the migration.
- [ ] **Step 4: Run** the same -> PASS; `npm test` -> green (including `tests/db/existing-migrations.test.ts`).
- [ ] **Step 5: Commit** `feat(web): revision history RPCs (save, restore, rollback)`.

### Task 2: Services and server actions

**Files:**
- Modify: `lib/services/web/pages.ts`, `app/(crm)/web-pages/actions.ts`
- Create: `lib/web/history.ts` (pure helpers)
- Test: `tests/unit/web-history.test.ts`, `tests/unit/web-pages-actions.test.ts` (extend)

**Interfaces:**
- Consumes: Task 1 RPCs.
- Produces (`lib/web/history.ts`, no I/O):
  - `type RevisionKind = "saved" | "published" | "restored"`; `REVISION_KIND_LABELS: Record<RevisionKind, string>`
    (`Guardada`, `Publicada`, `Restaurada`).
  - `normalizeRestoredDocument(document: unknown): WebDocument | null` - truncates `meta.seoTitle` to 70 chars when
    it is a longer string, then `webDocumentSchema.safeParse`; null when invalid.
  - `formatRevisionDate(iso: string): string` (`dd/MM/yyyy HH:mm`, Europe/Madrid).
  - `conflictMessage(change: { authorName: string; updatedAt: string } | null, now?: Date): string` (copy in Global
    Constraints; `PAGE_CONFLICT_MESSAGE` when null).
- Produces (`lib/services/web/pages.ts`): `type WebPageRevision = { id; kind: RevisionKind; template: TemplateKey;
  palette: PaletteKey; createdAt: string; authorName: string | null }`; `listWebPageRevisions(pageId)`,
  `getWebPageRevision(revisionId): Promise<{ id; pageId; document: unknown; template; palette } | null>` (user
  client, RLS), `saveWebPageRevision(id, expectedVersion): Promise<string>`, `restoreWebPageRevision(id, revisionId,
  expectedVersion, document: WebDocument): Promise<number>`, `rollbackWebPagePublish(id): Promise<string>`,
  `getWebPageLastChange(id): Promise<{ authorName: string; updatedAt: string } | null>`. Follow the existing RPC
  wrappers in that file (error mapping, abort signal).
- Produces (actions): `saveRevisionAction(id, expectedVersion): Promise<ActionResult<{ revisionId: string }>>`
  (`requireWebPermission()`); `restoreRevisionAction(id, revisionId, expectedVersion): Promise<ActionResult<{ version:
  number }>>` (`canPublish`; loads the revision, checks it belongs to `id`, `normalizeRestoredDocument`, then
  `adaptImagesToTemplate` with the revision template as `saveDraftAction` does, RPC, `revalidateWebPage(id)`);
  `rollbackPublishAction(id): Promise<ActionResult>` (`canPublish`; `revalidateWebPage(id, slug)`).
- Conflict: every action that can hit the version conflict (`saveDraftAction`, `changeDesignAction`,
  `publishWebPageAction`, `updateWebPageSettingsAction`, `saveRevisionAction`, `restoreRevisionAction`) returns
  `{ ok: false, message: conflictMessage(lastChange), conflict: true }` when the error is the conflict (RPC message
  equals `PAGE_CONFLICT_MESSAGE` or the pre-check in publish). Add `conflict?: true` to the failure branch of a
  local `WebActionResult<T>` type in actions.ts (do not change the shared sales `ActionResult`).
  `lib/web/editor/save-queue.ts` detects conflicts by `result.conflict === true` instead of message equality, and
  keeps the message to show; `editor.tsx`'s `ConflictBanner` shows that message.

- [ ] **Step 1: Failing unit tests** for the helpers: labels; seoTitle of 80 chars -> 70 and valid; invalid document
  -> null; date format; conflict message today / other day / null fallback (fixed `now`).
- [ ] **Step 2: Failing action tests** (mock services like the existing file): restore refuses a revision of another
  page; restore of an invalid document returns `Esta versión no se puede restaurar porque su contenido ya no es
  válido.`; restore and rollback require `canPublish`; save revision success message `Versión guardada`; a conflict
  from `saveWebPageDraft` returns `conflict: true` with the author message; save-queue test: a `{ ok: false,
  conflict: true, message }` result moves the queue to `conflict`.
- [ ] **Step 3: Run** `npx vitest run tests/unit/web-history.test.ts tests/unit/web-pages-actions.test.ts
  tests/unit/web-editor-save-queue.test.ts` -> FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** the same -> PASS; `npm test`, `npx tsc --noEmit` -> green.
- [ ] **Step 6: Commit** `feat(web): history actions and conflict author`.

### Task 3: History page and revision render

**Files:**
- Create: `app/(crm)/web-pages/[id]/history/page.tsx`, `app/(crm)/web-pages/[id]/history/history-list.tsx`
  (client: confirm dialogs), `app/web-render/revision/[revisionId]/page.tsx`
- Modify: `app/(crm)/web-pages/[id]/page.tsx` (link `Historial` next to the existing actions)
- Test: `tests/unit/web-history-page.test.tsx` (render like `tests/unit/web-page-detail.test.tsx`)

**Interfaces:**
- Consumes: Task 2 services/actions/helpers.
- History page: server component; `requireWebPermission()`; `getWebPage(id)` (404 if missing) and
  `listWebPageRevisions(id)`; breadcrumbs like the detail page (`Páginas web` > page name > `Historial`). Each row:
  date (`formatRevisionDate`), author (or `—`), kind label, template and palette names (existing label maps in
  `lib/web/templates.ts` / `lib/web/palettes.ts`), marker badges for `published_revision_id` (`Publicada ahora`) and
  `previous_published_revision_id` (`Publicada anterior`), `Ver` link to `/web-render/revision/<revisionId>`
  (`target="_blank"`, `rel="noopener noreferrer"`), and for admins `Restaurar en el borrador` (ConfirmDialog, passes
  the page's `draft_version`). Above the list, for admins, while the page is `published` and has a previous
  published revision: `Volver a la versión publicada anterior` (ConfirmDialog). Empty: `Todavía no hay versiones.`
  After an action: toast and `router.refresh()`; failures thrown so the dialog shows the message (as
  `publish-panel.tsx` does).
- Revision render: like `app/web-render/draft/[id]/page.tsx`, using `getWebPageRevision`, `normalizeRestoredDocument`
  (404 when null) and `createDraftMediaResolver(pageId, document)`; noindex metadata like the preview route.

- [ ] **Step 1: Failing render tests:** rows show labels, author fallback `—`, both markers on the right rows, `Ver`
  href; admin sees restore and (published + previous) rollback buttons; flag holder sees neither; empty state text.
- [ ] **Step 2: Run** `npx vitest run tests/unit/web-history-page.test.tsx` -> FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** -> PASS; `npm test`, `npx tsc --noEmit` -> green.
- [ ] **Step 5: Commit** `feat(web): landing history page`.

### Task 4: Editor buttons and issue links

**Files:**
- Modify: `app/(crm)/web-pages/[id]/edit/top-bar.tsx`, `app/(crm)/web-pages/[id]/edit/editor.tsx`,
  `app/(crm)/web-pages/[id]/edit/page.tsx`, `app/(crm)/web-pages/[id]/publish-panel.tsx`
- Test: `tests/unit/web-editor-shell.test.tsx`, `tests/unit/web-page-detail.test.tsx` (extend)

**Interfaces:**
- Consumes: `saveRevisionAction` (Task 2), the save queue's `flush()`.
- Top bar: `Guardar versión` button (disabled while saving or in conflict or when editing is locked): flushes the
  queue; if the resulting state is `saved`, calls `saveRevisionAction(pageId, version)` and toasts; on failure
  toasts the message (conflict -> the queue/banner path). `Historial` link to `/web-pages/<id>/history` that, like
  the back link, saves pending changes before leaving (reuse `onLeave` with a target).
- Editor reads `?section=<id>` (edit page `searchParams` -> `initialSectionId` prop) and selects that section when it
  exists in the document.
- Publish panel: an issue with `sectionId` renders its message as a link to `/web-pages/<id>/edit?section=<sectionId>`
  (existing link styles); issues without `sectionId` stay plain text.

- [ ] **Step 1: Failing tests:** top bar renders both controls with the copy; `Guardar versión` disabled when locked;
  editor with `initialSectionId` of an existing section renders that section's properties; unknown id falls back to
  no selection; publish panel issue with sectionId renders the edit link with `?section=`.
- [ ] **Step 2: Run** the two test files -> FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** -> PASS; `npm test`, `npx tsc --noEmit` -> green.
- [ ] **Step 5: Commit** `feat(web): save version and history from the editor`.
