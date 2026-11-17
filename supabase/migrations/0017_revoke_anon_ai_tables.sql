-- =====================================================================
-- 0017 - Revoke anon access to the AI proposal and sales task tables
-- 0014 protected ai_action_proposals and sales_tasks with RLS only (admin-only select policies). Supabase's default
-- privileges grant anon select/insert/update/delete on every new public table, so anon could query them and get
-- 0 rows instead of being denied. Nothing leaked, but anon has no use for these tables: remove the grants so the
-- tables are not part of the public API surface at all.
-- Idempotent: safe to re-run in the Supabase SQL editor (role postgres).
-- =====================================================================

revoke all on public.ai_action_proposals, public.sales_tasks from anon;

notify pgrst, 'reload schema';
