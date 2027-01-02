import type { ReactNode } from "react";

type ButtonProps = {
  children: ReactNode;
  onClick?: () => void;
  look?: "primary" | "plain" | "quiet" | "icon";
  /** What a button that shows only an icon does. */
  label?: string;
  type?: "button" | "submit";
  disabled?: boolean;
  id?: string;
};

export function Button({ children, onClick, look = "plain", label, type = "button", disabled, id }: ButtonProps) {
  return (
    <button id={id} type={type} className={`button ${look}`} onClick={onClick} disabled={disabled} aria-label={label} title={label}>
      {children}
    </button>
  );
}

type ToggleProps = { pressed: boolean; onChange: (pressed: boolean) => void; children: ReactNode };

/** On and off keep one label and one size. The box is ticked when it is on. */
export function Toggle({ pressed, onChange, children }: ToggleProps) {
  return (
    <button type="button" className="button plain" aria-pressed={pressed} onClick={() => onChange(!pressed)}>
      <svg className="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="4" y="4" width="16" height="16" rx="4" />
        {pressed && <path d="m8 12.500 3 3 5-6" />}
      </svg>
      {children}
    </button>
  );
}

/** 1 of a few large filters side by side. The line around it shows which is on. */
export function Tile({ pressed, onChange, children }: ToggleProps) {
  return (
    <button type="button" className="tile" aria-pressed={pressed} onClick={() => onChange(!pressed)}>
      {children}
    </button>
  );
}

const glyph = (path: string) => (
  <svg className="icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
);

type FileButtonProps = {
  children: ReactNode;
  onFiles: (files: File[]) => void;
  /** Opens the back camera on a phone. A computer shows its file picker. */
  camera?: boolean;
  multiple?: boolean;
  disabled?: boolean;
};

export function FileButton({ children, onFiles, camera, multiple, disabled }: FileButtonProps) {
  return (
    <label className="button plain file">
      <input
        type="file"
        className="sr"
        accept="image/*"
        capture={camera ? "environment" : undefined}
        multiple={multiple}
        disabled={disabled}
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // Emptied, so choosing the same photo again still counts as a change.
          event.target.value = "";
          if (files.length > 0) onFiles(files);
        }}
      />
      {children}
    </label>
  );
}

type InputProps = {
  label: string;
  value: string;
  onChange: (value: string) => void;
  kind?: "text" | "number" | "search" | "url" | "lines";
  /** For places where the label would repeat what the row already says. */
  hideLabel?: boolean;
  required?: boolean;
  placeholder?: string;
  suggestions?: { id: string; values: readonly string[] };
};

export function Input({ label, value, onChange, kind = "text", hideLabel, required, placeholder, suggestions }: InputProps) {
  const shared = { value, required, placeholder, className: "control" };
  return (
    <label className="field">
      <span className={hideLabel ? "sr" : "field-label"}>{label}</span>
      {kind === "lines" ? (
        <textarea {...shared} rows={6} onChange={(event) => onChange(event.target.value)} />
      ) : (
        <span className={kind === "search" ? "with-icon search" : "with-icon"}>
        {kind === "search" && glyph("M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14ZM16 16l4 4")}
        <input
          {...shared}
          type={kind === "number" ? "number" : kind}
          inputMode={kind === "number" ? "decimal" : undefined}
          min={kind === "number" ? 0 : undefined}
          step={kind === "number" ? "any" : undefined}
          list={suggestions?.id}
          autoComplete="off"
          onChange={(event) => onChange(event.target.value)}
        />
        </span>
      )}
      {suggestions && (
        <datalist id={suggestions.id}>
          {suggestions.values.map((suggestion) => <option key={suggestion} value={suggestion} />)}
        </datalist>
      )}
    </label>
  );
}

type Option<T extends string> = { value: T; label: string };
type ChoiceProps<T extends string> = { label: string; value: T; options: readonly Option<T>[]; onChange: (value: T) => void; hideLabel?: boolean };

export function Select<T extends string>({ label, value, options, onChange, hideLabel }: ChoiceProps<T>) {
  return (
    <label className="field">
      <span className={hideLabel ? "sr" : "field-label"}>{label}</span>
      <span className="with-icon select">
        <select className="control" value={value} onChange={(event) => onChange(event.target.value as T)}>
          {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        {glyph("m7 10 5 5 5-5")}
      </span>
    </label>
  );
}

/** One choice of a few, all in view. */
export function Segments<T extends string>({ label, value, options, onChange }: ChoiceProps<T>) {
  return (
    <div className="segments" role="radiogroup" aria-label={label}>
      {options.map((option) => (
        <label key={option.value} className="segment">
          <input type="radio" className="sr" name={label} value={option.value} checked={option.value === value} onChange={() => onChange(option.value)} />
          <span>{option.label}</span>
        </label>
      ))}
    </div>
  );
}

type CheckProps = { checked: boolean; onChange: (checked: boolean) => void; children: ReactNode; label?: string; disabled?: boolean };

export function Check({ checked, onChange, children, label, disabled }: CheckProps) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} disabled={disabled} aria-label={label} onChange={(event) => onChange(event.target.checked)} />
      <span className="check-text">{children}</span>
    </label>
  );
}
