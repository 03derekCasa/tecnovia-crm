"use client";

import { useEffect, useEffectEvent, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Card } from "@/components/ui/card";
import { sectionAnchors, type Section, type WebDocument } from "@/lib/web/document";
import { createHistory, historyReducer, historyShortcut, type EditorSnapshot, type HistoryAction } from "@/lib/web/editor/history";
import { createSaveQueue, createSnapshotSave, hasUnsavedChanges, type SaveState } from "@/lib/web/editor/save-queue";
import type { PaletteKey } from "@/lib/web/palettes";
import { PAGE_CONFLICT_MESSAGE } from "@/lib/web/status";
import type { TemplateKey } from "@/lib/web/templates";
import { changeDesignAction, saveDraftAction } from "../../actions";
import type { Device } from "../../devices";
import { PreviewPane } from "./preview-pane";
import { SectionsPanel } from "./sections-panel";
import { ConflictBanner, EditorTopBar } from "./top-bar";

export type EditorPage = {
  id: string;
  name: string;
  template: TemplateKey;
  palette: PaletteKey;
  version: number;
  document: WebDocument;
};

/** What the properties panel needs: the selected section (null = page settings) and a way to record a change. */
export type PropertiesContext = {
  section: Section | null;
  template: TemplateKey;
  snapshot: EditorSnapshot;
  disabled: boolean;
  change: (snapshot: EditorSnapshot) => void;
};

type EditorProps = { page: EditorPage; renderProperties?: (context: PropertiesContext) => ReactNode };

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

function EditorSession({ page, renderProperties, reloading, onReload }: EditorProps & { reloading: boolean; onReload: () => void }) {
  const [history, setHistory] = useState(() => createHistory({ document: page.document, palette: page.palette }));
  const [save, setSave] = useState<{ state: SaveState; version: number }>({ state: "saved", version: page.version });
  const [queue] = useState(() =>
    createSaveQueue(
      createSnapshotSave(
        {
          saveDraft: (version, document) => saveDraftAction(page.id, version, document),
          changeDesign: (version, input) => changeDesignAction(page.id, version, input),
        },
        { template: page.template, palette: page.palette },
        () => page.template,
      ),
      page.version,
      (state, version) => setSave({ state, version }),
    ),
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>("desktop");

  const locked = save.state === "conflict";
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
  const change = (snapshot: EditorSnapshot) => apply({ type: "change", snapshot });

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    const { key, ctrlKey, metaKey, shiftKey, altKey } = event;
    const action = historyShortcut({ key, ctrlKey, metaKey, shiftKey, altKey, target: event.target as HTMLElement | null });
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
      />
      {locked && <ConflictBanner message={PAGE_CONFLICT_MESSAGE} reloading={reloading} onReload={onReload} />}
      <div className="grid gap-3 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_300px]">
        <SectionsPanel
          template={page.template}
          document={document}
          selectedId={selected?.id ?? null}
          disabled={locked}
          onSelect={setSelectedId}
          onChange={(next) => change({ ...history.present, document: next })}
        />
        <PreviewPane pageId={page.id} version={save.version} anchor={anchor} device={device} />
        <aside aria-label="Propiedades" className="lg:col-span-2 xl:col-span-1">
          {renderProperties ? (
            renderProperties({ section: selected, template: page.template, snapshot: history.present, disabled: locked, change })
          ) : (
            <Card className="p-4 text-xs text-secondary">Selecciona una sección para editar su contenido.</Card>
          )}
        </aside>
      </div>
    </div>
  );
}
