import type { CSSProperties } from "react";
import type { ImageField } from "@/lib/web/document";
import type { MediaResolver, ResolvedImage } from "@/lib/web/media/resolver";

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
  // Templates frame images up to the viewport width; the browser picks the width from the set.
  const sizes = (resolved: ResolvedImage) => (resolved.srcSet ? "100vw" : undefined);
  const img = (
    <img
      src={desktop.src}
      srcSet={desktop.srcSet}
      sizes={sizes(desktop)}
      width={desktop.width}
      height={desktop.height}
      alt={image.alt}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      className="block h-full w-full object-cover"
    />
  );
  const differs = mobile && (mobile.src !== desktop.src || mobile.srcSet !== desktop.srcSet);
  return (
    <div className={className} style={style}>
      {differs ? (
        <picture>
          <source
            media={MOBILE_QUERY}
            srcSet={mobile.srcSet ?? mobile.src}
            sizes={sizes(mobile)}
            width={mobile.width}
            height={mobile.height}
          />
          {img}
        </picture>
      ) : (
        img
      )}
    </div>
  );
}
