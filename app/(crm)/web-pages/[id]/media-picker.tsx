"use client";

import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ImageIcon } from "lucide-react";
import { Modal } from "@/components/ui/modal";
import type { WebMediaItem } from "@/lib/services/web/media";
import { createClient } from "@/lib/supabase/client";
import type { MediaRef } from "@/lib/web/document";
import { demoMediaResolver } from "@/lib/web/media/resolver";
import { MEDIA_BUCKET } from "@/lib/web/media/storage-paths";
import { ACCEPTED_IMAGE_TYPES, validateImageFile } from "@/lib/web/media/upload-rules";
import { createMediaUploadAction, finalizeMediaUploadAction, listPageMediaAction } from "../media-actions";

// The images of one landing, shared by every image control of the editor or the settings form: loaded once, and
// grown by each upload.

export type PageMedia = {
  pageId: string;
  /** Newest first; null while loading. */
  items: WebMediaItem[] | null;
  error: string | null;
  add: (item: WebMediaItem) => void;
};

export const PageMediaContext = createContext<PageMedia | null>(null);

export function usePageMedia(): PageMedia {
  const media = useContext(PageMediaContext);
  if (!media) throw new Error("usePageMedia needs a PageMediaProvider.");
  return media;
}

export function PageMediaProvider({ pageId, children }: { pageId: string; children: ReactNode }) {
  const [items, setItems] = useState<WebMediaItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    listPageMediaAction(pageId).then(
      (result) => {
        if (!active) return;
        if (result.ok) setItems(result.data?.items ?? []);
        else setError(result.message);
      },
      () => active && setError("No se pudieron cargar las imágenes."),
    );
    return () => {
      active = false;
    };
  }, [pageId]);
  const add = (item: WebMediaItem) => setItems((current) => [item, ...(current ?? []).filter((i) => i.id !== item.id)]);
  return <PageMediaContext value={{ pageId, items, error, add }}>{children}</PageMediaContext>;
}

/** Thumbnail of a stored reference: the bundled demo file, or the signed thumbnail from the media list. */
export function referenceThumbnail(ref: MediaRef | null | undefined, items: WebMediaItem[] | null): string | null {
  if (ref?.source !== "upload") return demoMediaResolver(ref, "desktop")?.src ?? null;
  return items?.find((item) => item.id === ref.id)?.thumbnailUrl || null;
}

const UPLOAD_FAILED_MESSAGE = "No se pudo subir la imagen.";

export type UploadStage = "Subiendo imagen…" | "Procesando imagen…";

/** Uploads a file straight to Storage with a signed URL, then has the server check and normalise it. The type and size
 * checks here only spare a useless upload: the server decides from the bytes. */
export async function uploadPageImage(
  pageId: string,
  file: File,
  onStage: (stage: UploadStage) => void,
): Promise<{ ok: true; media: WebMediaItem } | { ok: false; message: string }> {
  const invalid = validateImageFile(file);
  if (invalid) return { ok: false, message: invalid };
  try {
    onStage("Subiendo imagen…");
    const upload = await createMediaUploadAction(pageId, { size: file.size });
    if (!upload.ok || !upload.data) return { ok: false, message: upload.message };
    const { path, token } = upload.data;
    const { error } = await createClient()
      .storage.from(MEDIA_BUCKET)
      .uploadToSignedUrl(path, token, file, { contentType: file.type });
    if (error) return { ok: false, message: UPLOAD_FAILED_MESSAGE };
    onStage("Procesando imagen…");
    const result = await finalizeMediaUploadAction(pageId, { path, fileName: file.name });
    if (!result.ok || !result.data) return { ok: false, message: result.message };
    return { ok: true, media: result.data.media };
  } catch {
    return { ok: false, message: UPLOAD_FAILED_MESSAGE };
  }
}

/** Dialog to upload an image or choose one already uploaded to this landing. */
export function MediaPicker({ onChoose, onClose }: { onChoose: (item: WebMediaItem) => void; onClose: () => void }) {
  const { pageId, items, error, add } = usePageMedia();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<UploadStage | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  // Closing the picker during an upload keeps the image in the list but does not go on to frame it.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const upload = async (file: File | undefined) => {
    if (!file || stage) return;
    setUploadError(null);
    const result = await uploadPageImage(pageId, file, setStage);
    if (result.ok) add(result.media);
    if (!open.current) return;
    setStage(null);
    if (input.current) input.current.value = "";
    if (!result.ok) return setUploadError(result.message);
    onChoose(result.media);
  };

  return (
    <Modal
      title="Elegir imagen"
      onClose={onClose}
      icon={<span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><ImageIcon size={18} aria-hidden="true" /></span>}
    >
      <div className="mt-3 space-y-4">
        <div>
          <label htmlFor={inputId} className="crm-label">Subir imagen</label>
          <input
            ref={input}
            id={inputId}
            type="file"
            accept={ACCEPTED_IMAGE_TYPES.join(",")}
            disabled={stage !== null}
            aria-describedby={`${inputId}-help`}
            onChange={(event) => upload(event.target.files?.[0])}
            className="crm-field py-2"
          />
          <p id={`${inputId}-help`} className="crm-help">JPG, PNG o WebP, máximo 10 MB.</p>
          <p role="status" className="crm-help">{stage}</p>
          {uploadError && <p role="alert" className="crm-error">{uploadError}</p>}
        </div>
        <section className="space-y-2">
          <h4 className="crm-label">Imágenes de esta landing</h4>
          {error ? (
            <p role="alert" className="crm-error">{error}</p>
          ) : items === null ? (
            <p className="crm-help">Cargando imágenes…</p>
          ) : items.length === 0 ? (
            <p className="crm-help">Aún no hay imágenes en esta landing.</p>
          ) : (
            <ul className="grid grid-cols-3 gap-2">
              {items.map((item, index) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-label={`Usar ${item.originalName ?? `imagen ${index + 1}`}`}
                    disabled={stage !== null}
                    onClick={() => onChoose(item)}
                    className="block w-full overflow-hidden rounded-lg border border-line-soft bg-card hover:border-line-strong disabled:opacity-50"
                  >
                    {item.thumbnailUrl ? (
                      <img src={item.thumbnailUrl} alt="" className="aspect-square w-full object-cover" />
                    ) : (
                      <span className="grid aspect-square place-items-center text-xs text-muted">Sin vista previa</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </Modal>
  );
}
