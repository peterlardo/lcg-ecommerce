"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { AlertCircle, BriefcaseBusiness, Check, Clock, RefreshCw } from "lucide-react"
import { formatPrice } from "@/lib/utils"
import { DailyStatsCards } from "@/components/admin/daily-stats-cards"
import { RECEIPT_METHOD_LABEL } from "@/lib/payment-methods"

interface RecentDocument {
  id: string
  reference: string
  status: string
  clientName: string
  total: number
  createdAt: string
  /** factures : état du paiement (avoirs déduits) */
  paymentState?: "PAID" | "PARTIAL" | "UNPAID" | "CANCELLED"
  balance?: number
}

const PAYMENT_STATE: Record<string, { label: string; className: string }> = {
  PAID: { label: "Payée", className: "bg-green-100 text-green-700" },
  PARTIAL: { label: "Partiellement payée", className: "bg-amber-100 text-amber-800" },
  UNPAID: { label: "Non payée", className: "bg-rose-100 text-rose-700" },
  CANCELLED: { label: "Annulée par avoir", className: "bg-adm-head text-adm-muted" },
}

/** Règlement saisi mais pas encore validé par la caisse ou l'administrateur. */
interface PendingPayment {
  id: string
  invoiceId: string
  invoiceReference: string
  clientName: string
  amount: number
  method: string
  reference: string | null
  createdAt: string
  receivedBy: string | null
}

interface CommercialDashboard {
  month: string
  allPortfolio: boolean
  ca: number
  target: number
  rate: number | null
  facturesMois: number
  newClients: number
  contractsActive: number
  contractsCreated: number
  encaissements: number
  devisOuverts: number
  paiementsPending: number
  promesses: number
  receivables: number
  toRemind: number
  bonsLivraison: number
  facturesCount: number
  facturesMontant: number
  recentDevis: RecentDocument[]
  recentLivraisons: RecentDocument[]
  recentFactures?: RecentDocument[]
  pendingPayments?: PendingPayment[]
  canValidate?: boolean
}

const STATUS: Record<string, { label: string; className: string }> = {
  DRAFT: { label: "Brouillon", className: "bg-adm-head text-adm-muted" },
  SENT: { label: "Envoyé", className: "bg-blue-100 text-blue-700" },
  CONFIRMED: { label: "Confirmé", className: "bg-emerald-100 text-emerald-700" },
  REJECTED: { label: "Refusé", className: "bg-rose-100 text-rose-700" },
  DELIVERED: { label: "Livré", className: "bg-indigo-100 text-indigo-700" },
  INVOICED: { label: "Facturé", className: "bg-green-100 text-green-700" },
  CANCELLED: { label: "Annulé", className: "bg-adm-head text-adm-muted" },
}

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })
}

function monthLabel(yearMonth: string): string {
  const [year, month] = yearMonth.split("-")
  return `${MONTHS[Number(month) - 1] ?? month} ${year}`
}

function Kpi({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone?: "alert" }) {
  return (
    <div className={`rounded-tile border bg-white p-3 sm:p-4 ${tone === "alert" ? "border-red-200" : "border-adm-line"}`}>
      <p className="text-xs font-medium text-adm-muted">{label}</p>
      <p className={`mt-1 text-xl font-bold ${tone === "alert" ? "text-red-700" : "text-adm-ink"}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-adm-muted">{hint}</p>}
    </div>
  )
}

function RecentTable({ title, empty, rows, seeAll }: { title: string; empty: string; rows: RecentDocument[]; seeAll?: string }) {
  return (
    <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-semibold text-adm-ink">{title}</h2>
        {seeAll && <Link href={seeAll} className="inline-flex min-h-11 items-center text-sm font-semibold text-adm-accent hover:underline">Voir tout</Link>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] text-left text-sm">
          <thead>
            <tr className="text-xs text-adm-muted">
              <th className="py-1.5 pr-3 font-medium">Référence</th>
              <th className="py-1.5 pr-3 font-medium">Client</th>
              <th className="py-1.5 pr-3 text-right font-medium">Montant</th>
              <th className="py-1.5 font-medium">Statut</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((doc) => (
              <tr key={doc.id} className="border-t border-adm-line">
                <td className="py-2.5 pr-3">
                  <Link href={`/admin/bons-b2b/${doc.id}/document`} className="font-mono text-xs text-adm-accent underline-offset-2 hover:underline">{doc.reference}</Link>
                </td>
                <td className="py-2.5 pr-3 text-adm-ink/85">{doc.clientName}</td>
                <td className="whitespace-nowrap py-2.5 pr-3 text-right font-medium text-adm-ink">{formatPrice(doc.total)}</td>
                <td className="py-2.5">
                  {doc.paymentState ? (
                    <span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${PAYMENT_STATE[doc.paymentState].className}`}>
                      {doc.paymentState === "PARTIAL" && doc.balance ? `Reste ${formatPrice(doc.balance)}` : PAYMENT_STATE[doc.paymentState].label}
                    </span>
                  ) : (
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS[doc.status]?.className ?? "bg-adm-head text-adm-muted"}`}>
                      {STATUS[doc.status]?.label ?? doc.status}
                    </span>
                  )}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="py-6 text-center text-adm-muted">{empty}</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export default function CommercialDashboardPage() {
  const [dash, setDash] = useState<CommercialDashboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState("")
  const [reload, setReload] = useState(0)

  /** Valide d'un coup tous les règlements en attente d'une facture. */
  const validateInvoice = async (invoiceId: string, reference: string) => {
    if (busy) return
    setBusy(invoiceId)
    setError("")
    try {
      const res = await fetch(`/api/encaissements/${invoiceId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "validate" }) })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error || "Validation impossible")
        return
      }
      setMessage(`${Number(data?.validated ?? 0)} règlement(s) validé(s) sur ${reference}.`)
      setReload((n) => n + 1)
    } catch {
      setError("Connexion au serveur impossible : rien n'a été validé")
    } finally {
      setBusy("")
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      try {
        const res = await fetch("/api/commercial/dashboard", { signal: controller.signal })
        const data = await res.json().catch(() => null)
        if (controller.signal.aborted) return
        if (!res.ok || !data?.dashboard) {
          setError(res.status === 403 ? "Cet écran est réservé à l'administrateur, aux commerciaux et au comptable." : data?.error || "Chargement impossible")
          return
        }
        setError("")
        setDash(data.dashboard)
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) setError("Connexion au serveur impossible")
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void init()
    return () => controller.abort()
  }, [reload])

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-adm-ink sm:text-2xl">
            <BriefcaseBusiness className="h-6 w-6 text-adm-accent" />
            Tableau de bord commercial
          </h1>
          {dash && (
            <p className="mt-1 text-sm text-adm-muted">
              {monthLabel(dash.month)} · {dash.allPortfolio ? "tout le portefeuille B2B" : "vos clients B2B"}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => { setLoading(true); setReload((n) => n + 1) }}
          className="inline-flex items-center gap-2 rounded-lg border border-adm-field bg-white px-4 py-2 text-sm font-semibold text-adm-ink/85 hover:bg-adm-head"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} /> Actualiser
        </button>
      </div>

      {/* cartes du jour du tableau de bord classique (demande du 2026-10-16) */}
      <section aria-label="Aujourd'hui" className="space-y-2">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-adm-muted">Aujourd&apos;hui</h2>
        <DailyStatsCards />
      </section>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" /> {error}
        </div>
      )}
      {message && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
          <span className="flex items-center gap-2"><Check className="h-4 w-4 shrink-0" /> {message}</span>
        </div>
      )}
      {loading && !dash && <p className="rounded-tile border border-adm-line bg-adm-tile p-4 text-sm text-adm-muted">Chargement...</p>}

      {/* règlements saisis (virement, chèque, espèces) pas encore validés : l'argent n'est pas compté avant validation */}
      {dash && dash.pendingPayments && dash.pendingPayments.length > 0 && (
        <section className="rounded-tile border border-amber-300 bg-amber-50 p-3 sm:p-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold text-amber-900">
              <Clock className="h-5 w-5 shrink-0" />
              {dash.pendingPayments.length} règlement(s) en attente de validation — {formatPrice(dash.paiementsPending)}
            </h2>
            <Link href="/admin/encaissements" className="inline-flex min-h-11 items-center text-sm font-semibold text-amber-900 underline underline-offset-2">Voir tous les encaissements</Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead>
                <tr className="text-xs text-amber-800">
                  <th className="py-1.5 pr-3 font-medium">Facture</th>
                  <th className="py-1.5 pr-3 font-medium">Client</th>
                  <th className="py-1.5 pr-3 font-medium">Moyen</th>
                  <th className="py-1.5 pr-3 font-medium">Saisi par</th>
                  <th className="py-1.5 pr-3 text-right font-medium">Montant</th>
                  <th className="py-1.5 font-medium" />
                </tr>
              </thead>
              <tbody>
                {dash.pendingPayments.map((p) => (
                  <tr key={p.id} className="border-t border-amber-200">
                    <td className="py-2.5 pr-3">
                      <Link href={`/admin/bons-b2b/${p.invoiceId}/document`} className="font-mono text-xs text-amber-900 underline-offset-2 hover:underline">{p.invoiceReference}</Link>
                      <span className="ml-2 text-xs text-amber-800">{shortDate(p.createdAt)}</span>
                    </td>
                    <td className="py-2.5 pr-3 text-amber-900">{p.clientName}</td>
                    <td className="py-2.5 pr-3 text-amber-900">
                      {RECEIPT_METHOD_LABEL[p.method] ?? p.method}
                      {p.reference && <span className="ml-1 font-mono text-xs text-amber-800">réf. {p.reference}</span>}
                    </td>
                    <td className="py-2.5 pr-3 text-amber-800">{p.receivedBy ?? "—"}</td>
                    <td className="whitespace-nowrap py-2.5 pr-3 text-right font-semibold text-amber-900">{formatPrice(p.amount)}</td>
                    <td className="py-2.5 text-right">
                      {dash.canValidate ? (
                        <button type="button" onClick={() => validateInvoice(p.invoiceId, p.invoiceReference)} disabled={busy === p.invoiceId} className="inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-lg bg-amber-600 px-3 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-60">
                          <Check className="h-4 w-4" /> {busy === p.invoiceId ? "…" : "Valider"}
                        </button>
                      ) : (
                        <span className="text-xs text-amber-800">validation par la caisse</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {dash && (
        <>
          <h2 className="text-sm font-semibold uppercase tracking-wide text-adm-muted">Ce mois-ci</h2>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
            <Kpi label="Chiffre d'affaires du mois" value={formatPrice(dash.ca)} hint={`${dash.facturesMois} facture${dash.facturesMois > 1 ? "s" : ""} émise${dash.facturesMois > 1 ? "s" : ""} ce mois-ci`} />
            {dash.target > 0 && (
              <Kpi label="Objectif du mois" value={formatPrice(dash.target)} hint={`Réalisé à ${dash.rate ?? 0} %`} />
            )}
            <Kpi label="Encaissements" value={formatPrice(dash.encaissements)} hint="validés ce mois-ci" />
            <Kpi
              label="Créances"
              value={formatPrice(dash.receivables)}
              hint={dash.toRemind > 0 ? `${dash.toRemind} facture${dash.toRemind > 1 ? "s" : ""} à relancer` : "aucune échéance dépassée"}
              tone={dash.toRemind > 0 ? "alert" : undefined}
            />
            <Kpi label="En attente de validation" value={formatPrice(dash.paiementsPending)} hint="règlements saisis à valider" />
            <Kpi label="Promesses de paiement" value={formatPrice(dash.promesses)} hint="en cours" />
            <Kpi label="Contrats actifs" value={dash.contractsActive} hint={`${dash.contractsCreated} créé${dash.contractsCreated > 1 ? "s" : ""} ce mois-ci`} />
            <Kpi label="Nouveaux clients B2B" value={dash.newClients} hint="ce mois-ci" />
            <Kpi label="Devis ouverts" value={dash.devisOuverts} hint="en attente de la validation du client" />
            <Kpi label="Bons de livraison" value={dash.bonsLivraison} hint="émis, hors annulés" />
            <Kpi label="Factures émises" value={dash.facturesCount} hint={formatPrice(dash.facturesMontant)} />
          </div>

          <div className="flex flex-wrap gap-2">
            <Link href="/admin/creances" className="inline-flex items-center gap-2 rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90">
              Voir les créances
            </Link>
            <Link href="/admin/clients-b2b" className="inline-flex items-center gap-2 rounded-lg border border-adm-field bg-white px-4 py-2.5 text-sm font-semibold text-adm-ink/85 hover:bg-adm-head">
              Clients B2B
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
            {/* dans l'ordre de la chaîne : devis → facture → bon de livraison */}
            <RecentTable title="Devis récents" empty="Aucun devis" rows={dash.recentDevis} seeAll="/admin/devis-b2b" />
            <RecentTable title="Factures récentes" empty="Aucune facture" rows={dash.recentFactures ?? []} seeAll="/admin/bons-b2b?type=FACTURE" />
            <RecentTable title="Bons de livraison récents" empty="Aucun bon de livraison" rows={dash.recentLivraisons} seeAll="/admin/bons-b2b?type=LIVRAISON" />
          </div>
        </>
      )}
    </div>
  )
}
