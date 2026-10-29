import type { NextRequest } from "next/server";
import { renderQuotePdf } from "@/components/sales/pdf/quote-pdf";
import { getPdfLogo, pdfAccessError, pdfNotFound, pdfResponse } from "@/lib/services/sales/pdf";
import { getQuote } from "@/lib/services/sales/quotes";
import { getCompanySettings } from "@/lib/services/sales/settings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const denied = await pdfAccessError("canSell");
  if (denied) return denied;
  // RLS limits sellers to their own quotes: an unreadable quote is a 404.
  const quote = await getQuote(params.id);
  if (!quote) return pdfNotFound();
  const [settings, logo] = await Promise.all([getCompanySettings(), getPdfLogo()]);
  return pdfResponse(request, await renderQuotePdf({ quote, settings, logo }), quote.number);
}
