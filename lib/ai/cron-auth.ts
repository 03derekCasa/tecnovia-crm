import { timingSafeEqual } from "node:crypto";

/** Checks the `Authorization` header Vercel Cron sends (`Bearer <CRON_SECRET>`) in constant time. */
export function isAuthorizedCron(header: string | null, secret: string | undefined): "ok" | "missing_secret" | "unauthorized" {
  if (!secret) return "missing_secret";
  const received = Buffer.from(header ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (received.length !== expected.length) return "unauthorized";
  return timingSafeEqual(received, expected) ? "ok" : "unauthorized";
}
