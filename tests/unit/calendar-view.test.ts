import { describe, expect, it } from "vitest";
import { absencesOn, canOfferCoverage, nextAbsenceAfter, visibleAbsences } from "@/lib/hr/calendar-view";

const a = (id: string, start: string, end: string, status = "APPROVED") => ({
  id, start_date: start, end_date: end, status, employee_id: "e1",
});

describe("visibleAbsences", () => {
  it("drops rejected and cancelled", () => {
    const list = [a("1", "2026-11-01", "2026-11-02", "REJECTED"), a("2", "2026-11-01", "2026-11-02", "CANCELLED"), a("3", "2026-11-01", "2026-11-02", "PENDING"), a("4", "2026-11-01", "2026-11-02")];
    expect(visibleAbsences(list).map(x => x.id)).toEqual(["3", "4"]);
  });
});

describe("absencesOn", () => {
  const list = [a("1", "2026-11-10", "2026-11-12"), a("2", "2026-11-12", "2026-11-12"), a("3", "2026-11-13", "2026-11-14")];
  it("matches inclusively without timezone drift", () => {
    expect(absencesOn(new Date(2026, 10, 12), list).map(x => x.id)).toEqual(["1", "2"]);
    expect(absencesOn(new Date(2026, 10, 10), list).map(x => x.id)).toEqual(["1"]);
    expect(absencesOn(new Date(2026, 10, 13, 23, 59), list).map(x => x.id)).toEqual(["3"]);
    expect(absencesOn(new Date(2026, 10, 15), list)).toEqual([]);
  });
});

describe("nextAbsenceAfter", () => {
  it("returns the earliest visible absence starting after the month end", () => {
    const list = [a("x", "2026-12-20", "2026-12-21"), a("r", "2026-12-01", "2026-12-02", "REJECTED"), a("y", "2026-12-05", "2026-12-06"), a("old", "2026-11-05", "2026-11-06")];
    expect(nextAbsenceAfter(new Date(2026, 10, 30), list)?.id).toBe("y");
  });
  it("returns null when none", () => {
    expect(nextAbsenceAfter(new Date(2026, 10, 30), [a("old", "2026-11-05", "2026-11-06")])).toBeNull();
  });
});

describe("canOfferCoverage", () => {
  const base = { userId: "me", isAdmin: false, today: "2026-11-12", offeredAbsenceIds: new Set<string>() };
  const abs = { id: "1", employee_id: "e1", status: "APPROVED", end_date: "2026-11-12" };
  it("allows a colleague's open absence", () => expect(canOfferCoverage(abs, base)).toBe(true));
  it("rejects admins", () => expect(canOfferCoverage(abs, { ...base, isAdmin: true })).toBe(false));
  it("rejects own absence", () => expect(canOfferCoverage(abs, { ...base, userId: "e1" })).toBe(false));
  it("rejects rejected status", () => expect(canOfferCoverage({ ...abs, status: "REJECTED" }, base)).toBe(false));
  it("rejects past absences", () => expect(canOfferCoverage({ ...abs, end_date: "2026-11-11" }, base)).toBe(false));
  it("rejects already offered", () => expect(canOfferCoverage(abs, { ...base, offeredAbsenceIds: new Set(["1"]) })).toBe(false));
});
