import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, withRollback, type TestDb } from "./harness";

describe("existing migrations 0001-0007", () => {
  let t: TestDb;

  beforeAll(async () => {
    t = await createTestDb({ through: "0007" });
  });
  afterAll(async () => {
    await t.close();
  });

  it("applies 0001-0007 on the Supabase stub", async () => {
    const { rows } = await t.db.query<{ n: string }>("select count(*)::text as n from public.opportunities");
    expect(rows[0]!.n).toBe("0");
  });

  it("creates an EMPLOYEE profile when an auth user is inserted", async () => {
    await withRollback(t.db, async () => {
      const id = await t.createUser({ email: "a@test.dev" });
      const { rows } = await t.db.query<{ role: string }>("select role from public.profiles where id = $1", [id]);
      expect(rows[0]!.role).toBe("EMPLOYEE");
    });
  });

  it("is_admin() is true only for ADMIN", async () => {
    const adminId = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
    const employeeId = await t.createUser({ email: "emp@test.dev" });
    const isAdmin = (id: string | null) =>
      t.as(id, async (tx) => (await tx.query<{ v: boolean }>("select public.is_admin() as v")).rows[0]!.v);
    expect(await isAdmin(adminId)).toBe(true);
    expect(await isAdmin(employeeId)).toBe(false);
    expect(await isAdmin(null)).toBe(false);
  });
});
