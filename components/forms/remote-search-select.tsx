"use client";
import { useEffect, useId, useState } from "react";
import { Loader2, Plus, Search } from "lucide-react";
import type { SearchResult, SearchType } from "@/lib/services/sales/search";

const DEBOUNCE_MS = 250;

/** Outcome of one search, keyed by the query it answers so stale rows never show under new text. */
type Found = { q: string; results: SearchResult[]; failed: boolean };

export function RemoteSearchSelect({
  name,
  label,
  type,
  required = false,
  defaultValue = null,
  defaultQuery = "",
  onSelect,
  createLabel,
  onCreate,
  placeholder = "Escribe para buscar…",
  disabled = false,
  error,
}: {
  name: string;
  label: string;
  type: SearchType;
  required?: boolean;
  defaultValue?: SearchResult | null;
  /** Text the search starts with when nothing is selected. */
  defaultQuery?: string;
  onSelect?: (result: SearchResult | null) => void;
  createLabel?: string;
  onCreate?: (query: string) => Promise<SearchResult | null>;
  placeholder?: string;
  /** Locks the search (e.g. while the form saves); the selected value is still submitted. */
  disabled?: boolean;
  error?: string;
}) {
  const id = useId();
  const listId = `${id}-list`;
  const [selected, setSelected] = useState<SearchResult | null>(defaultValue);
  const [query, setQuery] = useState(defaultValue?.label ?? defaultQuery);
  const [found, setFound] = useState<Found | null>(null);
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  const trimmed = query.trim();
  const expanded = open && !disabled && !selected && !!trimmed;
  const canCreate = Boolean(createLabel && onCreate && trimmed);
  const current = found?.q === trimmed ? found : null;
  const results = current?.results ?? [];
  const loading = expanded && !current;

  useEffect(() => {
    // A selected value already shows its label; only search while the list is expanded.
    if (!expanded) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/sales/search?type=${type}&q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!res.ok) throw new Error("search failed");
        const body = (await res.json()) as { results: SearchResult[] };
        setFound({ q: trimmed, results: body.results, failed: false });
        setActive(0);
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
        setFound({ q: trimmed, results: [], failed: true });
      }
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, type, expanded]);

  function choose(result: SearchResult | null) {
    setSelected(result);
    setQuery(result?.label ?? "");
    setOpen(false);
    onSelect?.(result);
  }

  async function create() {
    if (!onCreate || creating) return;
    // Close the list first: onCreate may open a panel the dropdown would otherwise cover.
    setOpen(false);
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
    } else if (e.key === "Enter" && expanded) {
      e.preventDefault();
      // Nothing to pick until the results for the current text have arrived.
      if (!current) return;
      if (active < results.length) choose(results[active] ?? null);
      else if (canCreate) void create();
    }
  }

  const activeId = expanded && active < rows ? `${listId}-${active}` : undefined;

  return (
    <div className="relative">
      <label htmlFor={id} className={`crm-label ${required ? "crm-label-required" : ""}`}>{label}</label>
      <input type="hidden" name={name} value={selected?.value ?? ""} required={required} />
      <div className="relative">
        <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A8996]" />
        <input
          id={id}
          role="combobox"
          aria-expanded={expanded}
          aria-controls={expanded ? listId : undefined}
          aria-autocomplete="list"
          aria-invalid={error ? true : undefined}
          aria-activedescendant={activeId}
          value={query}
          disabled={disabled}
          onFocus={() => setOpen(true)}
          onChange={e => {
            setQuery(e.target.value);
            setActive(0);
            if (selected) {
              setSelected(null);
              onSelect?.(null);
            }
            setOpen(true);
          }}
          // The dropdown panel prevents mousedown default, so clicking inside it never blurs the input.
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="crm-field"
          style={{ paddingLeft: "2.35rem" }}
        />
        {loading && <Loader2 size={14} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-[#8A8996]" />}
      </div>
      {error && <p className="crm-error">{error}</p>}
      {expanded && (
        <div onMouseDown={e => e.preventDefault()} className="absolute z-40 mt-1 max-h-64 w-full overflow-y-auto rounded-xl border border-[#D2D1DD] bg-white p-1 shadow-xl">
          <div id={listId} role="listbox" aria-label={label}>
            {results.map((option, i) => (
              <button
                key={option.value}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                type="button"
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(option)}
                className={`w-full rounded-lg px-3 py-2 text-left hover:bg-[#F4F4F8] ${i === active ? "bg-[#F4F4F8]" : ""}`}
              >
                <span className="block text-[11px] font-bold text-[#111116]">{option.label}</span>
                {option.meta && <span className="mt-0.5 block text-[9px] text-[#8A8996]">{option.meta}</span>}
              </button>
            ))}
            {canCreate && (
              <button
                id={`${listId}-${results.length}`}
                role="option"
                aria-selected={active === results.length}
                type="button"
                disabled={creating || !current}
                onMouseEnter={() => setActive(results.length)}
                onClick={() => void create()}
                className={`mt-1 flex w-full items-center gap-1.5 rounded-lg border-t border-[#E3E2EC] px-3 py-2 text-[10px] font-bold text-[#111116] hover:bg-brand-50 ${active === results.length ? "bg-brand-50" : ""}`}
              >
                <Plus size={12} /> {createLabel} “{trimmed}”
              </button>
            )}
          </div>
          {loading && <p role="status" className="px-3 py-2 text-[10px] text-[#8A8996]">Buscando…</p>}
          {current?.failed && <p role="status" className="px-3 py-2 text-[10px] text-[#8A8996]">No se pudo buscar. Inténtalo de nuevo.</p>}
          {current && !current.failed && results.length === 0 && <p role="status" className="px-3 py-2 text-[10px] text-[#8A8996]">Sin resultados</p>}
        </div>
      )}
    </div>
  );
}
