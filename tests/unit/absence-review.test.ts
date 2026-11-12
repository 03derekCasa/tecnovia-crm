import { describe, expect, it } from "vitest";
import { coverageSummary, isPastStart, overlappingAbsences, workingDays } from "@/lib/hr/absence-review";

describe("workingDays", () => {
  it("counts a single weekday as 1", () => expect(workingDays("2026-11-12", "2026-11-12")).toBe(1));
  it("skips weekends", () => expect(workingDays("2026-11-09", "2026-11-15")).toBe(5));
  it("spans several weeks", () => expect(workingDays("2026-11-09", "2026-11-20")).toBe(10));
  it("returns 0 for a weekend-only range", () => expect(workingDays("2026-11-14", "2026-11-15")).toBe(0));
  it("returns 0 when end is before start", () => expect(workingDays("2026-11-12", "2026-11-10")).toBe(0));
  it("does not drift across DST changes", () => expect(workingDays("2026-03-23", "2026-03-31")).toBe(7));
});

const abs = (over: Record<string, string>) => ({ id: "x", employee_id: "e", start_date: "2026-11-10", end_date: "2026-11-12", status: "APPROVED", ...over });

describe("overlappingAbsences", () => {
  const target = abs({ id: "t", employee_id: "e1", status: "PENDING" });
  it("includes intersecting approved and pending absences of others", () => {
    const a = abs({ id: "a", employee_id: "e2" });
    const b = abs({ id: "b", employee_id: "e3", status: "PENDING", start_date: "2026-11-12", end_date: "2026-11-20" });
    expect(overlappingAbsences(target, [a, b])).toEqual([a, b]);
  });
  it("excludes rejected, cancelled, disjoint, itself and own rows", () => {
    const list = [
      abs({ id: "r", employee_id: "e2", status: "REJECTED" }),
      abs({ id: "c", employee_id: "e2", status: "CANCELLED" }),
      abs({ id: "d", employee_id: "e2", start_date: "2026-11-13", end_date: "2026-11-14" }),
      target,
      abs({ id: "own", employee_id: "e1" }),
    ];
    expect(overlappingAbsences(target, list)).toEqual([]);
  });
});

describe("coverageSummary", () => {
  it("counts pending and accepted offers for the absence", () => {
    const cs = [
      { absence_id: "a", status: "PENDING" },
      { absence_id: "a", status: "DECLINED" },
      { absence_id: "a", status: "CANCELLED" },
      { absence_id: "b", status: "ACCEPTED" },
    ];
    expect(coverageSummary("a", cs)).toEqual({ offers: 1, accepted: false });
  });
  it("flags accepted", () => {
    expect(coverageSummary("a", [{ absence_id: "a", status: "ACCEPTED" }, { absence_id: "a", status: "PENDING" }])).toEqual({ offers: 2, accepted: true });
  });
  it("handles no offers", () => expect(coverageSummary("a", [])).toEqual({ offers: 0, accepted: false }));
});

describe("isPastStart", () => {
  it("is true only when start is before today", () => {
    expect(isPastStart("2026-11-11", "2026-11-12")).toBe(true);
    expect(isPastStart("2026-11-12", "2026-11-12")).toBe(false);
    expect(isPastStart("2026-11-13", "2026-11-12")).toBe(false);
  });
});
