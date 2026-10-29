import Link from "next/link";
import { AlertTriangle, CircleAlert, Clock3, OctagonAlert } from "lucide-react";
import { ENTITY_LINK_LABEL, PRIORITY_DISPLAY } from "@/lib/ai/briefing-view";
import { isInternalPath } from "@/lib/utils/paths";
import type { PRIORITY_LEVELS, ResolvedPriority } from "@/lib/ai/schemas";

const ICONS: Record<(typeof PRIORITY_LEVELS)[number], typeof CircleAlert> = {
  CRITICAL: OctagonAlert,
  HIGH: AlertTriangle,
  MEDIUM: Clock3,
  LOW: CircleAlert,
};

const TONE_COLORS = { clay: "text-clay-600", attention: "text-attention-600", neutral: "text-[#8A8996]" };

export function PriorityLabel({ level }: { level: ResolvedPriority["priority"] }) {
  const { label, tone } = PRIORITY_DISPLAY[level];
  const Icon = ICONS[level];
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-bold ${TONE_COLORS[tone]}`}>
      <Icon size={13} aria-hidden="true" />
      {label}
    </span>
  );
}

export function PriorityRow({ priority }: { priority: ResolvedPriority }) {
  return (
    <li className="py-3">
      <PriorityLabel level={priority.priority} />
      <p className="mt-1 text-xs font-bold text-[#111116]">{priority.title}</p>
      <p className="text-xs text-[#55545F]">{priority.description}</p>
      {isInternalPath(priority.url) && priority.entity_type && (
        <Link href={priority.url} className="mt-1 inline-block text-xs font-bold text-brand-700 hover:underline">
          {ENTITY_LINK_LABEL[priority.entity_type]}
        </Link>
      )}
    </li>
  );
}
