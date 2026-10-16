import type { ReactNode } from "react";
import { Inbox } from "lucide-react";

export function EmptyState({
  title,
  description,
  action,
  secondaryAction,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  secondaryAction?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="crm-empty flex min-h-64 flex-col items-center justify-center px-6 py-14 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-[#F4F4F8] text-[#55545F]">{icon ?? <Inbox size={20} />}</span>
      <p className="mt-4 text-sm font-bold text-[#111116]">{title}</p>
      {description && <p className="mt-1 max-w-md text-xs leading-5 text-[#55545F]">{description}</p>}
      {(action || secondaryAction) && <div className="mt-5 flex flex-wrap justify-center gap-2">{action}{secondaryAction}</div>}
    </div>
  );
}
