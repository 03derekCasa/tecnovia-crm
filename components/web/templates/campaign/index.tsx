import { clsx } from "clsx";
import type { JSX } from "react";
import type { RenderContext, RenderedSection, TemplateProps } from "../shared/types";
import { Cards } from "./cards";
import { Faq } from "./faq";
import { Footer } from "./footer";
import { Form } from "./form";
import { Gallery } from "./gallery";
import { Header } from "./header";
import { Hero } from "./hero";
import { Schedule } from "./schedule";
import { rhythmBottom, rhythmGap } from "./styles";
import { Testimonials } from "./testimonials";
import { Value } from "./value";

// Section types this template does not use never pass checkSections; they are skipped here.
function renderSection({ section, anchor }: RenderedSection, ctx: RenderContext): JSX.Element | null {
  const key = section.id;
  const props = { anchor, ctx };
  switch (section.type) {
    case "header":
      return <Header key={key} {...props} section={section} />;
    case "hero":
      return <Hero key={key} {...props} section={section} />;
    case "value":
      return <Value key={key} {...props} section={section} />;
    case "cards":
      return <Cards key={key} {...props} section={section} />;
    case "gallery":
      return <Gallery key={key} {...props} section={section} />;
    case "schedule":
      return <Schedule key={key} {...props} section={section} />;
    case "testimonials":
      return <Testimonials key={key} {...props} section={section} />;
    case "form":
      return <Form key={key} {...props} section={section} />;
    case "faq":
      return <Faq key={key} {...props} section={section} />;
    case "footer":
      return <Footer key={key} {...props} section={section} />;
    default:
      return null;
  }
}

// Sections stack with the 24/32/48 px rhythm as the only separator, like a printed catalogue.
export function CampaignTemplate({ sections, ctx }: TemplateProps) {
  const ofType = (match: (type: string) => boolean) =>
    sections.filter((s) => match(s.section.type)).map((s) => renderSection(s, ctx));
  return (
    <>
      {ofType((type) => type === "header")}
      <main className={clsx("flex flex-col", rhythmGap, rhythmBottom)}>
        {ofType((type) => type !== "header" && type !== "footer")}
      </main>
      {ofType((type) => type === "footer")}
    </>
  );
}
