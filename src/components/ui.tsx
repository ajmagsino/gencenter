import clsx from 'clsx'
import type { ButtonHTMLAttributes, ReactNode } from 'react'

export function Label({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx('label', className)}>{children}</div>
}

export function Section({
  label,
  hint,
  children,
  className,
}: {
  label?: string
  hint?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <div className={clsx('flex flex-col gap-2', className)}>
      {label && (
        <div className="flex items-baseline justify-between gap-3">
          <Label>{label}</Label>
          {hint && <div className="mono text-[10px] text-ink-faint">{hint}</div>}
        </div>
      )}
      {children}
    </div>
  )
}

type ChipProps = {
  active?: boolean
  disabled?: boolean
  title?: string
  onClick?: () => void
  children: ReactNode
  className?: string
}

export function Chip({ active, disabled, title, onClick, children, className }: ChipProps) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={clsx(
        'mono rounded-[3px] border px-2 py-1 text-[11px] transition-colors',
        active
          ? 'border-ink bg-ink text-canvas'
          : 'border-line-soft bg-panel text-ink-dim hover:border-ink hover:text-ink',
        disabled && 'cursor-not-allowed opacity-35 hover:border-line-soft hover:text-ink-dim',
        className,
      )}
    >
      {children}
    </button>
  )
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'ghost' | 'outline' | 'danger'
  size?: 'sm' | 'md'
}

export function Button({
  variant = 'outline',
  size = 'md',
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      className={clsx(
        'inline-flex items-center justify-center gap-1.5 rounded-[3px] font-medium transition-all',
        'disabled:cursor-not-allowed disabled:opacity-40',
        size === 'sm' ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-2 text-[13px]',
        variant === 'primary' &&
          'bg-accent text-accent-ink hover:brightness-110 active:brightness-95',
        variant === 'outline' &&
          'border border-line-soft bg-panel text-ink hover:border-ink',
        variant === 'ghost' && 'text-ink-dim hover:bg-panel-2 hover:text-ink',
        variant === 'danger' && 'border border-line-soft text-ink-dim hover:border-accent hover:text-accent',
        className,
      )}
    >
      {children}
    </button>
  )
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <Label>{label}</Label>
        {hint && <span className="mono text-[10px] text-ink-faint">{hint}</span>}
      </div>
      {children}
      {error && <span className="mono text-[10px] text-accent">{error}</span>}
    </div>
  )
}

export function Toggle({
  options,
  value,
  onChange,
  columns,
}: {
  options: { value: string; label: string; disabled?: boolean; title?: string }[]
  value: string
  onChange: (v: string) => void
  /** Defaults to one row. Pass fewer to wrap long labels onto several rows. */
  columns?: number
}) {
  return (
    <div
      className="grid gap-0 rounded-[3px] border border-line-soft p-0.5"
      style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          disabled={o.disabled}
          title={o.title}
          aria-disabled={o.disabled}
          onClick={() => !o.disabled && onChange(o.value)}
          className={clsx(
            'mono truncate rounded-[2px] px-1.5 py-2 text-[11px] font-semibold tracking-[0.12em] uppercase transition-colors',
            o.disabled
              ? 'cursor-not-allowed text-ink-faint opacity-35'
              : value === o.value
                ? 'bg-ink text-canvas'
                : 'text-ink-faint hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Spinner({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={clsx('animate-spin', className)} fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="2.5" />
      <path
        d="M21 12a9 9 0 0 0-9-9"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 px-8 py-24 text-center">
      <div className="mono text-[11px] font-semibold tracking-[0.16em] uppercase text-ink-dim">
        {title}
      </div>
      <p className="max-w-sm text-[13px] leading-relaxed text-ink-faint">{body}</p>
    </div>
  )
}
