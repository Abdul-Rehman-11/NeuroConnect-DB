import type React from 'react'
import { useNavigate } from 'react-router-dom'
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'

// Button with three looks: primary (main action), secondary and danger.
export function Button({ variant = 'primary', className = '', ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' }) {
  const styles = {
    primary: 'bg-accent text-white shadow-sm shadow-accent/30 hover:bg-accent/90',
    secondary: 'bg-white/60 text-ink border border-white/70 backdrop-blur hover:bg-white/90',
    danger: 'bg-danger text-white hover:bg-danger/90',
  }[variant]
  return <button {...p} className={`rounded-xl px-4 py-2.5 font-medium disabled:opacity-50 disabled:cursor-not-allowed ${styles} ${className}`} />
}

// Labelled text input with an optional error message below it.
export function Input({ label, error, id, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: string; error?: string }) {
  const inputId = id ?? `f-${label.replace(/\W+/g, '-').toLowerCase()}`
  return (
    <div className="mb-4">
      <label htmlFor={inputId} className="mb-1.5 block text-sm font-medium">
        {label}
        {p.required && <span aria-hidden="true" className="ml-0.5 text-danger">*</span>}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        {...p}
        className="field w-full rounded-xl px-3.5 py-2.5 placeholder:text-muted/70"
      />
      {error && <p className="mt-1 text-sm text-danger">{error}</p>}
    </div>
  )
}

// Panel that groups related content.
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`glass rounded-2xl p-6 ${className}`}>{children}</div>
}

// Red message box: pass the caught error and it shows its message (nothing if there is no error).
export function ErrorMessage({ error }: { error: unknown }) {
  if (!error) return null
  const text = error instanceof Error ? error.message : String(error)
  return <p role="alert" className="mb-4 rounded-xl bg-danger-soft/80 px-3.5 py-2.5 text-sm text-danger">{text}</p>
}

// Simple loading text (announced to screen readers).
export function Spinner({ label = 'Loading...' }: { label?: string }) {
  return <p role="status" className="py-8 text-center text-muted">{label}</p>
}

/** "← Back" to the previous page. Hidden when this page was opened directly (nothing to go back to). */
export function BackButton({ label = 'Back' }: { label?: string }) {
  const navigate = useNavigate()
  // React Router keeps the position in this tab's history as history.state.idx (0 = first page).
  const canGoBack = ((window.history.state as { idx?: number } | null)?.idx ?? 0) > 0
  if (!canGoBack) return null
  return (
    <button
      type="button"
      onClick={() => navigate(-1)}
      className="mb-4 inline-flex items-center gap-1.5 rounded-lg py-1 pr-2 text-sm font-medium text-muted hover:text-accent"
    >
      <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 15l-5-5 5-5" />
      </svg>
      {label}
    </button>
  )
}

/** Page wrapper: back button, title, optional one-line description and buttons on the right, then content. */
export function Page({ title, subtitle, actions, wide, back = true, children }: {
  title: string
  subtitle?: ReactNode
  actions?: ReactNode
  wide?: boolean
  /** Show the "← Back" button above the title (pages with their own back link turn it off). */
  back?: boolean
  children?: ReactNode
}) {
  return (
    <main className={`mx-auto px-4 py-8 sm:py-10 ${wide ? 'max-w-6xl' : 'max-w-3xl'}`}>
      {back && <BackButton />}
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
          {subtitle && <p className="mt-1 text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </main>
  )
}

/** Small rounded label. tone picks the colour. */
export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'accent' | 'warn' | 'danger' | 'ok' }) {
  const tones = {
    neutral: 'border-line bg-white/70 text-muted',
    accent: 'border-accent/20 bg-accent-soft text-accent',
    ok: 'border-ok/20 bg-ok-soft text-ok',
    warn: 'border-warn/25 bg-warn-soft text-warn',
    danger: 'border-danger/20 bg-danger-soft text-danger',
  }[tone]
  return <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones}`}>{children}</span>
}

/** Toggle chip used for filters (aria-pressed tells screen readers whether it is on). */
export function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full border px-3 py-1 text-sm transition-colors ${active
        ? 'border-accent bg-accent text-white'
        : 'border-line bg-white/70 text-ink hover:border-accent/50'}`}
    >
      {children}
    </button>
  )
}

/** One number with a label, for dashboards. */
export function Stat({ label, value, hint, to }: { label: string; value: number | string; hint?: string; to?: string }) {
  const body = (
    <>
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 text-3xl font-semibold tabular-nums text-ink">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </>
  )
  return to
    ? <a href={to} className="glass block rounded-2xl p-5 hover:border-accent/40">{body}</a>
    : <div className="glass rounded-2xl p-5">{body}</div>
}

/** Friendly empty state. */
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-line bg-white/40 px-6 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 text-sm text-muted">{children}</div>}
    </div>
  )
}

/** Labelled select box. */
export function Select({ label, id, children, ...p }: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string }) {
  const selectId = id ?? `s-${label.replace(/\W+/g, '-').toLowerCase()}`
  return (
    <div className="mb-4">
      <label htmlFor={selectId} className="mb-1.5 block text-sm font-medium">{label}</label>
      <select id={selectId} {...p} className="field w-full rounded-xl px-3.5 py-2.5">{children}</select>
    </div>
  )
}

/** Shown by pages nobody has built yet. Replace the whole page body when you build yours. */
export function Todo({ owner, hint }: { owner: string; hint: string }) {
  return (
    <Card className="border-dashed">
      <p className="font-medium">Not built yet</p>
      <p className="mt-1 text-sm text-muted">Owner: {owner}</p>
      <p className="mt-1 text-sm text-muted">{hint}</p>
    </Card>
  )
}
