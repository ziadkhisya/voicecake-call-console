import type * as React from "react"

import { CALLBACK_OUTCOMES, MEETING_OUTCOMES, outcomeBranch } from "@shared/outcomes"
import { cn } from "@/lib/utils"

/*
 * Building blocks shared by the operational pages (Leads, Campaigns, KPIs, Logs, Recordings, Users).
 * They use the Coss semantic tokens, which `.vc-page` maps to the Console palette (see index.css).
 */

export function Page({ className, children, ...props }: React.ComponentProps<"div">) {
  return (
    <div className={cn("vc-page", className)} {...props}>
      <div className="mx-auto flex w-full max-w-[1440px] min-w-0 flex-col gap-4">{children}</div>
    </div>
  )
}

/** Small monospace uppercase label used for kickers, field labels and table headers. */
export function Eyebrow({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("font-mono text-[11px] font-semibold uppercase leading-4 tracking-[0.08em] text-muted-foreground", className)} {...props} />
}

export function PageHeader({ kicker, title, status, actions }: { kicker: string; title: string; status?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-1">
        <Eyebrow className="text-success-foreground">{kicker}</Eyebrow>
        <h1 className="font-heading text-2xl font-bold leading-tight tracking-[-0.01em] text-foreground">{title}</h1>
        {status ? <p className="truncate font-mono text-xs text-muted-foreground" aria-live="polite">{status}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  )
}

export function Panel({ className, ...props }: React.ComponentProps<"section">) {
  return <section className={cn("min-w-0 rounded-xl border bg-card text-card-foreground shadow-xs/5", className)} {...props} />
}

export function PanelHeader({ eyebrow, title, actions, className }: { eyebrow: string; title: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-3 px-4 pt-3.5 pb-3", className)}>
      <div className="flex min-w-0 flex-col gap-1">
        <Eyebrow>{eyebrow}</Eyebrow>
        <strong className="truncate text-base font-semibold leading-snug">{title}</strong>
      </div>
      {actions}
    </div>
  )
}

/** A labelled form control: monospace caption above the control, both inside one <label>. */
export function LabeledField({ label, className, children, ...props }: React.ComponentProps<"label"> & { label: React.ReactNode }) {
  return (
    <label className={cn("flex min-w-0 flex-col gap-1.5", className)} {...props}>
      <Eyebrow>{label}</Eyebrow>
      {children}
    </label>
  )
}

/** Checkbox with its text, using the native input so forms and keyboard behave as before. */
export function CheckField({ className, children, ...props }: Omit<React.ComponentProps<"input">, "type"> & { children: React.ReactNode }) {
  return (
    <label className={cn("flex min-h-8 cursor-pointer items-center gap-2 text-sm has-disabled:cursor-not-allowed has-disabled:opacity-60", className)}>
      <input type="checkbox" className="size-4 shrink-0 cursor-pointer rounded" {...props} />
      <span>{children}</span>
    </label>
  )
}

/** Filter toolbar: controls flow into as many columns as fit, and wrap on narrow screens. */
export function FilterPanel({ className, ...props }: React.ComponentProps<"section">) {
  return <Panel aria-label="Filters" className={cn("grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] items-end gap-3 p-3.5", className)} {...props} />
}

export function StatGrid({ className, ...props }: React.ComponentProps<"section">) {
  return <section className={cn("grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-3", className)} {...props} />
}

export function StatTile({ label, value, helper, className }: { label: string; value: React.ReactNode; helper?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1 rounded-xl border bg-card px-3.5 py-3 shadow-xs/5", className)}>
      <Eyebrow>{label}</Eyebrow>
      <strong className="truncate font-mono text-[22px] font-semibold leading-7 tabular-nums">{value}</strong>
      {helper ? <span className="truncate font-mono text-xs text-muted-foreground">{helper}</span> : null}
    </div>
  )
}

export type Tone = "success" | "info" | "warning" | "danger" | "neutral"

const TONE_CLASS: Record<Tone, string> = {
  success: "bg-[var(--vc-accent-soft)] text-success-foreground",
  info: "bg-info/12 text-info-foreground",
  warning: "bg-warning/14 text-warning-foreground",
  danger: "bg-destructive/12 text-destructive-foreground",
  neutral: "bg-muted text-muted-foreground ring-1 ring-border ring-inset",
}

export function Pill({ tone = "neutral", className, ...props }: React.ComponentProps<"span"> & { tone?: Tone }) {
  return <span className={cn("inline-flex max-w-full items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold", TONE_CLASS[tone], className)} {...props} />
}

const DANGER_OUTCOMES = new Set(["dnc", "wrong_number", "number_not_in_service", "number_not_working", "bad_lead_no_contact_path", "duplicate_remove", "disqualified"])

/** Colour family for a call outcome: booked, follow-up, gatekeeper, closed for good, or plain. */
export function outcomeTone(outcome = ""): Tone {
  if (!outcome) return "neutral"
  if (MEETING_OUTCOMES.has(outcome) || outcome === "resonated_not_booked") return "success"
  if (DANGER_OUTCOMES.has(outcome)) return "danger"
  if (CALLBACK_OUTCOMES.has(outcome) || outcome === "dm_reached_wants_email_info") return "info"
  if (outcomeBranch(outcome) === "gatekeeper") return "warning"
  return "neutral"
}

export function EmptyState({ title, children, className }: { title: string; children?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("grid min-h-32 place-content-center gap-1 px-4 py-8 text-center", className)}>
      <strong className="text-sm font-semibold">{title}</strong>
      {children ? <span className="text-xs text-muted-foreground">{children}</span> : null}
    </div>
  )
}

/** Two-column definition grid for a selected record's key facts. */
export function FactGrid({ items, className }: { items: Array<[string, React.ReactNode]>; className?: string }) {
  return (
    <dl className={cn("grid grid-cols-2 gap-3", className)}>
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt><Eyebrow>{label}</Eyebrow></dt>
          <dd className="mt-1 truncate text-sm">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

/** Section inside a side panel, separated by a top border. */
export function PanelSection({ title, className, children, ...props }: React.ComponentProps<"section"> & { title?: string }) {
  return (
    <section className={cn("flex flex-col gap-2.5 border-t px-4 py-3.5", className)} {...props}>
      {title ? <Eyebrow>{title}</Eyebrow> : null}
      {children}
    </section>
  )
}
