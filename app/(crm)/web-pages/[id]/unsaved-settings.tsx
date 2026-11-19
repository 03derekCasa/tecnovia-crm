"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

export type SettingsFields = { seoTitle: string; seoDescription: string; privacyUrl: string; slug: string };

/** True when any settings field differs from the saved value. */
export function isSettingsDirty(saved: SettingsFields, current: SettingsFields): boolean {
  return (Object.keys(saved) as (keyof SettingsFields)[]).some((key) => saved[key] !== current[key]);
}

type UnsavedSettings = { dirty: boolean; setDirty: (dirty: boolean) => void };

export const UnsavedSettingsContext = createContext<UnsavedSettings>({ dirty: false, setDirty: () => {} });

/** Shares the settings form's unsaved state with the publish panel. */
export function UnsavedSettingsProvider({ children }: { children: ReactNode }) {
  const [dirty, setDirty] = useState(false);
  return <UnsavedSettingsContext value={{ dirty, setDirty }}>{children}</UnsavedSettingsContext>;
}

export const useUnsavedSettings = () => useContext(UnsavedSettingsContext);
