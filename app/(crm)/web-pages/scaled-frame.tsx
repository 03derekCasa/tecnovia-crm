import { clsx } from "clsx";

type ScaledFrameProps = {
  src: string;
  title: string;
  /** Viewport the landing is rendered at, in CSS pixels. */
  width: number;
  height: number;
  /** Visual scale of the viewport inside the frame (1 = actual size). */
  scale: number;
  lazy?: boolean;
  /** Thumbnails ignore pointer, keyboard and assistive technology so the surrounding card handles selection. */
  interactive?: boolean;
  className?: string;
};

// Renders a page at a real viewport width and shrinks it with a CSS transform into a fixed-size frame.
export function ScaledFrame({ src, title, width, height, scale, lazy, interactive = true, className }: ScaledFrameProps) {
  return (
    <div
      className={clsx("max-w-full overflow-hidden rounded-xl border border-line-strong bg-panel", className)}
      style={{ width: width * scale, height: height * scale }}
    >
      <iframe
        src={src}
        title={title}
        loading={lazy ? "lazy" : undefined}
        tabIndex={interactive ? undefined : -1}
        aria-hidden={interactive ? undefined : true}
        className={clsx("origin-top-left border-0", !interactive && "pointer-events-none")}
        style={{ width, height, transform: `scale(${scale})` }}
      />
    </div>
  );
}
