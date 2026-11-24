"use client";

import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { RemoteSearchSelect } from "@/components/forms/remote-search-select";
import { DocumentTotals } from "@/components/sales/document-totals";
import { InputSuffix, suffixPadding } from "@/components/sales/money-input";
import { Button } from "@/components/ui/button";
import { computeLine, computeTotals, formatMoney, formatQuantity } from "@/lib/sales/money";
import { lineEditorReducer, lineInputOf, type EditableField, type EditorLine, type LineAction } from "@/components/sales/line-editor-state";

type Props = {
  lines: EditorLine[];
  onChange?: (lines: EditorLine[]) => void;
  currency: string;
  readOnly?: boolean;
  /** Tax rate for new lines (settings default), in input format. */
  defaultTaxRate?: string;
  /** Server validation errors keyed "lines.<index>.<field>". */
  errors?: Record<string, string>;
  disabled?: boolean;
  /** Shown while there are no lines (editable mode). */
  emptyText?: string;
};

const NUMBER_FIELDS: { field: Exclude<EditableField, "description">; label: string; suffix: string; required: boolean }[] = [
  { field: "quantity", label: "Cantidad", suffix: "", required: true },
  { field: "unitPrice", label: "Precio unitario", suffix: "€", required: true },
  { field: "discountPercent", label: "Dto. %", suffix: "%", required: false },
  { field: "taxRate", label: "IVA %", suffix: "%", required: false },
];

export function LineEditor({
  lines,
  onChange,
  currency,
  readOnly = false,
  defaultTaxRate = "",
  errors = {},
  disabled = false,
  emptyText = "Añade productos o líneas libres. Puedes guardar el borrador sin líneas, pero necesitas al menos una para enviarlo.",
}: Props) {
  const totals = computeTotals(lines.map(lineInputOf));
  const dispatch = (action: LineAction) => onChange?.(lineEditorReducer(lines, action));

  if (readOnly) {
    return (
      <div className="space-y-5">
        {lines.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-xs text-muted">Este presupuesto todavía no tiene líneas.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left">
              <thead className="bg-card text-[9px] font-bold uppercase tracking-[.1em] text-muted">
                <tr>
                  <th className="px-4 py-3">Descripción</th>
                  <th className="px-3 py-3 text-right">Cantidad</th>
                  <th className="px-3 py-3 text-right">Precio</th>
                  <th className="px-3 py-3 text-right">Dto.</th>
                  <th className="px-3 py-3 text-right">IVA</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {lines.map((line) => {
                  const input = lineInputOf(line);
                  return (
                    <tr key={line.key}>
                      <td className="px-4 py-3 text-xs text-ink">{line.description}</td>
                      <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatQuantity(input.quantity)}</td>
                      <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatMoney(input.unitPrice, currency)}</td>
                      <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatQuantity(input.discountPercent)} %</td>
                      <td className="px-3 py-3 text-right text-xs tabular-nums text-secondary">{formatQuantity(input.taxRate)} %</td>
                      <td className="px-4 py-3 text-right text-xs font-bold tabular-nums text-ink">{formatMoney(computeLine(input).total, currency)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <DocumentTotals totals={totals} currency={currency} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {errors.lines && <p className="crm-error">{errors.lines}</p>}
      {lines.length === 0 && (
        <p className="rounded-xl border border-dashed border-line-strong px-4 py-6 text-center text-xs text-muted">{emptyText}</p>
      )}
      <ol className="space-y-3">
        {lines.map((line, index) => {
          const error = (field: string) => errors[`lines.${index}.${field}`];
          const fieldId = (field: string) => `line-${line.key}-${field}`;
          return (
            <li key={line.key} className="rounded-xl border border-line-soft bg-white p-4">
              <div className="mb-3 flex items-center justify-between gap-2">
                <p className="crm-kicker">Línea {index + 1}</p>
                <div className="flex gap-1">
                  <Button type="button" variant="ghost" size="sm" aria-label={`Subir línea ${index + 1}`} disabled={disabled || index === 0} onClick={() => dispatch({ type: "MOVE", key: line.key, direction: -1 })}><ArrowUp size={14} /></Button>
                  <Button type="button" variant="ghost" size="sm" aria-label={`Bajar línea ${index + 1}`} disabled={disabled || index === lines.length - 1} onClick={() => dispatch({ type: "MOVE", key: line.key, direction: 1 })}><ArrowDown size={14} /></Button>
                  <Button type="button" variant="ghost" size="sm" aria-label={`Eliminar línea ${index + 1}`} disabled={disabled} onClick={() => dispatch({ type: "REMOVE", key: line.key })}><Trash2 size={14} /></Button>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <RemoteSearchSelect
                  name={`line-${line.key}-product`}
                  label="Producto"
                  type="product"
                  placeholder="Busca por nombre, SKU o código"
                  defaultValue={line.productId ? { value: line.productId, label: line.productLabel } : null}
                  disabled={disabled}
                  error={error("productId")}
                  onSelect={(result) =>
                    dispatch({
                      type: "SELECT_PRODUCT",
                      key: line.key,
                      product: result && {
                        id: result.value,
                        label: result.label,
                        description: result.extra?.description ?? null,
                        unitPrice: result.extra?.sale_price ?? "",
                        taxRate: result.extra?.tax_rate ?? "",
                      },
                    })
                  }
                />
                <div>
                  <label htmlFor={fieldId("description")} className="crm-label crm-label-required">Descripción</label>
                  <input
                    id={fieldId("description")}
                    value={line.description}
                    required
                    maxLength={500}
                    disabled={disabled}
                    onChange={(e) => dispatch({ type: "UPDATE", key: line.key, field: "description", value: e.target.value })}
                    aria-invalid={error("description") ? true : undefined}
                    className="crm-field"
                  />
                  {error("description") && <p className="crm-error">{error("description")}</p>}
                </div>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-5">
                {NUMBER_FIELDS.map(({ field, label, suffix, required }) => (
                  <div key={field}>
                    <label htmlFor={fieldId(field)} className={`crm-label${required ? " crm-label-required" : ""}`}>{label}</label>
                    <div className="relative">
                      <input
                        id={fieldId(field)}
                        type="text"
                        inputMode="decimal"
                        value={line[field]}
                        required={required}
                        disabled={disabled}
                        onChange={(e) => dispatch({ type: "UPDATE", key: line.key, field, value: e.target.value })}
                        aria-invalid={error(field) ? true : undefined}
                        className="crm-field text-right tabular-nums"
                        style={suffixPadding(suffix)}
                      />
                      <InputSuffix suffix={suffix} />
                    </div>
                    {error(field) && <p className="crm-error">{error(field)}</p>}
                  </div>
                ))}
                <div className="col-span-2 md:col-span-1">
                  <p className="crm-label">Total línea</p>
                  <p className="flex min-h-10 items-center justify-end text-sm font-bold tabular-nums text-ink" aria-live="polite">
                    {formatMoney(computeLine(lineInputOf(line)).total, currency)}
                  </p>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      <Button type="button" variant="secondary" disabled={disabled} onClick={() => dispatch({ type: "ADD", key: crypto.randomUUID(), taxRate: defaultTaxRate })}>
        <Plus size={14} /> Añadir línea
      </Button>
      <DocumentTotals totals={totals} currency={currency} />
    </div>
  );
}
