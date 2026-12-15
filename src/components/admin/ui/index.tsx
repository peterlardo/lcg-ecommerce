"use client"

/**
 * Composants communs de l'administration, design « tuiles »
 * (docs/superpowers/specs/2026-12-15-admin-design-tuiles-design.md §5.3).
 * Les pages les utilisent au lieu d'écrire leurs couleurs à la main.
 */
import type { ReactNode } from "react"

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ")

export type Tone = "ok" | "warn" | "bad" | "info" | "neutral"

const TONE_CLASS: Record<Tone, string> = {
  ok: "bg-adm-ok-bg text-adm-ok",
  warn: "bg-adm-warn-bg text-adm-warn",
  bad: "bg-adm-bad-bg text-adm-bad",
  info: "bg-adm-info-bg text-adm-info",
  neutral: "bg-adm-head text-adm-muted",
}

/** Tonalité d'un code de statut (commandes, paiements, livraisons, lots, documents B2B). */
export function statusTone(status: string): Tone {
  switch (status) {
    case "DELIVERED": case "PAID": case "ACTIVE": case "CONFIRMED": case "READY": case "OPEN": case "INVOICED": case "COMPLETED":
      return "ok"
    case "PENDING": case "SENT_TO_CASHIER": case "PARTIAL": case "DISABLED": case "DRAFT": case "UNPAID":
      return "warn"
    case "CANCELLED": case "FAILED": case "REJECTED": case "EXPIRED": case "BLOCKED":
      return "bad"
    case "PROCESSING": case "OUT_FOR_DELIVERY": case "ASSIGNED": case "PICKED_UP": case "IN_TRANSIT": case "SENT":
      return "info"
    default:
      return "neutral"
  }
}

/** Pastille colorée par tonalité. */
export function Pill({ tone = "neutral", children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold", TONE_CLASS[tone], className)}>
      {children}
    </span>
  )
}

/** En-tête de page : titre, sous-titre, actions à droite. */
export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="font-display text-2xl font-bold tracking-tight text-adm-ink sm:text-3xl">{title}</h1>
        {subtitle && <div className="mt-0.5 text-sm text-adm-muted">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Tuile : fond blanc, bordure légère, coins de 20 px. */
export function Tile({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("rounded-tile border border-adm-line bg-adm-tile p-4", className)}>{children}</div>
}

/** Tuile de chiffre : libellé, valeur, pastille de tendance ou d'alerte, contenu libre. */
export function StatTile({ label, value, badge, children, className }: {
  label: ReactNode
  value: ReactNode
  badge?: { text: ReactNode; tone: Tone }
  children?: ReactNode
  className?: string
}) {
  return (
    <Tile className={className}>
      <div className="text-xs text-adm-muted">{label}</div>
      <div className="mt-1 font-display text-2xl font-bold tracking-tight text-adm-ink tabular-nums">{value}</div>
      {badge && <Pill tone={badge.tone} className="mt-1.5">{badge.text}</Pill>}
      {children && <div className="mt-3">{children}</div>}
    </Tile>
  )
}

const COLS: Record<2 | 3 | 4, string> = {
  2: "lg:grid-cols-2",
  3: "lg:grid-cols-3",
  4: "lg:grid-cols-4",
}

/** Grille de tuiles : 1 colonne sur téléphone, 2 sur tablette, `cols` en grand écran. */
export function TileGrid({ cols = 4, children, className }: { cols?: 2 | 3 | 4; children: ReactNode; className?: string }) {
  return <div className={cx("grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4", COLS[cols], className)}>{children}</div>
}

/** Bloc à titre pour les formulaires, listes et contenus. */
export function Panel({ title, actions, children, className }: { title?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <Tile className={className}>
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="font-semibold text-adm-ink">{title}</h2>}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </Tile>
  )
}

/** Filtres en pastilles avec compteur ; un seul actif. */
export function FilterChips<T extends string>({ options, value, onChange, className }: {
  options: { value: T; label: ReactNode; count?: number }[]
  value: T
  onChange: (v: T) => void
  className?: string
}) {
  return (
    <div className={cx("flex flex-wrap gap-2", className)} role="tablist">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onChange(o.value)}
            className={on ? "btn-adm-primary min-h-9! px-3.5! text-xs!" : "btn-adm-ghost min-h-9! px-3.5! text-xs!"}
          >
            {o.label}
            {o.count !== undefined && <span className={on ? "opacity-85" : "text-adm-muted"}>{o.count}</span>}
          </button>
        )
      })}
    </div>
  )
}

/** Tableau sur fond de tuile : en-tête teinté, lignes séparées. `head` contient les <th>, `children` les <tr>. */
export function DataTable({ head, children, empty, className }: { head: ReactNode; children: ReactNode; empty?: ReactNode; className?: string }) {
  return (
    <div className={cx("overflow-hidden rounded-tile border border-adm-line bg-adm-tile", className)}>
      <div className="overflow-x-auto">
        <table className="adm-table w-full border-collapse text-sm">
          <thead className="bg-adm-head text-left text-xs font-semibold text-adm-muted">
            <tr>{head}</tr>
          </thead>
          <tbody className="text-adm-ink">{children}</tbody>
        </table>
      </div>
      {empty}
    </div>
  )
}
