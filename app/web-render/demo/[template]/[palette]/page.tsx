import { notFound } from "next/navigation";
import { Landing, TEMPLATE_RENDERERS } from "@/components/web/landing";
import { demoDocument } from "@/lib/web/demo-content";
import { demoMediaResolver } from "@/lib/web/media";
import { PALETTE_KEYS, type PaletteKey } from "@/lib/web/palettes";
import { TEMPLATE_KEYS, type TemplateKey } from "@/lib/web/templates";

const DEMO_NAME = "Tu empresa";

// Demo content of a template in a palette, as shown by the wizard preview.
export default async function DemoLandingPage({ params }: { params: Promise<{ template: string; palette: string }> }) {
  const { template, palette } = await params;
  const isTemplate = (TEMPLATE_KEYS as string[]).includes(template);
  const isPalette = (PALETTE_KEYS as string[]).includes(palette);
  if (!isTemplate || !isPalette || !TEMPLATE_RENDERERS[template as TemplateKey]) notFound();
  return (
    <Landing
      document={demoDocument(template as TemplateKey, DEMO_NAME)}
      template={template as TemplateKey}
      palette={palette as PaletteKey}
      resolveMedia={demoMediaResolver}
      companyName={DEMO_NAME}
    />
  );
}
