import { describe, expect, it } from "vitest";
import { invoicesLevel, opportunityLevels, orderLevel, quoteLevel } from "@/lib/sales/chain";

const OPP = "22222222-2222-4222-8222-222222222222";
const REQ = "88888888-8888-4888-8888-888888888888";

describe("opportunityLevels", () => {
  it("links request and opportunity when readable", () => {
    expect(opportunityLevels(OPP, { title: "Web nueva", request_id: REQ, request_subject: "Presupuesto web" })).toEqual([
      { label: "Solicitud", state: "linked", documents: [{ number: "Presupuesto web", href: `/requests/${REQ}` }] },
      { label: "Oportunidad", state: "linked", documents: [{ number: "Web nueva", href: `/requests/${REQ}` }] },
    ]);
  });

  it("marks a readable opportunity without request as missing the request", () => {
    const [request, opportunity] = opportunityLevels(OPP, { title: "Manual", request_id: null, request_subject: null });
    expect(request).toEqual({ label: "Solicitud", state: "missing", missingText: "Sin solicitud" });
    expect(opportunity).toMatchObject({ state: "linked", documents: [{ number: "Manual", href: "/opportunities" }] });
  });

  it("shows a linked but unreadable opportunity as present and its request as unavailable", () => {
    expect(opportunityLevels(OPP, null)).toEqual([
      { label: "Solicitud", state: "unavailable" },
      { label: "Oportunidad", state: "present" },
    ]);
  });

  it("marks both as missing when the quote has no opportunity", () => {
    expect(opportunityLevels(null, null).map((l) => l.state)).toEqual(["missing", "missing"]);
  });
});

describe("orderLevel", () => {
  it("links the order with its status or says Sin pedido", () => {
    expect(orderLevel({ id: "o1", number: "SO-2026-0001", status: "CONFIRMED" })).toEqual({
      label: "Pedido",
      state: "linked",
      documents: [{ number: "SO-2026-0001", href: "/sales/orders/o1", status: "CONFIRMED", statusLabel: "Confirmado" }],
    });
    expect(orderLevel(null)).toEqual({ label: "Pedido", state: "missing", missingText: "Sin pedido" });
  });
});

describe("invoicesLevel", () => {
  it("is unavailable without invoice permission, missing when empty", () => {
    expect(invoicesLevel(null)).toEqual({ label: "Facturas", state: "unavailable" });
    expect(invoicesLevel([])).toEqual({ label: "Facturas", state: "missing", missingText: "Sin factura" });
  });

  it("lists every invoice with its effective status", () => {
    const level = invoicesLevel(
      [
        { id: "i1", number: "INV-2026-0001", status: "ISSUED", due_date: "2026-01-01" },
        { id: "i2", number: "INV-2026-0002", status: "PAID", due_date: "2026-01-01" },
      ],
      "2026-02-01",
    );
    expect(level).toEqual({
      label: "Facturas",
      state: "linked",
      documents: [
        { number: "INV-2026-0001", href: "/sales/invoices/i1", status: "OVERDUE", statusLabel: "Vencida" },
        { number: "INV-2026-0002", href: "/sales/invoices/i2", status: "PAID", statusLabel: "Pagada" },
      ],
    });
  });
});

describe("quoteLevel", () => {
  it("links a readable quote and marks an unreadable one as present", () => {
    expect(quoteLevel({ id: "q1", number: "Q-2026-0001" })).toEqual({
      label: "Presupuesto",
      state: "linked",
      documents: [{ number: "Q-2026-0001", href: "/sales/quotes/q1" }],
    });
    expect(quoteLevel(null)).toEqual({ label: "Presupuesto", state: "present" });
  });
});
