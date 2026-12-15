"use client"

import { useMemo, useState } from "react"
import { Download, FileSpreadsheet, Search } from "lucide-react"
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { formatPrice } from "@/lib/utils"
import type { OrdersReport } from "@/lib/report-types"
import { exportCommandesExcel, exportCommandesPDF } from "@/lib/report-export"
import { ORDER_STATUS_LBL, PAYMENT_METHOD_LBL, PAYMENT_STATUS_LBL, SOURCE_LBL } from "@/lib/report-labels"
import {
  NO_ORDER_FILTERS, filterOrderLines, orderItemsText, ordersPerDay, summarizeOrderLines,
  type OrderLineFilters, type OrdersBreakdownRow,
} from "@/lib/orders-report"

const PAGE_SIZE = 100

const STATUS_BG: Record<string, string> = {
  PENDING: "bg-yellow-100 text-yellow-800",
  SENT_TO_CASHIER: "bg-sky-100 text-sky-800",
  CONFIRMED: "bg-blue-100 text-blue-800",
  PROCESSING: "bg-indigo-100 text-indigo-800",
  READY: "bg-green-100 text-green-800",
  OUT_FOR_DELIVERY: "bg-purple-100 text-purple-800",
  DELIVERED: "bg-green-100 text-green-800",
  CANCELLED: "bg-red-100 text-red-800",
}

const orderDate = (iso: string) =>
  new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" })

function Card({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-tile border border-adm-line bg-adm-tile p-4">
      <p className="text-xs font-medium text-adm-muted">{label}</p>
      <p className="mt-1 text-lg font-bold text-adm-ink">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-adm-muted/70">{hint}</p>}
    </div>
  )
}

function Breakdown({ title, rows, labels }: { title: string; rows: OrdersBreakdownRow[]; labels?: Record<string, string> }) {
  return (
    <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
      <h3 className="mb-3 text-xs sm:text-sm font-semibold text-adm-ink">{title}</h3>
      {rows.length === 0 && <p className="text-sm text-adm-muted/70">Aucune commande.</p>}
      <div className="space-y-2">
        {rows.map((row) => (
          <div key={row.key} className="flex items-center justify-between gap-3 text-xs sm:text-sm">
            <span className="min-w-0 truncate text-adm-ink/85">{labels?.[row.key] ?? row.key}</span>
            <span className="shrink-0 text-right"><span className="font-semibold text-adm-ink">{row.count}</span> <span className="text-adm-muted">· {formatPrice(row.total)}</span></span>
          </div>
        ))}
      </div>
    </section>
  )
}

function FilterSelect({ value, onChange, label, options }: { value: string; onChange: (value: string) => void; label: string; options: Record<string, string> }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="rounded-lg border border-adm-line bg-white px-3 py-2 text-sm text-adm-ink focus:border-adm-accent focus:outline-none">
      <option value="all">{label} : tous</option>
      {Object.entries(options).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  )
}

export function OrdersReportView({ report }: { report: OrdersReport }) {
  const [filters, setFilters] = useState<OrderLineFilters>(NO_ORDER_FILTERS)
  const [limit, setLimit] = useState(PAGE_SIZE)

  const lines = useMemo(() => filterOrderLines(report.orders, filters), [report, filters])
  const summary = useMemo(() => summarizeOrderLines(lines), [lines])
  const days = useMemo(() => ordersPerDay(lines, report.from, report.to), [lines, report])
  const filtered = lines.length !== report.orders.length

  const updateFilter = (patch: Partial<OrderLineFilters>) => {
    setFilters((current) => ({ ...current, ...patch }))
    setLimit(PAGE_SIZE)
  }
  const exportData = { report, lines, summary, days, filtered }

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-adm-ink">Rapport complet des commandes</h2>
          <p className="text-xs text-adm-muted">{report.label}{report.selectedPos ? ` · ${report.selectedPos.name}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => exportCommandesPDF(exportData)} className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs sm:text-sm font-medium text-red-700 hover:bg-red-100 transition-colors">
            <Download className="h-4 w-4" /> PDF
          </button>
          <button onClick={() => exportCommandesExcel(exportData)} className="inline-flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs sm:text-sm font-medium text-green-700 hover:bg-green-100 transition-colors">
            <FileSpreadsheet className="h-4 w-4" /> Excel
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-tile border border-adm-line bg-adm-tile p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adm-muted/70" />
          <input
            value={filters.query}
            onChange={(e) => updateFilter({ query: e.target.value })}
            placeholder="N° de commande, client, téléphone, produit, caissière…"
            className="w-full rounded-lg border border-adm-line py-2 pl-9 pr-3 text-sm text-adm-ink focus:border-adm-accent focus:outline-none"
          />
        </div>
        <FilterSelect label="Statut" value={filters.status} onChange={(status) => updateFilter({ status })} options={ORDER_STATUS_LBL} />
        <FilterSelect label="Paiement" value={filters.paymentStatus} onChange={(paymentStatus) => updateFilter({ paymentStatus })} options={PAYMENT_STATUS_LBL} />
        <FilterSelect label="Origine" value={filters.source} onChange={(source) => updateFilter({ source })} options={SOURCE_LBL} />
        {filtered && (
          <button onClick={() => updateFilter(NO_ORDER_FILTERS)} className="rounded-lg px-3 py-2 text-sm font-medium text-adm-accent hover:bg-adm-head">Tout afficher</button>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Card label="Commandes émises" value={summary.orders} hint={`dont ${summary.cancelled} annulée(s)`} />
        <Card label="Montant commandé" value={formatPrice(summary.amount)} hint="hors annulées" />
        <Card label="Chiffre d'affaires" value={formatPrice(summary.revenue)} hint="payées, en livraison, livrées" />
        <Card label="Non payé" value={formatPrice(summary.unpaid)} hint="hors annulées" />
        <Card label="Articles commandés" value={summary.items} />
        <Card label="Panier moyen" value={formatPrice(summary.avgOrder)} />
        <Card label="Frais de livraison" value={formatPrice(summary.deliveryFees)} />
        <Card label="Montant annulé" value={formatPrice(summary.cancelledAmount)} />
        <Card label="Remises" value={formatPrice(summary.discounts)} hint="hors annulées" />
      </div>

      <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
        <h3 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Commandes par jour (hors annulées)</h3>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={days.map((d) => ({ name: d.day.slice(8) + "/" + d.day.slice(5, 7), commandes: d.count }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" minTickGap={8} interval="preserveStartEnd" />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} stroke="var(--muted-foreground)" />
              <Tooltip contentStyle={{ borderRadius: "8px", border: "1px solid #e5e7eb" }} />
              <Bar dataKey="commandes" fill="var(--chart-primary)" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Breakdown title="Par statut" rows={summary.byStatus} labels={ORDER_STATUS_LBL} />
        <Breakdown title="Par mode de paiement" rows={summary.byPayment} labels={{ ...PAYMENT_METHOD_LBL, NONE: "Non renseigné" }} />
        <Breakdown title="Par origine" rows={summary.bySource} labels={SOURCE_LBL} />
        <Breakdown title="Par point de vente" rows={summary.byPointOfSale} />
      </div>

      <section className="rounded-tile border border-adm-line bg-adm-tile">
        <div className="border-b border-adm-line px-3 py-3 sm:px-5">
          <h3 className="text-xs sm:text-sm font-semibold text-adm-ink">Toutes les commandes ({lines.length})</h3>
        </div>
        {lines.length === 0 ? (
          <p className="p-6 text-center text-sm text-adm-muted/70">Aucune commande pour cette sélection.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-xs sm:text-sm">
              <thead className="bg-adm-head text-xs text-adm-muted">
                <tr>
                  <th className="px-3 py-2 font-medium">Date</th>
                  <th className="px-3 py-2 font-medium">N° commande</th>
                  <th className="px-3 py-2 font-medium">Client</th>
                  <th className="px-3 py-2 font-medium">Origine</th>
                  <th className="px-3 py-2 font-medium">Articles</th>
                  <th className="px-3 py-2 font-medium">Paiement</th>
                  <th className="px-3 py-2 font-medium">Statut</th>
                  <th className="px-3 py-2 text-right font-medium">Montant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-adm-line">
                {lines.slice(0, limit).map((line) => (
                  <tr key={line.id} className="align-top">
                    <td className="whitespace-nowrap px-3 py-2 text-adm-muted">{orderDate(line.createdAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-medium text-adm-ink">{line.orderNumber}</td>
                    <td className="px-3 py-2 text-adm-ink">{line.customerName || "—"}{line.customerPhone && <span className="block text-xs text-adm-muted/70">{line.customerPhone}</span>}</td>
                    <td className="px-3 py-2 text-adm-muted">{SOURCE_LBL[line.source] ?? line.source}{line.pointOfSale && <span className="block text-xs text-adm-muted/70">{line.pointOfSale}</span>}{line.cashier && <span className="block text-xs text-adm-muted/70">{line.cashier}</span>}</td>
                    <td className="px-3 py-2 text-adm-muted">{orderItemsText(line)}</td>
                    <td className="px-3 py-2 text-adm-muted">{PAYMENT_METHOD_LBL[line.paymentMethod ?? ""] ?? "—"}<span className="block text-xs text-adm-muted/70">{PAYMENT_STATUS_LBL[line.paymentStatus] ?? line.paymentStatus}</span></td>
                    <td className="px-3 py-2"><span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_BG[line.status] ?? "bg-adm-head text-adm-ink/85"}`}>{ORDER_STATUS_LBL[line.status] ?? line.status}</span></td>
                    <td className={`whitespace-nowrap px-3 py-2 text-right font-semibold ${line.status === "CANCELLED" ? "text-adm-muted/70 line-through" : "text-adm-ink"}`}>{formatPrice(line.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {lines.length > limit && (
          <div className="border-t border-adm-line p-3 text-center">
            <button onClick={() => setLimit((current) => current + PAGE_SIZE)} className="rounded-lg border border-adm-line px-4 py-2 text-sm font-medium text-adm-ink/85 hover:bg-adm-head">
              Afficher {Math.min(PAGE_SIZE, lines.length - limit)} de plus ({limit} sur {lines.length})
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
