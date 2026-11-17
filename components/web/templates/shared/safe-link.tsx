import { isSafeHref, type LinkField } from "@/lib/web/document";

// Renders a document link only if its scheme is allowed and its anchor exists; otherwise plain text
// without the link/button classes, so it never looks actionable.
export function SafeLink({ link, anchors, className }: { link: LinkField; anchors: string[]; className?: string }) {
  if (!isSafeHref(link.href, anchors)) return <span>{link.label}</span>;
  const external = !link.href.startsWith("#");
  return (
    <a href={link.href} className={className} rel={external ? "noopener noreferrer" : undefined}>
      {link.label}
    </a>
  );
}
