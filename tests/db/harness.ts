import fs from "node:fs";
import path from "node:path";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const MIGRATIONS_DIR = path.resolve(__dirname, "../../supabase/migrations");
const STUB_FILE = path.resolve(__dirname, "supabase-stub.sql");

type Flag = "sales_enabled" | "can_view_costs" | "can_manage_invoices" | "can_manage_products" | "can_manage_web";

export type TestDb = {
  db: PGlite;
  createUser(opts: {
    email: string;
    role?: "ADMIN" | "EMPLOYEE";
    flags?: Partial<Record<Flag, boolean>>;
  }): Promise<string>;
  /** Runs `fn` as an authenticated user (or anonymous when null); commits on success, rolls back on error. */
  as<T>(userId: string | null, fn: (tx: Transaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
};

/** Runs `fn` inside a transaction that is always rolled back. */
export async function withRollback<T>(db: PGlite, fn: () => Promise<T>): Promise<T> {
  await db.exec("BEGIN");
  try {
    return await fn();
  } finally {
    await db.exec("ROLLBACK");
  }
}

/**
 * Creates an in-memory Postgres with a Supabase stub and every migration applied in
 * name order, up to and including the one whose file name starts with `through`.
 */
export async function createTestDb(opts: { through?: string } = {}): Promise<TestDb> {
  const db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(fs.readFileSync(STUB_FILE, "utf8"));

  const files = fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort();
  const through = opts.through;
  const last = through ? files.findIndex((f) => f.startsWith(through)) : files.length - 1;
  if (last < 0) throw new Error(`No migration matches "${through}"`);
  // Like Supabase: tables get these grants on creation, so a migration's own revokes still apply afterwards.
  await db.exec(
    "alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated, service_role",
  );
  for (const file of files.slice(0, last + 1)) {
    await db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
  }

  return {
    db,
    async createUser({ email, role = "EMPLOYEE", flags = {} }) {
      const { rows } = await db.query<{ id: string }>(
        "insert into auth.users (email) values ($1) returning id",
        [email],
      );
      const id = rows[0]!.id;
      const columns: Record<string, unknown> = { ...flags };
      if (role !== "EMPLOYEE") columns.role = role;
      const entries = Object.entries(columns);
      if (entries.length > 0) {
        const assignments = entries.map(([col], i) => `${col} = $${i + 2}`).join(", ");
        await db.query(`update public.profiles set ${assignments} where id = $1`, [
          id,
          ...entries.map(([, val]) => val),
        ]);
      }
      return id;
    },
    async as(userId, fn) {
      return db.transaction(async (tx) => {
        await tx.exec("SET LOCAL ROLE authenticated");
        if (userId) await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [userId]);
        return fn(tx);
      });
    },
    close: () => db.close(),
  };
}
