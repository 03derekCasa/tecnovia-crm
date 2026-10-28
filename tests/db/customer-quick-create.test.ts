import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Transaction } from "@electric-sql/pglite";
import { findOrCreateContact, splitName, type ContactPort } from "@/lib/services/sales/customers-core";
import { createTestDb, type TestDb } from "./harness";

const portFor = (tx: Transaction): ContactPort => ({
  async findByNormalizedEmail(email) {
    const { rows } = await tx.query<{ id: string; label: string }>(
      "select id, trim(first_name || ' ' || coalesce(last_name, '')) as label from contacts where normalized_email = $1",
      [email],
    );
    return rows[0] ?? null;
  },
  async insert(row) {
    const { rows } = await tx.query<{ id: string; label: string }>(
      `insert into contacts (first_name, last_name, email, normalized_email) values ($1, $2, $3, $4)
       returning id, trim(first_name || ' ' || coalesce(last_name, '')) as label`,
      [row.first_name, row.last_name, row.email, row.normalized_email],
    );
    return rows[0]!;
  },
});

describe("findOrCreateContact", () => {
  let t: TestDb;
  let seller: string;
  const total = () => t.db.query<{ n: number }>("select count(*)::int as n from contacts").then((r) => r.rows[0]!.n);

  beforeAll(async () => {
    t = await createTestDb();
    seller = await t.createUser({ email: "seller@test.dev", flags: { sales_enabled: true } });
  });
  afterAll(async () => {
    await t.close();
  });

  it("creates a contact as a seller, splitting the name on the first space", async () => {
    const result = await t.as(seller, (tx) =>
      findOrCreateContact(portFor(tx), { name: "Ana María López", email: " Ana@Test.dev " }),
    );
    expect(result.existed).toBe(false);
    expect(result.contact.label).toBe("Ana María López");
    const { rows } = await t.db.query<{ first_name: string; last_name: string; normalized_email: string }>(
      "select first_name, last_name, normalized_email from contacts",
    );
    expect(rows).toEqual([{ first_name: "Ana", last_name: "María López", normalized_email: "ana@test.dev" }]);
  });

  it("returns the existing contact and skips the insert when the normalized email exists", async () => {
    const before = await total();
    const result = await t.as(seller, (tx) =>
      findOrCreateContact(portFor(tx), { name: "Otra Persona", email: "ANA@test.dev" }),
    );
    expect(result.existed).toBe(true);
    expect(result.contact.label).toBe("Ana María López");
    expect(await total()).toBe(before);
  });

  it("returns the winner when the insert loses a unique-index race", async () => {
    const winner = { id: "w1", label: "Ganador" };
    const finds = [null, winner];
    const port: ContactPort = {
      findByNormalizedEmail: async () => finds.shift() ?? null,
      insert: async () => {
        throw Object.assign(new Error("duplicate"), { code: "23505" });
      },
    };
    const result = await findOrCreateContact(port, { name: "Nuevo", email: "race@test.dev" });
    expect(result).toEqual({ contact: winner, existed: true });
  });

  it("rethrows other insert errors", async () => {
    const port: ContactPort = {
      findByNormalizedEmail: async () => null,
      insert: async () => {
        throw Object.assign(new Error("boom"), { code: "42501" });
      },
    };
    await expect(findOrCreateContact(port, { name: "X", email: "x@test.dev" })).rejects.toThrow("boom");
  });

  it("splits single-word names without a last name", () => {
    expect(splitName("  Cher ")).toEqual({ firstName: "Cher", lastName: null });
  });
});
