import type { CSSProperties } from "react";
import type { ImageField } from "@/lib/web/document";
import type { MediaResolver } from "@/lib/web/media";

// Same breakpoint as the templates' md: (768px).
const MOBILE_QUERY = "(max-width: 767px)";

// Whether an image field will render, for layouts that change around a missing image.
export function hasImage(image: ImageField, resolveMedia: MediaResolver): boolean {
  return resolveMedia(image.media, "desktop") !== null;
}

// Cover-fitted image inside a frame the template sizes (ratio, radius). Nothing when the media cannot be resolved.
export function WebImage({
  image,
  resolveMedia,
  className,
  style,
  eager = false,
}: {
  image: ImageField;
  resolveMedia: MediaResolver;
  className?: string;
  style?: CSSProperties;
  eager?: boolean;
}) {
  const desktop = resolveMedia(image.media, "desktop");
  if (!desktop) return null;
  const mobile = resolveMedia(image.mobileMedia ?? image.media, "mobile");
  const img = (
    <img
      src={desktop}
      alt={image.alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className="block h-full w-full object-cover"
    />
  );
  return (
    <div className={className} style={style}>
      {mobile && mobile !== desktop ? (
        <picture>
          <source media={MOBILE_QUERY} srcSet={mobile} />
          {img}
        </picture>
      ) : (
        img
      )}
    </div>
  );
}
