import { clsx } from "clsx";
import type { ReactNode } from "react";
import type { SectionType } from "@/lib/web/document";
import type { SectionProps } from "../shared/types";
import { tile, TONES, type Tone } from "./styles";

export type TileSectionProps<T extends SectionType> = SectionProps<T> & { tone: Tone };

// Full-bleed, unrounded band. data-tone lets tests check that neighbouring tiles never share a colour.
export function Tile({
  as: Tag = "section",
  anchor,
  tone,
  className,
  children,
}: {
  as?: "section" | "footer";
  anchor: string;
  tone: Tone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Tag id={anchor} data-tone={tone} className={clsx(TONES[tone], className ?? tile)}>
      {children}
    </Tag>
  );
}
