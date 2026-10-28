import Link from "next/link";

type Datum = { label: string; value: number };

const WIDTH = 600;
const HEIGHT = 200;
const TOP = 18;
const BOTTOM = 22;

/** Vertical bars as inline SVG. Every value is printed above its bar, so nothing depends on hover. */
export function BarChart({
  data,
  valueFormatter,
  title,
}: {
  data: Datum[];
  valueFormatter: (value: number) => string;
  title: string;
}) {
  const max = Math.max(...data.map((d) => d.value), 0);
  const slot = WIDTH / Math.max(data.length, 1);
  const barWidth = slot * 0.6;
  const plotHeight = HEIGHT - TOP - BOTTOM;
  const summary = `${title}: ${data.map((d) => `${d.label} ${valueFormatter(d.value)}`).join(", ")}`;

  return (
    // Wider than small screens: the scroll area is focusable so keyboard users can scroll it.
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`Gráfico: ${title}`}>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={summary} className="h-auto w-full min-w-[480px]">
        <title>{summary}</title>
        <line x1={0} x2={WIDTH} y1={HEIGHT - BOTTOM} y2={HEIGHT - BOTTOM} stroke="#E3E2EC" />
        {data.map((d, i) => {
          const height = max > 0 ? (d.value / max) * plotHeight : 0;
          const x = i * slot + (slot - barWidth) / 2;
          const y = HEIGHT - BOTTOM - height;
          return (
            <g key={d.label}>
              <rect x={x} y={y} width={barWidth} height={height} rx={3} className="fill-brand-600" />
              <text x={i * slot + slot / 2} y={y - 4} textAnchor="middle" fontSize={10} fontWeight={700} className="fill-[#111116]">
                {valueFormatter(d.value)}
              </text>
              <text x={i * slot + slot / 2} y={HEIGHT - 6} textAnchor="middle" fontSize={10} className="fill-[#55545F]">
                {d.label}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Ranked list with a proportional CSS bar and the printed value on each row. */
export function RankList({
  items,
  valueFormatter,
}: {
  items: (Datum & { href?: string })[];
  valueFormatter: (value: number) => string;
}) {
  const max = Math.max(...items.map((i) => i.value), 0);
  return (
    <ul className="space-y-3">
      {items.map((item, index) => (
        <li key={`${item.label}-${index}`}>
          <div className="flex items-baseline justify-between gap-3 text-xs">
            {item.href ? (
              <Link href={item.href} className="min-w-0 truncate font-semibold text-[#111116] hover:underline">{item.label}</Link>
            ) : (
              <span className="min-w-0 truncate font-semibold text-[#111116]">{item.label}</span>
            )}
            <span className="shrink-0 font-bold text-[#55545F]">{valueFormatter(item.value)}</span>
          </div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#F4F4F8]" aria-hidden="true">
            <div className="h-full rounded-full bg-brand-600" style={{ width: `${max > 0 ? (item.value / max) * 100 : 0}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
