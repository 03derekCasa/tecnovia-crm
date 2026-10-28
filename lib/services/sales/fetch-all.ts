import { dbErrorMessage } from "@/lib/sales/errors";

/** PostgREST caps a response at 1000 rows by default. */
export const PAGE_SIZE = 1000;

type PageResult<T> = { data: T[] | null; error: { code?: string; message: string } | null };

/** A query builder that can be cut to a row range (any Supabase select query). */
type RangeQuery<T> = { range(from: number, to: number): PromiseLike<PageResult<T>> };

/**
 * Reads every page of the query returned by `build` (called once per page, as a builder runs only once),
 * so counts and sums are never silently truncated. The query needs a stable order for the pages to be exact.
 */
export async function fetchAllPages<T>(build: () => RangeQuery<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await build().range(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(dbErrorMessage(error));
    rows.push(...(data ?? []));
    if ((data?.length ?? 0) < PAGE_SIZE) return rows;
  }
}
