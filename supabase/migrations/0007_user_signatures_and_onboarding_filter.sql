-- =========================================================
-- Tecnovia CRM v2.4.2
-- Firma personal reutilizable + snapshot de firma en nóminas.
-- La selección de checklists por empleado se resuelve en la app.
-- =========================================================

-- Firma guardada por usuario.
alter table public.profiles
  add column if not exists signature_storage_path text;

alter table public.profiles
  add column if not exists signature_updated_at timestamptz;

-- Copia de la firma utilizada al firmar una nómina. Así, si el usuario
-- cambia su firma personal más adelante, las nóminas ya firmadas conservan
-- la firma utilizada en aquel momento.
alter table public.payrolls
  add column if not exists signature_storage_path text;

-- Bucket privado. Las firmas se sirven mediante URLs firmadas temporales.
insert into storage.buckets (id, name, public)
values ('signatures', 'signatures', false)
on conflict (id) do update set public = false;

-- Refrescar el esquema para PostgREST/Supabase.
notify pgrst, 'reload schema';
