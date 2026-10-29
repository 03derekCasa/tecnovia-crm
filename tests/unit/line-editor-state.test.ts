import { describe, expect, it } from "vitest";
import { lineEditorReducer, type EditorLine } from "@/components/sales/line-editor-state";

const line = (key: string, overrides: Partial<EditorLine> = {}): EditorLine => ({
  key,
  productId: "",
  productLabel: "",
  description: key,
  quantity: "1",
  unitPrice: "0",
  discountPercent: "0",
  taxRate: "21",
  ...overrides,
});

const product = {
  id: "11111111-1111-4111-8111-111111111111",
  label: "Router",
  description: "Router Wi-Fi 6",
  unitPrice: "89.9",
  taxRate: "21",
};

describe("lineEditorReducer", () => {
  it("ADD appends an empty line with quantity 1 and the default tax rate", () => {
    const lines = lineEditorReducer([], { type: "ADD", key: "a", taxRate: "21" });
    expect(lines).toEqual([
      { key: "a", productId: "", productLabel: "", description: "", quantity: "1", unitPrice: "", discountPercent: "0", taxRate: "21" },
    ]);
  });

  it("SELECT_PRODUCT fills description, unit price and tax rate in input format", () => {
    const [selected] = lineEditorReducer([line("a")], { type: "SELECT_PRODUCT", key: "a", product });
    expect(selected).toMatchObject({
      productId: product.id,
      productLabel: "Router",
      description: "Router Wi-Fi 6",
      unitPrice: "89,9",
      taxRate: "21",
      quantity: "1",
    });
  });

  it("SELECT_PRODUCT falls back to the product name when it has no description", () => {
    const [selected] = lineEditorReducer([line("a")], { type: "SELECT_PRODUCT", key: "a", product: { ...product, description: null } });
    expect(selected?.description).toBe("Router");
  });

  it("SELECT_PRODUCT with null unlinks the product but keeps the typed values", () => {
    const linked = lineEditorReducer([line("a")], { type: "SELECT_PRODUCT", key: "a", product });
    const [cleared] = lineEditorReducer(linked, { type: "SELECT_PRODUCT", key: "a", product: null });
    expect(cleared).toMatchObject({ productId: "", productLabel: "", description: "Router Wi-Fi 6", unitPrice: "89,9" });
  });

  it("UPDATE keeps a manual price after selecting a product", () => {
    const linked = lineEditorReducer([line("a")], { type: "SELECT_PRODUCT", key: "a", product });
    const [edited] = lineEditorReducer(linked, { type: "UPDATE", key: "a", field: "unitPrice", value: "75,00" });
    expect(edited).toMatchObject({ productId: product.id, unitPrice: "75,00", description: "Router Wi-Fi 6" });
  });

  it("REMOVE drops only the given line", () => {
    const lines = lineEditorReducer([line("a"), line("b"), line("c")], { type: "REMOVE", key: "b" });
    expect(lines.map((l) => l.key)).toEqual(["a", "c"]);
  });

  it("MOVE swaps with the neighbour and ignores moves past the edges", () => {
    const lines = [line("a"), line("b"), line("c")];
    expect(lineEditorReducer(lines, { type: "MOVE", key: "b", direction: -1 }).map((l) => l.key)).toEqual(["b", "a", "c"]);
    expect(lineEditorReducer(lines, { type: "MOVE", key: "b", direction: 1 }).map((l) => l.key)).toEqual(["a", "c", "b"]);
    expect(lineEditorReducer(lines, { type: "MOVE", key: "a", direction: -1 })).toBe(lines);
    expect(lineEditorReducer(lines, { type: "MOVE", key: "c", direction: 1 })).toBe(lines);
  });
});
