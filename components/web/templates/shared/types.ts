import type { Section, SectionType } from "@/lib/web/document";
import type { MediaResolver } from "@/lib/web/media/resolver";

/** How the landing form behaves: inert (CRM renders), local only (draft preview) or posting to the page endpoint. */
export type LeadFormMode = { kind: "disabled" } | { kind: "preview" } | { kind: "live"; slug: string };

// What every section of every template needs besides its own content.
export type RenderContext = {
  /** Anchors of the visible sections; links to any other anchor are dropped. */
  anchors: string[];
  resolveMedia: MediaResolver;
  companyName: string;
  privacyUrl: string;
  form: LeadFormMode;
};

/** The serialisable part of the context the client form needs (functions cannot cross to the client). */
export type LeadFormContext = Pick<RenderContext, "anchors" | "companyName" | "privacyUrl" | "form">;

export function leadFormContext({ anchors, companyName, privacyUrl, form }: RenderContext): LeadFormContext {
  return { anchors, companyName, privacyUrl, form };
}

export type RenderedSection = { section: Section; anchor: string };

/** Visible sections only, in document order, each with its anchor id. */
export type TemplateProps = { sections: RenderedSection[]; ctx: RenderContext };

export type SectionProps<T extends SectionType> = {
  section: Extract<Section, { type: T }>;
  anchor: string;
  ctx: RenderContext;
};
