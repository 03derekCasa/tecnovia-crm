import { parseDecimal, toInputDecimal, type LineInput } from "@/lib/sales/money";
import type { QuoteLineInput } from "@/lib/validations/sales";

/** One editable document line. Numbers are kept as typed text (Spanish comma allowed). */
export type EditorLine = {
  key: string;
  productId: string;
  productLabel: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  taxRate: string;
};

export type EditableField = "description" | "quantity" | "unitPrice" | "discountPercent" | "taxRate";

export type SelectedProduct = {
  id: string;
  label: string;
  description: string | null;
  unitPrice: string;
  taxRate: string;
};

export type LineAction =
  | { type: "ADD"; key: string; taxRate: string }
  | { type: "SELECT_PRODUCT"; key: string; product: SelectedProduct | null }
  | { type: "UPDATE"; key: string; field: EditableField; value: string }
  | { type: "REMOVE"; key: string }
  | { type: "MOVE"; key: string; direction: -1 | 1 };

export function lineEditorReducer(lines: EditorLine[], action: LineAction): EditorLine[] {
  switch (action.type) {
    case "ADD":
      return [
        ...lines,
        { key: action.key, productId: "", productLabel: "", description: "", quantity: "1", unitPrice: "", discountPercent: "0", taxRate: action.taxRate },
      ];
    case "SELECT_PRODUCT": {
      const { product } = action;
      return lines.map((l) => {
        if (l.key !== action.key) return l;
        // Clearing the product keeps what was typed: the line becomes a free-text line.
        if (!product) return { ...l, productId: "", productLabel: "" };
        return {
          ...l,
          productId: product.id,
          productLabel: product.label,
          description: product.description || product.label,
          unitPrice: toInputDecimal(product.unitPrice),
          taxRate: toInputDecimal(product.taxRate),
        };
      });
    }
    case "UPDATE":
      return lines.map((l) => (l.key === action.key ? { ...l, [action.field]: action.value } : l));
    case "REMOVE":
      return lines.filter((l) => l.key !== action.key);
    case "MOVE": {
      const from = lines.findIndex((l) => l.key === action.key);
      const to = from + action.direction;
      if (from < 0 || to < 0 || to >= lines.length) return lines;
      const next = [...lines];
      next[from] = lines[to]!;
      next[to] = lines[from]!;
      return next;
    }
  }
}

/** Typed text -> numbers for the money helpers; unparsable values count as zero while editing. */
export function lineInputOf(line: EditorLine): LineInput {
  const n = (value: string) => parseDecimal(value) ?? "0";
  return { quantity: n(line.quantity), unitPrice: n(line.unitPrice), discountPercent: n(line.discountPercent), taxRate: n(line.taxRate) };
}

/**
 * Stored document line -> editor line (the snapshot is kept even if the product was deactivated). Null amounts (a
 * value an imported PDF did not show) become empty fields.
 */
export function toEditorLine(line: {
  id: string;
  product_id: string | null;
  product_name?: string | null;
  description: string;
  quantity: number | null;
  unit_price: number | null;
  discount_percent: number | null;
  tax_rate: number | null;
}): EditorLine {
  return {
    key: line.id,
    productId: line.product_id ?? "",
    productLabel: line.product_id ? line.product_name || line.description : "",
    description: line.description,
    quantity: toInputDecimal(line.quantity),
    unitPrice: toInputDecimal(line.unit_price),
    discountPercent: toInputDecimal(line.discount_percent),
    taxRate: toInputDecimal(line.tax_rate),
  };
}

/** Editor lines -> action payload (the server parses and validates the numbers). */
export function toQuoteLines(lines: EditorLine[]): QuoteLineInput[] {
  return lines.map((l) => ({
    productId: l.productId,
    description: l.description,
    quantity: l.quantity,
    unitPrice: l.unitPrice,
    discountPercent: l.discountPercent.trim() || "0",
    taxRate: l.taxRate,
  }));
}
