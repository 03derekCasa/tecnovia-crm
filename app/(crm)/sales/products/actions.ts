"use server";

import { revalidatePath } from "next/cache";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { actionFailure, validationFailure } from "@/lib/sales/errors";
import { categorySchema, productSchema } from "@/lib/validations/sales";
import { createCategory, createProduct, setProductActive, updateProduct } from "@/lib/services/sales/products";
import type { ActionResult, ProductCategory } from "@/lib/sales/types";

function parseProduct(formData: FormData) {
  // Unchecked checkboxes are absent from FormData.
  return productSchema.safeParse({ ...Object.fromEntries(formData), trackStock: formData.has("trackStock") });
}

export async function createProductAction(_prev: ActionResult<{ id: string }> | null, formData: FormData): Promise<ActionResult<{ id: string }>> {
  await requireSalesPermission("canManageProducts");
  const parsed = parseProduct(formData);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const data = await createProduct(parsed.data);
    revalidatePath("/sales/products");
    return { ok: true, message: "Producto creado", data };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function updateProductAction(id: string, _prev: ActionResult<{ id: string }> | null, formData: FormData): Promise<ActionResult<{ id: string }>> {
  await requireSalesPermission("canManageProducts");
  const parsed = parseProduct(formData);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const data = await updateProduct(id, parsed.data);
    revalidatePath("/sales/products");
    return { ok: true, message: "Producto guardado", data };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function setProductActiveAction(id: string, active: boolean): Promise<ActionResult<{ id: string }>> {
  await requireSalesPermission("canManageProducts");
  try {
    const data = await setProductActive(id, active);
    revalidatePath("/sales/products");
    return { ok: true, message: active ? "Producto reactivado" : "Producto desactivado", data };
  } catch (error) {
    return actionFailure(error);
  }
}

export async function createCategoryAction(input: { name: string; description?: string }): Promise<ActionResult<ProductCategory>> {
  await requireSalesPermission("canManageProducts");
  const parsed = categorySchema.safeParse(input);
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const data = await createCategory(parsed.data);
    revalidatePath("/sales/products");
    return { ok: true, message: "Categoría creada", data };
  } catch (error) {
    return actionFailure(error);
  }
}
