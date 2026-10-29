import { describe, expect, it } from "vitest";
import { PAGE_SIZE, fetchAllPages } from "@/lib/services/sales/fetch-all";

/** Fake Supabase builder over `total` rows: records every range asked for and how many builders were made. */
function fakeTable(total: number, error: { code?: string; message: string } | null = null) {
  const rows = Array.from({ length: total }, (_, i) => ({ id: i }));
  const ranges: [number, number][] = [];
  let builders = 0;
  const build = () => {
    builders += 1;
    return {
      range: (from: number, to: number) => {
        ranges.push([from, to]);
        return Promise.resolve(error ? { data: null, error } : { data: rows.slice(from, to + 1), error: null });
      },
    };
  };
  return { build, ranges, builders: () => builders };
}

describe("fetchAllPages", () => {
  it("reads a short result in one page", async () => {
    const table = fakeTable(3);
    expect(await fetchAllPages(table.build)).toEqual([{ id: 0 }, { id: 1 }, { id: 2 }]);
    expect(table.ranges).toEqual([[0, PAGE_SIZE - 1]]);
  });

  it("keeps reading full pages until a short one, with a fresh builder per page", async () => {
    const table = fakeTable(2 * PAGE_SIZE + 5);
    const rows = await fetchAllPages<{ id: number }>(table.build);
    expect(rows).toHaveLength(2 * PAGE_SIZE + 5);
    expect(rows.at(-1)).toEqual({ id: 2 * PAGE_SIZE + 4 });
    expect(table.ranges).toEqual([
      [0, PAGE_SIZE - 1],
      [PAGE_SIZE, 2 * PAGE_SIZE - 1],
      [2 * PAGE_SIZE, 3 * PAGE_SIZE - 1],
    ]);
    expect(table.builders()).toBe(3);
  });

  it("asks once more after an exactly full page and stops on the empty one", async () => {
    const table = fakeTable(PAGE_SIZE);
    expect(await fetchAllPages(table.build)).toHaveLength(PAGE_SIZE);
    expect(table.ranges).toHaveLength(2);
  });

  it("returns no rows for an empty table", async () => {
    expect(await fetchAllPages(fakeTable(0).build)).toEqual([]);
  });

  it("throws the user-facing database message", async () => {
    await expect(fetchAllPages(fakeTable(5, { code: "42501", message: "denied" }).build)).rejects.toThrow(
      "No tienes permiso para realizar esta acción.",
    );
  });
});
