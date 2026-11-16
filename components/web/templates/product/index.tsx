import type { JSX } from "react";
import type { SectionType } from "@/lib/web/document";
import type { RenderContext, RenderedSection, TemplateProps } from "../shared/types";
import { Cards } from "./cards";
import { Cta } from "./cta";
import { Faq } from "./faq";
import { Footer } from "./footer";
import { Gallery } from "./gallery";
import { Header } from "./header";
import { Hero } from "./hero";
import { Plans } from "./plans";
import { Steps } from "./steps";
import type { Tone } from "./styles";
import { Value } from "./value";

const DARK: SectionType[] = ["value", "cta"];

// Tiles below the header, in order. Light tiles alternate background/surface (the header bar is surface, so the
// hero is background); value and cta are dark unless the previous tile is already dark. Sections can be reordered
// or hidden, so tones follow the rendered order and two neighbouring tiles never share a colour.
function withTones(sections: RenderedSection[]): { tile: RenderedSection; tone: Tone }[] {
  let previous: Tone = "surface";
  let light: Tone = "surface";
  return sections.map((tile) => {
    if (DARK.includes(tile.section.type) && previous !== "dark") previous = "dark";
    else previous = light = light === "background" ? "surface" : "background";
    return { tile, tone: previous };
  });
}

// Section types this template does not use never pass checkSections; they are skipped here.
function renderTile({ section, anchor }: RenderedSection, tone: Tone, ctx: RenderContext): JSX.Element | null {
  const key = section.id;
  const props = { anchor, ctx, tone };
  switch (section.type) {
    case "hero":
      return <Hero key={key} {...props} section={section} />;
    case "value":
      return <Value key={key} {...props} section={section} />;
    case "cards":
      return <Cards key={key} {...props} section={section} />;
    case "gallery":
      return <Gallery key={key} {...props} section={section} />;
    case "steps":
      return <Steps key={key} {...props} section={section} />;
    case "plans":
      return <Plans key={key} {...props} section={section} />;
    case "faq":
      return <Faq key={key} {...props} section={section} />;
    case "cta":
      return <Cta key={key} {...props} section={section} />;
    case "footer":
      return <Footer key={key} {...props} section={section} />;
    default:
      return null;
  }
}

export function ProductTemplate({ sections, ctx }: TemplateProps) {
  const header = sections.find((s) => s.section.type === "header");
  const tiles = sections.filter((s) => s.section.type !== "header");
  const rendered = withTones(tiles).map(({ tile, tone }) => ({
    type: tile.section.type,
    element: renderTile(tile, tone, ctx),
  }));
  return (
    <>
      {header?.section.type === "header" && <Header section={header.section} anchor={header.anchor} ctx={ctx} />}
      <main>{rendered.filter((r) => r.type !== "footer").map((r) => r.element)}</main>
      {rendered.filter((r) => r.type === "footer").map((r) => r.element)}
    </>
  );
}
