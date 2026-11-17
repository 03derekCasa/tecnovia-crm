import { clsx } from "clsx";
import { FaqList } from "../shared/faq-list";
import { body, container, h2, muted } from "./styles";
import { Tile, type TileSectionProps } from "./tile";

const classes = {
  list: "mt-10 md:mt-16",
  question: "py-5 text-[19px] font-semibold leading-[1.3]",
  answer: clsx(body, muted, "pb-5"),
};

export function Faq({ section, anchor, tone }: TileSectionProps<"faq">) {
  return (
    <Tile anchor={anchor} tone={tone}>
      <div className={container}>
        <h2 className={clsx(h2, "text-center")}>{section.title}</h2>
        <FaqList items={section.items} classes={classes} />
      </div>
    </Tile>
  );
}
