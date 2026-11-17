import { clsx } from "clsx";
import { FaqList } from "../shared/faq-list";
import type { SectionProps } from "../shared/types";
import { band, body, container, h2 } from "./styles";

const classes = {
  list: "mt-8",
  question: "py-5 text-[18px] font-medium leading-[24px]",
  answer: clsx(body, "pb-5"),
};

export function Faq({ section, anchor }: SectionProps<"faq">) {
  return (
    <section id={anchor} className={clsx(band, "bg-[var(--web-surface)]")}>
      <div className={clsx(container, "max-w-[864px]")}>
        <h2 className={h2}>{section.title}</h2>
        <FaqList items={section.items} classes={classes} />
      </div>
    </section>
  );
}
