import type { WebDocument } from "../document";
import type { PaletteKey } from "../palettes";

// In-memory undo/redo for the editor (spec 16.5): content, sections and palette.

export type EditorSnapshot = { document: WebDocument; palette: PaletteKey };

export type History = { past: EditorSnapshot[]; present: EditorSnapshot; future: EditorSnapshot[] };

export type HistoryAction =
  | { type: "change"; snapshot: EditorSnapshot }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "reset"; snapshot: EditorSnapshot };

const MAX_PAST = 50;

export function createHistory(snapshot: EditorSnapshot): History {
  return { past: [], present: snapshot, future: [] };
}

export function historyReducer(state: History, action: HistoryAction): History {
  switch (action.type) {
    case "change":
      return {
        past: [...state.past, state.present].slice(-MAX_PAST),
        present: action.snapshot,
        future: [],
      };
    case "undo": {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return { past: state.past.slice(0, -1), present: previous, future: [state.present, ...state.future] };
    }
    case "redo": {
      const [next, ...future] = state.future;
      if (!next) return state;
      return { past: [...state.past, state.present], present: next, future };
    }
    case "reset":
      return createHistory(action.snapshot);
  }
}

/** The parts of a KeyboardEvent the shortcut needs, so it can be tested without a DOM. */
export type ShortcutEvent = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  target: { tagName?: string; isContentEditable?: boolean } | null;
  /** A modal dialog is open: its own controls get the keys, the document behind it is not touched. */
  dialogOpen: boolean;
};

const TEXT_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/** Ctrl/Cmd+Z undoes and Ctrl/Cmd+Shift+Z redoes, except inside text inputs, which keep their own undo, and while a
 * dialog is open. */
export function historyShortcut(event: ShortcutEvent): "undo" | "redo" | null {
  if (event.dialogOpen) return null;
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== "z") return null;
  const target = event.target;
  if (target && (TEXT_TAGS.has(target.tagName ?? "") || target.isContentEditable)) return null;
  return event.shiftKey ? "redo" : "undo";
}
