import { describe, expect, it } from "vitest";
import { personLabel } from "@/lib/hr/absence-labels";

describe("personLabel", () => {
  it("labels own rows as Tú even without a name", () => {
    expect(personLabel(null, true)).toBe("Tú");
    expect(personLabel({ first_name: "Ana", last_name: "Lopez" }, true)).toBe("Tú");
  });

  it("joins first and last name for colleagues", () => {
    expect(personLabel({ first_name: "Ana", last_name: null })).toBe("Ana");
    expect(personLabel({ first_name: "Ana", last_name: "Lopez" })).toBe("Ana Lopez");
  });

  it("falls back to Compañero", () => {
    expect(personLabel(null)).toBe("Compañero");
    expect(personLabel({ first_name: "", last_name: null })).toBe("Compañero");
  });
});
