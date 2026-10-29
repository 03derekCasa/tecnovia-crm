import { normalizeEmail } from "@/lib/utils/normalize";

export type ContactRef = { id: string; label: string };

export type ContactPort = {
  findByNormalizedEmail(email: string): Promise<ContactRef | null>;
  insert(row: {
    first_name: string;
    last_name: string | null;
    email: string | null;
    normalized_email: string | null;
  }): Promise<ContactRef>;
};

/** True for a Postgres unique_violation, as thrown by a port insert. */
export function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505";
}

/** Splits a full name on the first space: "Ana María López" -> Ana / María López. */
export function splitName(name: string): { firstName: string; lastName: string | null } {
  const trimmed = name.trim();
  const index = trimmed.indexOf(" ");
  if (index < 0) return { firstName: trimmed, lastName: null };
  return { firstName: trimmed.slice(0, index), lastName: trimmed.slice(index + 1).trim() || null };
}

/** Returns the contact with that email when it exists (`existed: true`), otherwise creates it. Recovers from a lost create race. */
export async function findOrCreateContact(
  port: ContactPort,
  input: { name: string; email: string },
): Promise<{ contact: ContactRef; existed: boolean }> {
  const email = input.email.trim();
  const normalized = normalizeEmail(email);
  const existing = await port.findByNormalizedEmail(normalized);
  if (existing) return { contact: existing, existed: true };
  const { firstName, lastName } = splitName(input.name);
  try {
    const contact = await port.insert({
      first_name: firstName,
      last_name: lastName,
      email,
      normalized_email: normalized,
    });
    return { contact, existed: false };
  } catch (error) {
    // A concurrent create won the unique index between the lookup and the insert.
    if (!isUniqueViolation(error)) throw error;
    const winner = await port.findByNormalizedEmail(normalized);
    if (!winner) throw error;
    return { contact: winner, existed: true };
  }
}
