"use client";

import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { FileUp, LoaderCircle } from "lucide-react";
import {
  discardInvoiceImportAction,
  extractInvoiceImportAction,
  startInvoiceImportAction,
} from "@/app/(crm)/sales/invoices/import/actions";
import { Button } from "@/components/ui/button";
import { validateImportPdf } from "@/lib/sales/invoice-import";
import { createClient } from "@/lib/supabase/client";

const BUCKET = "invoice-imports";
const UPLOAD_FAILED_MESSAGE = "No se pudo subir el PDF.";
const ONE_FILE_MESSAGE = "Suelta un único PDF.";

type Stage = "Subiendo PDF..." | "Leyendo la factura...";

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

/**
 * Invoice PDF import on the invoice list: the whole area (`children`) accepts a dropped PDF, and the button opens the
 * file picker (the keyboard path). Uploads straight to Storage with a signed URL, has the model read it and opens the
 * review page.
 */
export function InvoiceImportDrop({ children }: { children: ReactNode }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage | null>(null);
  const [dragging, setDragging] = useState(false);

  async function importFile(file: File) {
    if (stage) return;
    // Spares a useless upload; the server checks the type, size and the bytes again.
    const invalid = validateImportPdf(file);
    if (invalid) return void toast.error(invalid);

    let importId: string | null = null;
    try {
      setStage("Subiendo PDF...");
      const started = await startInvoiceImportAction({ fileName: file.name, size: file.size, type: file.type });
      if (!started.ok || !started.data) throw new Error(started.message);
      importId = started.data.importId;
      const { error } = await createClient()
        .storage.from(BUCKET)
        .uploadToSignedUrl(started.data.path, started.data.token, file, { contentType: "application/pdf" });
      if (error) {
        // Without its file the import is useless: drop it (best effort) instead of opening an empty review.
        void discardInvoiceImportAction(importId).catch(() => undefined);
        importId = null;
        throw new Error(UPLOAD_FAILED_MESSAGE);
      }

      setStage("Leyendo la factura...");
      const extracted = await extractInvoiceImportAction(importId);
      // The action failing means the import is gone (e.g. not a real PDF): stay here. A failed model read
      // (ok with read false) still opens the review page, whose form is usable by hand.
      if (!extracted.ok) throw new Error(extracted.message);
      if (!extracted.data?.read) toast.error(extracted.message);
    } catch (error) {
      importId = null;
      toast.error(error instanceof Error ? error.message : UPLOAD_FAILED_MESSAGE);
    } finally {
      if (input.current) input.current.value = "";
    }
    // Stays busy until the review page replaces this one.
    if (importId) router.push(`/sales/invoices/import/${importId}`);
    else setStage(null);
  }

  function onDragOver(event: DragEvent<HTMLDivElement>) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = stage ? "none" : "copy";
    if (!stage) setDragging(true);
  }

  function onDragLeave(event: DragEvent<HTMLDivElement>) {
    // Moving over a child fires dragleave on the parent too: only leaving the whole area counts.
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    setDragging(false);
    const files = event.dataTransfer.files;
    if (files.length !== 1) return void toast.error(ONE_FILE_MESSAGE);
    void importFile(files[0]!);
  }

  return (
    <div className="relative space-y-5" onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-line-strong bg-white px-5 py-3.5">
        <p className="flex items-center gap-2 text-xs text-secondary" role="status">
          {stage ? (
            <>
              <LoaderCircle size={14} className="animate-spin" aria-hidden="true" /> {stage}
            </>
          ) : (
            <>
              <FileUp size={14} aria-hidden="true" /> Suelta aquí el PDF de una factura
            </>
          )}
        </p>
        <Button type="button" variant="secondary" size="sm" disabled={stage !== null} aria-busy={stage !== null} onClick={() => input.current?.click()}>
          <FileUp size={14} aria-hidden="true" /> Importar factura PDF
        </Button>
        <input
          ref={input}
          type="file"
          accept="application/pdf"
          aria-label="PDF de la factura"
          tabIndex={-1}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void importFile(file);
          }}
        />
      </div>
      {children}
      {dragging && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center rounded-2xl border-2 border-dashed border-brand-500 bg-brand-50/90" aria-hidden="true">
          <p className="flex items-center gap-2 text-sm font-bold text-brand-700"><FileUp size={18} /> Suelta aquí el PDF de una factura</p>
        </div>
      )}
    </div>
  );
}
