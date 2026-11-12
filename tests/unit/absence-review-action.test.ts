import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { requireAdmin, updateResult, updateSpy, eqSpy, selectSpy, adminFrom, countResults } = vi.hoisted(() => {
  const updateResult = { data: [{ id: "a1" }] as any[] | null, error: null as any };
  const selectSpy = vi.fn(async () => updateResult);
  const eqSpy: any = vi.fn(() => ({ eq: eqSpy, select: selectSpy }));
  const updateSpy = vi.fn(() => ({ eq: eqSpy }));
  const adminFrom = vi.fn(() => ({ update: updateSpy }));
  const countResults: Record<string, { count: number | null }> = {};
  return { requireAdmin: vi.fn(), updateResult, updateSpy, eqSpy, selectSpy, adminFrom, countResults };
});

vi.mock("@/lib/auth", () => ({ requireUser: vi.fn(), requireAdmin }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ from: adminFrom }) }));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: async () => ({
    from: (table: string) => ({
      select: () => ({ eq: async () => countResults[table] }),
    }),
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

import { countPendingForAdmin, reviewAbsence } from "@/lib/services/hr";
import { reviewAbsenceAction } from "@/app/(crm)/calendar/actions";
import { revalidatePath } from "next/cache";

beforeEach(() => {
  vi.clearAllMocks();
  requireAdmin.mockResolvedValue({ user: { id: "admin" } });
  updateResult.data = [{ id: "a1" }];
  updateResult.error = null;
});

describe("reviewAbsence", () => {
  it("only updates rows that are still PENDING", async () => {
    await reviewAbsence("a1", "APPROVED", "ok");
    expect(eqSpy).toHaveBeenCalledWith("id", "a1");
    expect(eqSpy).toHaveBeenCalledWith("status", "PENDING");
    expect(selectSpy).toHaveBeenCalledWith("id");
  });

  it("throws when the absence was already resolved", async () => {
    updateResult.data = [];
    await expect(reviewAbsence("a1", "APPROVED", "")).rejects.toThrow("Esta ausencia ya se había resuelto");
  });

  it("requires a reason to reject, before touching the database", async () => {
    await expect(reviewAbsence("a1", "REJECTED", "   ")).rejects.toThrow("Indica el motivo del rechazo");
    expect(adminFrom).not.toHaveBeenCalled();
  });
});

describe("reviewAbsenceAction", () => {
  it("fails a rejection without notes and makes no DB call", async () => {
    const result = await reviewAbsenceAction("a1", "REJECTED", "  ");
    expect(result).toEqual({ success: false, message: "Indica el motivo del rechazo" });
    expect(adminFrom).not.toHaveBeenCalled();
  });

  it("approves, revalidates and reports success", async () => {
    const result = await reviewAbsenceAction("a1", "APPROVED", "");
    expect(result.success).toBe(true);
    expect(revalidatePath).toHaveBeenCalledWith("/calendar");
    expect(revalidatePath).toHaveBeenCalledWith("/dashboard");
  });

  it("returns the message when already resolved instead of throwing", async () => {
    updateResult.data = [];
    const result = await reviewAbsenceAction("a1", "APPROVED", "");
    expect(result).toEqual({ success: false, message: "Esta ausencia ya se había resuelto" });
  });

  it("returns a generic message on unexpected errors", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    updateResult.error = { message: "boom" };
    const result = await reviewAbsenceAction("a1", "APPROVED", "");
    expect(result).toEqual({ success: false, message: "No se pudo resolver la ausencia." });
  });
});

describe("countPendingForAdmin", () => {
  it("returns pending absences and employee requests", async () => {
    countResults.absences = { count: 3 };
    countResults.employee_requests = { count: null };
    expect(await countPendingForAdmin()).toEqual({ absences: 3, requests: 0 });
  });
});
