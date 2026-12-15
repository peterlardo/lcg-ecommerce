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
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium text-gray-500">{label}</p>
      <p className="mt-1 text-lg font-bold text-gray-900">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-gray-400">{hint}</p>}
    </div>
  )
}

function Breakdown({ title, rows, labels }: { title: string; rows: OrdersBreakdownRow[]; labels?: Record<string, string> }) {
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-3 sm:p-5">
      <h3 className="mb-3 text-xs sm:text-sm font-semibold text-gray-900">{title}</h3>
      {rows.length === 0 && <p className="text-sm text-gray-400">Aucune commande.</p>}
      <div className="space-y-2">
        {rows.map((row) => (
          <div key={row.key} className="flex items-center justify-between gap-3 text-xs sm:text-sm">
            <span className="min-w-0 truncate text-gray-700">{labels?.[row.key] ?? row.key}</span>
            <span className="shrink-0 text-right"><span className="font-semibold text-gray-900">{row.count}</span> <span className="text-gray-500">· {formatPrice(row.total)}</span></span>
          </div>
        ))}
      </div>
    </section>
  )
}

function FilterSelect({ value, onChange, label, options }: { value: string; onChange: (value: string) => void; label: string; options: Record<string, string> }) {
  return (
    <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900 focus:border-primary-500 focus:outline-none">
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
          <h2 className="text-sm font-semibold text-gray-900">Rapport complet des commandes</h2>
          <p className="text-xs text-gray-500">{report.label}{report.selectedPos ? ` · ${report.selectedPos.name}` : ""}</p>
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

      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-gray-200 bg-white p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={filters.query}
            onChange={(e) => updateFilter({ query: e.target.value })}
            placeholder="N° de commande, client, téléphone, produit, caissière…"
            className="w-full rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm text-gray-900 focus:border-primary-500 focus:outline-none"
          />
        </div>
        <FilterSelect label="Statut" value={filters.status} onChange={(status) => updateFilter({ status })} options={ORDER_STATUS_LBL} />
        <FilterSelect label="Paiement" value={filters.paymentStatus} onChange={(paymentStatus) => updateFilter({ paymentStatus })} options={PAYMENT_STATUS_LBL} />
        <FilterSelect label="Origine" value={filters.source} onChange={(source) => updateFilter({ source })} options={SOURCE_LBL} />
        {filtered && (
          <button onClick={() => updateFilter(NO_ORDER_FILTERS)} className="rounded-lg px-3 py-2 text-sm font-medium text-primary-700 hover:bg-gray-50">Tout afficher</button>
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

      <section className="rounded-xl border border-gray-200 bg-white p-3 sm:p-5">
        <h3 className="mb-4 text-xs sm:text-sm font-semibold text-gray-900">Commandes par jour (hors annulées)</h3>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={days.map((d) => ({ name: d.day.slice(8) + "/" + d.day.slice(5, 7), commandes: d.count }))}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="#9ca3af" minTickGap={8} interval="preserveStartEnd" />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} stroke="#9ca3af" />
              <Tooltip contentStyle={{ borderRadius: "8px", border: "1px solid #e5e7eb" }} />
              <Bar dataKey="commandes" fill="#1f4fa3" radius={[4, 4, 0, 0]} />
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

      <section className="rounded-xl border border-gray-200 bg-white">
        <div className="border-b border-gray-200 px-3 py-3 sm:px-5">
          <h3 className="text-xs sm:text-sm font-semibold text-gray-900">Toutes les commandes ({lines.length})</h3>
        </div>
        {lines.length === 0 ? (
          <p className="p-6 text-center text-sm text-gray-400">Aucune commande pour cette sélection.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1000px] text-left text-xs sm:text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500">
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
              <tbody className="divide-y divide-gray-100">
                {lines.slice(0, limit).map((line) => (
                  <tr key={line.id} className="align-top">
                    <td className="whitespace-nowrap px-3 py-2 text-gray-600">{orderDate(line.createdAt)}</td>
                    <td className="whitespace-nowrap px-3 py-2 font-medium text-gray-900">{line.orderNumber}</td>
                    <td className="px-3 py-2 text-gray-900">{line.customerName || "—"}{line.customerPhone && <span className="block text-xs text-gray-400">{line.customerPhone}</span>}</td>
                    <td className="px-3 py-2 text-gray-600">{SOURCE_LBL[line.source] ?? line.source}{line.pointOfSale && <span className="block text-xs text-gray-400">{line.pointOfSale}</span>}{line.cashier && <span className="block text-xs text-gray-400">{line.cashier}</span>}</td>
                    <td className="px-3 py-2 text-gray-600">{orderItemsText(line)}</td>
                    <td className="px-3 py-2 text-gray-600">{PAYMENT_METHOD_LBL[line.paymentMethod ?? ""] ?? "—"}<span className="block text-xs text-gray-400">{PAYMENT_STATUS_LBL[line.paymentStatus] ?? line.paymentStatus}</span></td>
                    <td className="px-3 py-2"><span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_BG[line.status] ?? "bg-gray-100 text-gray-700"}`}>{ORDER_STATUS_LBL[line.status] ?? line.status}</span></td>
                    <td className={`whitespace-nowrap px-3 py-2 text-right font-semibold ${line.status === "CANCELLED" ? "text-gray-400 line-through" : "text-gray-900"}`}>{formatPrice(line.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {lines.length > limit && (
          <div className="border-t border-gray-200 p-3 text-center">
            <button onClick={() => setLimit((current) => current + PAGE_SIZE)} className="rounded-lg border border-gray-200 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
              Afficher {Math.min(PAGE_SIZE, lines.length - limit)} de plus ({limit} sur {lines.length})
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
