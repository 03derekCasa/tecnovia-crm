import { formatMoney, formatQuantity, type computeTotals } from "@/lib/sales/money";

export function DocumentTotals({ totals, currency }: { totals: ReturnType<typeof computeTotals>; currency: string }) {
  const row = "flex items-center justify-between gap-6 text-xs";
  return (
    <dl className="ml-auto w-full max-w-sm space-y-2 tabular-nums">
      <div className={row}>
        <dt className="text-secondary">Base imponible</dt>
        <dd className="font-semibold text-ink">{formatMoney(totals.subtotal, currency)}</dd>
      </div>
      {Number(totals.discountTotal) > 0 && (
        <div className={row}>
          <dt className="text-secondary">Descuentos aplicados</dt>
          <dd className="text-secondary">−{formatMoney(totals.discountTotal, currency)}</dd>
        </div>
      )}
      {totals.taxBreakdown.map((t) => (
        <div key={t.rate} className={row}>
          <dt className="text-secondary">IVA {formatQuantity(t.rate)} % <span className="text-muted">sobre {formatMoney(t.base, currency)}</span></dt>
          <dd className="text-ink">{formatMoney(t.tax, currency)}</dd>
        </div>
      ))}
      <div className={`${row} border-t border-line-soft pt-2`}>
        <dt className="text-sm font-bold text-ink">Total</dt>
        <dd className="text-base font-bold text-ink">{formatMoney(totals.total, currency)}</dd>
      </div>
    </dl>
  );
}
