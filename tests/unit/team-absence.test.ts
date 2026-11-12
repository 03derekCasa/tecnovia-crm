import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { requireUser, adminTables } = vi.hoisted(() => ({
  requireUser: vi.fn(),
  adminTables: { profiles: [], absences: [], coverage_requests: [] } as Record<"profiles" | "absences" | "coverage_requests", any[]>,
}));

vi.mock("@/lib/auth", () => ({ requireUser, requireAdmin: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createServerSupabaseClient: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (table: "profiles" | "absences" | "coverage_requests") => ({
      select: () => ({ order: async () => ({ data: adminTables[table], error: null }) }),
    }),
  }),
}));

import { listCalendarData, toTeamAbsence } from "@/lib/services/hr";

const fullAbsence = (over: Record<string, unknown> = {}) => ({
  id: "a1",
  employee_id: "u2",
  start_date: "2026-05-01",
  end_date: "2026-05-03",
  status: "APPROVED",
  type: "MEDICAL",
  reason: "Surgery",
  admin_notes: "private",
  reviewed_by: "admin",
  reviewed_at: "2026-04-01",
  employee: { id: "u2", first_name: "Ana", last_name: "Lopez", email: "ana@x.com", department: "HR" },
  ...over,
});

describe("toTeamAbsence", () => {
  it.each(["MEDICAL", "VACATION", "PERSONAL", "OTHER", "UNKNOWN"])("reduces %s to ABSENT", (type) => {
    expect(toTeamAbsence(fullAbsence({ type })).type).toBe("ABSENT");
  });

  it("keeps REMOTE", () => {
    expect(toTeamAbsence(fullAbsence({ type: "REMOTE" })).type).toBe("REMOTE");
  });

  it("exposes only the allowed keys", () => {
    expect(Object.keys(toTeamAbsence(fullAbsence())).sort()).toEqual(
      ["employee", "employee_id", "end_date", "id", "start_date", "status", "type"]
    );
  });

  it("keeps only first and last name on the employee", () => {
    expect(toTeamAbsence(fullAbsence()).employee).toEqual({ first_name: "Ana", last_name: "Lopez" });
  });

  it("yields a null employee when there is none", () => {
    expect(toTeamAbsence(fullAbsence({ employee: null })).employee).toBeNull();
  });
});

describe("listCalendarData for employees", () => {
  beforeEach(() => {
    requireUser.mockResolvedValue({ user: { id: "u1" }, profile: { role: "EMPLOYEE" } });
    const mine = fullAbsence({ id: "own", employee_id: "u1", type: "VACATION" });
    const theirs = fullAbsence();
    adminTables.profiles = [{ id: "u1" }, { id: "u2" }];
    adminTables.absences = [mine, theirs];
    adminTables.coverage_requests = [
      {
        id: "c1",
        requester_id: "u1",
        requested_cover_user_id: "u2",
        requester: { first_name: "Me", last_name: "X", email: "me@x.com" },
        cover: { first_name: "Ana", last_name: "Lopez", email: "ana@x.com" },
        absences: theirs,
      },
      {
        id: "c2",
        requester_id: "u2",
        requested_cover_user_id: "u1",
        requester: { first_name: "Ana", last_name: "Lopez", email: "ana@x.com" },
        cover: { first_name: "Me", last_name: "X", email: "me@x.com" },
        absences: mine,
      },
      { id: "c3", requester_id: "u3", requested_cover_user_id: "u4", absences: theirs },
    ];
  });

  it("keeps own absences intact and projects colleagues'", async () => {
    const data = await listCalendarData();
    expect(data.absences[0]).toEqual(adminTables.absences[0]);
    expect(data.absences[1]).toEqual(toTeamAbsence(adminTables.absences[1]));
    expect(data.absences[1]).not.toHaveProperty("reason");
  });

  it("strips colleague details and emails from coverage embeds", async () => {
    const data = await listCalendarData();
    expect(data.coverages.map((c: any) => c.id)).toEqual(["c1", "c2"]);
    const [offer, received] = data.coverages as any[];
    expect(offer.absences).toEqual(toTeamAbsence(adminTables.absences[1]));
    expect(offer.requester).toEqual({ first_name: "Me", last_name: "X" });
    expect(offer.cover).toEqual({ first_name: "Ana", last_name: "Lopez" });
    expect(received.absences).toEqual(adminTables.absences[0]);
    expect(received.requester).not.toHaveProperty("email");
  });

  it("leaves admin data untouched", async () => {
    requireUser.mockResolvedValue({ user: { id: "admin" }, profile: { role: "ADMIN" } });
    const data = await listCalendarData();
    expect(data.absences).toEqual(adminTables.absences);
    expect(data.coverages).toEqual(adminTables.coverage_requests);
  });
});
