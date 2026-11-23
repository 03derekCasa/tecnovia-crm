import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const single = vi.fn();
const abortSignal = vi.fn(() => ({ select: () => ({ single }) }));
const insert = vi.fn((_row: Record<string, unknown>) => ({ abortSignal }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: () => ({ insert }) }) }));

import { processPublicRequest } from "@/lib/services/leadIntake";

const input = {
  firstName: "Ana",
  lastName: "Pérez",
  email: " Ana@Test.dev ",
  phone: "",
  companyName: "",
  subject: "Hola",
  message: "Texto",
};

describe("processPublicRequest origin", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    single.mockResolvedValue({ data: { id: "r1" }, error: null });
  });

  it("stores a landing origin with its page reference", async () => {
    const result = await processPublicRequest(input, { source: "landing", sourceRef: "page-1" });
    expect(result).toEqual({ request: { id: "r1" } });
    expect(insert.mock.calls[0]![0]).toMatchObject({ source: "landing", source_ref: "page-1", lead_email: "ana@test.dev" });
    expect(abortSignal).toHaveBeenCalledOnce();
  });

  it("defaults to the public form without a reference", async () => {
    await processPublicRequest(input);
    expect(insert.mock.calls[0]![0]).toMatchObject({ source: "public_form", source_ref: null });
  });

  it("throws the database error", async () => {
    single.mockResolvedValue({ data: null, error: new Error("boom") });
    await expect(processPublicRequest(input)).rejects.toThrow("boom");
  });
});
