import { z } from "zod";

const SLUG_MAX = 60;
// SLUG_MAX, SLUG_RE and RESERVED_SLUGS mirror the web_pages slug check in migration 0016; change both together.
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const RESERVED_SLUGS = ["preview", "admin", "api", "login", "new"];

export const slugSchema = z
  .string()
  .trim()
  .min(3, "La dirección debe tener al menos 3 caracteres")
  .max(SLUG_MAX, `La dirección no puede superar ${SLUG_MAX} caracteres`)
  .regex(SLUG_RE, "Solo minúsculas, números y guiones simples entre palabras")
  .refine((slug) => !RESERVED_SLUGS.includes(slug), "Esa dirección está reservada");

export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, SLUG_MAX)
    .replace(/-+$/, "");
}
