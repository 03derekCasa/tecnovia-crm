import Link from "next/link";
import { CheckCircle2, GitCompareArrows, ListChecks } from "lucide-react";
import { AiAgentIcon } from "@/components/ai/ai-agent-icon";
import { GenerateBriefingButton } from "@/components/ai/generate-briefing-button";
import { PriorityRow } from "@/components/ai/priority-label";
import { Card } from "@/components/ui/card";
import { changesLabel, lastGeneratedLabel, madridTime, proposedActionsLabel } from "@/lib/ai/briefing-view";
import { madridToday } from "@/lib/sales/status";
import { countProposedActions } from "@/lib/services/ai/actions";
import { getBriefingOverview } from "@/lib/services/ai/briefings";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const TOP_PRIORITIES = 3;

/** Pending actions of the briefing; the card still renders (without the line) when they cannot be read. */
async function proposedCount(briefingId: string): Promise<number> {
  try {
    return await countProposedActions(await createServerSupabaseClient(), briefingId);
  } catch (error) {
    console.error("AI action proposals count failed", error);
    return 0;
  }
}

export async function BriefingCard() {
  const { latest, isToday, lastRun, unavailable } = await getBriefingOverview();
  const proposed = latest ? await proposedCount(latest.id) : 0;
  const failedAfterLatest = lastRun?.status === "FAILED" && (!latest || lastRun.started_at > latest.generated_at);

  return (
    <Card className="p-5">
      <div className="flex items-center gap-2">
        <AiAgentIcon size={16} className="text-brand-700" />
        <h3 className="text-sm font-bold text-[#111116]">Briefing IA de hoy</h3>
        {latest && isToday && <span className="ml-auto text-[10px] text-[#8A8996]">{madridTime(latest.generated_at)}</span>}
      </div>

      {unavailable ? (
        <p className="mt-4 text-xs text-[#55545F]">El briefing IA no está disponible ahora mismo.</p>
      ) : (
        <>
          {latest ? (
            <div className="mt-3">
              {!isToday && <p className="mb-2 text-[10px] text-[#8A8996]">{lastGeneratedLabel(latest.generated_at, madridToday())}</p>}
              <p className="text-xs font-bold text-[#111116]">{latest.headline}</p>
              {latest.priorities.length > 0 && (
                <ul className="mt-1 divide-y divide-[#E3E2EC]">
                  {latest.priorities.slice(0, TOP_PRIORITIES).map((p, i) => (
                    <PriorityRow key={i} priority={p} />
                  ))}
                </ul>
              )}
              {latest.wins.length > 0 && (
                <p className="mt-3 flex items-center gap-2 text-xs text-[#55545F]">
                  <CheckCircle2 size={15} className="text-success-700" aria-hidden="true" />
                  {latest.wins.length} {latest.wins.length === 1 ? "noticia positiva" : "noticias positivas"}
                </p>
              )}
              {latest.changes.length > 0 && (
                <p className="mt-2 flex items-center gap-2 text-xs text-[#55545F]">
                  <GitCompareArrows size={15} className="text-brand-700" aria-hidden="true" />
                  {changesLabel(latest.changes.length)}
                </p>
              )}
              {proposed > 0 && (
                <p className="mt-2 flex items-center gap-2 text-xs text-[#55545F]">
                  <ListChecks size={15} className="text-brand-700" aria-hidden="true" />
                  {proposedActionsLabel(proposed)}
                </p>
              )}
            </div>
          ) : (
            <p className="mt-4 text-xs text-[#55545F]">Todavía no hay ningún briefing. Genera el primero para ver tus prioridades del día.</p>
          )}
          {failedAfterLatest && (
            <p role="status" className="mt-3 text-xs text-clay-600">
              La última generación falló.{latest ? " Se muestra el último briefing válido." : ""}
            </p>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <GenerateBriefingButton hasToday={isToday} />
            {latest && (
              <Link href="/sales/ai-briefing" className="inline-flex min-h-10 items-center justify-center rounded-[10px] border border-[#D2D1DD] bg-white px-4 text-xs font-bold text-[#55545F] hover:bg-[#F4F4F8]">
                Ver completo
              </Link>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
