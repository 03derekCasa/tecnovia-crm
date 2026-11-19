import { DEVICES, type Device } from "../../devices";
import { ScaledFrame } from "../../scaled-frame";

/** Stored draft at `version` (a new version reloads the frame), scrolled to the selected section's anchor. */
export function draftPreviewSrc(pageId: string, version: number, anchor: string | null): string {
  return `/web-render/draft/${pageId}?v=${version}${anchor ? `#${anchor}` : ""}`;
}

export function PreviewPane({ pageId, version, anchor, device }: { pageId: string; version: number; anchor: string | null; device: Device }) {
  const frame = DEVICES[device];
  return (
    <div className="min-w-0 overflow-auto">
      <ScaledFrame
        src={draftPreviewSrc(pageId, version, anchor)}
        title={`Vista previa del borrador en ${frame.label.toLowerCase()}`}
        width={frame.width}
        height={frame.height}
        scale={frame.scale}
        className="mx-auto"
      />
    </div>
  );
}
