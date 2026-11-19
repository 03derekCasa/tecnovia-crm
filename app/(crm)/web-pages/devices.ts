import { clsx } from "clsx";
import { Monitor, Smartphone, Tablet } from "lucide-react";

// Real viewport widths of the preview; desktop is shown scaled down to fit the CRM content area.
export const DEVICES = {
  desktop: { label: "Escritorio", icon: Monitor, width: 1280, height: 900, scale: 0.7 },
  tablet: { label: "Tableta", icon: Tablet, width: 768, height: 900, scale: 1 },
  mobile: { label: "Móvil", icon: Smartphone, width: 390, height: 800, scale: 1 },
} as const;
export type Device = keyof typeof DEVICES;
export const DEVICE_KEYS = Object.keys(DEVICES) as Device[];

/** Style of a device switch (link or button), dark when it is the current device. */
export const deviceSwitchClass = (active: boolean) =>
  clsx(
    "inline-flex min-h-9 items-center gap-2 rounded-[10px] px-3 text-xs font-semibold",
    active ? "bg-ink text-white" : "border border-line-strong bg-white text-secondary hover:bg-card hover:text-ink",
  );
