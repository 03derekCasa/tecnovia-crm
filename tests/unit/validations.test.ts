import { describe, expect, it } from "vitest";
import { z } from "zod";
import { LOGO_SIZE_MESSAGE, LOGO_TYPE_MESSAGE, MAX_LOGO_BYTES, validateLogoFile } from "@/lib/sales/logo";
import { companySchema } from "@/lib/validations/company";
import { contactSchema } from "@/lib/validations/contact";
import { publicRequestSchema } from "@/lib/validations/publicRequest";
import { webFormSchema } from "@/lib/validations/webForm";
import {
  companySettingsSchema,
  invoiceFromOrderSchema,
  invoiceImportSchema,
  paymentSchema,
  productSchema,
  quoteSchema,
  reasonSchema,
} from "@/lib/validations/sales";

const uuid = "0b0e7a3c-5c1f-4a53-9a6e-8c1f3d2b4a10";
const line = { description: "Servicio", quantity: "1,5", unitPrice: "10", discountPercent: "0", taxRate: "21" };

describe("paymentSchema", () => {
  const base = { invoiceId: uuid, method: "CASH" as const };

  it.each(["0", "-5", "10,555", "abc"])("rejects amount %s", (amount) => {
    expect(paymentSchema.safeParse({ ...base, amount }).success).toBe(false);
  });

  it("rejects a non-uuid requestId", () => {
    expect(paymentSchema.safeParse({ ...base, amount: "10", requestId: "nope" }).success).toBe(false);
  });

  it("accepts Spanish format and normalises it", () => {
    const parsed = paymentSchema.safeParse({ ...base, amount: "10,55", requestId: uuid });
    expect(parsed.success && parsed.data.amount).toBe("10.55");
  });
});

describe("quoteSchema", () => {
  it("requires a contact or a company", () => {
    const result = quoteSchema.safeParse({ lines: [line] });
    expect(result.success).toBe(false);
    expect(quoteSchema.safeParse({ companyId: uuid, lines: [line] }).success).toBe(true);
  });

  it("allows a draft without lines and rejects a non-uuid requestId", () => {
    expect(quoteSchema.safeParse({ contactId: uuid, lines: [] }).success).toBe(true);
    expect(quoteSchema.safeParse({ contactId: uuid, requestId: "nope", lines: [] }).success).toBe(false);
  });

  it("limits quantity to 3 decimals", () => {
    expect(quoteSchema.safeParse({ contactId: uuid, lines: [{ ...line, quantity: "1,2345" }] }).success).toBe(false);
  });

  it("accepts an optional requestId", () => {
    const parsed = quoteSchema.safeParse({ contactId: uuid, requestId: uuid, lines: [line] });
    expect(parsed.success && parsed.data.lines[0]!.quantity).toBe("1.5");
  });
});

describe("productSchema", () => {
  it("treats an empty cost as null", () => {
    const parsed = productSchema.safeParse({ name: "Cable", salePrice: "9,99", costPrice: "", taxRate: "21" });
    expect(parsed.success && parsed.data.costPrice).toBeNull();
  });
});

const settingsBase = {
  tradeName: "Tecnovia",
  quoteValidityDays: "30",
  invoiceDueDays: "30",
  defaultTaxRate: "21",
  quotePrefix: "Q",
  orderPrefix: "SO",
  invoicePrefix: "INV",
};
const publicBase = { firstName: "Ana", email: "a@b.com", subject: "Hola", message: "Texto" };

describe("companySettingsSchema", () => {
  it("validates prefixes and ranges", () => {
    expect(companySettingsSchema.safeParse(settingsBase).success).toBe(true);
    expect(companySettingsSchema.safeParse({ ...settingsBase, quotePrefix: "q-1" }).success).toBe(false);
    expect(companySettingsSchema.safeParse({ ...settingsBase, invoiceDueDays: "366" }).success).toBe(false);
    expect(companySettingsSchema.safeParse({ ...settingsBase, defaultTaxRate: "101" }).success).toBe(false);
  });

  it("rejects lowercase prefixes and accepts a single letter", () => {
    expect(companySettingsSchema.safeParse({ ...settingsBase, quotePrefix: "q-" }).success).toBe(false);
    expect(companySettingsSchema.safeParse({ ...settingsBase, quotePrefix: "Q" }).success).toBe(true);
  });

  it.each(["-1", "0"])("rejects quote validity %s days", (days) => {
    expect(companySettingsSchema.safeParse({ ...settingsBase, quoteValidityDays: days }).success).toBe(false);
  });

  it("requires a trade name", () => {
    expect(companySettingsSchema.safeParse({ ...settingsBase, tradeName: " " }).success).toBe(false);
  });
});

describe("invoiceFromOrderSchema", () => {
  const lineId = "7d1c0f3a-2b4e-4c6d-8e9f-0a1b2c3d4e5f";
  const base = { orderId: uuid, requestId: uuid, issueDate: "2026-10-28", dueDate: "2026-11-27" };

  it("drops zero quantities and normalises the rest", () => {
    const parsed = invoiceFromOrderSchema.safeParse({
      ...base,
      lines: [{ orderLineId: lineId, quantity: "0" }, { orderLineId: uuid, quantity: "1,5" }],
    });
    expect(parsed.success && parsed.data.lines).toEqual([{ orderLineId: uuid, quantity: "1.5" }]);
  });

  it("rejects an invoice where every quantity is zero, on the lines field", () => {
    const parsed = invoiceFromOrderSchema.safeParse({ ...base, lines: [{ orderLineId: lineId, quantity: "0,000" }] });
    expect(parsed.success).toBe(false);
    expect(!parsed.success && parsed.error.issues[0]!.path).toEqual(["lines"]);
  });

  it.each(["-1", "1,2345", "abc"])("rejects quantity %s on its own line", (quantity) => {
    const parsed = invoiceFromOrderSchema.safeParse({
      ...base,
      lines: [{ orderLineId: lineId, quantity: "1" }, { orderLineId: uuid, quantity }],
    });
    expect(!parsed.success && parsed.error.issues[0]!.path).toEqual(["lines", 1, "quantity"]);
  });

  it("requires both dates and a due date not before the issue date", () => {
    const lines = [{ orderLineId: lineId, quantity: "1" }];
    expect(invoiceFromOrderSchema.safeParse({ ...base, lines, issueDate: "" }).success).toBe(false);
    const early = invoiceFromOrderSchema.safeParse({ ...base, lines, dueDate: "2026-10-27" });
    expect(!early.success && early.error.issues[0]!.path).toEqual(["dueDate"]);
    expect(invoiceFromOrderSchema.safeParse({ ...base, lines, dueDate: base.issueDate }).success).toBe(true);
  });

  it("rejects a non-uuid requestId", () => {
    expect(invoiceFromOrderSchema.safeParse({ ...base, requestId: "nope", lines: [{ orderLineId: lineId, quantity: "1" }] }).success).toBe(false);
  });
});

describe("invoiceImportSchema", () => {
  const base = {
    importId: uuid,
    number: " F-17 ",
    issueDate: "2026-11-02",
    dueDate: "2026-12-02",
    customerName: "Acme SL",
    lines: [line],
    alreadyPaid: false,
  };
  const paths = (input: unknown) => {
    const parsed = invoiceImportSchema.safeParse(input);
    return parsed.success ? [] : parsed.error.issues.map((i) => [i.path.join("."), i.message]);
  };

  it("accepts a reviewed invoice and normalises it", () => {
    const parsed = invoiceImportSchema.parse(base);
    expect(parsed).toMatchObject({ number: "F-17", contactId: "", paymentMethod: "", lines: [{ quantity: "1.5" }] });
  });

  it("already paid needs date and method", () => {
    expect(paths({ ...base, alreadyPaid: true })).toEqual([
      ["paymentDate", "Indica la fecha de cobro"],
      ["paymentMethod", "Indica el método de cobro"],
    ]);
    expect(paths({ ...base, alreadyPaid: true, paymentDate: "2026-11-03", paymentMethod: "CASH" })).toEqual([]);
  });

  it("due date before issue", () => {
    expect(paths({ ...base, dueDate: "2026-11-01" })).toEqual([["dueDate", "El vencimiento no puede ser anterior a la emisión"]]);
  });

  it("needs a customer", () => {
    expect(paths({ ...base, customerName: " " })).toEqual([["customerName", "Indica el cliente"]]);
    expect(paths({ ...base, customerName: "", companyId: uuid })).toEqual([]);
  });

  it("needs at least one line and a number", () => {
    expect(paths({ ...base, lines: [] })).toEqual([["lines", "Añade al menos una línea"]]);
    expect(paths({ ...base, number: " " })).toEqual([["number", "Obligatorio"]]);
  });
});

describe("reasonSchema", () => {
  it("requires a trimmed, non-empty reason", () => {
    expect(reasonSchema.safeParse("   ").success).toBe(false);
    expect(reasonSchema.safeParse("x".repeat(501)).success).toBe(false);
    const parsed = reasonSchema.safeParse("  Duplicada ");
    expect(parsed.success && parsed.data).toBe("Duplicada");
  });
});

describe("validateLogoFile", () => {
  it("accepts PNG and JPG up to 1 MB only", () => {
    expect(validateLogoFile({ type: "image/png", size: MAX_LOGO_BYTES })).toBeNull();
    expect(validateLogoFile({ type: "image/jpeg", size: 1000 })).toBeNull();
    // The PDFs cannot embed WebP.
    expect(validateLogoFile({ type: "image/webp", size: 1000 })).toBe(LOGO_TYPE_MESSAGE);
    expect(LOGO_TYPE_MESSAGE).toBe("El logo debe ser una imagen PNG o JPG.");
    expect(validateLogoFile({ type: "image/png", size: MAX_LOGO_BYTES + 1 })).toBe(LOGO_SIZE_MESSAGE);
  });
});

describe("email fields", () => {
  it('company email accepts "" and rejects "bad"', () => {
    expect(companySchema.safeParse({ name: "Acme", email: "" }).success).toBe(true);
    const bad = companySchema.safeParse({ name: "Acme", email: "bad" });
    expect(bad.success).toBe(false);
    expect(!bad.success && bad.error.issues[0]!.message).toBe("Email no válido");
  });

  it("trims surrounding spaces before validating the email", () => {
    const spaced = " a@b.com ";
    const company = companySchema.safeParse({ name: "Acme", email: spaced });
    expect(company.success && company.data.email).toBe("a@b.com");
    const contact = contactSchema.safeParse({ firstName: "Ana", email: spaced });
    expect(contact.success && contact.data.email).toBe("a@b.com");
    const quote = quoteSchema.safeParse({ contactId: uuid, customerEmail: spaced, lines: [] });
    expect(quote.success && quote.data.customerEmail).toBe("a@b.com");
    const settings = companySettingsSchema.safeParse({ ...settingsBase, email: spaced });
    expect(settings.success && settings.data.email).toBe("a@b.com");
    const publicRequest = publicRequestSchema.safeParse({ ...publicBase, email: spaced });
    expect(publicRequest.success && publicRequest.data.email).toBe("a@b.com");
  });

  it("contact companyId accepts null, a uuid and omission but rejects other text", () => {
    const base = { firstName: "Ana", email: "a@b.com" };
    expect(contactSchema.safeParse({ ...base, companyId: null }).success).toBe(true);
    expect(contactSchema.safeParse({ ...base, companyId: uuid }).success).toBe(true);
    expect(contactSchema.safeParse(base).success).toBe(true);
    expect(contactSchema.safeParse({ ...base, companyId: "nope" }).success).toBe(false);
  });
});

describe("schema defaults and coercion", () => {
  it('quote fills customerEmail with "" when missing', () => {
    const parsed = quoteSchema.safeParse({ contactId: uuid, lines: [] });
    expect(parsed.success && parsed.data.customerEmail).toBe("");
  });

  it("quote rejects a malformed customerEmail", () => {
    const parsed = quoteSchema.safeParse({ contactId: uuid, customerEmail: "bad", lines: [] });
    expect(!parsed.success && parsed.error.issues[0]!.message).toBe("Email no válido");
  });

  it("quote reports an invalid optional uuid with its message", () => {
    const parsed = quoteSchema.safeParse({ contactId: "nope", lines: [] });
    expect(!parsed.success && parsed.error.issues.map((i) => i.message)).toContain("Valor no válido");
  });

  it("settings coerces day counts", () => {
    const parsed = companySettingsSchema.safeParse({ ...settingsBase, quoteValidityDays: "30", invoiceDueDays: "0" });
    expect(parsed.success && [parsed.data.quoteValidityDays, parsed.data.invoiceDueDays]).toEqual([30, 0]);
    const fractional = companySettingsSchema.safeParse({ ...settingsBase, quoteValidityDays: "1.5" });
    expect(!fractional.success && fractional.error.issues[0]!.message).toBe("Debe ser un número entero");
  });

  it("settings fills missing optional text and email with empty strings", () => {
    const parsed = companySettingsSchema.safeParse(settingsBase);
    expect(parsed.success && [parsed.data.email, parsed.data.legalName]).toEqual(["", ""]);
  });
});

describe("publicRequestSchema", () => {
  it("flattened errors keep the field shape", () => {
    const error = publicRequestSchema.safeParse({}).error!;
    const { fieldErrors } = z.flattenError(error);
    expect(Object.keys(fieldErrors).sort()).toEqual(["email", "firstName", "message", "subject"]);
    expect(fieldErrors.email).toEqual(["El email es obligatorio"]);
  });

  it("uses the required message for an empty email and the format message for a bad one", () => {
    const empty = publicRequestSchema.safeParse({ ...publicBase, email: "" });
    expect(!empty.success && z.flattenError(empty.error).fieldErrors.email).toEqual(["El email es obligatorio"]);
    const bad = publicRequestSchema.safeParse({ ...publicBase, email: "bad" });
    expect(!bad.success && z.flattenError(bad.error).fieldErrors.email).toEqual(["Email no válido"]);
  });

  it("fills omitted optional fields with empty strings", () => {
    const parsed = publicRequestSchema.safeParse(publicBase);
    expect(parsed.success && [parsed.data.lastName, parsed.data.phone, parsed.data.website]).toEqual(["", "", ""]);
  });
});

describe("webFormSchema", () => {
  const webBase = { firstName: "Ana", lastName: "Pérez", email: "a@b.com", message: "Texto", consent: true };
  const errorsFor = (body: unknown) => {
    const parsed = webFormSchema.safeParse(body);
    return parsed.success ? null : z.flattenError(parsed.error).fieldErrors;
  };

  it("parses a valid body without subject and defaults the optional fields", () => {
    const parsed = webFormSchema.safeParse(webBase);
    expect(parsed.success && [parsed.data.phone, parsed.data.companyName, parsed.data.website]).toEqual(["", "", ""]);
  });

  it("requires consent to be true", () => {
    const message = ["Debes aceptar el tratamiento de datos para enviar el formulario."];
    expect(errorsFor({ ...webBase, consent: false })?.consent).toEqual(message);
    const { consent: _consent, ...withoutConsent } = webBase;
    expect(errorsFor(withoutConsent)?.consent).toEqual(message);
  });

  it("requires the last name", () => {
    expect(errorsFor({ ...webBase, lastName: "  " })?.lastName).toEqual(["Los apellidos son obligatorios"]);
  });
});
