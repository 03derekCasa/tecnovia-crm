import { toInputDecimal } from "@/lib/sales/money";

type MoneyInputProps = {
  name: string;
  label: string;
  required?: boolean;
  defaultValue?: string | number | null;
  suffix?: string;
  error?: string;
  help?: string;
  disabled?: boolean;
};

/**
 * Right padding that keeps the number clear of its suffix. Inline because .crm-field sets its own padding,
 * which would win over a utility class. Room for the suffix: right-3 + its width + a gap.
 */
export const suffixPadding = (suffix: string) => (suffix ? { paddingRight: `${1.25 + suffix.length * 0.55}rem` } : undefined);

/** Unit shown inside the right edge of a numeric field ("€", "%"). */
export function InputSuffix({ suffix }: { suffix: string }) {
  return suffix ? <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-[#8A8996]">{suffix}</span> : null;
}

/** Text input for money, quantities and percentages. Shows numbers with the Spanish decimal comma. */
export function MoneyInput({ name, label, required, defaultValue, suffix = "€", error, help = "Usa coma para decimales", disabled }: MoneyInputProps) {
  const id = `money-${name}`;
  const initial = typeof defaultValue === "number" ? toInputDecimal(defaultValue) : defaultValue ?? "";
  return (
    <div>
      <label className={`crm-label${required ? " crm-label-required" : ""}`} htmlFor={id}>{label}</label>
      <div className="relative">
        <input
          id={id}
          name={name}
          type="text"
          inputMode="decimal"
          defaultValue={initial}
          required={required}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={`${id}-${error ? "error" : "help"}`}
          className="crm-field text-right tabular-nums"
          style={suffixPadding(suffix)}
        />
        <InputSuffix suffix={suffix} />
      </div>
      {error ? <p id={`${id}-error`} className="crm-error">{error}</p> : <p id={`${id}-help`} className="crm-help">{help}</p>}
    </div>
  );
}
