"use client"

import { useEffect, useMemo, useState } from "react"
import { BarChart3, Loader2 } from "lucide-react"

interface Product { id: string; name: string; code: string; unit: string; dailyObjective: number; weightKg: number }
interface DayRow { date: string; byProduct: Record<string, number>; totalConform: number; totalRejected: number; lots: number }

function currentMonth() { return new Date().toISOString().slice(0, 7) }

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
          <h1 className="text-2xl font-bold text-gray-900">Synthèse du mois</h1>
          <p className="text-sm text-gray-500">Quantités conformes par jour/produit, lots et rejetés (dérivé du registre des lots).</p>
        </div>
        <div className="flex items-center gap-2">
          <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-lg border border-gray-200 px-3 py-2 text-sm" />
          <button onClick={() => setRefresh((n) => n + 1)} className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm hover:bg-gray-50"><BarChart3 className="h-4 w-4" />Actualiser</button>
        </div>
      </div>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">Conforme (mois)</p><p className="mt-1 text-xl font-bold text-green-700">{monthTotals.conform}</p></div>
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">Rejeté (mois)</p><p className="mt-1 text-xl font-bold text-red-700">{monthTotals.rejected}</p></div>
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">Lots (mois)</p><p className="mt-1 text-xl font-bold text-gray-900">{monthTotals.lots}</p></div>
        <div className="rounded-xl border border-gray-200 bg-white p-4"><p className="text-xs text-gray-500">Objectif mensuel (cumul)</p><p className="mt-1 text-xl font-bold text-blue-700">{objectives.total}</p></div>
      </div>
      <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
        {loading ? <div className="p-8 text-center text-sm text-gray-500 flex items-center justify-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Chargement...</div> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-gray-50 text-left uppercase text-gray-500"><tr><th className="px-3 py-2">Jour</th>{products.map((p) => <th key={p.code} className="px-3 py-2 text-right">{p.code}</th>)}<th className="px-3 py-2 text-right">Total conforme</th><th className="px-3 py-2 text-right">Lots</th><th className="px-3 py-2 text-right">Rejeté</th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {days.map((d) => (<tr key={d.date}><td className="px-3 py-2 font-medium">{d.date}</td>{products.map((p) => <td key={p.code} className="px-3 py-2 text-right">{d.byProduct[p.code] || 0}</td>)}<td className="px-3 py-2 text-right font-semibold text-green-700">{d.totalConform}</td><td className="px-3 py-2 text-right">{d.lots}</td><td className="px-3 py-2 text-right text-red-700">{d.totalRejected}</td></tr>))}
                {!days.length && <tr><td colSpan={products.length + 4} className="px-4 py-6 text-center text-gray-500">Aucune donnée pour ce mois.</td></tr>}
              </tbody>
              {products.length > 0 && (
                <tfoot className="bg-gray-50 font-semibold">
                  <tr><td className="px-3 py-2">Total mois</td>{products.map((p) => <td key={p.code} className="px-3 py-2 text-right">{monthTotalsByProduct[p.code]?.conform || 0}</td>)}<td className="px-3 py-2 text-right text-green-700">{monthTotals.conform}</td><td className="px-3 py-2 text-right">{monthTotals.lots}</td><td className="px-3 py-2 text-right text-red-700">{monthTotals.rejected}</td></tr>
                  <tr><td className="px-3 py-2">Objectif mois</td>{products.map((p) => <td key={p.code} className="px-3 py-2 text-right">{objectives.by[p.code] || 0}</td>)}<td className="px-3 py-2 text-right">{objectives.total}</td><td className="px-3 py-2 text-right">-</td><td className="px-3 py-2 text-right">-</td></tr>
                  <tr><td className="px-3 py-2">Réalisation %</td>{products.map((p) => { const obj = objectives.by[p.code] || 0; const conf = monthTotalsByProduct[p.code]?.conform || 0; const pct = obj ? Math.round((conf / obj) * 1000) / 10 : 0; return <td key={p.code} className="px-3 py-2 text-right">{obj ? `${pct} %` : "-"}</td> })}<td className="px-3 py-2 text-right">{objectives.total ? `${Math.round((monthTotals.conform / objectives.total) * 1000) / 10} %` : "-"}</td><td className="px-3 py-2 text-right">-</td><td className="px-3 py-2 text-right">-</td></tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>
    </div>
  )
}