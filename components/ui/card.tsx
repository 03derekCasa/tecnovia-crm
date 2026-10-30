import { clsx } from "clsx";
import type { HTMLAttributes, ReactNode } from "react";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return <div className={clsx("crm-card rounded-2xl", className)} {...props} />;
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  accent = "neutral",
}: {
  label: string;
  value: number | string;
  hint?: string;
  icon?: ReactNode;
  accent?: "neutral" | "blue" | "cyan" | "green" | "amber";
}) {
  const accents = {
    neutral: "bg-[#F4F4F8] text-[#55545F]",
    blue: "bg-brand-50 text-brand-700",
    cyan: "bg-brand-50 text-brand-700",
    green: "bg-success-50 text-success-700",
    amber: "bg-attention-50 text-attention-700",
  };
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold text-[#55545F]">{label}</p>
          <p className="mt-2 text-2xl font-bold tracking-[-.04em] text-[#111116] sm:text-[28px]">{value}</p>
          {hint && <p className="mt-1 text-[10px] text-[#8A8996]">{hint}</p>}
        </div>
        {icon && <span className={clsx("grid h-9 w-9 place-items-center rounded-xl", accents[accent])}>{icon}</span>}
      </div>
    </Card>
  );
}
