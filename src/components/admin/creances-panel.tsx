"use client"

import { useEffect, useMemo, useState } from "react"
import { AlertCircle, BellRing, Check, Clock3, FileText, HandCoins, Search, Users, X } from "lucide-react"
import { formatPrice } from "@/lib/utils"
import { InvoicePaymentDialog } from "@/components/admin/invoice-payment-dialog"
import { OrderPaymentDialog } from "@/components/admin/order-payment-dialog"
import type { AgingBucket, ClientCreance, CreanceSummary } from "@/lib/commercial"

type CreanceKind = "b2b" | "order"
type CreanceClientType = "B2B" | "B2C" | "PARTENAIRE" | "ORDINAIRE"

interface Creance {
  id: string
  kind: CreanceKind
  clientType: CreanceClientType
  reference: string
  clientId: string | null
  clientName: string
  commercialName: string | null
  total: number
  credited: number
  paid: number
  pendingAmount: number
  promisePending: number
  promisePendingCount: number
  balance: number
  creditLimit: number | null
  paymentTermsDays: number
  dueDate: string
  overdue: boolean
  createdAt: string
  reminderCount: number
  lastReminderAt: string | null
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" })
}

export function CreancesPanel() {
  const [creances, setCreances] = useState<Creance[]>([])
  const [canValidate, setCanValidate] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [search, setSearch] = useState("")
  const [onlyOverdue, setOnlyOverdue] = useState(false)
  const [typeFilter, setTypeFilter] = useState<"all" | "ORDINAIRES" | "B2B" | "PARTENAIRE">("all")
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [paying, setPaying] = useState<Creance | null>(null)
  const [payingOrder, setPayingOrder] = useState<Creance | null>(null)
  const [tab, setTab] = useState<"factures" | "aging" | "clients">("factures")
  const [summary, setSummary] = useState<CreanceSummary | null>(null)
  const [aging, setAging] = useState<AgingBucket[]>([])
  const [byClient, setByClient] = useState<ClientCreance[]>([])
  const [clientFilter, setClientFilter] = useState<string | null>(null)
  const [typeCounts, setTypeCounts] = useState<Partial<Record<CreanceClientType, number>>>({})

  // arrivée depuis une facture (« Encaisser ») : ?q=<référence> pré-remplit la recherche
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q")
    // eslint-disable-next-line react-hooks/set-state-in-effect -- état initial tiré de l'adresse
    if (q) setSearch(q)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      try {
        const res = await fetch("/api/commercial/creances", { signal: controller.signal })
        const data = await res.json().catch(() => null)
        if (controller.signal.aborted) return
        if (!res.ok) {
          setError(res.status === 403 ? "Cet écran est réservé à l'administrateur, aux commerciaux et au comptable." : data?.error || "Chargement impossible")
          return
        }
        setCreances(data.creances ?? [])
        setCanValidate(Boolean(data.canValidate))
        setSummary(data.summary ?? null)
        setAging(Array.isArray(data.aging) ? data.aging : [])
        setByClient(Array.isArray(data.byClient) ? data.byClient : [])
        setTypeCounts(data.typeCounts ?? {})
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) setError("Connexion au serveur impossible")
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void init()
    return () => controller.abort()
  }, [reload])

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase()
    return creances.filter(
      (c) =>
        (!clientFilter || c.clientId === clientFilter) &&
        (typeFilter === "all" ||
          (typeFilter === "ORDINAIRES" ? c.clientType === "B2C" || c.clientType === "ORDINAIRE" : c.clientType === typeFilter)) &&
        (!term || c.clientName.toLowerCase().includes(term) || c.reference.toLowerCase().includes(term)) &&
        (!onlyOverdue || c.overdue),
    )
  }, [creances, search, onlyOverdue, clientFilter, typeFilter])

  // encours par client : sert à signaler le dépassement du plafond de crédit
  const exposure = useMemo(() => {
    const byClient = new Map<string, number>()
    for (const c of creances) if (c.clientId) byClient.set(c.clientId, (byClient.get(c.clientId) ?? 0) + Math.max(0, c.balance))
    return byClient
  }, [creances])
  const overLimit = (c: Creance) => c.creditLimit !== null && c.clientId !== null && (exposure.get(c.clientId) ?? 0) > c.creditLimit + 0.01

  const totalBalance = filtered.reduce((sum, c) => sum + Math.max(0, c.balance), 0)

  const openPayment = (c: Creance) => setPaying(c)

  const act = async (c: Creance, action: "reminder" | "validate") => {
    if (busy || c.kind !== "b2b") return
    setBusy(`${action}-${c.id}`)
    setError("")
    setMessage("")
    try {
      const res = await fetch(`/api/encaissements/${c.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, channel: "WHATSAPP" }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error || "Action impossible")
        return
      }
      setMessage(action === "reminder" ? `Relance de ${c.clientName} enregistrée pour ${c.reference}.` : `Règlements de ${c.reference} validés.`)
      setReload((n) => n + 1)
    } catch {
      setError("Connexion au serveur impossible")
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="mx-auto max-w-[1600px] space-y-4 sm:space-y-5">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-adm-ink sm:text-2xl">
            <HandCoins className="h-6 w-6 shrink-0 text-adm-accent" />
            Créances
          </h1>
          <p className="mt-1 text-sm text-adm-muted">
            {tab === "factures"
              ? `Impayés à recouvrer — ${filtered.length} ligne${filtered.length > 1 ? "s" : ""} — reste ${formatPrice(totalBalance)}`
              : tab === "aging"
                ? `Balance âgée par échéance — ${aging.reduce((n, b) => n + b.count, 0)} ligne(s) ouverte(s)`
                : `Encours par client — ${byClient.length} client(s) débiteur(s)`}
          </p>
        </div>
      </div>

      {message && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
          <span className="flex items-center gap-2"><Check className="h-4 w-4 shrink-0" /> {message}</span>
          <button type="button" onClick={() => setMessage("")} aria-label="Fermer" className="p-2 text-green-600 hover:text-green-800"><X className="h-4 w-4" /></button>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      {summary && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {(
            [
              { label: "À recevoir", value: formatPrice(summary.totalBalance), detail: "", tone: "text-adm-ink" },
              { label: "En retard", value: formatPrice(summary.overdueBalance), detail: "", tone: "text-red-700" },
              {
                label: "Promesses en cours",
                value: formatPrice(summary.promisePendingAmount),
                detail: `${summary.promisePendingCount} promesse${summary.promisePendingCount > 1 ? "s" : ""}`,
                tone: "text-blue-700",
              },
              { label: "Clients débiteurs", value: String(summary.debtorClients), detail: "", tone: "text-adm-ink" },
              { label: "Au-dessus du plafond", value: String(summary.clientsOverLimit), detail: "", tone: summary.clientsOverLimit > 0 ? "text-red-700" : "text-adm-ink" },
              { label: "Plafonds accordés", value: formatPrice(summary.creditLimitTotal), detail: "", tone: "text-adm-ink" },
            ] as { label: string; value: string; detail: string; tone: string }[]
          ).map((kpi) => (
            <div key={kpi.label} className="rounded-tile border border-adm-line bg-adm-tile p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-adm-muted">{kpi.label}</p>
              <p className={`mt-1 text-lg font-bold sm:text-xl ${kpi.tone}`}>{kpi.value}</p>
              {kpi.detail && <p className="text-xs text-adm-muted">{kpi.detail}</p>}
            </div>
          ))}
        </div>
      )}

      <div className="overflow-hidden rounded-tile border border-adm-line bg-adm-tile">
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-0 border-b border-adm-line px-3 pt-1 sm:px-4">
          <div className="-mb-px flex gap-1 overflow-x-auto">
            {(
              [
                { key: "factures", label: "Factures ouvertes", count: creances.length, Icon: FileText },
                { key: "aging", label: "Balance âgée", count: aging.reduce((n, b) => n + b.count, 0), Icon: Clock3 },
                { key: "clients", label: "Par client", count: byClient.length, Icon: Users },
              ] as { key: "factures" | "aging" | "clients"; label: string; count: number; Icon: typeof FileText }[]
            ).map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-3 py-3 text-sm font-semibold transition-colors sm:px-4 ${
                  tab === t.key
                    ? "border-primary text-adm-accent"
                    : "border-transparent text-adm-muted hover:border-adm-field hover:text-adm-ink"
                }`}
              >
                <t.Icon className="h-4 w-4 shrink-0" aria-hidden />
                {t.label}
                <span className={`rounded-full px-2 py-0.5 text-xs font-bold tabular-nums ${tab === t.key ? "bg-primary/10 text-adm-accent" : "bg-adm-head text-adm-muted"}`}>
                  {t.count}
                </span>
              </button>
            ))}
          </div>
          {tab === "factures" && clientFilter && (
            <button
              type="button"
              onClick={() => setClientFilter(null)}
              className="mb-2 inline-flex min-h-9 items-center gap-1.5 rounded-full border border-primary/20 bg-primary/5 px-3 text-sm font-medium text-adm-accent hover:bg-primary/10"
            >
              Client : {byClient.find((c) => c.clientId === clientFilter)?.clientName ?? "sélectionné"}
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {tab === "factures" && (
          <>
            <div className="flex flex-col gap-3 border-b border-adm-line bg-adm-head p-3 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="flex flex-wrap gap-1 rounded-lg border border-adm-line bg-white p-1">
                {(() => {
                  const tabs: { key: "all" | "ORDINAIRES" | "B2B" | "PARTENAIRE"; label: string; count?: number }[] = [
                    { key: "all", label: "Tous" },
                    { key: "ORDINAIRES", label: "Clients ordinaires", count: (typeCounts.B2C ?? 0) + (typeCounts.ORDINAIRE ?? 0) },
                    { key: "B2B", label: "Clients B2B", count: typeCounts.B2B ?? 0 },
                    { key: "PARTENAIRE", label: "Clients B2B partenaires", count: typeCounts.PARTENAIRE ?? 0 },
                  ]
                  return tabs.map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setTypeFilter(t.key)}
                      className={`rounded-md px-3 py-1.5 text-sm font-semibold ${typeFilter === t.key ? "bg-linear-to-r from-adm-accent to-adm-deep text-white" : "text-adm-ink/85 hover:bg-adm-head"}`}
                    >
                      {t.count === undefined ? t.label : `${t.label} (${t.count})`}
                    </button>
                  ))
                })()}
              </div>
              <div className="relative min-w-0 sm:w-64">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adm-muted/70" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Client ou référence…"
                  className="w-full rounded-lg border border-adm-field bg-white py-2 pl-9 pr-3 text-sm focus:border-adm-accent focus:outline-none focus:ring-2 focus:ring-adm-accent/30"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-adm-ink/85">
                <input type="checkbox" checked={onlyOverdue} onChange={(e) => setOnlyOverdue(e.target.checked)} />
                À relancer (échéance dépassée)
              </label>
            </div>
            {loading && <p className="p-4 text-sm text-adm-muted">Chargement des créances...</p>}
            {!loading && filtered.length === 0 && (
              <p className="p-8 text-center text-sm text-adm-muted">{creances.length === 0 ? "Aucune créance : toutes les factures émises sont soldées." : "Aucune créance pour ces critères."}</p>
            )}
            {!loading && filtered.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-left text-sm">
              <thead>
                <tr className="border-b border-adm-line text-xs font-semibold uppercase tracking-wide text-adm-muted">
                  <th className="px-3 py-2.5 sm:px-4">Client</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5">Référence</th>
                  <th className="px-3 py-2.5 text-right">Montant</th>
                  <th className="px-3 py-2.5 text-right">Réglé</th>
                  <th className="px-3 py-2.5 text-right">En attente</th>
                  <th className="px-3 py-2.5 text-right">Solde</th>
                  <th className="px-3 py-2.5">Échéance</th>
                  <th className="px-3 py-2.5">Relances</th>
                  <th className="px-3 py-2.5 text-right sm:px-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-adm-line">
                {filtered.map((c) => (
                  <tr key={c.id} className={overLimit(c) ? "bg-red-50/60" : ""}>
                    <td className="px-3 py-2.5 sm:px-4">
                      <p className="font-semibold text-adm-ink">{c.clientName}</p>
                      {c.creditLimit !== null && (
                        <p className={`text-xs ${overLimit(c) ? "font-semibold text-red-700" : "text-adm-muted"}`}>
                          Plafond {formatPrice(c.creditLimit)}{overLimit(c) ? " · dépassé" : ""}
                        </p>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${c.clientType === "PARTENAIRE" ? "bg-amber-100 text-amber-700" : c.kind === "b2b" ? "bg-indigo-100 text-indigo-700" : "bg-slate-100 text-slate-700"}`}
                      >
                        {c.clientType === "ORDINAIRE" ? "Ordinaire" : c.clientType === "PARTENAIRE" ? "Partenaire" : c.clientType}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-mono text-xs text-adm-ink/85">{c.reference}</p>
                      <p className="text-xs text-adm-muted">{c.kind === "b2b" ? "Facture du" : "Vente du"} {formatDate(c.createdAt)}</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right text-adm-ink/85">
                      {formatPrice(c.total)}
                      {c.credited > 0 && <span className="block text-xs text-adm-muted">avoir − {formatPrice(c.credited)}</span>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right text-adm-ink/85">{formatPrice(c.paid)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      {c.pendingAmount > 0 && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700">{formatPrice(c.pendingAmount)}</span>}
                      {c.promisePending > 0 && <span className="block text-xs text-blue-700">Promesse : {formatPrice(c.promisePending)}</span>}
                      {c.pendingAmount <= 0 && c.promisePending <= 0 && <span className="text-adm-muted/70">—</span>}
                    </td>
                    <td className={`whitespace-nowrap px-3 py-2.5 text-right text-base font-bold ${c.overdue ? "text-red-700" : "text-adm-ink"}`}>{formatPrice(c.balance)}</td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <p className={c.overdue ? "font-semibold text-red-700" : "text-adm-ink/85"}>{formatDate(c.dueDate)}</p>
                      <p className="text-xs text-adm-muted">{c.overdue ? "dépassée" : `${c.paymentTermsDays} jours`}</p>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-adm-ink/85">
                      {c.reminderCount > 0 ? (
                        <>
                          {c.reminderCount}
                          {c.lastReminderAt && <span className="block text-xs text-adm-muted">dernière le {formatDate(c.lastReminderAt)}</span>}
                        </>
                      ) : (
                        <span className="text-adm-muted/70">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 sm:px-4">
                      <div className="flex items-center justify-end gap-2">
                        {c.kind === "b2b" ? (
                          <>
                            {canValidate && c.pendingAmount > 0 && (
                              <button
                                type="button"
                                onClick={() => act(c, "validate")}
                                disabled={busy !== null}
                                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-green-300 bg-white px-3 py-2 text-sm font-semibold text-green-700 hover:bg-green-50 disabled:opacity-50"
                              >
                                <Check className="h-4 w-4" /> Valider
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => act(c, "reminder")}
                              disabled={busy !== null}
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-adm-field bg-white px-3 py-2 text-sm font-semibold text-adm-ink/85 hover:bg-adm-head disabled:opacity-50"
                            >
                              <BellRing className="h-4 w-4" /> {busy === `reminder-${c.id}` ? "Relance…" : "Relancer"}
                            </button>
                            {c.balance > 0 && (
                              <button
                                type="button"
                                onClick={() => openPayment(c)}
                                className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-3 py-2 text-sm font-semibold text-white hover:opacity-90"
                              >
                                <HandCoins className="h-4 w-4" /> Encaisser
                              </button>
                            )}
                          </>
                        ) : (
                          <div className="flex flex-wrap justify-end gap-2">
                            {c.balance > 0 && (
                              <button type="button" onClick={() => setPayingOrder(c)} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-3 py-2 text-sm font-semibold text-white hover:opacity-90">
                                <HandCoins className="h-4 w-4" /> Encaisser
                              </button>
                            )}
                            <a href={`/admin/commandes/${c.id}/facture`} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-adm-field bg-white px-3 py-2 text-sm font-semibold text-adm-ink/85 hover:bg-adm-head">
                              Voir commande
                            </a>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            )}
          </>
        )}

      {tab === "aging" && (
          <div className="overflow-x-auto">
          <div className="grid min-w-[900px] grid-cols-5 divide-x divide-adm-line">
            {aging.map((bucket) => (
              <div key={bucket.key} className="p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-adm-muted">{bucket.label}</p>
                <p className={`mt-1 text-lg font-bold ${bucket.key === "not_due" ? "text-adm-ink" : "text-red-700"}`}>{formatPrice(bucket.balance)}</p>
                <p className="text-xs text-adm-muted">
                  {bucket.count} facture{bucket.count > 1 ? "s" : ""} · {bucket.clients} client{bucket.clients > 1 ? "s" : ""}
                </p>
                <ul className="mt-2 space-y-2">
                  {bucket.lines.map((line) => (
                    <li key={line.id} className="rounded-lg bg-adm-head p-2 text-xs">
                      <p className="font-mono text-adm-ink/85">{line.reference}</p>
                      <p className="truncate font-semibold text-adm-ink">{line.clientName}</p>
                      <p className="font-bold text-adm-ink">{formatPrice(line.balance)}</p>
                      <p className="text-adm-muted">
                        {formatDate(line.dueDate)} · {line.daysLate > 0 ? `${line.daysLate} j de retard` : "à échoir"}
                      </p>
                    </li>
                  ))}
                  {bucket.lines.length === 0 && <li className="text-adm-muted/70">Aucune facture</li>}
                </ul>
              </div>
            ))}
          </div>
          </div>
      )}

      {tab === "clients" && (
          <>
          {byClient.length === 0 ? (
            <p className="p-8 text-center text-sm text-adm-muted">Aucun client débiteur.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead>
                  <tr className="border-b border-adm-line text-xs font-semibold uppercase tracking-wide text-adm-muted">
                    <th className="px-3 py-2.5 sm:px-4">Client</th>
                    <th className="px-3 py-2.5 text-right">Encours</th>
                    <th className="px-3 py-2.5 text-right">Dont en retard</th>
                    <th className="px-3 py-2.5 text-right">Plus ancien retard</th>
                    <th className="px-3 py-2.5 text-right">Factures</th>
                    <th className="px-3 py-2.5">Prochaine échéance</th>
                    <th className="px-3 py-2.5">Plafond</th>
                    <th className="px-3 py-2.5 text-right sm:px-4">Détail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-adm-line">
                  {byClient.map((client) => (
                    <tr key={client.clientId} className={client.overLimit ? "bg-red-50/60" : ""}>
                      <td className="px-3 py-2.5 sm:px-4">
                        <p className="font-semibold text-adm-ink">{client.clientName}</p>
                        {client.commercialName && <p className="text-xs text-adm-muted">Commercial : {client.commercialName}</p>}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right text-base font-bold text-adm-ink">{formatPrice(client.balance)}</td>
                      <td className={`whitespace-nowrap px-3 py-2.5 text-right font-semibold ${client.overdueBalance > 0 ? "text-red-700" : "text-adm-muted"}`}>{formatPrice(client.overdueBalance)}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right text-adm-ink/85">{client.oldestOverdueDays > 0 ? `${client.oldestOverdueDays} j` : "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right text-adm-ink/85">{client.openInvoices}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-adm-ink/85">{client.nextDueDate ? formatDate(client.nextDueDate) : "—"}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {client.creditLimit !== null ? (
                          <span className={client.overLimit ? "font-semibold text-red-700" : "text-adm-ink/85"}>
                            {formatPrice(client.creditLimit)}{client.overLimit ? " · dépassé" : ""}
                          </span>
                        ) : (
                          <span className="text-adm-muted/70">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right sm:px-4">
                        <button
                          type="button"
                          onClick={() => {
                            setClientFilter(client.clientId)
                            setTab("factures")
                          }}
                          className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg border border-adm-field bg-white px-3 text-sm font-semibold text-adm-ink/85 hover:bg-adm-head"
                        >
                          Voir les factures
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          </>
      )}
      </div>

      {paying && (
        <InvoicePaymentDialog
          // reste à encaisser : le solde affiché déduit les promesses de paiement, que ce règlement vient justement honorer
          invoice={{ id: paying.id, reference: paying.reference, clientName: paying.clientName, balance: Math.max(0, paying.balance + paying.promisePending) }}
          onClose={() => setPaying(null)}
          onDone={(text) => { setMessage(text); setPaying(null); setReload((n) => n + 1) }}
        />
      )}
      {payingOrder && (
        <OrderPaymentDialog
          order={{ id: payingOrder.id, orderNumber: payingOrder.reference, clientName: payingOrder.clientName, balance: payingOrder.balance }}
          onClose={() => setPayingOrder(null)}
          onDone={(text) => { setMessage(text); setPayingOrder(null); setReload((n) => n + 1) }}
        />
      )}
    </div>
  )
}
