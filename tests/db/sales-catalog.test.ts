import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, withRollback, type TestDb } from "./harness";

const year = new Date().getFullYear();

describe("sales migration section 1: permissions, settings, numbering, catalog", () => {
  let t: TestDb;
  let admin: string;
  let employee: string;
  let seller: string;
  let costSeller: string;
  let productManager: string;

  const count = (userId: string, table: string) =>
    t.as(userId, async (tx) => (await tx.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]!.n);

  beforeAll(async () => {
    t = await createTestDb();
    admin = await t.createUser({ email: "admin@test.dev", role: "ADMIN" });
    employee = await t.createUser({ email: "employee@test.dev" });
    seller = await t.createUser({ email: "seller@test.dev", flags: { sales_enabled: true } });
    costSeller = await t.createUser({
      email: "cost@test.dev",
      flags: { sales_enabled: true, can_view_costs: true },
    });
    productManager = await t.createUser({
      email: "pm@test.dev",
      flags: { sales_enabled: true, can_manage_products: true },
    });
    await t.db.exec(`
      insert into public.products (name, sku, sale_price, cost_price) values ('Router', 'RT-1', 100, 60);
      insert into public.contacts (first_name, email, normalized_email) values ('Ana', 'ana@test.dev', 'ana@test.dev');
    `);
  });
  afterAll(async () => {
    await t.close();
  });

  it("numbers documents per series and year, honouring the configured prefix", async () => {
    const next = async (series: string) =>
      (await t.db.query<{ n: string }>("select public.next_document_number($1) as n", [series])).rows[0]!.n;
    expect(await next("quote")).toBe(`Q-${year}-0001`);
    expect(await next("quote")).toBe(`Q-${year}-0002`);
    expect(await next("order")).toBe(`SO-${year}-0001`);
    expect(await next("invoice")).toBe(`INV-${year}-0001`);
    await t.db.exec("update public.company_settings set quote_prefix = 'PRE'");
    expect(await next("quote")).toBe(`PRE-${year}-0003`);
    await t.db.exec("update public.company_settings set quote_prefix = 'Q'");
  });

  it("rejects an unknown series", async () => {
    await expect(t.db.query("select public.next_document_number('nope')")).rejects.toThrow(
      /Serie de documentos desconocida/,
    );
  });

  it("revokes next_document_number from service_role", async () => {
    await withRollback(t.db, async () => {
      await t.db.exec("SET LOCAL ROLE service_role");
      await expect(t.db.query("select public.next_document_number('quote')")).rejects.toThrow(/permission denied/i);
    });
  });

  it("denies anon the catalog, salespeople and can_sell()", async () => {
    for (const sql of [
      "select * from public.products_catalog",
      "select * from public.salespeople",
      "select public.can_sell()",
    ]) {
      await withRollback(t.db, async () => {
        await t.db.exec("SET LOCAL ROLE anon");
        await expect(t.db.query(sql)).rejects.toThrow(/permission denied/i);
      });
    }
  });

  it("computes the business date in Europe/Madrid", async () => {
    const { rows } = await t.db.query<{ same: boolean }>(
      "select public.sales_today() = (now() at time zone 'Europe/Madrid')::date as same",
    );
    expect(rows[0]!.same).toBe(true);
  });

  it("does not let authenticated call next_document_number", async () => {
    await expect(
      t.as(admin, (tx) => tx.query("select public.next_document_number('quote')")),
    ).rejects.toThrow(/permission denied/i);
  });

  it("hides catalog, contacts and salespeople from employees without sales_enabled", async () => {
    expect(await count(employee, "public.products_catalog")).toBe(0);
    expect(await count(employee, "public.contacts")).toBe(0);
    expect(await count(employee, "public.salespeople")).toBe(0);
  });

  it("lets a seller read the catalog but not products, and insert but not update contacts", async () => {
    expect(await count(seller, "public.products_catalog")).toBe(1);
    expect(await count(seller, "public.products")).toBe(0);
    expect(await count(seller, "public.contacts")).toBe(1);
    await t.as(seller, (tx) =>
      tx.query(
        "insert into public.contacts (first_name, email, normalized_email) values ('Bea', 'bea@test.dev', 'bea@test.dev')",
      ),
    );
    const updated = await t.as(seller, (tx) => tx.query("update public.contacts set first_name = 'X'"));
    expect(updated.affectedRows).toBe(0);
  });

  it("lets a seller create a company but not update one", async () => {
    await t.as(seller, (tx) =>
      tx.query("insert into public.companies (name, normalized_name) values ('Acme', 'acme')"),
    );
    const updated = await t.as(seller, (tx) => tx.query("update public.companies set name = 'X'"));
    expect(updated.affectedRows).toBe(0);
  });

  it("never exposes cost_price through products_catalog", async () => {
    const { fields } = await t.as(seller, (tx) => tx.query("select * from public.products_catalog"));
    expect(fields.map((f) => f.name)).not.toContain("cost_price");
  });

  it("lets a seller with can_view_costs read cost_price", async () => {
    const rows = await t.as(
      costSeller,
      async (tx) => (await tx.query<{ cost_price: string }>("select cost_price from public.products")).rows,
    );
    expect(rows).toHaveLength(1);
    expect(Number(rows[0]!.cost_price)).toBe(60);
  });

  it("lets only product managers write products", async () => {
    await t.as(productManager, async (tx) => {
      await tx.query("insert into public.products (name, sku, sale_price) values ('Switch', 'SW-1', 50)");
      const res = await tx.query("update public.products set sale_price = 55 where sku = 'SW-1'");
      expect(res.affectedRows).toBe(1);
    });
    await expect(
      t.as(seller, (tx) => tx.query("insert into public.products (name, sale_price) values ('Nope', 1)")),
    ).rejects.toThrow(/row-level security/i);
    await expect(
      t.as(costSeller, (tx) => tx.query("insert into public.products (name, sale_price) values ('Nope', 1)")),
    ).rejects.toThrow(/row-level security/i);
  });

  it("lets nobody delete products", async () => {
    for (const id of [admin, productManager]) {
      const res = await t.as(id, (tx) => tx.query("delete from public.products"));
      expect(res.affectedRows).toBe(0);
    }
  });

  it("enforces unique SKU case-insensitively and allows several null SKUs", async () => {
    await expect(
      t.db.query("insert into public.products (name, sku, sale_price) values ('Dup', 'rt-1', 1)"),
    ).rejects.toThrow(/unique|duplicate/i);
    await t.db.exec(`
      insert into public.products (name, sale_price) values ('NoSku A', 1);
      insert into public.products (name, sale_price) values ('NoSku B', 1);
    `);
  });

  it("lets only admin update company_settings", async () => {
    const asSeller = await t.as(seller, (tx) => tx.query("update public.company_settings set trade_name = 'Hack'"));
    expect(asSeller.affectedRows).toBe(0);
    const asAdmin = await t.as(admin, (tx) => tx.query("update public.company_settings set trade_name = 'Tecnovia'"));
    expect(asAdmin.affectedRows).toBe(1);
    expect(await count(seller, "public.company_settings")).toBe(1);
    expect(await count(employee, "public.company_settings")).toBe(0);
  });

  it("lets admin update the settings row but never delete it", async () => {
    const res = await t.as(admin, (tx) => tx.query("delete from public.company_settings"));
    expect(res.affectedRows).toBe(0);
    expect(await count(admin, "public.company_settings")).toBe(1);
  });

  it("lists admins and sellers in salespeople for sellers, never plain employees", async () => {
    const emails = await t.as(seller, async (tx) =>
      (await tx.query<{ email: string }>("select email from public.salespeople order by email")).rows.map(
        (r) => r.email,
      ),
    );
    expect(emails).toEqual(["admin@test.dev", "cost@test.dev", "pm@test.dev", "seller@test.dev"]);
  });

  it("runs the catalog and salespeople views with invoker rights", async () => {
    const { rows } = await t.db.query<{ relname: string; reloptions: string[] | null }>(
      "select relname, reloptions from pg_class where oid in ('public.products_catalog'::regclass, 'public.salespeople'::regclass) order by relname",
    );
    expect(rows).toEqual([
      { relname: "products_catalog", reloptions: ["security_invoker=on"] },
      { relname: "salespeople", reloptions: ["security_invoker=on"] },
    ]);
  });

  it("keeps the definer functions behind the views in the unexposed private schema", async () => {
    const { rows } = await t.db.query<{ proname: string; schema: string; prosecdef: boolean }>(
      `select p.proname, n.nspname as schema, p.prosecdef from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where p.proname in ('products_catalog', 'salespeople') order by p.proname`,
    );
    expect(rows).toEqual([
      { proname: "products_catalog", schema: "private", prosecdef: true },
      { proname: "salespeople", schema: "private", prosecdef: true },
    ]);
  });

  it("denies anon the private schema and its catalog functions", async () => {
    const { rows } = await t.db.query<{ usage: boolean; catalog: boolean; salespeople: boolean }>(
      `select has_schema_privilege('anon', 'private', 'usage') as usage,
              has_function_privilege('anon', 'private.products_catalog()', 'execute') as catalog,
              has_function_privilege('anon', 'private.salespeople()', 'execute') as salespeople`,
    );
    expect(rows[0]).toEqual({ usage: false, catalog: false, salespeople: false });
  });

  it("keeps document_sequences closed to authenticated users", async () => {
    expect(await count(admin, "public.document_sequences")).toBe(0);
  });

  it("is idempotent when the migration runs again", async () => {
    const sql = fs.readFileSync(path.resolve(__dirname, "../../supabase/migrations/0008_sales_module.sql"), "utf8");
    await t.db.exec(sql);
    expect(await count(admin, "public.company_settings")).toBe(1);
  });
});
