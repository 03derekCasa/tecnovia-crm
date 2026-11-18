import type { ActionResult } from "@/lib/sales/types";
import type { WebDocument } from "../document";
import type { PaletteKey } from "../palettes";
import { PAGE_CONFLICT_MESSAGE } from "../status";
import type { TemplateKey } from "../templates";
import type { EditorSnapshot } from "./history";

// Autosave of the editor (spec 16.5): debounced, one request in flight, the newest snapshot wins and a version
// conflict stops it until the editor reloads.

export type SaveState = "saved" | "dirty" | "saving" | { error: string } | "conflict";

type SaveResult = ActionResult<{ version: number }>;
export type SaveFn<T> = (snapshot: T, version: number) => Promise<SaveResult>;

export type SaveQueue<T> = {
  /** Records the newest snapshot and (re)starts the debounce. Ignored after a conflict. */
  schedule: (snapshot: T) => void;
  /** Saves the pending snapshot now; resolves when nothing is pending or in flight. */
  flush: () => Promise<void>;
  /** Draft version the next save sends as expected version. */
  version: () => number;
};

const SAVE_DELAY_MS = 2000;
const SAVE_FAILED_MESSAGE = "No se pudo guardar el borrador.";

/** Leaving the editor in these states loses changes, so the page asks before unloading. */
export function hasUnsavedChanges(state: SaveState): boolean {
  return state === "dirty" || state === "saving" || typeof state === "object";
}

export function createSaveQueue<T>(
  save: SaveFn<T>,
  initialVersion: number,
  onState: (state: SaveState, version: number) => void,
): SaveQueue<T> {
  let version = initialVersion;
  let pending: { snapshot: T } | null = null;
  // The pending snapshot has waited its debounce (or was flushed) and goes out as soon as nothing is in flight.
  let due = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let flight: Promise<void> | null = null;
  let stopped = false;

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  async function attempt(snapshot: T): Promise<SaveResult> {
    try {
      return await save(snapshot, version);
    } catch {
      return { ok: false, message: SAVE_FAILED_MESSAGE };
    }
  }

  async function drain() {
    while (pending && due && !stopped) {
      const { snapshot } = pending;
      pending = null;
      due = false;
      onState("saving", version);
      const result = await attempt(snapshot);
      if (result.ok) {
        if (result.data) version = result.data.version;
        onState(pending ? "dirty" : "saved", version);
      } else if (result.message === PAGE_CONFLICT_MESSAGE) {
        stopped = true;
        pending = null;
        clearTimer();
        onState("conflict", version);
      } else {
        // Keep the failed snapshot unless a newer one arrived; the next schedule or flush retries.
        pending ??= { snapshot };
        onState({ error: result.message }, version);
      }
    }
  }

  function start(): Promise<void> {
    flight ??= drain().finally(() => {
      flight = null;
    });
    return flight;
  }

  return {
    schedule(snapshot) {
      if (stopped) return;
      pending = { snapshot };
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        due = true;
        void start();
      }, SAVE_DELAY_MS);
      onState("dirty", version);
    },
    flush() {
      if (stopped || !pending) return flight ?? Promise.resolve();
      clearTimer();
      due = true;
      return start();
    },
    version: () => version,
  };
}

type DesignInput = { template: TemplateKey; palette: PaletteKey; document: WebDocument };

/** Save function of the editor: a draft save while template and palette are the saved ones, else a design change
 * (so undoing a palette change persists it too). */
export function createSnapshotSave(
  actions: {
    saveDraft: (version: number, document: WebDocument) => Promise<SaveResult>;
    changeDesign: (version: number, input: DesignInput) => Promise<SaveResult>;
  },
  saved: { template: TemplateKey; palette: PaletteKey },
  currentTemplate: () => TemplateKey,
): SaveFn<EditorSnapshot> {
  let design = saved;
  return async ({ document, palette }, version) => {
    const template = currentTemplate();
    if (template === design.template && palette === design.palette) return actions.saveDraft(version, document);
    const result = await actions.changeDesign(version, { template, palette, document });
    if (result.ok) design = { template, palette };
    return result;
  };
}
