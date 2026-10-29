import { describe, expect, it } from "vitest";
import { buildMailto, decisionLabel, proposedActionsLabel } from "@/lib/ai/briefing-view";
import { customerEmailInputSchema, dismissInputSchema, followUpTaskInputSchema, opportunityNoteInputSchema } from "@/lib/validations/ai-actions";
import { addDaysToDate, madridToday } from "@/lib/sales/status";

const firstMessage = (r: { success: boolean; error?: { issues: { message: string }[] } }) => r.error?.issues[0]?.message;

describe("buildMailto", () => {
  it("encodes the subject and body, with CRLF line breaks and accents", () => {
    expect(buildMailto("ana@acme.es", "Factura vencida", "Hola Ana,\nañadimos el importe & más.")).toBe(
      "mailto:ana@acme.es?subject=Factura%20vencida&body=Hola%20Ana%2C%0D%0Aa%C3%B1adimos%20el%20importe%20%26%20m%C3%A1s.",
    );
  });

  it("works without a recipient", () => {
    expect(buildMailto(null, "Asunto", "Cuerpo")).toBe("mailto:?subject=Asunto&body=Cuerpo");
    expect(buildMailto("", "Asunto", "Cuerpo")).toBe("mailto:?subject=Asunto&body=Cuerpo");
  });

  it("keeps an already CRLF body as is and encodes characters that would break the url", () => {
    expect(buildMailto("a+b@x.es?cc=c@y.es", "¿Hola?", "a\r\nb")).toBe("mailto:a%2Bb@x.es%3Fcc%3Dc@y.es?subject=%C2%BFHola%3F&body=a%0D%0Ab");
  });
});

describe("proposedActionsLabel", () => {
  it("pluralises", () => {
    expect(proposedActionsLabel(1)).toBe("1 acción propuesta");
    expect(proposedActionsLabel(3)).toBe("3 acciones propuestas");
  });
});

describe("decisionLabel", () => {
  it("names the status, who decided and when (Madrid time)", () => {
    expect(decisionLabel({ status: "EXECUTED", decided_at: "2026-10-29T08:05:00Z" }, "Ana López")).toBe("Ejecutada · Ana López · 29/10/2026 09:05");
    expect(decisionLabel({ status: "DISMISSED", decided_at: "2026-10-29T08:05:00Z" }, null)).toBe("Descartada · 29/10/2026 09:05");
    expect(decisionLabel({ status: "SUPERSEDED", decided_at: null }, null)).toBe("Sustituida");
  });
});

describe("followUpTaskInputSchema", () => {
  const today = madridToday();

  it("trims the input and defaults empty notes", () => {
    expect(followUpTaskInputSchema.parse({ title: "  Llamar  ", due_date: today })).toEqual({ title: "Llamar", notes: "", due_date: today });
  });

  it("uses the SQL messages for every limit", () => {
    expect(firstMessage(followUpTaskInputSchema.safeParse({ title: " ", due_date: today }))).toBe("El título debe tener entre 1 y 140 caracteres");
    expect(firstMessage(followUpTaskInputSchema.safeParse({ title: "x".repeat(141), due_date: today }))).toBe("El título debe tener entre 1 y 140 caracteres");
    expect(firstMessage(followUpTaskInputSchema.safeParse({ title: "x", notes: "n".repeat(1001), due_date: today }))).toBe(
      "Las notas no pueden superar 1000 caracteres",
    );
    expect(firstMessage(followUpTaskInputSchema.safeParse({ title: "x", due_date: "" }))).toBe("La fecha de la tarea es obligatoria");
    expect(firstMessage(followUpTaskInputSchema.safeParse({ title: "x", due_date: addDaysToDate(today, -1) }))).toBe(
      "La fecha de la tarea no puede ser anterior a hoy",
    );
  });

  it("rejects a malformed date and keys errors by field", () => {
    const r = followUpTaskInputSchema.safeParse({ title: "x", due_date: "2026-02-30" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(["due_date"]);
  });
});

describe("opportunityNoteInputSchema", () => {
  it("requires 1-1000 characters", () => {
    expect(opportunityNoteInputSchema.parse({ note_text: " Llamado " })).toEqual({ note_text: "Llamado" });
    for (const note_text of ["  ", "n".repeat(1001)]) {
      expect(firstMessage(opportunityNoteInputSchema.safeParse({ note_text }))).toBe("La nota debe tener entre 1 y 1000 caracteres");
    }
  });
});

describe("customerEmailInputSchema", () => {
  it("requires a subject of 1-200 and a body of 1-5000 characters", () => {
    expect(customerEmailInputSchema.parse({ subject: "Hola", body: "Cuerpo" })).toEqual({ subject: "Hola", body: "Cuerpo" });
    expect(firstMessage(customerEmailInputSchema.safeParse({ subject: "s".repeat(201), body: "b" }))).toBe("El asunto debe tener entre 1 y 200 caracteres");
    expect(firstMessage(customerEmailInputSchema.safeParse({ subject: "s", body: " " }))).toBe("El cuerpo debe tener entre 1 y 5000 caracteres");
    expect(firstMessage(customerEmailInputSchema.safeParse({ subject: "s", body: "b".repeat(5001) }))).toBe("El cuerpo debe tener entre 1 y 5000 caracteres");
  });
});

describe("dismissInputSchema", () => {
  it("accepts an empty reason and limits it to 400 characters", () => {
    expect(dismissInputSchema.parse({ reason: "  " })).toEqual({ reason: "" });
    expect(dismissInputSchema.parse({})).toEqual({ reason: "" });
    expect(firstMessage(dismissInputSchema.safeParse({ reason: "r".repeat(401) }))).toBe("El motivo no puede superar 400 caracteres");
  });
});
