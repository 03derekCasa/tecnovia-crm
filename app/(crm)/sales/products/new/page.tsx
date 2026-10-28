import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { ProductForm } from "@/components/sales/product-form";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { listCategories } from "@/lib/services/sales/products";
import { getCompanySettings } from "@/lib/services/sales/settings";

export default async function NewProductPage() {
  await requireSalesPermission("canManageProducts");
  const [categories, settings] = await Promise.all([listCategories(), getCompanySettings()]);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Breadcrumbs items={[{ label: "Productos", href: "/sales/products" }, { label: "Nuevo producto" }]} />
      <header>
        <p className="crm-kicker">Catálogo</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Nuevo producto</h2>
        <p className="mt-1 text-xs text-[#55545F]">Define precio, IVA y stock para poder añadirlo a presupuestos.</p>
      </header>
      <ProductForm categories={categories} defaultTaxRate={settings.default_tax_rate} />
    </div>
  );
}
