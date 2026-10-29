"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { createCategoryAction, createProductAction, setProductActiveAction, updateProductAction } from "@/app/(crm)/sales/products/actions";
import { MoneyInput } from "@/components/sales/money-input";
import { SubmitButton } from "@/components/forms/submit-button";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatusBadge } from "@/components/ui/badge";
import type { ActionResult, Product, ProductCategory } from "@/lib/sales/types";

type Props = {
  product?: Product;
  categories: ProductCategory[];
  defaultTaxRate: number;
};

export function ProductForm({ product, categories: initialCategories, defaultTaxRate }: Props) {
  const router = useRouter();
  const action = product ? updateProductAction.bind(null, product.id) : createProductAction;
  const [state, formAction, isPending] = useActionState<ActionResult<{ id: string }> | null, FormData>(action, null);
  const [categories, setCategories] = useState(initialCategories);
  const [categoryId, setCategoryId] = useState(product?.category_id ?? "");
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [categoryError, setCategoryError] = useState<string>();
  const [creatingCategory, setCreatingCategory] = useState(false);
  const errors = state && !state.ok ? state.fieldErrors ?? {} : {};

  useEffect(() => {
    if (!state) return;
    if (!state.ok) {
      toast.error(state.message);
      return;
    }
    toast.success(state.message);
    if (product) router.refresh();
    else router.push("/sales/products");
  }, [state, product, router]);

  // Not a form action, so the pending flag (also used by the UI) is managed by hand.
  async function addCategory() {
    if (creatingCategory) return;
    setCategoryError(undefined);
    setCreatingCategory(true);
    try {
      const result = await createCategoryAction({ name: (newCategory ?? "").trim() });
      if (!result.ok) {
        setCategoryError(result.fieldErrors?.name ?? result.message);
        return;
      }
      const created = result.data!;
      setCategories((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name, "es")));
      setCategoryId(created.id);
      setNewCategory(null);
      toast.success(result.message);
    } catch (error) {
      setCategoryError(error instanceof Error ? error.message : "No se pudo crear la categoría.");
    } finally {
      setCreatingCategory(false);
    }
  }

  async function toggleActive(active: boolean) {
    const result = await setProductActiveAction(product!.id, active);
    if (result.ok) {
      toast.success(result.message);
      router.refresh();
    } else {
      toast.error(result.message);
    }
  }

  const text = (name: string, label: string, extra: { required?: boolean; maxLength: number }) => (
    <div>
      <label className={`crm-label${extra.required ? " crm-label-required" : ""}`} htmlFor={`product-${name}`}>{label}</label>
      <input
        id={`product-${name}`}
        name={name}
        defaultValue={(product?.[name as "name" | "sku" | "barcode"] as string | null) ?? ""}
        required={extra.required}
        maxLength={extra.maxLength}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={errors[name] ? `product-${name}-error` : undefined}
        className="crm-field"
      />
      {errors[name] && <p id={`product-${name}-error`} className="crm-error">{errors[name]}</p>}
    </div>
  );

  return (
    <div className="space-y-5">
      {/* onSubmit instead of action=: React 19 resets uncontrolled fields after a form action, which would wipe the input on validation errors. */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const formData = new FormData(e.currentTarget);
          startTransition(() => formAction(formData));
        }}
        className="crm-card rounded-2xl p-5 sm:p-7">
        <section className="crm-form-section">
          <h3 className="crm-form-title">Producto</h3>
          <p className="crm-form-copy">Cómo aparece en presupuestos, pedidos y facturas.</p>
          <div className="mt-4 space-y-4">
            {text("name", "Nombre", { required: true, maxLength: 200 })}
            <div>
              <label className="crm-label" htmlFor="product-description">Descripción</label>
              <textarea id="product-description" name="description" rows={3} maxLength={3000} defaultValue={product?.description ?? ""} className="crm-field" />
              {errors.description && <p className="crm-error">{errors.description}</p>}
            </div>
            <div>
              <label className="crm-label" htmlFor="product-categoryId">Categoría</label>
              <div className="flex gap-2">
                <select id="product-categoryId" name="categoryId" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="crm-field">
                  <option value="">Sin categoría</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                {newCategory === null && (
                  <Button type="button" variant="secondary" onClick={() => setNewCategory("")}><Plus size={14} /> Nueva categoría</Button>
                )}
              </div>
              {errors.categoryId && <p className="crm-error">{errors.categoryId}</p>}
              {newCategory !== null && (
                <div className="mt-2 flex flex-wrap items-start gap-2 rounded-xl bg-[#F4F4F8] p-3">
                  <div className="min-w-[200px] flex-1">
                    <label className="sr-only" htmlFor="new-category-name">Nombre de la nueva categoría</label>
                    <input
                      id="new-category-name"
                      value={newCategory}
                      maxLength={100}
                      placeholder="Nombre de la categoría"
                      onChange={(e) => setNewCategory(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          if (!creatingCategory) addCategory();
                        }
                      }}
                      aria-invalid={categoryError ? true : undefined}
                      aria-describedby={categoryError ? "new-category-error" : undefined}
                      className="crm-field"
                    />
                    {categoryError && <p id="new-category-error" className="crm-error">{categoryError}</p>}
                  </div>
                  <Button type="button" size="sm" disabled={creatingCategory} onClick={addCategory}>{creatingCategory ? "Creando…" : "Crear categoría"}</Button>
                  <Button type="button" size="sm" variant="secondary" disabled={creatingCategory} onClick={() => { setNewCategory(null); setCategoryError(undefined); }}>Cancelar</Button>
                </div>
              )}
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {text("sku", "SKU", { maxLength: 80 })}
              {text("barcode", "Código de barras", { maxLength: 80 })}
            </div>
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Precio</h3>
          <p className="crm-form-copy">El IVA por defecto procede de la configuración de ventas.</p>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            <MoneyInput name="salePrice" label="Precio de venta" required defaultValue={product?.sale_price} error={errors.salePrice} />
            <MoneyInput name="taxRate" label="IVA %" required suffix="%" defaultValue={product?.tax_rate ?? defaultTaxRate} error={errors.taxRate} />
            <MoneyInput name="costPrice" label="Coste" defaultValue={product?.cost_price} error={errors.costPrice} />
          </div>
        </section>

        <section className="crm-form-section">
          <h3 className="crm-form-title">Stock</h3>
          <p className="crm-form-copy">Desactiva el control de stock para servicios o productos bajo pedido.</p>
          <div className="mt-4 space-y-4">
            <label className="flex items-center gap-2 text-xs font-semibold text-[#111116]">
              <input type="checkbox" name="trackStock" defaultChecked={product?.track_stock ?? true} className="h-4 w-4 rounded border-[#D2D1DD]" />
              Controlar stock
            </label>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <MoneyInput name="stockQuantity" label="Stock actual" suffix="uds" defaultValue={product?.stock_quantity ?? 0} error={errors.stockQuantity} />
              <MoneyInput name="minimumStock" label="Stock mínimo" suffix="uds" defaultValue={product?.minimum_stock ?? 0} error={errors.minimumStock} />
            </div>
          </div>
        </section>

        <div className="mt-7 flex flex-wrap justify-end gap-2 border-t border-[#E3E2EC] pt-5">
          <Link href="/sales/products" className="inline-flex min-h-10 items-center rounded-[10px] border border-[#D2D1DD] bg-white px-4 text-xs font-bold text-[#55545F] hover:bg-[#F4F4F8]">Cancelar</Link>
          <SubmitButton pending={isPending} pendingText={product ? "Guardando…" : "Creando producto…"}>{product ? "Guardar cambios" : "Crear producto"}</SubmitButton>
        </div>
      </form>

      {product && (
        <section className="rounded-2xl border border-clay-100 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h3 className="text-xs font-bold text-[#111116]">Zona de peligro</h3>
              <p className="mt-1 flex items-center gap-2 text-xs text-[#55545F]">
                Estado actual: <StatusBadge status={product.active ? "ACTIVE" : "INACTIVE"} label={product.active ? "Activo" : "Inactivo"} />
              </p>
              <p className="mt-1 text-xs text-[#55545F]">Los productos no se eliminan: se desactivan y dejan de ofrecerse en nuevos documentos.</p>
            </div>
            <ConfirmDialog
              trigger={<Button type="button" variant={product.active ? "danger" : "secondary"}>{product.active ? "Desactivar producto" : "Reactivar producto"}</Button>}
              title={product.active ? "Desactivar producto" : "Reactivar producto"}
              description={product.active
                ? "El producto dejará de aparecer al crear presupuestos. Los documentos existentes no cambian."
                : "El producto volverá a estar disponible al crear presupuestos."}
              confirmLabel={product.active ? "Desactivar" : "Reactivar"}
              onConfirm={() => toggleActive(!product.active)}
            />
          </div>
        </section>
      )}
    </div>
  );
}
