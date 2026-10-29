import "server-only";
import { requireSalesPermission } from "@/lib/sales/permissions";
import { dbErrorMessage } from "@/lib/sales/errors";
import { isUuid } from "@/lib/sales/params";
import { orIlike } from "@/lib/services/sales/search";
import type { Product, ProductCategory } from "@/lib/sales/types";
import type { CategoryInput, ProductInput } from "@/lib/validations/sales";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export type ProductFilters = { q?: string; categoryId?: string; status?: "active" | "inactive" | "all" };

const nullable = (value: string) => value || null;

/** Columns writable from the product form; `active` is only set on creation (see setProductActive). */
function productRow(input: ProductInput) {
  return {
    name: input.name,
    description: nullable(input.description),
    sku: nullable(input.sku),
    barcode: nullable(input.barcode),
    category_id: nullable(input.categoryId),
    sale_price: input.salePrice,
    cost_price: input.costPrice,
    tax_rate: input.taxRate,
    stock_quantity: input.stockQuantity,
    minimum_stock: input.minimumStock,
    track_stock: input.trackStock,
  };
}

export async function listProducts({ q, categoryId, status = "all" }: ProductFilters = {}): Promise<Product[]> {
  const { permissions } = await requireSalesPermission();
  // Sellers without cost access only read the view that omits cost_price.
  const table = permissions.canViewCosts || permissions.canManageProducts ? "products" : "products_catalog";
  const supabase = await createServerSupabaseClient();
  let query = supabase.from(table).select("*").order("name");
  const term = q?.trim();
  if (term) query = query.or(orIlike(["name", "sku", "barcode"], term));
  if (isUuid(categoryId)) query = query.eq("category_id", categoryId);
  if (status !== "all") query = query.eq("active", status === "active");
  const { data, error } = await query;
  if (error) throw new Error(dbErrorMessage(error));
  return (data ?? []) as Product[];
}

/** Single product for editing; only catalog managers can open it, so cost_price is always present. */
export async function getProduct(id: string): Promise<Product | null> {
  await requireSalesPermission("canManageProducts");
  if (!isUuid(id)) return null;
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("products").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  return data as Product | null;
}

export async function createProduct(input: ProductInput): Promise<{ id: string }> {
  await requireSalesPermission("canManageProducts");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("products")
    .insert({ ...productRow(input), active: input.active })
    .select("id")
    .single();
  if (error) throw new Error(dbErrorMessage(error));
  return { id: data.id };
}

export async function updateProduct(id: string, input: ProductInput): Promise<{ id: string }> {
  await requireSalesPermission("canManageProducts");
  if (!isUuid(id)) throw new Error("Producto no encontrado.");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("products")
    .update(productRow(input))
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  if (!data) throw new Error("Producto no encontrado.");
  return { id: data.id };
}

export async function setProductActive(id: string, active: boolean): Promise<{ id: string }> {
  await requireSalesPermission("canManageProducts");
  if (!isUuid(id)) throw new Error("Producto no encontrado.");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("products")
    .update({ active })
    .eq("id", id)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(dbErrorMessage(error));
  if (!data) throw new Error("Producto no encontrado.");
  return { id: data.id };
}

export async function listCategories(): Promise<ProductCategory[]> {
  await requireSalesPermission();
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase.from("product_categories").select("*").order("name");
  if (error) throw new Error(dbErrorMessage(error));
  return (data ?? []) as ProductCategory[];
}

export async function createCategory(input: CategoryInput): Promise<ProductCategory> {
  await requireSalesPermission("canManageProducts");
  const supabase = await createServerSupabaseClient();
  const { data, error } = await supabase
    .from("product_categories")
    .insert({ name: input.name, description: nullable(input.description) })
    .select("*")
    .single();
  if (error) {
    if (error.code === "23505") throw new Error("Ya existe una categoría con ese nombre.");
    throw new Error(dbErrorMessage(error));
  }
  return data as ProductCategory;
}
