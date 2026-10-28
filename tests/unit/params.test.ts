import { describe, expect, it } from "vitest";
import { isUuid, singleParam } from "@/lib/sales/params";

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
