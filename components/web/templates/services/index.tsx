import type { JSX } from "react";
import type { RenderContext, RenderedSection, TemplateProps } from "../shared/types";
import { Cards } from "./cards";
import { Faq } from "./faq";
import { Footer } from "./footer";
import { Form } from "./form";
import { Header } from "./header";
import { Hero } from "./hero";
import { Stats } from "./stats";
import { Steps } from "./steps";
import { Testimonials } from "./testimonials";

// Section types this template does not use never pass checkSections; they are skipped here.
function renderSection({ section, anchor }: RenderedSection, ctx: RenderContext): JSX.Element | null {
  const key = section.id;
  switch (section.type) {
    case "header":
      return <Header key={key} section={section} anchor={anchor} ctx={ctx} />;
    case "hero":
      return <Hero key={key} section={section} anchor={anchor} ctx={ctx} />;
    case "cards":
      return <Cards key={key} section={section} anchor={anchor} ctx={ctx} />;
    case "steps":
      return <Steps key={key} section={section} anchor={anchor} ctx={ctx} />;
    case "stats":
      return <Stats key={key} section={section} anchor={anchor} ctx={ctx} />;
    case "testimonials":
      return <Testimonials key={key} section={section} anchor={anchor} ctx={ctx} />;
    case "faq":
      return <Faq key={key} section={section} anchor={anchor} ctx={ctx} />;
    case "form":
      return <Form key={key} section={section} anchor={anchor} ctx={ctx} />;
    case "footer":
      return <Footer key={key} section={section} anchor={anchor} ctx={ctx} />;
    default:
      return null;
  }
}

export function ServicesTemplate({ sections, ctx }: TemplateProps) {
  const ofType = (match: (type: string) => boolean) =>
    sections.filter((s) => match(s.section.type)).map((s) => renderSection(s, ctx));
  return (
    <>
      {ofType((type) => type === "header")}
      <main>{ofType((type) => type !== "header" && type !== "footer")}</main>
      {ofType((type) => type === "footer")}
    </>
  );
}
