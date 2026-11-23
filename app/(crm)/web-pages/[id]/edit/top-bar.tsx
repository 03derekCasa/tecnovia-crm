"use client";

import Link from "next/link";
import type { MouseEvent } from "react";
import { clsx } from "clsx";
import { AlertTriangle, ArrowLeft, History, Palette, Redo2, RefreshCw, Save, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SaveState } from "@/lib/web/editor/save-queue";
import { DEVICE_KEYS, DEVICES, deviceSwitchClass, type Device } from "../../devices";

export function saveStateLabel(state: SaveState): string {
  if (typeof state === "object") return `No se ha guardado: ${state.error}`;
  return {
    saved: "Guardado",
    dirty: "Cambios sin guardar",
    saving: "Guardando…",
    conflict: "Guardado automático detenido",
  }[state];
}

/** Plain clicks leave through `onLeave`, which saves pending changes first; modified clicks (new tab) keep the link. */
function leaveOnClick(href: string, onLeave: (href: string) => void) {
  return (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onLeave(href);
  };
}

export function EditorTopBar({
  pageId,
  name,
  saveState,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  device,
  onDevice,
  onDesign,
  onSaveVersion,
  onLeave,
}: {
  pageId: string;
  name: string;
  saveState: SaveState;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  device: Device;
  onDevice: (device: Device) => void;
  /** Opens the template and palette dialog; without it (editing locked) the button is disabled. */
  onDesign?: () => void;
  /** Saves the draft as a version; without it (saving, conflict or editing locked) the button is disabled. */
  onSaveVersion?: () => void;
  /** Goes to `href` once pending changes are saved. */
  onLeave: (href: string) => void;
}) {
  const detailHref = `/web-pages/${pageId}`;
  const historyHref = `/web-pages/${pageId}/history`;
  return (
    <header className="crm-card flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3">
      <Link
        href={detailHref}
        aria-label="Volver a la landing"
        onClick={leaveOnClick(detailHref, onLeave)}
        className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px] text-secondary hover:bg-surface-hover hover:text-ink"
      >
        <ArrowLeft size={16} aria-hidden="true" />
      </Link>
      <div className="min-w-0 flex-1">
        <h2 className="truncate text-sm font-bold text-ink">{name}</h2>
        <p
          role="status"
          className={clsx("truncate text-[11px]", typeof saveState === "object" || saveState === "conflict" ? "font-semibold text-clay-700" : "text-secondary")}
        >
          {saveStateLabel(saveState)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" size="sm" disabled={!canUndo} onClick={onUndo} title="Ctrl+Z">
          <Undo2 size={14} aria-hidden="true" /> Deshacer
        </Button>
        <Button type="button" variant="secondary" size="sm" disabled={!canRedo} onClick={onRedo} title="Ctrl+Mayús+Z">
          <Redo2 size={14} aria-hidden="true" /> Rehacer
        </Button>
        <div role="group" aria-label="Dispositivo" className="flex flex-wrap gap-2">
          {DEVICE_KEYS.map((key) => {
            const { label, icon: Icon } = DEVICES[key];
            return (
              <button key={key} type="button" aria-pressed={key === device} onClick={() => onDevice(key)} className={deviceSwitchClass(key === device)}>
                <Icon size={14} aria-hidden="true" /> {label}
              </button>
            );
          })}
        </div>
        <Button type="button" variant="secondary" size="sm" disabled={!onDesign} onClick={onDesign}>
          <Palette size={14} aria-hidden="true" /> Plantilla y paleta
        </Button>
        <Button type="button" variant="secondary" size="sm" disabled={!onSaveVersion} onClick={onSaveVersion}>
          <Save size={14} aria-hidden="true" /> Guardar versión
        </Button>
        <Link
          href={historyHref}
          onClick={leaveOnClick(historyHref, onLeave)}
          className="inline-flex min-h-9 items-center justify-center gap-2 rounded-[10px] border border-line-strong bg-white px-3 text-xs font-semibold text-secondary hover:bg-card hover:text-ink"
        >
          <History size={14} aria-hidden="true" /> Historial
        </Link>
      </div>
    </header>
  );
}

/** Shown when another editor saved first: autosave has stopped until the page is reloaded. */
export function ConflictBanner({ message, reloading, onReload }: { message: string; reloading: boolean; onReload: () => void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-clay-100 bg-clay-50 px-4 py-3">
      <AlertTriangle size={16} aria-hidden="true" className="shrink-0 text-clay-700" />
      <p className="min-w-0 flex-1 text-xs font-semibold text-clay-700">{message}</p>
      <Button type="button" variant="secondary" size="sm" disabled={reloading} onClick={onReload}>
        <RefreshCw size={14} aria-hidden="true" /> Recargar
      </Button>
    </div>
  );
}
