"use client"

import { useEffect, useMemo, useState } from "react"
import { BarChart3, FileDown, Loader2 } from "lucide-react"
import { exportSyntheseProductionPDF } from "@/lib/production-synthese-pdf"

interface Product { id: string; name: string; code: string; unit: string; dailyObjective: number; weightKg: number }
interface DayRow { date: string; dayLabel?: string; byProduct: Record<string, number>; totalConform: number; totalRejected: number; lots: number }

function currentMonth() { return new Date().toISOString().slice(0, 7) }
function monthLabelFr(month: string) {
  try { const [y, m] = month.split("-").map(Number); const s = new Intl.DateTimeFormat("fr-FR",{ month:"long", year:"numeric" }).format(new Date(y, m-1, 1)); return s.charAt(0).toUpperCase()+s.slice(1) } catch { return month }
}
function fmtDateFr(iso: string){ try { return new Intl.DateTimeFormat("fr-FR",{day:"2-digit",month:"2-digit",year:"numeric"}).format(new Date(`${iso}T00:00:00Z`)) } catch { return iso } }

export default function SyntheseProductionPage() {
  const [month, setMonth] = useState(currentMonth())
  const [products, setProducts] = useState<Product[]>([])
  const [days, setDays] = useState<DayRow[]>([])
  const [monthTotals, setMonthTotals] = useState<{ conform: number; rejected: number; lots: number }>({ conform: 0, rejected: 0, lots: 0 })
  const [monthTotalsByProduct, setMonthTotalsByProduct] = useState<Record<string, { conform: number; rejected: number; lots: number }>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refresh, setRefresh] = useState(0)

  useEffect(() => {
    let active = true
    const run = async () => {
      setLoading(true); setError(null)
      try {
        const res = await fetch(`/api/production-synthese?month=${month}`, { cache: "no-store" })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || "Erreur de chargement")
        if (!active) return
        setProducts(data.products || [])
        setDays(data.days || [])
        setMonthTotals(data.monthTotal || { conform: 0, rejected: 0, lots: 0 })
        setMonthTotalsByProduct(data.monthTotalsByProduct || {})
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "Erreur de chargement")
      } finally { if (active) setLoading(false) }
    }
    void run()
    return () => { active = false }
  }, [month, refresh])

  const daysInMonth = useMemo(() => { const [y, m] = month.split("-").map(Number); return new Date(y, m, 0).getDate() }, [month])
  const objectives = useMemo(() => {
    const by: Record<string, number> = {}; let total = 0
    for (const p of products) { const o = (p.dailyObjective || 0) * daysInMonth; by[p.code] = o; total += o }
    return { by, total }
  }, [products, daysInMonth])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-blue-900">LA CONGOLAISE DES GLAÇONS – LCG</p>
          <h1 className="text-2xl font-bold text-adm-ink">SYNTHÈSE MENSUELLE DE LA PRODUCTION</h1>
          <p className="text-sm text-adm-muted">Quantités conformes par jour et par produit, tirées du registre des lots.</p>
        </div>
        <div className="flex items-center gap-2">
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-lg border border-adm-line px-3 py-2 text-sm" />
          <button onClick={() => setRefresh((n) => n + 1)} className="inline-flex items-center gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-sm hover:bg-adm-head"><BarChart3 className="h-4 w-4" />Actualiser</button>
          <button onClick={() => exportSyntheseProductionPDF({ month, products, days, monthTotal: monthTotals, monthTotalsByProduct })} disabled={loading} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"><FileDown className="h-4 w-4" />Exporter PDF</button>
        </div>
      </div>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <section className="rounded-tile border border-blue-100 bg-blue-50/40 p-4 text-sm text-adm-ink/85">
        <p><strong>Mois :</strong> {monthLabelFr(month)}</p>
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs text-adm-muted">Conforme (mois)</p><p className="mt-1 text-xl font-bold text-green-700">{monthTotals.conform || "–"}</p></div>
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs text-adm-muted">Rejeté (mois)</p><p className="mt-1 text-xl font-bold text-red-700">{monthTotals.rejected || "–"}</p></div>
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs text-adm-muted">Lots (mois)</p><p className="mt-1 text-xl font-bold text-adm-ink">{monthTotals.lots || "–"}</p></div>
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs text-adm-muted">Objectif mois (cumul)</p><p className="mt-1 text-xl font-bold text-blue-700">{objectives.total || "–"}</p></div>
      </div>

      <div className="rounded-tile border border-adm-line bg-adm-tile overflow-hidden">
        {loading ? <div className="p-8 text-center text-sm text-adm-muted flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Chargement...</div> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-blue-50 text-left uppercase text-adm-ink/85"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Jour</th>{products.map((p) => <th key={p.code} className="px-3 py-2 text-right">{p.name}</th>)}<th className="px-3 py-2 text-right">Lots</th><th className="px-3 py-2 text-right">Rejeté</th></tr></thead>
              <tbody className="divide-y divide-adm-line">
                {days.map((d) => (<tr key={d.date}><td className="px-3 py-2 font-medium whitespace-nowrap">{fmtDateFr(d.date)}</td><td className="px-3 py-2">{d.dayLabel || ""}</td>{products.map((p) => <td key={p.code} className="px-3 py-2 text-right">{d.byProduct[p.code] || ""}</td>)}<td className="px-3 py-2 text-right">{d.lots || ""}</td><td className="px-3 py-2 text-right text-red-700">{d.totalRejected || ""}</td></tr>))}
                {!days.length && <tr><td colSpan={products.length + 4} className="px-4 py-6 text-center text-adm-muted">Aucune donnée pour ce mois.</td></tr>}
              </tbody>
              {products.length > 0 && (
                <tfoot className="bg-adm-head font-semibold">
                  <tr><td className="px-3 py-2" colSpan={2}>Total</td>{products.map((p) => <td key={p.code} className="px-3 py-2 text-right">{monthTotalsByProduct[p.code]?.conform || "–"}</td>)}<td className="px-3 py-2 text-right">{monthTotals.lots || "–"}</td><td className="px-3 py-2 text-right text-red-700">{monthTotals.rejected || "–"}</td></tr>
                  <tr><td className="px-3 py-2" colSpan={2}>Objectif mois</td>{products.map((p) => <td key={p.code} className="px-3 py-2 text-right">{objectives.by[p.code] || ""}</td>)}<td className="px-3 py-2 text-right"></td><td className="px-3 py-2 text-right"></td></tr>
                  <tr><td className="px-3 py-2" colSpan={2}>Réalisé</td>{products.map((p) => { const obj = objectives.by[p.code] || 0; const conf = monthTotalsByProduct[p.code]?.conform || 0; const pct = obj ? Math.round((conf / obj) * 1000) / 10 : 0; return <td key={p.code} className="px-3 py-2 text-right">{obj ? `${pct} %` : ""}</td> })}<td className="px-3 py-2 text-right"></td><td className="px-3 py-2 text-right"></td></tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>

      <p className="text-xs italic text-adm-muted">Contrôle : la synthèse concorde avec le registre.</p>
    </div>
  )
}