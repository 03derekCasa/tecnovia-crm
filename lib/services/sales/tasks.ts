import "server-only";
import { dbErrorMessage } from "@/lib/sales/errors";
import type { Db } from "@/lib/supabase/server";

export type OpenTask = { id: string; title: string; due_date: string; url: string | null; entity_type: string | null };

/** Open follow-up tasks, soonest first (stable for paging). Readable by admins only (RLS). */
export const openTasksQuery = (supabase: Db) =>
  supabase.from("sales_tasks").select("id, title, due_date, url, entity_type").eq("status", "OPEN").order("due_date").order("id");

/** Marks an open task done; a task that is already done is left as it is. */
export async function completeSalesTask(supabase: Db, id: string): Promise<void> {
  const { error } = await supabase.rpc("complete_sales_task", { p_task_id: id });
  if (error) throw new Error(dbErrorMessage(error));
}
