"use client";

import { useId, useState } from "react";
import Cropper from "react-easy-crop";
import { Crop as CropIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  cropFromPercentages,
  cropToPercentages,
  RATIO_VALUES,
  type Crop,
  type ImageRatio,
  type PercentArea,
} from "@/lib/web/media/variants";

const MIN_ZOOM = 1;
const MAX_ZOOM = 3;

/** Frames an image at the slot ratio: drag (or arrow keys on the frame) to move, the Zoom slider to enlarge. */
export function CropDialog({ imageUrl, ratio, initialCrop, pending, error, onApply, onCancel }: {
  /** Signed URL of the normalised source: the crop is a fraction of it. */
  imageUrl: string;
  ratio: ImageRatio;
  /** Crop to reopen; null starts centred. */
  initialCrop: Crop | null;
  pending: boolean;
  error: string | null;
  onApply: (crop: Crop) => void;
  onCancel: () => void;
}) {
  const zoomId = useId();
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [zoom, setZoom] = useState(MIN_ZOOM);
  const [area, setArea] = useState<PercentArea | null>(null);

  return (
    <Modal
      title="Ajustar encuadre"
      onClose={onCancel}
      icon={<span className="grid h-10 w-10 place-items-center rounded-xl bg-brand-50 text-brand-700"><CropIcon size={18} aria-hidden="true" /></span>}
    >
      <div className="mt-3 space-y-3">
        <p className="crm-help">Arrastra la imagen o usa las flechas del teclado sobre el encuadre para moverla.</p>
        <div className="relative h-64 overflow-hidden rounded-xl bg-ink">
          <Cropper
            image={imageUrl}
            aspect={RATIO_VALUES[ratio]}
            crop={position}
            zoom={zoom}
            minZoom={MIN_ZOOM}
            maxZoom={MAX_ZOOM}
            initialCroppedAreaPercentages={initialCrop ? cropToPercentages(initialCrop) : undefined}
            onCropChange={setPosition}
            onZoomChange={setZoom}
            onCropComplete={(croppedArea) => setArea(croppedArea)}
            cropperProps={{ "aria-label": "Encuadre" }}
          />
        </div>
        <div>
          <label htmlFor={zoomId} className="crm-label">Zoom</label>
          <input
            id={zoomId}
            type="range"
            min={MIN_ZOOM}
            max={MAX_ZOOM}
            step={0.01}
            value={zoom}
            onChange={(event) => setZoom(Number(event.target.value))}
            className="w-full"
          />
        </div>
        {error && <p role="alert" className="crm-error">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" size="sm" onClick={onCancel}>Cancelar</Button>
          <Button type="button" size="sm" disabled={pending || !area} onClick={() => area && onApply(cropFromPercentages(area))}>
            {pending ? "Aplicando…" : "Aplicar encuadre"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
