import { describe, expect, it } from "vitest";
import { validateAbsenceInput } from "@/lib/hr/absence-input";

const ok = { type: "VACATION", startDate: "2026-03-02", endDate: "2026-03-03", reason: "Viaje" };

describe("validateAbsenceInput", () => {
  it("accepts valid input", () => {
    expect(validateAbsenceInput(ok)).toBeNull();
    expect(validateAbsenceInput({ ...ok, endDate: ok.startDate, reason: undefined })).toBeNull();
  });
  it("requires both dates", () => {
    expect(validateAbsenceInput({ ...ok, startDate: "" })).toBe("Indica las fechas.");
    expect(validateAbsenceInput({ ...ok, endDate: "" })).toBe("Indica las fechas.");
  });
  it("rejects end before start", () => {
    expect(validateAbsenceInput({ ...ok, endDate: "2026-03-01" })).toBe("La fecha de fin no puede ser anterior a la de inicio.");
  });
  it("limits the reason to 500 characters", () => {
    expect(validateAbsenceInput({ ...ok, reason: "a".repeat(500) })).toBeNull();
    expect(validateAbsenceInput({ ...ok, reason: "a".repeat(501) })).toBe("El motivo no puede superar 500 caracteres.");
  });
  it("rejects unknown types", () => {
    expect(validateAbsenceInput({ ...ok, type: "ABSENT" })).toBe("Tipo de ausencia no válido.");
    expect(validateAbsenceInput({ ...ok, type: "" })).toBe("Tipo de ausencia no válido.");
  });
});
