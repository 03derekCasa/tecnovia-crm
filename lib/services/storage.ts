import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Private buckets without storage policies are reached server-side through the service role.

/** Project rule: every production query has a time limit. Applies to each storage request. */
const STORAGE_TIMEOUT_MS = 15_000;

/** Service-role storage client whose every request is aborted after STORAGE_TIMEOUT_MS. */
export const timedStorage = () => createAdminClient({ timeoutMs: STORAGE_TIMEOUT_MS }).storage;

export type StorageBucket = ReturnType<ReturnType<typeof timedStorage>["from"]>;

/** Throws `message` (keeping the cause) when a storage call failed. */
export function storageResult<T>(result: { data: T | null; error: unknown }, message: string): T {
  if (result.error || result.data === null) throw new Error(message, { cause: result.error });
  return result.data;
}

/** Best-effort cleanup: a leftover file is harmless, so its failure must not hide the original error. */
export async function removeQuietly(bucket: StorageBucket, paths: string[]) {
  const { error } = await bucket.remove(paths).catch((cause: unknown) => ({ error: cause }));
  if (error) console.error("storage cleanup failed", paths, error);
}
