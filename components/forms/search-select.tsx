"use client";
import { useMemo, useState } from "react";
import { Search, Plus } from "lucide-react";

export type SearchSelectOption = { value: string; label: string; meta?: string };

export function SearchSelect({
  name,
  label,
  options,
  defaultValue = "",
  placeholder = "Escribe para buscar…",
  emptyLabel = "Sin resultados",
  required = false,
  allowEmpty = true,
  createLabel,
  onCreateHref,
}: {
  name: string;
  label: string;
  options: SearchSelectOption[];
  defaultValue?: string;
  placeholder?: string;
  emptyLabel?: string;
  required?: boolean;
  allowEmpty?: boolean;
  createLabel?: string;
  onCreateHref?: string;
}) {
  const selected = options.find(o => o.value === defaultValue);
  const [query, setQuery] = useState(selected?.label ?? "");
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return options.filter(o => !q || `${o.label} ${o.meta ?? ""}`.toLowerCase().includes(q)).slice(0, 8);
  }, [options, query]);

  return (
    <div className="relative">
      <label className={`crm-label ${required ? "crm-label-required" : ""}`}>{label}</label>
      <input type="hidden" name={name} value={value} required={required} />
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A8996]" />
        <input
          value={query}
          onFocus={() => setOpen(true)}
          onChange={e => { setQuery(e.target.value); setValue(""); setOpen(true); }}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          placeholder={placeholder}
          className="crm-field"
          style={{ paddingLeft: "2.35rem" }}
          aria-autocomplete="list"
        />
      </div>
      {open && (
        <div className="absolute z-40 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-[#D2D1DD] bg-white p-1 shadow-xl">
          {allowEmpty && (
            <button type="button" onMouseDown={e => e.preventDefault()} onClick={() => { setValue(""); setQuery(""); setOpen(false); }} className="w-full rounded-lg px-3 py-2 text-left text-[11px] font-semibold text-[#8A8996] hover:bg-[#F4F4F8]">
              Sin asignar
            </button>
          )}
          {filtered.map(option => (
            <button key={option.value} type="button" onMouseDown={e => e.preventDefault()} onClick={() => { setValue(option.value); setQuery(option.label); setOpen(false); }} className="w-full rounded-lg px-3 py-2 text-left hover:bg-[#F4F4F8]">
              <span className="block text-[11px] font-bold text-[#111116]">{option.label}</span>
              {option.meta && <span className="mt-0.5 block text-[9px] text-[#8A8996]">{option.meta}</span>}
            </button>
          ))}
          {filtered.length === 0 && <p className="px-3 py-2 text-[10px] text-[#8A8996]">{emptyLabel}</p>}
          {createLabel && onCreateHref && (
            <a href={onCreateHref} className="mt-1 flex items-center gap-1.5 rounded-lg border-t border-[#E3E2EC] px-3 py-2 text-[10px] font-bold text-[#111116] hover:bg-brand-50">
              <Plus size={12} /> {createLabel}{query ? ` “${query}”` : ""}
            </a>
          )}
        </div>
      )}
    </div>
  );
}
