import Link from "next/link";
import { CalendarClock, Mail, StickyNote } from "lucide-react";
import { DismissButton, EmailForm, NoteForm, TaskForm } from "@/components/ai/proposed-action-forms";
import { ACTION_TYPE_LABEL, ENTITY_LINK_LABEL, decisionLabel } from "@/lib/ai/briefing-view";
import { DEFAULT_DUE_IN_DAYS } from "@/lib/ai/schemas";
import { addDaysToDate } from "@/lib/sales/status";
import type { ProposalView } from "@/lib/services/ai/actions";
import { isInternalPath } from "@/lib/utils/paths";

const ACTION_ICON = { FOLLOWUP_TASK: CalendarClock, OPPORTUNITY_NOTE: StickyNote, CUSTOMER_EMAIL: Mail } as const;

function ActionForm({ action, today }: { action: ProposalView; today: string }) {
  if (action.type === "FOLLOWUP_TASK") {
    const dueDate = addDaysToDate(today, action.payload.due_in_days ?? DEFAULT_DUE_IN_DAYS);
    return <TaskForm id={action.id} title={action.title} defaultDueDate={dueDate} today={today} />;
  }
  if (action.type === "OPPORTUNITY_NOTE") return <NoteForm id={action.id} noteText={action.payload.note_text ?? ""} />;
  return <EmailForm id={action.id} recipient={action.recipient} draft={action.payload.draft ?? null} />;
}

/** The briefing's proposed actions: pending ones can be edited and approved or dismissed; decided ones show the outcome. */
export function ProposedActions({ actions, today }: { actions: ProposalView[]; today: string }) {
  if (actions.length === 0) return <p className="py-4 text-center text-xs text-[#8A8996]">Este briefing no propone acciones.</p>;
  // Pending actions first; the sort is stable, so each group keeps its order.
  const ordered = [...actions].sort((a, b) => Number(b.status === "PROPOSED") - Number(a.status === "PROPOSED"));
  return (
    <ul className="divide-y divide-[#E3E2EC]">
      {ordered.map((action) => {
        const Icon = ACTION_ICON[action.type];
        const pending = action.status === "PROPOSED";
        return (
          <li key={action.id} className="py-4">
            <div className="flex flex-wrap items-start gap-3">
              <Icon size={16} className={`mt-0.5 shrink-0 ${pending ? "text-brand-700" : "text-[#8A8996]"}`} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-bold uppercase tracking-wide text-[#8A8996]">{ACTION_TYPE_LABEL[action.type]}</p>
                <p className="text-xs font-bold text-[#111116]">{action.title}</p>
                <p className="text-xs text-[#55545F]">{action.reason}</p>
                {isInternalPath(action.url) && action.entity_type && (
                  <Link href={action.url} className="mt-1 inline-block text-xs font-bold text-brand-700 hover:underline">
                    {ENTITY_LINK_LABEL[action.entity_type]}
                  </Link>
                )}
                {!pending && (
                  <p className="mt-1 text-[11px] text-[#8A8996]">
                    {decisionLabel(action, action.decided_by_name)}
                    {action.status === "DISMISSED" && action.result?.reason ? ` · Motivo: ${action.result.reason}` : ""}
                  </p>
                )}
              </div>
              {pending && <DismissButton id={action.id} />}
            </div>
            {pending && (
              <div className="pl-7">
                <ActionForm action={action} today={today} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
