import { clsx } from "clsx";
import type { CSSProperties, JSX } from "react";
import { sectionAnchors, type WebDocument } from "@/lib/web/document";
import { bebasFont, interFont } from "@/lib/web/fonts";
import type { MediaResolver } from "@/lib/web/media/resolver";
import { PALETTES, paletteCssVars, type PaletteKey } from "@/lib/web/palettes";
import type { TemplateKey } from "@/lib/web/templates";
import { CampaignTemplate } from "./templates/campaign";
import { ProductTemplate } from "./templates/product";
import { ServicesTemplate } from "./templates/services";
import type { LeadFormMode, TemplateProps } from "./templates/shared/types";

export const TEMPLATE_RENDERERS: Record<TemplateKey, (props: TemplateProps) => JSX.Element> = {
  services: ServicesTemplate,
  product: ProductTemplate,
  campaign: CampaignTemplate,
};

// next/font variable classes each template needs (--web-font-sans, --web-font-display) and its base font stack.
const SANS = "font-[family-name:var(--web-font-sans)]";
const TEMPLATE_FONTS: Record<TemplateKey, string> = {
  services: clsx(interFont.variable, SANS),
  // system-ui first, Inter as the fallback (spec section 5).
  product: clsx(interFont.variable, "font-[family-name:system-ui,var(--web-font-sans),sans-serif]"),
  campaign: clsx(interFont.variable, bebasFont.variable, SANS),
};

type LandingProps = {
  document: WebDocument;
  template: TemplateKey;
  palette: PaletteKey;
  resolveMedia: MediaResolver;
  // Empty until the trade name is configured; the landing then uses neutral wording.
  companyName: string | null;
  // Public pages post the form, the draft preview only simulates it; CRM renders keep it disabled.
  form?: LeadFormMode;
};

const DISABLED_FORM: LeadFormMode = { kind: "disabled" };

const COMPANY_NAME_FALLBACK = "la empresa";

// Server-rendered landing. The root carries the palette as CSS variables; templates read only those.
// Focus ring: `primary` on light sections; dark sections override --web-focus with `onPrimary`.
export function Landing({
  document,
  template,
  palette,
  resolveMedia,
  companyName,
  form = DISABLED_FORM,
}: LandingProps) {
  const Template = TEMPLATE_RENDERERS[template];
  const anchors = sectionAnchors(document.sections);
  const sections = document.sections
    .filter((section) => !section.hidden)
    .map((section) => ({ section, anchor: anchors[section.id] ?? section.type }));
  return (
    <div
      data-template={template}
      data-palette={palette}
      style={paletteCssVars(PALETTES[palette]) as CSSProperties}
      className={clsx(
        TEMPLATE_FONTS[template],
        "min-h-screen bg-[var(--web-background)] text-[var(--web-text)] antialiased",
        // Self-contained ring: does not depend on the CRM global :focus-visible rule.
        "[--web-focus:var(--web-primary)] [&_:focus-visible]:outline [&_:focus-visible]:outline-2",
        "[&_:focus-visible]:outline-offset-2 [&_:focus-visible]:outline-[var(--web-focus)]",
      )}
    >
      <Template
        sections={sections}
        ctx={{
          anchors: Object.values(anchors),
          resolveMedia,
          companyName: companyName || COMPANY_NAME_FALLBACK,
          privacyUrl: document.meta.privacyUrl,
          form,
        }}
      />
    </div>
  );
}
