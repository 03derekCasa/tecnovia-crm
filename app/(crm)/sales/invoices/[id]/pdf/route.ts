import type { NextRequest } from "next/server";
import { renderInvoicePdf } from "@/components/sales/pdf/invoice-pdf";
import { getInvoice } from "@/lib/services/sales/invoices";
import { getPdfLogo, pdfAccessError, pdfNotFound, pdfResponse } from "@/lib/services/sales/pdf";
import { getCompanySettings } from "@/lib/services/sales/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const denied = await pdfAccessError("canManageInvoices");
  if (denied) return denied;
  const invoice = await getInvoice(params.id);
  if (!invoice) return pdfNotFound();
  const [settings, logo] = await Promise.all([getCompanySettings(), getPdfLogo()]);
  return pdfResponse(request, await renderInvoicePdf({ invoice, settings, logo }), invoice.number);
}
