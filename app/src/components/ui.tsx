import { useEffect, useRef, useState, type ReactNode, type ButtonHTMLAttributes } from "react";
import { X } from "lucide-react";

export const cx = (...c: (string | number | bigint | boolean | null | undefined)[]) => c.filter((x) => typeof x === "string" && x).join(" ");

type Variant = "primary" | "secondary" | "ghost" | "danger";
export function Button({ variant = "secondary", size = "md", icon, children, className, ...rest }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md"; icon?: ReactNode }) {
  return (
    <button
      {...rest}
      className={cx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-40 disabled:pointer-events-none",
        size === "sm" ? "h-7 px-2.5 text-[12.5px]" : "h-8.5 px-3.5 text-[13px]",
        variant === "primary" && "bg-accent text-white hover:brightness-110",
        variant === "secondary" && "bg-raised text-text hover:bg-line-strong border border-line",
        variant === "ghost" && "text-muted hover:text-text hover:bg-raised",
        variant === "danger" && "bg-bad/15 text-bad hover:bg-bad/25 border border-bad/25",
        className,
      )}
    >
      {icon}
      {children}
    </button>
  );
}

export function IconButton({ label, children, className, active, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      {...rest}
      aria-label={label}
      title={label}
      className={cx("inline-flex h-8 w-8 items-center justify-center rounded-lg text-muted transition-colors hover:bg-raised hover:text-text disabled:opacity-40",
        active && "bg-raised text-text", className)}
    >
      {children}
    </button>
  );
}

export function Card({ title, subtitle, actions, children, className, pad = true, icon }:
  { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children?: ReactNode; className?: string; pad?: boolean; icon?: ReactNode }) {
  return (
    <section className={cx("rounded-xl border border-line bg-card shadow-card", className)}>
      {(title || actions) && (
        <header className="flex items-center gap-3 px-4 pt-3.5 pb-1">
          {icon && <span className="text-muted">{icon}</span>}
          <div className="min-w-0 flex-1">
            {title && <h3 className="truncate text-[13.5px] font-semibold">{title}</h3>}
            {subtitle && <p className="truncate text-[12px] text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={cx(pad && "p-4", pad && (title || actions) && "pt-2.5")}>{children}</div>
    </section>
  );
}

export function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx("relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-40", checked ? "bg-accent" : "bg-raised border border-line-strong")}
    >
      <span className={cx("absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all", checked ? "left-[18px]" : "left-0.5")} />
    </button>
  );
}

export function Slider({ value, onChange, min = 0, max = 100, step = 1, disabled, label, unit = "", format, className }:
  { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; disabled?: boolean; label?: ReactNode; unit?: string; format?: (v: number) => string; className?: string }) {
  const fill = ((value - min) / (max - min || 1)) * 100;
  return (
    <div className={cx("w-full", className)}>
      {label !== undefined && (
        <div className="mb-1 flex items-center justify-between text-[12.5px]">
          <span className="text-muted">{label}</span>
          <span className="num font-medium">{format ? format(value) : `${Math.round(value * 10) / 10}${unit}`}</span>
        </div>
      )}
      <input
        type="range"
        className="lum-range"
        style={{ ["--fill" as string]: `${fill}%` }}
        min={min} max={max} step={step} value={value} disabled={disabled}
        aria-label={typeof label === "string" ? label : undefined}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
}

export function Select<T extends string>({ value, onChange, options, disabled, className, label }:
  { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; disabled?: boolean; className?: string; label?: string }) {
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as T)}
      className={cx("h-8 rounded-lg border border-line bg-raised px-2.5 text-[13px] text-text outline-none focus:border-accent disabled:opacity-40", className)}
    >
      {options.map((o) => <option key={o.value} value={o.value} className="bg-panel">{o.label}</option>)}
    </select>
  );
}

export function TextInput({ value, onChange, placeholder, className, onCommit, autoFocus, maxLength = 64, label }:
  { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; onCommit?: () => void; autoFocus?: boolean; maxLength?: number; label?: string }) {
  return (
    <input
      aria-label={label ?? placeholder}
      value={value}
      autoFocus={autoFocus}
      maxLength={maxLength}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => e.key === "Enter" && onCommit?.()}
      onBlur={() => onCommit?.()}
      className={cx("h-8 rounded-lg border border-line bg-raised px-2.5 text-[13px] text-text outline-none placeholder:text-faint focus:border-accent", className)}
    />
  );
}

/** Number input that only commits valid, clamped values. */
export function NumberField({ value, onChange, min, max, step = 1, unit, className, label }:
  { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string; className?: string; label?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(Math.round(value * 10) / 10)), [value]);
  const commit = () => {
    const n = Number(text);
    if (!Number.isFinite(n)) { setText(String(value)); return; }
    const v = Math.min(max, Math.max(min, Math.round(n / step) * step));
    setText(String(v));
    if (v !== value) onChange(v);
  };
  return (
    <div className={cx("flex h-8 items-center rounded-lg border border-line bg-raised focus-within:border-accent", className)}>
      <input
        aria-label={label}
        value={text}
        inputMode="decimal"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") commit();
          if (e.key === "ArrowUp") { e.preventDefault(); onChange(Math.min(max, value + step)); }
          if (e.key === "ArrowDown") { e.preventDefault(); onChange(Math.max(min, value - step)); }
        }}
        className="num w-full min-w-0 bg-transparent px-2.5 text-[13px] outline-none"
      />
      {unit && <span className="pr-2.5 text-[12px] text-muted">{unit}</span>}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options, size = "md", className }:
  { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; disabled?: boolean; title?: string }[]; size?: "sm" | "md"; className?: string }) {
  return (
    <div role="tablist" className={cx("inline-flex rounded-lg border border-line bg-raised p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          role="tab"
          aria-selected={value === o.value}
          disabled={o.disabled}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cx(
            "rounded-md font-medium transition-colors disabled:opacity-35",
            size === "sm" ? "h-6 px-2.5 text-[12px]" : "h-7 px-3 text-[12.5px]",
            value === o.value ? "bg-card text-text shadow-sm" : "text-muted hover:text-text",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Badge({ tone = "neutral", children, className }: { tone?: "neutral" | "accent" | "ok" | "warn" | "bad" | "cyan"; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
      tone === "neutral" && "bg-raised text-muted",
      tone === "accent" && "bg-accent/15 text-accent",
      tone === "cyan" && "bg-cyan/15 text-cyan",
      tone === "ok" && "bg-ok/15 text-ok",
      tone === "warn" && "bg-warn/15 text-warn",
      tone === "bad" && "bg-bad/15 text-bad",
      className)}>
      {children}
    </span>
  );
}

export function Dot({ tone }: { tone: "ok" | "warn" | "bad" | "none" | "accent" }) {
  return <span className={cx("inline-block h-2 w-2 shrink-0 rounded-full",
    tone === "ok" && "bg-ok", tone === "warn" && "bg-warn", tone === "bad" && "bg-bad", tone === "none" && "bg-faint", tone === "accent" && "bg-accent")} />;
}

export function Field({ label, help, children, className }: { label: ReactNode; help?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cx("flex items-center gap-4 py-2.5", className)}>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-medium">{label}</div>
        {help && <div className="mt-0.5 text-[12px] leading-snug text-muted">{help}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

export function Modal({ open, onClose, title, children, footer, width = 460 }:
  { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    ref.current?.querySelector<HTMLElement>("input,button")?.focus();
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal className="lum-in max-h-full overflow-auto rounded-xl border border-line-strong bg-panel shadow-2xl" style={{ width }}>
        <div className="flex items-center justify-between px-5 pt-4">
          <h2 className="text-[15px] font-semibold">{title}</h2>
          <IconButton label="Close" onClick={onClose}><X size={16} /></IconButton>
        </div>
        <div className="px-5 py-3">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Confirm({ open, title, message, confirm = "Confirm", danger, onConfirm, onClose }:
  { open: boolean; title: string; message: ReactNode; confirm?: string; danger?: boolean; onConfirm: () => void; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title={title}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant={danger ? "danger" : "primary"} onClick={() => { onConfirm(); onClose(); }}>{confirm}</Button>
      </>}>
      <div className="text-[13px] leading-relaxed text-muted">{message}</div>
    </Modal>
  );
}

export function Empty({ icon, title, children }: { icon?: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
      {icon && <div className="text-faint">{icon}</div>}
      <div className="text-[13.5px] font-medium">{title}</div>
      {children && <div className="max-w-sm text-[12.5px] leading-relaxed text-muted">{children}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex items-end gap-4">
      <div className="min-w-0 flex-1">
        <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-0.5 text-[13px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Notice({ tone = "warn", icon, children, action }: { tone?: "warn" | "bad" | "info"; icon?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className={cx("flex items-center gap-3 rounded-xl border px-4 py-3 text-[13px]",
      tone === "warn" && "border-warn/25 bg-warn/10", tone === "bad" && "border-bad/25 bg-bad/10", tone === "info" && "border-accent/25 bg-accent/10")}>
      {icon && <span className={cx(tone === "warn" && "text-warn", tone === "bad" && "text-bad", tone === "info" && "text-accent")}>{icon}</span>}
      <div className="min-w-0 flex-1 leading-snug">{children}</div>
      {action}
    </div>
  );
}
