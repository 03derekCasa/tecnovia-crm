"use client";

import { useEffect, useRef } from "react";
import { Pencil, X } from "lucide-react";

export function PayrollEditDialog({
  employeeName,
  children,
}: {
  employeeName: string;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const closeOnBackdrop = (event: MouseEvent) => {
      if (event.target === dialog) dialog.close();
    };
    dialog.addEventListener("click", closeOnBackdrop);
    return () => dialog.removeEventListener("click", closeOnBackdrop);
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={() => dialogRef.current?.showModal()}
        className="inline-grid h-8 w-8 place-items-center rounded-lg bg-[#F4F4F8] text-[#55545F] transition hover:bg-brand-50 hover:text-brand-700"
        title={`Editar nómina de ${employeeName}`}
        aria-label={`Editar nómina de ${employeeName}`}
      >
        <Pencil size={13} />
      </button>

      <dialog
        ref={dialogRef}
        className="w-[min(92vw,560px)] rounded-2xl border border-[#D2D1DD] bg-white p-0 text-left shadow-2xl backdrop:bg-[#111116]/30"
      >
        <div className="flex max-h-[88vh] flex-col overflow-hidden rounded-2xl">
          <div className="flex items-start justify-between gap-4 border-b border-[#E3E2EC] px-5 py-4">
            <div>
              <p className="crm-kicker">Nóminas</p>
              <h3 className="mt-1 text-sm font-bold text-[#111116]">Editar nómina</h3>
              <p className="mt-1 text-[10px] text-[#8A8996]">{employeeName}</p>
            </div>
            <button
              type="button"
              onClick={() => dialogRef.current?.close()}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#F4F4F8] text-[#55545F] hover:bg-[#E9E8F0] hover:text-[#111116]"
              aria-label="Cerrar edición"
            >
              <X size={15} />
            </button>
          </div>
          <div className="overflow-y-auto p-5 sm:p-6">{children}</div>
        </div>
      </dialog>
    </>
  );
}
