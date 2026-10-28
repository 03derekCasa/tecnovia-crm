import Decimal from "decimal.js";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { PDF_LOGO_FORMATS } from "@/lib/sales/logo";
import { computeLine, computeTotals, formatMoney, formatQuantity } from "@/lib/sales/money";
import type { CompanySettings, Quote, QuoteLine } from "@/lib/sales/types";

/** Logo bytes as returned by getCompanyLogoBytes (or the bundled Tecnovia fallback). */
export type PdfLogo = { data: Uint8Array; mime: string } | null;

export type PdfLine = Pick<QuoteLine, "id" | "description" | "quantity" | "unit_price" | "discount_percent" | "tax_rate">;

export type PdfCustomer = Pick<Quote, "customer_name" | "customer_tax_id" | "customer_address" | "customer_email" | "customer_phone">;

export type SalesPdfProps = {
  title: "Presupuesto" | "Factura";
  number: string;
  dates: { label: string; value: string }[];
  customer: PdfCustomer;
  salesperson: string | null;
  lines: PdfLine[];
  currency: string;
  /** Invoices only: amounts paid and pending plus the payment status text. */
  payment?: { paid: number; due: number; status: string };
  notes: string | null;
  terms: string | null;
  settings: CompanySettings;
  logo: PdfLogo;
};

const INK = "#111116";
const MUTED = "#55545F";
const RULE = "#E3E2EC";
// The built-in Helvetica only covers WinAnsi: copy must avoid characters outside it (e.g. U+2212 minus).

// Spanish words must never be split with hyphens.
// No lineHeight anywhere: react-pdf 4.9 drops `render` texts (the page-number footer) that inherit one.
Font.registerHyphenationCallback((word) => [word]);

const styles = StyleSheet.create({
  page: { paddingTop: 40, paddingBottom: 56, paddingHorizontal: 40, fontFamily: "Helvetica", fontSize: 9, color: INK },
  header: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 24 },
  company: { flexDirection: "row", gap: 12, flexShrink: 1 },
  logo: { width: 64, height: 64, objectFit: "contain" },
  tradeName: { fontFamily: "Helvetica-Bold", fontSize: 13, marginBottom: 2 },
  muted: { color: MUTED },
  documentBlock: { alignItems: "flex-end", minWidth: 160 },
  title: { fontFamily: "Helvetica-Bold", fontSize: 20 },
  number: { fontFamily: "Helvetica-Bold", fontSize: 11, marginTop: 2, marginBottom: 6 },
  metaRow: { flexDirection: "row", gap: 8 },
  parties: { flexDirection: "row", gap: 24, marginTop: 24, paddingVertical: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: RULE },
  party: { flex: 1 },
  kicker: { fontFamily: "Helvetica-Bold", fontSize: 7, color: MUTED, textTransform: "uppercase", letterSpacing: 0.8, marginBottom: 4 },
  strong: { fontFamily: "Helvetica-Bold" },
  table: { marginTop: 20 },
  row: { flexDirection: "row", paddingVertical: 6, borderBottomWidth: 1, borderColor: RULE },
  headRow: { flexDirection: "row", paddingBottom: 6, borderBottomWidth: 1, borderColor: INK },
  headCell: { fontFamily: "Helvetica-Bold", fontSize: 7, color: MUTED, textTransform: "uppercase", letterSpacing: 0.6 },
  description: { flex: 1, paddingRight: 8 },
  quantity: { width: 44, textAlign: "right" },
  price: { width: 70, textAlign: "right" },
  rate: { width: 40, textAlign: "right" },
  amount: { width: 76, textAlign: "right" },
  summary: { flexDirection: "row", justifyContent: "space-between", gap: 24, marginTop: 16 },
  breakdown: { width: 220 },
  breakdownCell: { flex: 1, textAlign: "right" },
  totals: { width: 220 },
  totalRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3 },
  grandTotal: { flexDirection: "row", justifyContent: "space-between", marginTop: 4, paddingTop: 6, borderTopWidth: 1, borderColor: INK },
  grandTotalText: { fontFamily: "Helvetica-Bold", fontSize: 12 },
  paymentRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3, borderTopWidth: 1, borderColor: RULE, marginTop: 6, paddingTop: 6 },
  texts: { flexDirection: "row", gap: 24, marginTop: 24 },
  textBlock: { flex: 1 },
  footer: { position: "absolute", bottom: 24, left: 40, right: 40, paddingTop: 8, borderTopWidth: 1, borderColor: RULE },
  footerText: { fontSize: 7, color: MUTED, textAlign: "center" },
});

const toLineInput = (l: PdfLine) => ({ quantity: l.quantity, unitPrice: l.unit_price, discountPercent: l.discount_percent, taxRate: l.tax_rate });

function CompanyBlock({ settings, logo }: { settings: CompanySettings; logo: PdfLogo }) {
  const format = logo ? PDF_LOGO_FORMATS[logo.mime] : undefined;
  const location = [[settings.postal_code, settings.city].filter(Boolean).join(" "), settings.country].filter(Boolean).join(", ");
  return (
    <View style={styles.company}>
      {logo && format && (
        // eslint-disable-next-line jsx-a11y/alt-text -- react-pdf Image has no alt attribute
        <Image style={styles.logo} src={{ data: Buffer.from(logo.data), format }} />
      )}
      <View>
        <Text style={styles.tradeName}>{settings.trade_name || "Tecnovia"}</Text>
        {settings.legal_name && <Text style={styles.muted}>{settings.legal_name}</Text>}
        {settings.tax_id && <Text style={styles.muted}>NIF: {settings.tax_id}</Text>}
        {settings.address && <Text style={styles.muted}>{settings.address}</Text>}
        {location && <Text style={styles.muted}>{location}</Text>}
        {settings.email && <Text style={styles.muted}>{settings.email}</Text>}
        {settings.phone && <Text style={styles.muted}>{settings.phone}</Text>}
      </View>
    </View>
  );
}

function TotalRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.totalRow}>
      <Text style={styles.muted}>{label}</Text>
      <Text>{value}</Text>
    </View>
  );
}

function SalesDocumentPdf(props: SalesPdfProps) {
  const { title, number, dates, customer, salesperson, lines, currency, payment, notes, terms, settings, logo } = props;
  const money = (value: string | number) => formatMoney(value, currency);
  const totals = computeTotals(lines.map(toLineInput));
  const gross = new Decimal(totals.subtotal).plus(totals.discountTotal).toFixed(2);

  return (
    <Document title={`${title} ${number}`} author={settings.trade_name || "Tecnovia"} creator="Tecnovia CRM" producer="Tecnovia CRM">
      <Page size="A4" style={styles.page}>
        <View style={styles.header}>
          <CompanyBlock settings={settings} logo={logo} />
          <View style={styles.documentBlock}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.number}>{number}</Text>
            {dates.map((d) => (
              <View key={d.label} style={styles.metaRow}>
                <Text style={styles.muted}>{d.label}</Text>
                <Text>{d.value}</Text>
              </View>
            ))}
          </View>
        </View>

        <View style={styles.parties}>
          <View style={styles.party}>
            <Text style={styles.kicker}>Cliente</Text>
            <Text style={styles.strong}>{customer.customer_name || "—"}</Text>
            {customer.customer_tax_id && <Text style={styles.muted}>NIF: {customer.customer_tax_id}</Text>}
            {customer.customer_address && <Text style={styles.muted}>{customer.customer_address}</Text>}
            {customer.customer_email && <Text style={styles.muted}>{customer.customer_email}</Text>}
            {customer.customer_phone && <Text style={styles.muted}>{customer.customer_phone}</Text>}
          </View>
          <View style={styles.party}>
            <Text style={styles.kicker}>Comercial</Text>
            <Text>{salesperson || "—"}</Text>
          </View>
        </View>

        <View style={styles.table}>
          <View style={styles.headRow}>
            <Text style={[styles.headCell, styles.description]}>Descripción</Text>
            <Text style={[styles.headCell, styles.quantity]}>Cant.</Text>
            <Text style={[styles.headCell, styles.price]}>Precio</Text>
            <Text style={[styles.headCell, styles.rate]}>Dto.</Text>
            <Text style={[styles.headCell, styles.rate]}>IVA</Text>
            <Text style={[styles.headCell, styles.amount]}>Importe</Text>
          </View>
          {lines.map((line) => (
            <View key={line.id} style={styles.row} wrap={false}>
              <Text style={styles.description}>{line.description}</Text>
              <Text style={styles.quantity}>{formatQuantity(line.quantity)}</Text>
              <Text style={styles.price}>{money(line.unit_price)}</Text>
              <Text style={styles.rate}>{formatQuantity(line.discount_percent)} %</Text>
              <Text style={styles.rate}>{formatQuantity(line.tax_rate)} %</Text>
              <Text style={styles.amount}>{money(computeLine(toLineInput(line)).subtotal)}</Text>
            </View>
          ))}
        </View>

        <View style={styles.summary} wrap={false}>
          <View style={styles.breakdown}>
            <Text style={styles.kicker}>Desglose de impuestos</Text>
            <View style={styles.headRow}>
              <Text style={[styles.headCell, styles.breakdownCell, { textAlign: "left" }]}>Tipo</Text>
              <Text style={[styles.headCell, styles.breakdownCell]}>Base</Text>
              <Text style={[styles.headCell, styles.breakdownCell]}>Cuota</Text>
            </View>
            {totals.taxBreakdown.map((t) => (
              <View key={t.rate} style={styles.row}>
                <Text style={[styles.breakdownCell, { textAlign: "left" }]}>IVA {formatQuantity(t.rate)} %</Text>
                <Text style={styles.breakdownCell}>{money(t.base)}</Text>
                <Text style={styles.breakdownCell}>{money(t.tax)}</Text>
              </View>
            ))}
          </View>

          <View style={styles.totals}>
            <TotalRow label="Subtotal" value={money(gross)} />
            <TotalRow label="Descuentos" value={`-${money(totals.discountTotal)}`} />
            <TotalRow label="Impuestos" value={money(totals.taxTotal)} />
            <View style={styles.grandTotal}>
              <Text style={styles.grandTotalText}>Total</Text>
              <Text style={styles.grandTotalText}>{money(totals.total)}</Text>
            </View>
            {payment && (
              <>
                <View style={styles.paymentRow}>
                  <Text style={styles.muted}>Pagado</Text>
                  <Text>{money(payment.paid)}</Text>
                </View>
                <TotalRow label="Pendiente" value={money(payment.due)} />
                <TotalRow label="Estado del pago" value={payment.status} />
              </>
            )}
          </View>
        </View>

        {(notes || terms) && (
          <View style={styles.texts} wrap={false}>
            {notes && (
              <View style={styles.textBlock}>
                <Text style={styles.kicker}>Notas</Text>
                <Text style={styles.muted}>{notes}</Text>
              </View>
            )}
            {terms && (
              <View style={styles.textBlock}>
                <Text style={styles.kicker}>Condiciones</Text>
                <Text style={styles.muted}>{terms}</Text>
              </View>
            )}
          </View>
        )}

        <View style={styles.footer} fixed>
          <Text
            style={styles.footerText}
            render={({ pageNumber, totalPages }) => `Documento comercial generado por Tecnovia CRM · Página ${pageNumber} de ${totalPages}`}
          />
        </View>
      </Page>
    </Document>
  );
}

export function renderSalesPdf(props: SalesPdfProps): Promise<Buffer> {
  return renderToBuffer(<SalesDocumentPdf {...props} />);
}
