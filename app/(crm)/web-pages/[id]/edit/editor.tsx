"use client";

import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { sectionAnchors, type WebDocument } from "@/lib/web/document";
import {
  adoptSavedDocument,
  createHistory,
  historyReducer,
  historyShortcut,
  type EditorSnapshot,
  type HistoryAction,
} from "@/lib/web/editor/history";
import { createSaveQueue, createSnapshotSave, hasUnsavedChanges, type SaveState } from "@/lib/web/editor/save-queue";
import type { PaletteKey } from "@/lib/web/palettes";
import { PAGE_CONFLICT_MESSAGE } from "@/lib/web/status";
import type { TemplateKey } from "@/lib/web/templates";
import { changeDesignAction, saveDraftAction } from "../../actions";
import type { Device } from "../../devices";
import { PageMediaProvider } from "../media-picker";
import { DesignDialog, type TemplateSwitch } from "./design-dialog";
import { PreviewPane } from "./preview-pane";
import { PropertiesPanel } from "./properties-panel";
import { SectionsPanel } from "./sections-panel";
import { ConflictBanner, EditorTopBar } from "./top-bar";

export type EditorPage = {
  id: string;
  name: string;
  /** Brand of the demo content a template change brings in. */
  publicName: string;
  template: TemplateKey;
  palette: PaletteKey;
  version: number;
  document: WebDocument;
};

type EditorProps = { page: EditorPage };

// "Recargar" after a conflict refreshes the server data and, once it has arrived, remounts the session with it, so
// history, autosave and selection start again from the stored draft.
export function WebPageEditor(props: EditorProps) {
  const router = useRouter();
  const [generation, setGeneration] = useState(0);
  const [awaitingReload, setAwaitingReload] = useState(false);
  const [reloading, startReload] = useTransition();
  if (awaitingReload && !reloading) {
    setAwaitingReload(false);
    setGeneration((g) => g + 1);
  }
  const reload = () => {
    setAwaitingReload(true);
    startReload(() => router.refresh());
  };
  return <EditorSession key={generation} {...props} reloading={reloading} onReload={reload} />;
}

function EditorSession({ page, reloading, onReload }: EditorProps & { reloading: boolean; onReload: () => void }) {
  const router = useRouter();
  // Template changes are not undoable, so the template lives outside the history; the save reads the latest one.
  const [template, setTemplate] = useState(page.template);
  const templateRef = useRef(page.template);
  const [history, setHistory] = useState(() => createHistory({ document: page.document, palette: page.palette }));
  const [save, setSave] = useState<{ state: SaveState; version: number; conflictMessage?: string }>({
    state: "saved",
    version: page.version,
  });
  const [queue] = useState(() =>
    createSaveQueue(
      createSnapshotSave(
        {
          saveDraft: (version, document) => saveDraftAction(page.id, version, document),
          changeDesign: (version, input) => changeDesignAction(page.id, version, input),
        },
        { template: page.template, palette: page.palette },
        () => templateRef.current,
        (sent, saved) => setHistory((current) => adoptSavedDocument(current, sent, saved)),
      ),
      page.version,
      (state, version, conflictMessage) => setSave({ state, version, conflictMessage }),
    ),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>("desktop");
  const [designOpen, setDesignOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  // Until a template change is saved nothing is edited, so no edit is built on references the server reframes.
  const [switching, setSwitching] = useState(false);

  const conflict = save.state === "conflict";
  const locked = conflict || switching;
  const { document } = history.present;
  const selected = document.sections.find((s) => s.id === selectedId) ?? null;
  const anchor = selected ? (sectionAnchors(document.sections)[selected.id] ?? null) : null;

  const apply = (action: HistoryAction) => {
    if (locked) return;
    const next = historyReducer(history, action);
    if (next === history) return;
    setHistory(next);
    queue.schedule(next.present);
  };
  const change = (snapshot: EditorSnapshot, group?: string) => apply({ type: "change", snapshot, group });

  // Design changes are saved at once, so the preview shows them without waiting for the autosave delay.
  const changePalette = (palette: PaletteKey) => {
    change({ ...history.present, palette });
    void queue.flush();
  };
  const changeTemplate = (to: TemplateKey, result: TemplateSwitch) => {
    if (locked) return;
    templateRef.current = to;
    setTemplate(to);
    setDesignOpen(false);
    apply({ type: "reset", snapshot: { ...history.present, document: result.document } });
    setSwitching(true);
    void queue.flush().finally(() => setSwitching(false));
  };

  // The detail page reads the stored draft: navigate once pending changes are saved, else ask first (client-side
  // navigation does not fire beforeunload). After a conflict nothing more can be saved, so it just leaves.
  const detailHref = `/web-pages/${page.id}`;
  const leave = async () => {
    if (hasUnsavedChanges(await queue.flush())) setConfirmLeave(true);
    else router.push(detailHref);
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const { key, ctrlKey, metaKey, shiftKey, altKey } = event;
    const dialogOpen = window.document.querySelector('[aria-modal="true"]') !== null;
    const action = historyShortcut({ key, ctrlKey, metaKey, shiftKey, altKey, target: event.target as HTMLElement | null, dialogOpen });
    if (!action) return;
    event.preventDefault();
    apply({ type: action });
  });
  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const unsaved = hasUnsavedChanges(save.state);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  // Leaving through a CRM link does not unload the page: save what is pending instead of dropping it.
  useEffect(() => () => void queue.flush(), [queue]);

  return (
    <div className="space-y-3">
      <EditorTopBar
        pageId={page.id}
        name={page.name}
        saveState={save.state}
        canUndo={!locked && history.past.length > 0}
        canRedo={!locked && history.future.length > 0}
        onUndo={() => apply({ type: "undo" })}
        onRedo={() => apply({ type: "redo" })}
        device={device}
        onDevice={setDevice}
        onDesign={locked ? undefined : () => setDesignOpen(true)}
        onLeave={leave}
      />
      {conflict && <ConflictBanner message={save.conflictMessage ?? PAGE_CONFLICT_MESSAGE} reloading={reloading} onReload={onReload} />}
      <div className="grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_300px]">
        <SectionsPanel
          template={template}
          document={document}
          selectedId={selected?.id ?? null}
          disabled={locked}
          onSelect={setSelectedId}
          onChange={(next) => change({ ...history.present, document: next })}
        />
        <PreviewPane pageId={page.id} version={save.version} anchor={anchor} device={device} />
        <aside aria-label="Propiedades" className="lg:col-span-2 xl:col-span-1">
          <PageMediaProvider pageId={page.id}>
            <PropertiesPanel
              template={template}
              document={document}
              section={selected}
              disabled={locked}
              onChange={(next, group) => change({ ...history.present, document: next }, group)}
            />
          </PageMediaProvider>
        </aside>
      </div>
      <ConfirmDialog
        open={confirmLeave}
        onOpenChange={setConfirmLeave}
        title="Salir del editor"
        description="Hay cambios sin guardar. ¿Salir igualmente?"
        confirmLabel="Salir"
        cancelLabel="Quedarme"
        onConfirm={() => router.push(detailHref)}
      />
      {designOpen && (
        <DesignDialog
          template={template}
          palette={history.present.palette}
          document={document}
          publicName={page.publicName}
          disabled={locked}
          onPalette={changePalette}
          onTemplate={changeTemplate}
          onClose={() => setDesignOpen(false)}
        />
      )}
    </div>
  );
}
