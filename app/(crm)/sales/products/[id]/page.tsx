import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/navigation/breadcrumbs";
import { ProductForm } from "@/components/sales/product-form";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { getProduct, listCategories } from "@/lib/services/sales/products";
import { getCompanySettings } from "@/lib/services/sales/settings";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditProductPage({ params }: { params: { id: string } }) {
  await requireSalesPermission("canManageProducts");
  if (!UUID.test(params.id)) notFound();
  const [product, categories, settings] = await Promise.all([getProduct(params.id), listCategories(), getCompanySettings()]);
  if (!product) notFound();

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Breadcrumbs items={[{ label: "Productos", href: "/sales/products" }, { label: product.name }]} />
      <header>
        <p className="crm-kicker">Catálogo</p>
        <h2 className="mt-1 text-2xl font-bold tracking-[-.04em] text-[#111116]">Editar producto</h2>
        <p className="mt-1 text-xs text-[#55545F]">Los cambios no afectan a documentos ya emitidos.</p>
      </header>
      <ProductForm product={product} categories={categories} defaultTaxRate={settings.default_tax_rate} />
    </div>
  );
}
