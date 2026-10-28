import { describe, expect, it } from "vitest";
import { isIsoDate, isUuid, singleParam } from "@/lib/sales/params";

describe("singleParam", () => {
  it("returns the first value of repeated params", () => {
    expect(singleParam(["a", "b"])).toBe("a");
    expect(singleParam("a")).toBe("a");
    expect(singleParam(undefined)).toBeUndefined();
    expect(singleParam([])).toBeUndefined();
  });
});

describe("isUuid", () => {
  it("accepts uuids and rejects anything else", () => {
    expect(isUuid("0b0e7a3c-5c1f-4a53-9a6e-8c1f3d2b4a10")).toBe(true);
    expect(isUuid("nope")).toBe(false);
    expect(isUuid("")).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });
});

describe("isIsoDate", () => {
  it("accepts real calendar dates only", () => {
    expect(isIsoDate("2026-10-28")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-13-01")).toBe(false);
    expect(isIsoDate("28/10/2026")).toBe(false);
    expect(isIsoDate("")).toBe(false);
    expect(isIsoDate(undefined)).toBe(false);
  });
});
