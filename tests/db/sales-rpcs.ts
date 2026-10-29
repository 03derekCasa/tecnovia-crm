import type { TestDb } from "./harness";

export type Line = {
  product_id?: string;
  description: string;
  quantity: number;
  unit_price: number;
  discount_percent: number;
  tax_rate: number;
};

export const service = (quantity: number, unitPrice: number, taxRate = 0): Line => ({
  description: "Servicio",
  quantity,
  unit_price: unitPrice,
  discount_percent: 0,
  tax_rate: taxRate,
});

/** Sales RPC helpers shared by the DB suites; every call runs as an authenticated user. */
export function rpcs(getDb: () => TestDb) {
  const call = async <R = unknown>(userId: string, sql: string, params: unknown[] = []) =>
    getDb().as(userId, async (tx) => (await tx.query<{ r: R }>(`select ${sql} as r`, params)).rows[0]!.r);

  const saveQuote = (userId: string, quote: Record<string, unknown>, lines: Line[]) =>
    call<string>(userId, "public.save_quote($1::jsonb, $2::jsonb)", [JSON.stringify(quote), JSON.stringify(lines)]);
  const setQuoteStatus = (userId: string, id: string, status: string) =>
    call(userId, "public.set_quote_status($1, $2)", [id, status]);
  const confirmQuote = (userId: string, id: string) => call<string>(userId, "public.confirm_quote($1)", [id]);
  const setOrderStatus = (userId: string, id: string, status: string) =>
    call(userId, "public.set_order_status($1, $2)", [id, status]);
  const createInvoice = (
    userId: string,
    orderId: string,
    lines: { order_line_id: string; quantity: number }[] | null = null,
    issueDate: string | null = null,
    dueDate: string | null = null,
    requestId: string | null = null,
  ) =>
    call<string>(
      userId,
      "public.create_invoice_from_order($1, $2::jsonb, coalesce($3::date, public.sales_today()), $4::date, p_request_id => $5::uuid)",
      [orderId, lines && JSON.stringify(lines), issueDate, dueDate, requestId],
    );
  const registerPayment = (userId: string, invoiceId: string, amount: number | string, requestId: string | null = null) =>
    call<string>(userId, "public.register_payment($1, $2::numeric, p_request_id => $3::uuid)", [
      invoiceId,
      amount,
      requestId,
    ]);

  /** Draft -> sent -> accepted -> confirmed order. */
  const newOrder = async (userId: string, lines: Line[], quote: Record<string, unknown> = { customer_name: "Acme" }) => {
    const quoteId = await saveQuote(userId, quote, lines);
    await setQuoteStatus(userId, quoteId, "SENT");
    await setQuoteStatus(userId, quoteId, "ACCEPTED");
    return { quoteId, orderId: await confirmQuote(userId, quoteId) };
  };

  return { call, saveQuote, setQuoteStatus, confirmQuote, setOrderStatus, createInvoice, registerPayment, newOrder };
}
