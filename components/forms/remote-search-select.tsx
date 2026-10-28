"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Loader2, Plus, Search } from "lucide-react";
import type { SearchResult, SearchType } from "@/lib/services/sales/search";

const DEBOUNCE_MS = 250;

export function RemoteSearchSelect({
  name,
  label,
  type,
  required = false,
  defaultValue = null,
  onSelect,
  createLabel,
  onCreate,
  placeholder = "Escribe para buscar…",
  error,
}: {
  name: string;
  label: string;
  type: SearchType;
  required?: boolean;
  defaultValue?: SearchResult | null;
  onSelect?: (result: SearchResult | null) => void;
  createLabel?: string;
  onCreate?: (query: string) => Promise<SearchResult | null>;
  placeholder?: string;
  error?: string;
}) {
  const listId = useId();
  const [selected, setSelected] = useState<SearchResult | null>(defaultValue);
  const [query, setQuery] = useState(defaultValue?.label ?? "");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const searched = useRef(false);

  const trimmed = query.trim();
  const canCreate = Boolean(createLabel && onCreate && trimmed);

  useEffect(() => {
    // A selected value already shows its label; only search while the user is typing.
    if (selected || !open || !trimmed) {
      setResults([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/sales/search?type=${type}&q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("search failed");
        const body = (await res.json()) as { results: SearchResult[] };
        searched.current = true;
        setResults(body.results);
        setFailed(false);
        setActive(0);
        setLoading(false);
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setResults([]);
        setFailed(true);
        setLoading(false);
      }
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, type, open, selected]);

  function choose(result: SearchResult | null) {
    setSelected(result);
    setQuery(result?.label ?? "");
    setOpen(false);
    onSelect?.(result);
  }

  async function create() {
    if (!onCreate || creating) return;
    setCreating(true);
    try {
      const created = await onCreate(trimmed);
      if (created) choose(created);
    } finally {
      setCreating(false);
    }
  }

  // Index `results.length` is the "create" row when present.
  const rows = results.length + (canCreate ? 1 : 0);

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      setOpen(false);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      if (rows > 0) setActive(i => (i + 1) % rows);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (rows > 0) setActive(i => (i - 1 + rows) % rows);
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      if (active < results.length) choose(results[active] ?? null);
      else if (canCreate) void create();
    }
  }

  const showEmpty = open && !selected && trimmed && !loading && !failed && results.length === 0 && searched.current;

  return (
    <div className="relative">
      <label className={`crm-label ${required ? "crm-label-required" : ""}`}>{label}</label>
      <input type="hidden" name={name} value={selected?.value ?? ""} required={required} />
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A8996]" />
        <input
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-invalid={error ? true : undefined}
          aria-activedescendant={open && active < results.length ? `${listId}-${active}` : undefined}
          value={query}
          onFocus={() => setOpen(true)}
          onChange={e => {
            setQuery(e.target.value);
            if (selected) {
              setSelected(null);
              onSelect?.(null);
            }
            setOpen(true);
          }}
          onBlur={() => window.setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="crm-field"
          style={{ paddingLeft: "2.35rem" }}
        />
        {loading && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-[#8A8996]" />}
      </div>
      {error && <p className="crm-error">{error}</p>}
      {open && !selected && trimmed && (
        <div id={listId} role="listbox" className="absolute z-40 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-[#D2D1DD] bg-white p-1 shadow-xl">
          {results.map((option, i) => (
            <button
              key={option.value}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              type="button"
              onMouseDown={e => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => choose(option)}
              className={`w-full rounded-lg px-3 py-2 text-left hover:bg-[#F4F4F8] ${i === active ? "bg-[#F4F4F8]" : ""}`}
            >
              <span className="block text-[11px] font-bold text-[#111116]">{option.label}</span>
              {option.meta && <span className="mt-0.5 block text-[9px] text-[#8A8996]">{option.meta}</span>}
            </button>
          ))}
          {loading && <p className="px-3 py-2 text-[10px] text-[#8A8996]">Buscando…</p>}
          {failed && <p className="px-3 py-2 text-[10px] text-[#8A8996]">No se pudo buscar. Inténtalo de nuevo.</p>}
          {showEmpty && <p className="px-3 py-2 text-[10px] text-[#8A8996]">Sin resultados</p>}
          {canCreate && (
            <button
              type="button"
              disabled={creating}
              onMouseDown={e => e.preventDefault()}
              onMouseEnter={() => setActive(results.length)}
              onClick={() => void create()}
              className={`mt-1 flex w-full items-center gap-1.5 rounded-lg border-t border-[#E3E2EC] px-3 py-2 text-[10px] font-bold text-[#111116] hover:bg-brand-50 ${active === results.length ? "bg-brand-50" : ""}`}
            >
              <Plus size={12} /> {createLabel} “{trimmed}”
            </button>
          )}
        </div>
      )}
    </div>
  );
}
