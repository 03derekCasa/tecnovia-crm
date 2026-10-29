"use client";

import { useState } from "react";
import { toast } from "sonner";
import {
  addOpportunityNoteAction,
  createFollowUpTaskAction,
  dismissAiActionAction,
  markEmailPreparedAction,
} from "@/app/(crm)/sales/ai-briefing/actions";
import { useSalesMutation } from "@/components/sales/use-sales-mutation";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { buildMailto } from "@/lib/ai/briefing-view";
import { DISMISS_REASON_MAX } from "@/lib/validations/ai-actions";

type Errors = Record<string, string>;

/** Label, control and error of one field; ids are scoped by the proposal id. */
function Field({ id, name, label, required, errors, children }: {
  id: string;
  name: string;
  label: string;
  required?: boolean;
  errors: Errors;
  children: (props: { id: string; name: string; "aria-invalid"?: true; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const fieldId = `action-${id}-${name}`;
  const error = errors[name];
  return (
    <div>
      <label htmlFor={fieldId} className={`crm-label${required ? " crm-label-required" : ""}`}>{label}</label>
      {children({ id: fieldId, name, "aria-invalid": error ? true : undefined, "aria-describedby": error ? `${fieldId}-error` : undefined })}
      {error && <p id={`${fieldId}-error`} className="crm-error">{error}</p>}
    </div>
  );
}

const text = (form: FormData, name: string) => String(form.get(name) ?? "");

// Uncontrolled fields submitted through onSubmit (not action=), so React 19 does not reset them on a validation error.

export function TaskForm({ id, title, defaultDueDate, today }: { id: string; title: string; defaultDueDate: string; today: string }) {
  const { pending, run } = useSalesMutation();
  const [errors, setErrors] = useState<Errors>({});

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setErrors({});
    run(() => createFollowUpTaskAction(id, { title: text(form, "title"), due_date: text(form, "due_date"), notes: text(form, "notes") }), { onFieldErrors: setErrors });
  }

  return (
    <form onSubmit={onSubmit} className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
      <div className="md:col-span-2">
        <Field id={id} name="title" label="Título" required errors={errors}>
          {(props) => <input {...props} required maxLength={140} defaultValue={title} disabled={pending} className="crm-field" />}
        </Field>
      </div>
      <Field id={id} name="due_date" label="Fecha" required errors={errors}>
        {(props) => <input {...props} type="date" required min={today} defaultValue={defaultDueDate} disabled={pending} className="crm-field" />}
      </Field>
      <div className="md:col-span-3">
        <Field id={id} name="notes" label="Notas" errors={errors}>
          {(props) => <textarea {...props} rows={2} maxLength={1000} disabled={pending} className="crm-field" />}
        </Field>
      </div>
      <div className="md:col-span-3">
        <Button type="submit" size="sm" disabled={pending} aria-busy={pending}>{pending ? "Creando tarea…" : "Crear tarea"}</Button>
      </div>
    </form>
  );
}

export function NoteForm({ id, noteText }: { id: string; noteText: string }) {
  const { pending, run } = useSalesMutation();
  const [errors, setErrors] = useState<Errors>({});

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setErrors({});
    run(() => addOpportunityNoteAction(id, { note_text: text(form, "note_text") }), { onFieldErrors: setErrors });
  }

  return (
    <form onSubmit={onSubmit} className="mt-3 space-y-3">
      <Field id={id} name="note_text" label="Nota" required errors={errors}>
        {(props) => <textarea {...props} rows={3} required maxLength={1000} defaultValue={noteText} disabled={pending} className="crm-field" />}
      </Field>
      <Button type="submit" size="sm" disabled={pending} aria-busy={pending}>{pending ? "Añadiendo nota…" : "Añadir nota"}</Button>
    </form>
  );
}

const linkButton = "inline-flex min-h-9 items-center justify-center gap-2 rounded-[10px] border border-[#D2D1DD] bg-white px-3 text-xs font-semibold text-[#55545F] hover:bg-[#F4F4F8] hover:text-[#111116]";

export function EmailForm({ id, recipient, draft }: { id: string; recipient: string | null; draft: { subject: string; body: string } | null }) {
  const { pending, run } = useSalesMutation();
  const [errors, setErrors] = useState<Errors>({});
  // Controlled: the mailto link and the copy button use what is typed.
  const [subject, setSubject] = useState(draft?.subject ?? "");
  const [body, setBody] = useState(draft?.body ?? "");
  const [prepared, setPrepared] = useState(draft !== null);

  const prepare = () =>
    run(async () => {
      const res = await fetch(`/api/ai/actions/${id}/email-draft`, { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { subject?: string; body?: string; error?: string };
      if (!res.ok || data.subject === undefined || data.body === undefined) {
        return { ok: false, message: data.error ?? "No se pudo preparar el borrador." };
      }
      setSubject(data.subject);
      setBody(data.body);
      setPrepared(true);
      return { ok: true, message: "Borrador preparado" };
    });

  async function copy() {
    try {
      await navigator.clipboard.writeText(`${subject}\n\n${body}`);
      toast.success("Correo copiado");
    } catch {
      toast.error("No se pudo copiar el correo.");
    }
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrors({});
    run(() => markEmailPreparedAction(id, { subject, body }), { onFieldErrors: setErrors });
  }

  if (!prepared) {
    return (
      <div className="mt-3">
        <Button type="button" size="sm" disabled={pending} aria-busy={pending} onClick={prepare}>
          {pending ? "Preparando borrador…" : "Preparar borrador"}
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="mt-3 space-y-3">
      <p className="text-[11px] text-[#55545F]">{recipient ? `Para: ${recipient}` : "Sin correo del cliente: añade el destinatario en tu correo."}</p>
      <Field id={id} name="subject" label="Asunto" required errors={errors}>
        {(props) => <input {...props} required maxLength={200} value={subject} onChange={(e) => setSubject(e.target.value)} disabled={pending} className="crm-field" />}
      </Field>
      <Field id={id} name="body" label="Cuerpo" required errors={errors}>
        {(props) => <textarea {...props} rows={8} required maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} disabled={pending} className="crm-field" />}
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <a href={buildMailto(recipient, subject, body)} className={linkButton}>Abrir en mi correo</a>
        <Button type="button" size="sm" variant="secondary" onClick={copy}>Copiar</Button>
        <Button type="submit" size="sm" disabled={pending} aria-busy={pending}>{pending ? "Guardando…" : "Marcar como preparado"}</Button>
      </div>
    </form>
  );
}

export function DismissButton({ id }: { id: string }) {
  const { pending, run } = useSalesMutation();
  return (
    <ConfirmDialog
      trigger={<Button type="button" size="sm" variant="ghost" disabled={pending}>Descartar</Button>}
      title="Descartar acción"
      description="La acción no se ejecutará. Queda registrada como descartada."
      confirmLabel="Descartar"
      reasonLabel="Motivo"
      reasonMaxLength={DISMISS_REASON_MAX}
      onConfirm={(reason) => run(() => dismissAiActionAction(id, reason))}
    />
  );
}
