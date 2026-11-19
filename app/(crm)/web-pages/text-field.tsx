// Labelled text input or textarea of the web pages screens, with optional n/max counter, help and error.
export function TextField({ id, label, value, onChange, maxLength, error, help, counter, multiline, readOnly, disabled, type, placeholder }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  error?: string;
  help?: string;
  counter?: boolean;
  multiline?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
  type?: string;
  placeholder?: string;
}) {
  const describedBy = [error ? `${id}-error` : help && `${id}-help`, counter && `${id}-count`].filter(Boolean).join(" ") || undefined;
  const props = {
    id,
    value,
    maxLength,
    readOnly,
    disabled,
    placeholder,
    onChange: (e: { target: { value: string } }) => onChange(e.target.value),
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
    className: "crm-field",
  };
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="crm-label">{label}</label>
        {counter && <span id={`${id}-count`} className="crm-help tabular-nums">{value.length}/{maxLength}</span>}
      </div>
      {multiline ? <textarea rows={3} {...props} /> : <input type={type ?? "text"} {...props} />}
      {error ? <p id={`${id}-error`} className="crm-error">{error}</p> : help && <p id={`${id}-help`} className="crm-help">{help}</p>}
    </div>
  );
}
