"use client";

import { useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { WebMediaItem } from "@/lib/services/web/media";
import type { MediaRef } from "@/lib/web/document";
import type { Crop, ImageRatio } from "@/lib/web/media/variants";
import { ensureVariantAction } from "../../media-actions";
import { MediaPicker, referenceThumbnail, usePageMedia } from "../media-picker";
import { CropDialog } from "./crop-dialog";

/** An image slot's value: the reference and the crop it was framed with. */
export type ImageValue = { media: MediaRef | null; crop: Crop | null };

// Frame of the thumbnail, so it previews the slot's shape.
const ASPECT_CLASS: Record<ImageRatio, string> = {
  "4x3": "aspect-[4/3]",
  "16x9": "aspect-video",
  "1x1": "aspect-square",
  "4x5": "aspect-[4/5]",
  "1.91x1": "aspect-[191/100]",
};

type Step = { kind: "pick" } | { kind: "crop"; item: WebMediaItem; crop: Crop | null } | null;

/**
 * Thumbnail and controls of one image slot. Choosing or uploading an image opens the framing at the slot ratio; the
 * variant is rendered on the server and its reference handed to `onChange` (one change). `children` are extra
 * actions shown next to the buttons.
 */
export function ImagePicker({ ratio, value, removable, disabled, emptyLabel = "Sin imagen", onChange, children }: {
  ratio: ImageRatio;
  value: ImageValue;
  /** The slot may be left without an image. */
  removable: boolean;
  disabled: boolean;
  emptyLabel?: string;
  onChange: (value: ImageValue) => void;
  children?: ReactNode;
}) {
  const { pageId, items } = usePageMedia();
  const [step, setStep] = useState<Step>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const { media } = value;
  const current = media?.source === "upload" ? items?.find((item) => item.id === media.id) : undefined;
  const thumbnail = referenceThumbnail(media, items);
  const frame = `${ASPECT_CLASS[ratio]} w-full rounded-lg border border-line-soft bg-panel`;

  const openCrop = (item: WebMediaItem, crop: Crop | null) => {
    setError(null);
    setStep({ kind: "crop", item, crop });
  };
  const apply = (item: WebMediaItem, crop: Crop | null) =>
    startTransition(async () => {
      setError(null);
      const result = await ensureVariantAction(pageId, { mediaId: item.id, ratio, crop }).catch(() => null);
      if (!result?.ok || !result.data) return setError(result?.message ?? "No se pudo encuadrar la imagen.");
      onChange({ media: result.data.ref, crop });
      setStep(null);
    });

  return (
    <div className="space-y-2">
      {thumbnail ? (
        // Read-only thumbnail of the current image; the alt text field describes it.
        <img src={thumbnail} alt="" className={`${frame} object-cover`} />
      ) : (
        <p className={`${frame} grid place-items-center text-xs text-muted`}>
          {media ? "Vista previa no disponible" : emptyLabel}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" disabled={disabled} onClick={() => setStep({ kind: "pick" })}>
          Cambiar imagen
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled || !current?.sourceUrl}
          onClick={() => current && openCrop(current, value.crop)}
        >
          Ajustar encuadre
        </Button>
        {removable && media && (
          <Button type="button" variant="ghost" size="sm" disabled={disabled} onClick={() => onChange({ media: null, crop: null })}>
            Quitar imagen
          </Button>
        )}
        {children}
      </div>
      {error && step?.kind !== "crop" && <p role="alert" className="crm-error">{error}</p>}
      {/* Without a signed source there is nothing to frame: the image gets the centred framing. */}
      {step?.kind === "pick" && (
        <MediaPicker onChoose={(item) => (item.sourceUrl ? openCrop(item, null) : apply(item, null))} onClose={() => setStep(null)} />
      )}
      {step?.kind === "crop" && (
        <CropDialog
          imageUrl={step.item.sourceUrl}
          ratio={ratio}
          initialCrop={step.crop}
          pending={pending}
          error={error}
          onApply={(crop) => apply(step.item, crop)}
          onCancel={() => setStep(null)}
        />
      )}
    </div>
  );
}
