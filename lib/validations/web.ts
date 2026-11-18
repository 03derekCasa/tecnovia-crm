import { z } from "zod";
import { webDocumentSchema, webPageMetaSchema } from "@/lib/web/document";
import { PALETTE_KEYS } from "@/lib/web/palettes";
import { slugSchema } from "@/lib/web/slug";
import { TEMPLATE_KEYS } from "@/lib/web/templates";

const name = (label: string) =>
  z
    .string()
    .trim()
    .min(3, `${label} debe tener al menos 3 caracteres`)
    .max(80, `${label} no puede superar 80 caracteres`);

// Length limits mirror the web_pages checks in migration 0016.
export const createWebPageSchema = z.object({
  internalName: name("El nombre interno"),
  publicName: name("El nombre público"),
  objective: z.string().trim().max(300, "El objetivo no puede superar 300 caracteres"),
  campaign: z.string().trim().max(80, "La campaña no puede superar 80 caracteres"),
  slug: slugSchema,
  template: z.enum(TEMPLATE_KEYS, "Elige una plantilla"),
  palette: z.enum(PALETTE_KEYS, "Elige una paleta"),
});

export type CreateWebPageInput = z.input<typeof createWebPageSchema>;
export type CreateWebPageData = z.output<typeof createWebPageSchema>;

// Page settings: SEO, social image, favicon and privacy URL (draft_document.meta) plus the slug.
export const webPageSettingsSchema = z.object({
  meta: webPageMetaSchema,
  slug: slugSchema,
});

export type WebPageSettingsData = z.output<typeof webPageSettingsSchema>;

// Template and palette change, with the draft already adapted to the template (lib/web/editor/template-switch.ts).
export const webPageDesignSchema = z.object({
  template: z.enum(TEMPLATE_KEYS, "Elige una plantilla"),
  palette: z.enum(PALETTE_KEYS, "Elige una paleta"),
  document: webDocumentSchema,
});

export type WebPageDesignData = z.output<typeof webPageDesignSchema>;
