/**
 * Loggable view of a caught error without personal data: a Postgres/Supabase error's `details` can quote the failing
 * row (name, email, phone), so only `code` and `message` (or an Error's `name` and `message`) are kept.
 */
export function describeError(err: unknown): { code?: string; name?: string; message?: string } {
  if (err instanceof Error) return { name: err.name, message: err.message };
  if (typeof err === "object" && err !== null) {
    const { code, message } = err as { code?: unknown; message?: unknown };
    return {
      ...(typeof code === "string" && { code }),
      ...(typeof message === "string" && { message }),
    };
  }
  return { message: String(err) };
}
