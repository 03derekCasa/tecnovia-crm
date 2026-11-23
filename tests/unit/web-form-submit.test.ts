import { describe, expect, it, vi } from "vitest";
import { submitLeadForm } from "@/lib/web/form-submit";
import type { WebFormInput } from "@/lib/validations/webForm";

const VALUES: WebFormInput = {
  firstName: "Ana",
  lastName: "García",
  email: "ana@example.com",
  phone: "",
  companyName: "",
  message: "Quiero inscribirme",
  consent: true,
  website: "",
};

const GENERIC = "No se pudo enviar la solicitud. Inténtalo más tarde.";
const LIVE = { kind: "live", slug: "campana-de-otono" } as const;

function respond(status: number, body: unknown) {
  return vi.fn<typeof fetch>(async () => Response.json(body, { status }));
}

describe("submitLeadForm", () => {
  it("returns preview without sending anything", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    await expect(submitLeadForm({ kind: "preview" }, VALUES, fetchMock)).resolves.toEqual({ status: "preview" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("throws for a disabled form", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    await expect(submitLeadForm({ kind: "disabled" }, VALUES, fetchMock)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("posts the values as JSON to the landing endpoint", async () => {
    const fetchMock = respond(200, { success: true, requestId: "r1" });
    await expect(submitLeadForm(LIVE, VALUES, fetchMock)).resolves.toEqual({ status: "sent" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/public/web-forms/campana-de-otono");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Content-Type")).toBe("application/json");
    expect(JSON.parse(String(init?.body))).toEqual(VALUES);
  });

  it("encodes the slug in the path", async () => {
    const fetchMock = respond(200, { success: true });
    await submitLeadForm({ kind: "live", slug: "a/b" }, VALUES, fetchMock);
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/public/web-forms/a%2Fb");
  });

  it("returns the field errors of a 400", async () => {
    const details = { consent: ["Debes aceptar el tratamiento de datos para enviar el formulario."] };
    const fetchMock = respond(400, { error: "Datos no válidos", details });
    await expect(submitLeadForm(LIVE, VALUES, fetchMock)).resolves.toEqual({
      status: "error",
      message: "Datos no válidos",
      fieldErrors: details,
    });
  });

  it("returns the rate limit copy on 429", async () => {
    const fetchMock = respond(429, { error: "x" });
    await expect(submitLeadForm(LIVE, VALUES, fetchMock)).resolves.toEqual({
      status: "error",
      message: "Demasiadas solicitudes. Inténtalo de nuevo en unos minutos.",
    });
  });

  it.each([403, 404, 500])("returns the generic copy on %i", async (status) => {
    const fetchMock = respond(status, { error: "Origen no permitido" });
    await expect(submitLeadForm(LIVE, VALUES, fetchMock)).resolves.toEqual({ status: "error", message: GENERIC });
  });

  it("returns the generic copy when the network fails", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => {
      throw new TypeError("Failed to fetch");
    });
    await expect(submitLeadForm(LIVE, VALUES, fetchMock)).resolves.toEqual({ status: "error", message: GENERIC });
  });
});
