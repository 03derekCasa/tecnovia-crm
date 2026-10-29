import { describe, expect, it } from "vitest";
import {
  formatZodIssues,
  modelBriefingSchema,
  parseModelJson,
  resolveRefs,
  type RefTarget,
} from "@/lib/ai/schemas";

const ID = "11111111-1111-1111-1111-111111111111";
const priority = {
  priority: "HIGH",
  type: "OVERDUE_INVOICE",
  title: "Cobrar factura",
  description: "Vencida hace 5 dias",
  suggested_action: "Llamar al cliente",
  ref: `invoice:${ID}`,
};
const valid = { headline: "Hoy", summary: "Resumen", priorities: [priority] };

describe("modelBriefingSchema", () => {
  it("accepts a valid briefing", () => {
    expect(modelBriefingSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects unknown priority", () => {
    const bad = { ...valid, priorities: [{ ...priority, priority: "URGENT" }] };
    expect(modelBriefingSchema.safeParse(bad).success).toBe(false);
  });

  it("caps arrays (9 priorities fails)", () => {
    const bad = { ...valid, priorities: Array.from({ length: 9 }, () => priority) };
    expect(modelBriefingSchema.safeParse(bad).success).toBe(false);
  });

  it("defaults missing arrays to []", () => {
    const parsed = modelBriefingSchema.parse({ headline: "a", summary: "b" });
    expect(parsed).toMatchObject({ priorities: [], opportunities: [], wins: [], risks: [], changes: [] });
  });

  it("validates changes and caps them at 5", () => {
    const change = { title: "Vencido sube", description: "De 800,00 € a 1.200,00 €" };
    expect(modelBriefingSchema.parse({ ...valid, changes: [change] }).changes).toEqual([{ ...change, ref: null }]);
    expect(modelBriefingSchema.safeParse({ ...valid, changes: Array.from({ length: 6 }, () => change) }).success).toBe(false);
    expect(modelBriefingSchema.safeParse({ ...valid, changes: [{ ...change, title: "" }] }).success).toBe(false);
  });
});

describe("proposed_actions", () => {
  const action = { type: "FOLLOWUP_TASK", title: "Llamar", reason: "Factura vencida", ref: `invoice:${ID}` };
  const parse = (actions: unknown[]) => modelBriefingSchema.safeParse({ ...valid, proposed_actions: actions });

  it("defaults to [] and applies due_in_days 3", () => {
    expect(modelBriefingSchema.parse(valid).proposed_actions).toEqual([]);
    expect(modelBriefingSchema.parse({ ...valid, proposed_actions: [action] }).proposed_actions[0]?.due_in_days).toBe(3);
  });

  it("accepts the three types", () => {
    const actions = [
      action,
      { ...action, type: "OPPORTUNITY_NOTE", note_text: "Nota", ref: "opportunity:o1" },
      { ...action, type: "CUSTOMER_EMAIL", email_goal: "Reclamar el pago" },
    ];
    expect(parse(actions).success).toBe(true);
  });

  it("caps the list at 5 and validates fields", () => {
    expect(parse(Array.from({ length: 6 }, () => action)).success).toBe(false);
    expect(parse([{ ...action, type: "DELETE_ALL" }]).success).toBe(false);
    expect(parse([{ ...action, due_in_days: 31 }]).success).toBe(false);
    expect(parse([{ ...action, title: "" }]).success).toBe(false);
    expect(parse([{ ...action, note_text: "x".repeat(1001) }]).success).toBe(false);
  });
});

describe("parseModelJson", () => {
  const obj = { a: 1 };
  it("strips fences and prose", () => {
    expect(parseModelJson('```json\n{"a":1}\n```')).toEqual(obj);
    expect(parseModelJson('Aquí tienes: {"a":1} Saludos')).toEqual(obj);
    expect(parseModelJson('  {"a":1}  ')).toEqual(obj);
  });

  it("throws INVALID_JSON on garbage", () => {
    expect(() => parseModelJson("nada que ver")).toThrow("INVALID_JSON");
    expect(() => parseModelJson("{roto")).toThrow("INVALID_JSON");
  });
});

describe("resolveRefs", () => {
  const refs = new Map<string, RefTarget>([
    [`invoice:${ID}`, { entity_type: "invoice", entity_id: ID, url: `/sales/invoices/${ID}` }],
  ]);

  it("links known refs", () => {
    const out = resolveRefs(modelBriefingSchema.parse(valid), refs);
    expect(out.priorities[0]).toMatchObject({
      entity_type: "invoice",
      entity_id: ID,
      url: `/sales/invoices/${ID}`,
    });
    expect(out.priorities[0]).not.toHaveProperty("ref");
  });

  it("drops unknown refs and ignores model urls", () => {
    const b = modelBriefingSchema.parse({
      ...valid,
      priorities: [{ ...priority, ref: "invoice:other", url: "https://evil.example" }],
      opportunities: [{ title: "t", description: "d", ref: "opportunity:x" }],
    });
    const out = resolveRefs(b, refs);
    expect(out.priorities[0]).toMatchObject({ entity_type: null, entity_id: null, url: null });
    expect(out.opportunities[0]).toMatchObject({ entity_type: null, entity_id: null, url: null });
  });

  it("resolves changes like opportunities", () => {
    const b = modelBriefingSchema.parse({
      ...valid,
      changes: [
        { title: "Cobrada", description: "Ya cobrada", ref: `invoice:${ID}` },
        { title: "Otra", description: "Sin enlace", ref: "invoice:other" },
      ],
    });
    const out = resolveRefs(b, refs);
    expect(out.changes).toEqual([
      { title: "Cobrada", description: "Ya cobrada", entity_type: "invoice", entity_id: ID, url: `/sales/invoices/${ID}` },
      { title: "Otra", description: "Sin enlace", entity_type: null, entity_id: null, url: null },
    ]);
  });
});

describe("formatZodIssues", () => {
  it("lists paths", () => {
    const r = modelBriefingSchema.safeParse({ headline: "", summary: "b", priorities: [{ ...priority, title: "" }] });
    if (r.success) throw new Error("expected failure");
    const text = formatZodIssues(r.error);
    expect(text).toContain("headline:");
    expect(text).toContain("priorities.0.title:");
  });
});
