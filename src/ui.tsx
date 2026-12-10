import React, { useEffect, useId, useState } from "react";

// Piccoli componenti di interfaccia riusati da tutte le maschere.
// Nessuna logica di calcolo qui dentro: solo presentazione e input.

export function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

/** Converte testo digitato (anche con virgola italiana) in numero. */
export function parseNum(s: string): number {
  const t = String(s).trim().replace(/\s/g, "").replace(",", ".");
  if (t === "") return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

export function fmt(n: number, digits = 2) {
  if (!Number.isFinite(n)) return "—";
  return Number(n.toFixed(digits)).toLocaleString("it-IT");
}

export function Card({
  title,
  step,
  right,
  children,
  className,
}: {
  title?: React.ReactNode;
  step?: number | string;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cx(
        "bg-white rounded-xl border border-slate-200 shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
        className
      )}
    >
      {title && (
        <header className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-2">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide text-slate-500 flex items-center gap-2">
            {step !== undefined && (
              <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-indigo-600 text-white text-[11px] font-bold normal-case tracking-normal">
                {step}
              </span>
            )}
            {title}
          </h2>
          {right}
        </header>
      )}
      <div className={cx("px-4 pb-4", !title && "pt-4")}>{children}</div>
    </section>
  );
}

export function Field({
  label,
  hint,
  error,
  warning,
  children,
  htmlFor,
  className,
}: {
  label?: React.ReactNode;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  warning?: React.ReactNode;
  children: React.ReactNode;
  htmlFor?: string;
  className?: string;
}) {
  return (
    <div className={cx("min-w-0", className)}>
      {label && (
        <label htmlFor={htmlFor} className="block text-xs font-medium text-slate-700 mb-1">
          {label}
        </label>
      )}
      {children}
      {error ? (
        <p className="text-[11px] text-red-600 mt-1">{error}</p>
      ) : warning ? (
        <p className="text-[11px] text-amber-700 mt-1">{warning}</p>
      ) : hint ? (
        <p className="text-[11px] text-slate-500 mt-1 leading-snug">{hint}</p>
      ) : null}
    </div>
  );
}

const inputBase =
  "w-full rounded-lg border bg-white px-2.5 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 " +
  "focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 disabled:bg-slate-50 disabled:text-slate-400";

export function TextInput(
  props: React.InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }
) {
  const { invalid, className, ...rest } = props;
  return (
    <input
      {...rest}
      className={cx(inputBase, invalid ? "border-red-400" : "border-slate-300", className)}
    />
  );
}

export function Select(
  props: React.SelectHTMLAttributes<HTMLSelectElement> & { invalid?: boolean }
) {
  const { invalid, className, ...rest } = props;
  return (
    <select
      {...rest}
      className={cx(inputBase, "pr-7", invalid ? "border-red-400" : "border-slate-300", className)}
    />
  );
}

/**
 * Campo numerico con unità di misura a destra. Accetta la virgola,
 * non "salta" mentre si digita (il valore viene passato al genitore
 * solo quando è un numero valido) e ha i pulsanti − / + per i ritocchi.
 */
export function NumberField({
  label,
  value,
  onChange,
  unit,
  min = 0,
  max,
  step = 1,
  hint,
  error,
  warning,
  disabled,
  stepper = false,
  id,
}: {
  label?: React.ReactNode;
  value: number;
  onChange: (n: number) => void;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  hint?: React.ReactNode;
  error?: React.ReactNode;
  warning?: React.ReactNode;
  disabled?: boolean;
  stepper?: boolean;
  id?: string;
}) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const [text, setText] = useState(String(value).replace(".", ","));
  const [focused, setFocused] = useState(false);

  // Se il valore cambia da fuori (preset, rotazione…) riallinea il testo.
  useEffect(() => {
    if (!focused) setText(Number.isFinite(value) ? String(value).replace(".", ",") : "");
  }, [value, focused]);

  const clamp = (n: number) => {
    let v = n;
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    return v;
  };

  const commit = (s: string) => {
    const n = parseNum(s);
    if (Number.isFinite(n)) onChange(clamp(n));
  };

  const bump = (dir: 1 | -1) => {
    const base = Number.isFinite(value) ? value : 0;
    const next = clamp(Math.round((base + dir * step) * 1000) / 1000);
    onChange(next);
    setText(String(next).replace(".", ","));
  };

  const invalidText = text.trim() !== "" && !Number.isFinite(parseNum(text));

  return (
    <Field
      label={label}
      hint={hint}
      error={error ?? (invalidText ? "Inserisci un numero" : undefined)}
      warning={warning}
      htmlFor={inputId}
    >
      <div
        className={cx(
          "flex items-stretch rounded-lg border bg-white overflow-hidden focus-within:ring-2 focus-within:ring-indigo-500/30 focus-within:border-indigo-500",
          error || invalidText ? "border-red-400" : "border-slate-300",
          disabled && "bg-slate-50"
        )}
      >
        {stepper && (
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={() => bump(-1)}
            className="px-2 text-slate-500 hover:bg-slate-100 disabled:opacity-40"
            aria-label="Diminuisci"
          >
            −
          </button>
        )}
        <input
          id={inputId}
          inputMode="decimal"
          disabled={disabled}
          value={text}
          onFocus={(e) => {
            setFocused(true);
            e.currentTarget.select();
          }}
          onBlur={() => {
            setFocused(false);
            commit(text);
          }}
          onChange={(e) => {
            setText(e.target.value);
            commit(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp") {
              e.preventDefault();
              bump(1);
            } else if (e.key === "ArrowDown") {
              e.preventDefault();
              bump(-1);
            }
          }}
          className={cx(
            "w-full min-w-0 bg-transparent px-2.5 py-1.5 text-sm text-slate-900 tabular-nums focus:outline-none disabled:text-slate-400",
            stepper && "text-center"
          )}
        />
        {unit && (
          <span className="flex items-center pr-2.5 pl-1 text-xs text-slate-400 select-none">
            {unit}
          </span>
        )}
        {stepper && (
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            onClick={() => bump(1)}
            className="px-2 text-slate-500 hover:bg-slate-100 disabled:opacity-40"
            aria-label="Aumenta"
          >
            +
          </button>
        )}
      </div>
    </Field>
  );
}

/** Pulsanti a segmenti al posto di radio e menu a tendina corti. */
export function Segmented<T extends string | number>({
  value,
  onChange,
  options,
  size = "md",
  disabled,
}: {
  value: T;
  onChange: (v: T) => void;
  options: Array<{ value: T; label: React.ReactNode; title?: string; disabled?: boolean }>;
  size?: "sm" | "md";
  disabled?: boolean;
}) {
  return (
    <div
      role="radiogroup"
      className={cx(
        "inline-flex w-full rounded-lg bg-slate-100 p-0.5",
        disabled && "opacity-50 pointer-events-none"
      )}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={String(o.value)}
            type="button"
            role="radio"
            aria-checked={active}
            title={o.title}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cx(
              "flex-1 rounded-md font-medium transition-colors whitespace-nowrap disabled:opacity-40",
              size === "sm" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm",
              active
                ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200"
                : "text-slate-600 hover:text-slate-900"
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function Chip({
  active,
  onClick,
  children,
  title,
}: {
  active?: boolean;
  onClick?: () => void;
  children: React.ReactNode;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className={cx(
        "px-2.5 py-1 rounded-full text-xs font-medium border transition-colors",
        active
          ? "bg-indigo-600 border-indigo-600 text-white"
          : "bg-white border-slate-300 text-slate-700 hover:border-indigo-400 hover:text-indigo-700"
      )}
    >
      {children}
    </button>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: React.ReactNode;
  disabled?: boolean;
  hint?: React.ReactNode;
}) {
  return (
    <label
      className={cx(
        "flex items-start gap-2.5 cursor-pointer select-none",
        disabled && "opacity-50 cursor-not-allowed"
      )}
    >
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative mt-0.5 inline-flex h-5 w-9 shrink-0 rounded-full transition-colors",
          checked ? "bg-indigo-600" : "bg-slate-300"
        )}
      >
        <span
          className={cx(
            "absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform",
            checked ? "translate-x-4" : "translate-x-0.5"
          )}
        />
      </button>
      <span className="text-sm text-slate-800">
        {label}
        {hint && <span className="block text-[11px] text-slate-500">{hint}</span>}
      </span>
    </label>
  );
}

export function Button({
  variant = "secondary",
  size = "md",
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
}) {
  return (
    <button
      type="button"
      {...rest}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition-colors disabled:opacity-40 disabled:pointer-events-none",
        size === "sm" ? "px-2.5 py-1 text-xs" : "px-3.5 py-1.5 text-sm",
        variant === "primary" && "bg-indigo-600 text-white hover:bg-indigo-700",
        variant === "secondary" &&
          "bg-white border border-slate-300 text-slate-700 hover:bg-slate-50",
        variant === "ghost" && "text-slate-600 hover:bg-slate-100",
        variant === "danger" && "bg-red-600 text-white hover:bg-red-700",
        className
      )}
    />
  );
}

export function Collapsible({
  title,
  summary,
  children,
  defaultOpen = false,
}: {
  title: React.ReactNode;
  summary?: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-lg border border-slate-200">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left"
      >
        <span className="text-sm font-medium text-slate-800">{title}</span>
        <span className="flex items-center gap-2 min-w-0">
          {!open && summary && (
            <span className="text-[11px] text-slate-500 truncate">{summary}</span>
          )}
          <span className={cx("text-slate-400 transition-transform", open && "rotate-180")}>
            ▾
          </span>
        </span>
      </button>
      {open && <div className="px-3 pb-3 pt-1 border-t border-slate-100">{children}</div>}
    </div>
  );
}

export function Kpi({
  label,
  value,
  sub,
  accent,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  sub?: React.ReactNode;
  accent?: boolean;
}) {
  return (
    <div
      className={cx(
        "rounded-lg border px-3 py-2 min-w-0",
        accent ? "border-indigo-200 bg-indigo-50" : "border-slate-200 bg-white"
      )}
    >
      <div className="text-[11px] uppercase tracking-wide text-slate-500 truncate">{label}</div>
      <div
        className={cx(
          "text-lg font-semibold tabular-nums leading-tight break-words",
          accent ? "text-indigo-900" : "text-slate-900"
        )}
      >
        {value}
      </div>
      {sub && <div className="text-[11px] text-slate-500 leading-snug">{sub}</div>}
    </div>
  );
}

export function Alert({
  tone = "info",
  children,
}: {
  tone?: "info" | "warning" | "error" | "success";
  children: React.ReactNode;
}) {
  return (
    <div
      className={cx(
        "rounded-lg border px-3 py-2 text-sm",
        tone === "info" && "bg-sky-50 border-sky-200 text-sky-900",
        tone === "warning" && "bg-amber-50 border-amber-200 text-amber-900",
        tone === "error" && "bg-red-50 border-red-200 text-red-800",
        tone === "success" && "bg-emerald-50 border-emerald-200 text-emerald-900"
      )}
    >
      {children}
    </div>
  );
}
