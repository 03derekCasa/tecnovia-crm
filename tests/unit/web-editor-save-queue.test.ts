import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EditorSnapshot } from "@/lib/web/editor/history";
import { createSaveQueue, createSnapshotSave, saveVersion, type SaveState } from "@/lib/web/editor/save-queue";
import { PAGE_CONFLICT_MESSAGE, type WebActionResult } from "@/lib/web/status";
import type { WebDocument } from "@/lib/web/document";

type Result = WebActionResult<{ version: number }>;

/** A save whose promises the test resolves by hand, so it controls when each request finishes. */
function manualSave() {
  const calls: { snapshot: string; version: number; resolve: (r: Result) => void; reject: (e: unknown) => void }[] = [];
  const save = vi.fn(
    (snapshot: string, version: number) =>
      new Promise<Result>((resolve, reject) => calls.push({ snapshot, version, resolve, reject })),
  );
  return { save, calls };
}

const ok = (version: number): Result => ({ ok: true, message: "Borrador guardado", data: { version } });

function setup(initialVersion = 1) {
  const { save, calls } = manualSave();
  const states: SaveState[] = [];
  const versions: number[] = [];
  const messages: (string | undefined)[] = [];
  const queue = createSaveQueue(save, initialVersion, (state, version, conflictMessage) => {
    states.push(state);
    versions.push(version);
    messages.push(conflictMessage);
  });
  return { save, calls, states, versions, messages, queue };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("createSaveQueue", () => {
  it("debounces for 2000 ms and sends only the newest snapshot", async () => {
    const { save, calls, states, versions, queue } = setup();
    queue.schedule("a");
    await vi.advanceTimersByTimeAsync(1500);
    queue.schedule("b");
    await vi.advanceTimersByTimeAsync(1999);
    expect(save).not.toHaveBeenCalled();
    expect(states.at(-1)).toBe("dirty");
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(calls[0]).toMatchObject({ snapshot: "b", version: 1 });
    expect(states.at(-1)).toBe("saving");
    calls[0]!.resolve(ok(2));
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)).toBe("saved");
    expect(versions.at(-1)).toBe(2);
  });

  it("never overlaps saves and then sends the newest snapshot with the version of the previous success", async () => {
    const { save, calls, states, versions, queue } = setup(5);
    queue.schedule("a");
    await vi.advanceTimersByTimeAsync(2000);
    queue.schedule("b");
    queue.schedule("c");
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
    calls[0]!.resolve(ok(6));
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(2);
    expect(calls[1]).toMatchObject({ snapshot: "c", version: 6 });
    calls[1]!.resolve(ok(7));
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)).toBe("saved");
    expect(versions.at(-1)).toBe(7);
  });

  it("keeps waiting for the debounce of a change made while saving", async () => {
    const { save, calls, states, queue } = setup();
    queue.schedule("a");
    await vi.advanceTimersByTimeAsync(2000);
    queue.schedule("b");
    calls[0]!.resolve(ok(2));
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)).toBe("dirty");
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls[1]).toMatchObject({ snapshot: "b", version: 2 });
  });

  it("stops after a conflict and ignores later changes", async () => {
    const { save, calls, states, queue } = setup();
    queue.schedule("a");
    await vi.advanceTimersByTimeAsync(2000);
    queue.schedule("b");
    calls[0]!.resolve({ ok: false, message: PAGE_CONFLICT_MESSAGE, conflict: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)).toBe("conflict");
    queue.schedule("c");
    await expect(queue.flush()).resolves.toBe("conflict");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(states.at(-1)).toBe("conflict");
  });

  it("detects the conflict by its flag and reports the message naming the last editor", async () => {
    const { save, states, messages, calls, queue } = setup();
    const message = "Ana López ha modificado esta landing a las 10:05. Recarga para ver los cambios.";
    queue.schedule("a");
    await vi.advanceTimersByTimeAsync(2000);
    calls[0]!.resolve({ ok: false, message, conflict: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)).toBe("conflict");
    expect(messages.at(-1)).toBe(message);
    queue.schedule("b");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["succeeds", ok(2)],
    ["fails", { ok: false, message: "No se pudo guardar el borrador." } as Result],
  ])("keeps a conflict reported from outside while a save in flight %s", async (_, result) => {
    const { save, calls, states, messages, queue } = setup();
    const message = "Ana López ha modificado esta landing a las 10:05. Recarga para ver los cambios.";
    queue.schedule("a");
    await vi.advanceTimersByTimeAsync(2000);
    queue.conflict(message);
    calls[0]!.resolve(result);
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)).toBe("conflict");
    expect(messages.at(-1)).toBe(message);
    await expect(queue.flush()).resolves.toBe("conflict");
    queue.schedule("b");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("treats the generic conflict text without the flag as an ordinary error", async () => {
    const { states, calls, queue } = setup();
    queue.schedule("a");
    await vi.advanceTimersByTimeAsync(2000);
    calls[0]!.resolve({ ok: false, message: PAGE_CONFLICT_MESSAGE });
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)).toEqual({ error: PAGE_CONFLICT_MESSAGE });
  });

  it("reports an error and retries on the next schedule with the same version", async () => {
    const { save, calls, states, queue } = setup(3);
    queue.schedule("a");
    await vi.advanceTimersByTimeAsync(2000);
    calls[0]!.resolve({ ok: false, message: "Portada · Título: obligatorio." });
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)).toEqual({ error: "Portada · Título: obligatorio." });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).toHaveBeenCalledTimes(1);
    queue.schedule("b");
    expect(states.at(-1)).toBe("dirty");
    await vi.advanceTimersByTimeAsync(2000);
    expect(calls[1]).toMatchObject({ snapshot: "b", version: 3 });
  });

  it("turns a thrown save into an error state and keeps the snapshot for flush", async () => {
    const { calls, states, queue } = setup();
    queue.schedule("a");
    await vi.advanceTimersByTimeAsync(2000);
    calls[0]!.reject(new Error("network"));
    await vi.advanceTimersByTimeAsync(0);
    expect(states.at(-1)).toEqual({ error: "No se pudo guardar el borrador." });
    const flushed = queue.flush();
    expect(calls[1]).toMatchObject({ snapshot: "a", version: 1 });
    calls[1]!.resolve(ok(2));
    await flushed;
    expect(states.at(-1)).toBe("saved");
  });

  it("flush saves the pending snapshot at once and resolves when the queue is idle", async () => {
    const { save, calls, states, queue } = setup();
    queue.schedule("a");
    const flushed = queue.flush();
    expect(save).toHaveBeenCalledTimes(1);
    calls[0]!.resolve(ok(2));
    await expect(flushed).resolves.toBe("saved");
    expect(states.at(-1)).toBe("saved");
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(1);
    await expect(queue.flush()).resolves.toBe("saved");
    expect(save).toHaveBeenCalledTimes(1);
  });

  it("flush resolves to the error when the save fails, so leaving can be stopped", async () => {
    const { calls, queue } = setup();
    queue.schedule("a");
    const flushed = queue.flush();
    calls[0]!.resolve({ ok: false, message: "Portada · Título: obligatorio." });
    await expect(flushed).resolves.toEqual({ error: "Portada · Título: obligatorio." });
    // Nothing new: the failed snapshot is retried and its result is reported again.
    const retried = queue.flush();
    calls[1]!.resolve(ok(2));
    await expect(retried).resolves.toBe("saved");
  });
});

describe("saveVersion", () => {
  type RevisionResult = WebActionResult<{ revisionId: string }>;
  const saved: RevisionResult = { ok: true, message: "Versión guardada", data: { revisionId: "r1" } };

  it("saves pending changes first and then the version with the draft version they produced", async () => {
    const { calls, queue } = setup(1);
    const saveRevision = vi.fn(async (_version: number) => saved);
    queue.schedule("a");
    const result = saveVersion(queue, saveRevision);
    expect(saveRevision).not.toHaveBeenCalled();
    calls[0]!.resolve(ok(2));
    await expect(result).resolves.toEqual({ ok: true, message: "Versión guardada" });
    expect(saveRevision).toHaveBeenCalledWith(2);
  });

  it("saves the version at once when nothing is pending", async () => {
    const { queue } = setup(5);
    const saveRevision = vi.fn(async (_version: number) => saved);
    await expect(saveVersion(queue, saveRevision)).resolves.toEqual({ ok: true, message: "Versión guardada" });
    expect(saveRevision).toHaveBeenCalledWith(5);
  });

  it("does not save the version when the pending changes fail to save, leaving the error to the status line", async () => {
    const { calls, states, queue } = setup();
    const saveRevision = vi.fn(async (_version: number) => saved);
    queue.schedule("a");
    const result = saveVersion(queue, saveRevision);
    calls[0]!.resolve({ ok: false, message: "Portada · Título: obligatorio." });
    await expect(result).resolves.toBeNull();
    expect(states.at(-1)).toEqual({ error: "Portada · Título: obligatorio." });
    expect(saveRevision).not.toHaveBeenCalled();
  });

  it("leaves a conflict of the pending changes to the banner", async () => {
    const { calls, queue } = setup();
    const saveRevision = vi.fn(async (_version: number) => saved);
    queue.schedule("a");
    const result = saveVersion(queue, saveRevision);
    calls[0]!.resolve({ ok: false, message: PAGE_CONFLICT_MESSAGE, conflict: true });
    await expect(result).resolves.toBeNull();
    expect(saveRevision).not.toHaveBeenCalled();
  });

  it("does not save the version when changes were made while saving", async () => {
    const { calls, queue } = setup();
    const saveRevision = vi.fn(async (_version: number) => saved);
    queue.schedule("a");
    const result = saveVersion(queue, saveRevision);
    queue.schedule("b");
    calls[0]!.resolve(ok(2));
    await expect(result).resolves.toBeNull();
    expect(saveRevision).not.toHaveBeenCalled();
  });

  it("stops the queue with the message of a conflict on the version save", async () => {
    const { save, states, messages, queue } = setup();
    const message = "Ana López ha modificado esta landing a las 10:05. Recarga para ver los cambios.";
    const result = await saveVersion(queue, async () => ({ ok: false, message, conflict: true }));
    expect(result).toBeNull();
    expect(states.at(-1)).toBe("conflict");
    expect(messages.at(-1)).toBe(message);
    queue.schedule("b");
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).not.toHaveBeenCalled();
  });

  it("returns any other failure of the version save to be shown", async () => {
    const { states, queue } = setup();
    const result = await saveVersion(queue, async () => ({ ok: false, message: "No se pudo guardar la versión." }));
    expect(result).toEqual({ ok: false, message: "No se pudo guardar la versión." });
    expect(states).not.toContain("conflict");
  });
});

describe("createSnapshotSave", () => {
  const doc = { schemaVersion: 1, meta: {}, sections: [] } as unknown as WebDocument;
  const snapshot = (palette: EditorSnapshot["palette"]): EditorSnapshot => ({ document: doc, palette });

  // The document a save stored after reframing uploaded images.
  const adapted = { ...doc, sections: [] } as WebDocument;
  type DocumentResult = WebActionResult<{ version: number; document?: WebDocument }>;
  const reframed = (version: number): DocumentResult => ({ ok: true, message: "", data: { version, document: adapted } });

  function setupSave() {
    const saveDraft = vi.fn(async (version: number): Promise<DocumentResult> => ok(version + 1));
    const changeDesign = vi.fn(async (version: number): Promise<DocumentResult> => ok(version + 1));
    const onReframed = vi.fn();
    let template: "services" | "product" = "services";
    const save = createSnapshotSave(
      { saveDraft, changeDesign },
      { template: "services", palette: "corporate_blue" },
      () => template,
      onReframed,
    );
    return { saveDraft, changeDesign, onReframed, save, setTemplate: (t: typeof template) => (template = t) };
  }

  it("saves the draft while the palette is the saved one", async () => {
    const { saveDraft, changeDesign, save } = setupSave();
    expect(await save(snapshot("corporate_blue"), 4)).toEqual(ok(5));
    expect(saveDraft).toHaveBeenCalledWith(4, doc);
    expect(changeDesign).not.toHaveBeenCalled();
  });

  it("changes the design when the palette differs, then records the new saved palette", async () => {
    const { saveDraft, changeDesign, save } = setupSave();
    await save(snapshot("natural_earth"), 4);
    expect(changeDesign).toHaveBeenCalledWith(4, { template: "services", palette: "natural_earth", document: doc });
    await save(snapshot("natural_earth"), 5);
    expect(saveDraft).toHaveBeenCalledWith(5, doc);
    // Undoing the palette change goes back through the design action.
    await save(snapshot("corporate_blue"), 6);
    expect(changeDesign).toHaveBeenLastCalledWith(6, { template: "services", palette: "corporate_blue", document: doc });
  });

  it("keeps the old saved palette when the design change fails", async () => {
    const { saveDraft, changeDesign, save } = setupSave();
    changeDesign.mockResolvedValueOnce({ ok: false, message: "No se pudo cambiar el diseño." });
    await save(snapshot("natural_earth"), 4);
    await save(snapshot("natural_earth"), 4);
    expect(changeDesign).toHaveBeenCalledTimes(2);
    expect(saveDraft).not.toHaveBeenCalled();
  });

  it("changes the design when the current template differs from the saved one and hands over a reframed document", async () => {
    const { changeDesign, onReframed, save, setTemplate } = setupSave();
    setTemplate("product");
    changeDesign.mockResolvedValueOnce(reframed(5));
    const sent = snapshot("corporate_blue");
    await save(sent, 4);
    expect(changeDesign).toHaveBeenCalledWith(4, { template: "product", palette: "corporate_blue", document: doc });
    expect(onReframed).toHaveBeenCalledExactlyOnceWith(sent.document, adapted);
  });

  it("hands over the document a draft save reframed", async () => {
    const { saveDraft, onReframed, save } = setupSave();
    saveDraft.mockResolvedValueOnce(reframed(5));
    const sent = snapshot("corporate_blue");
    await save(sent, 4);
    expect(onReframed).toHaveBeenCalledExactlyOnceWith(sent.document, adapted);
    // A save that changed nothing hands nothing over.
    await save(sent, 5);
    expect(onReframed).toHaveBeenCalledTimes(1);
  });

  it("hands over nothing for a save without reframing or a failed save", async () => {
    const { changeDesign, onReframed, save, setTemplate } = setupSave();
    await save(snapshot("natural_earth"), 4);
    setTemplate("product");
    changeDesign.mockResolvedValueOnce({ ok: false, message: "No se pudo cambiar el diseño." });
    await save(snapshot("natural_earth"), 5);
    expect(changeDesign).toHaveBeenCalledTimes(2);
    expect(onReframed).not.toHaveBeenCalled();
  });
});
