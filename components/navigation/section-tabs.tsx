export function SectionTabs({ items }: { items: { label: string; href: string; active?: boolean }[] }) {
  return (
    <nav className="crm-tabs" aria-label="Secciones de la ficha">
      {items.map((item, index) => (
        <a key={item.href} href={item.href} className="crm-tab" data-active={item.active ?? index === 0}>{item.label}</a>
      ))}
    </nav>
  );
}
