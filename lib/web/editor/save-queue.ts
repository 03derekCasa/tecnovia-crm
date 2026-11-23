import type { WebDocument } from "../document";
import type { PaletteKey } from "../palettes";
import type { WebActionResult } from "../status";
import type { TemplateKey } from "../templates";
import type { EditorSnapshot } from "./history";

// Autosave of the editor (spec 16.5): debounced, one request in flight, the newest snapshot wins and a version
// conflict stops it until the editor reloads.

export type SaveState = "saved" | "dirty" | "saving" | { error: string } | "conflict";

type SaveResult = WebActionResult<{ version: number }>;
/** The server returns the document when it reframed uploaded images while saving it. */
type DocumentSaveResult = WebActionResult<{ version: number; document?: WebDocument }>;
export type SaveFn<T> = (snapshot: T, version: number) => Promise<SaveResult>;

export type SaveQueue<T> = {
  /** Records the newest snapshot and (re)starts the debounce. Ignored after a conflict. */
  schedule: (snapshot: T) => void;
  /** Saves the pending snapshot now; resolves, once nothing is in flight, to the resulting state. */
  flush: () => Promise<SaveState>;
  /** Version of the last saved draft, the one a request built on it must send. */
  version: () => number;
  /** Stops the queue as a conflict found by another request would, reporting `message`. */
  conflict: (message: string) => void;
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
  /** `conflictMessage` comes with the "conflict" state: the text the editor shows until it reloads. */
  onState: (state: SaveState, version: number, conflictMessage?: string) => void,
): SaveQueue<T> {
  let version = initialVersion;
  let pending: { snapshot: T } | null = null;
  // The pending snapshot has waited its debounce (or was flushed) and goes out as soon as nothing is in flight.
  let due = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let flight: Promise<void> | null = null;
  let stopped = false;
  let state: SaveState = "saved";
  const report = (next: SaveState, at: number, conflictMessage?: string) => {
    state = next;
    onState(next, at, conflictMessage);
  };

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  function stop(message: string) {
    stopped = true;
    pending = null;
    clearTimer();
    report("conflict", version, message);
  }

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
      report("saving", version);
      const result = await attempt(snapshot);
      // conflict() may have stopped the queue meanwhile; its state must stand until the editor reloads.
      if (stopped) return;
      if (result.ok) {
        if (result.data) version = result.data.version;
        report(pending ? "dirty" : "saved", version);
      } else if (result.conflict === true) {
        stop(result.message);
      } else {
        // Keep the failed snapshot unless a newer one arrived; the next schedule or flush retries.
        pending ??= { snapshot };
        report({ error: result.message }, version);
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
      report("dirty", version);
    },
    flush() {
      const settle = () => state;
      if (stopped || !pending) return (flight ?? Promise.resolve()).then(settle);
      clearTimer();
      due = true;
      return start().then(settle);
    },
    version: () => version,
    conflict: stop,
  };
}

/** Saves the draft as a version once pending changes are saved, sending the draft version they produced. Resolves to
 * the outcome to show, or null when the editor already shows it or there is nothing to add: a failed save of the
 * pending changes (on the status line), a conflict (which stops the queue and is shown by the conflict banner) or
 * changes made meanwhile, still unsaved. */
export async function saveVersion<T>(
  queue: SaveQueue<T>,
  saveRevision: (version: number) => Promise<WebActionResult<unknown>>,
): Promise<{ ok: boolean; message: string } | null> {
  const state = await queue.flush();
  if (state !== "saved") return null;
  const result = await saveRevision(queue.version());
  if (result.ok) return { ok: true, message: result.message };
  if (result.conflict === true) {
    queue.conflict(result.message);
    return null;
  }
  return { ok: false, message: result.message };
}

type DesignInput = { template: TemplateKey; palette: PaletteKey; document: WebDocument };

/** Save function of the editor: a draft save while template and palette are the saved ones, else a design change
 * (so undoing a palette change persists it too). When the server reframed images while saving, the document it
 * stored is handed to `onReframed` with the document that was sent. */
export function createSnapshotSave(
  actions: {
    saveDraft: (version: number, document: WebDocument) => Promise<DocumentSaveResult>;
    changeDesign: (version: number, input: DesignInput) => Promise<DocumentSaveResult>;
  },
  saved: { template: TemplateKey; palette: PaletteKey },
  currentTemplate: () => TemplateKey,
  onReframed: (sent: WebDocument, saved: WebDocument) => void,
): SaveFn<EditorSnapshot> {
  let design = saved;
  const save = async (document: WebDocument, palette: PaletteKey, version: number) => {
    const template = currentTemplate();
    if (template === design.template && palette === design.palette) return actions.saveDraft(version, document);
    const result = await actions.changeDesign(version, { template, palette, document });
    if (result.ok) design = { template, palette };
    return result;
  };
  return async ({ document, palette }, version) => {
    const result = await save(document, palette, version);
    if (result.ok && result.data?.document) onReframed(document, result.data.document);
    return result;
  };
}
