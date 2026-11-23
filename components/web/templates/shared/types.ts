import type { Section, SectionType } from "@/lib/web/document";
import type { MediaResolver } from "@/lib/web/media/resolver";

// What every section of every template needs besides its own content.
export type RenderContext = {
  /** Anchors of the visible sections; links to any other anchor are dropped. */
  anchors: string[];
  resolveMedia: MediaResolver;
  companyName: string;
  privacyUrl: string;
};

export type RenderedSection = { section: Section; anchor: string };

/** Visible sections only, in document order, each with its anchor id. */
export type TemplateProps = { sections: RenderedSection[]; ctx: RenderContext };

export type SectionProps<T extends SectionType> = {
  section: Extract<Section, { type: T }>;
  anchor: string;
  ctx: RenderContext;
};
