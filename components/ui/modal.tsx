"use client";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

// Shared modal shell (overlay, panel, icon and close button). Moves focus into
// the dialog on open, closes on Esc and returns focus to the element that
// opened it.
export function Modal({ icon, title, onClose, children }: { icon: ReactNode; title: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCloseRef.current();
    }
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      opener?.focus();
    };
  }, []);

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-ink/30 p-4 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-[#D2D1DD] bg-panel p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          {icon}
          <button ref={closeRef} onClick={onClose} className="rounded-lg p-1.5 text-[#8A8996] hover:bg-card hover:text-ink" aria-label="Cerrar"><X size={16} /></button>
        </div>
        <h3 id={titleId} className="mt-4 text-base font-bold text-ink">{title}</h3>
        {children}
      </div>
    </div>
  );
}
