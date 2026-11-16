import { clsx } from "clsx";
import { FaqList } from "../shared/faq-list";
import type { SectionProps } from "../shared/types";
import { body, container, h2, muted } from "./styles";

const classes = {
  list: "mt-6 md:mt-8",
  question: "py-6 text-[16px] font-medium leading-[1.75]",
  answer: clsx(body, muted, "pb-6"),
};

export function Faq({ section, anchor }: SectionProps<"faq">) {
  return (
    <section id={anchor}>
      <div className={container}>
        <div className="max-w-[960px]">
          <h2 className={h2}>{section.title}</h2>
          <FaqList items={section.items} classes={classes} />
        </div>
      </div>
    </section>
  );
}
