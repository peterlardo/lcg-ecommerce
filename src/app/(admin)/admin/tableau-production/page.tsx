"use client"

/**
 * Tableau de bord de la production : vue d'ensemble du mois tirée du registre des lots.
 * Les cumuls tous produits sont en kg conformes (les unités diffèrent d'un produit à l'autre).
 */
import Link from "next/link"
import { useEffect, useState } from "react"
import { Bar, BarChart, CartesianGrid, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts"
import { AlertTriangle, CheckCircle2, Clock, Gauge, RefreshCw, XCircle } from "lucide-react"

type Day = { date: string; lots: number; produced: number; rejected: number; conformKg: number }
type ProductRow = { code: string; name: string; unit: string; linked: boolean; lots: number; produced: number; rejected: number; conform: number; conformKg: number; objective: number; achievement: number | null }
type ShiftRow = { shift: string; lots: number; produced: number; rejected: number; conformKg: number; rejectionRate: number | null }
type Line = { id: string; date: string; lotNumber: string; productName: string; shift: string | null; producedQty: number; rejectedQty: number; conformQty: number; unit: string; qualityStatus: string | null; observations: string | null }
type Dashboard = {
  month: string; today: string; daysInMonth: number; elapsedDays: number; objectiveKgPerDay: number
  totals: { lots: number; cancelled: number; produced: number; rejected: number; conformKg: number; objectiveKg: number; productionDays: number }
  todayRow: Day | null; days: Day[]; byProduct: ProductRow[]; byShift: ShiftRow[]
  quality: { conforme: number; nonConforme: number; enAttente: number; autre: number }
  nonConform: Line[]; notInStock: { count: number; lots: string[] }
  unlinkedParams: number; paramsWithoutObjective: number; expiredStock: { lots: number; units: number }
  programs: { date: string; title: string | null; products: number; achievement: number | null; lines: { code: string; name: string; unit: string; planned: number; realised: number }[] }[]
  stockByFormat: StockRow[]; lots: LotRow[]; fiches: FicheRow[]; daysWithoutSheet: string[]
  outputsByDay: { date: string; sold: number; other: number; items: OutItem[] }[]
  outputsByFormat: (Omit<OutItem, never> & { days: number })[]
}
type OutItem = { id: string; product: string; format: string; unit: string; sold: number; other: number }
type StockRow = { id: string; product: string; format: string; unit: string; stock: number; sellable: number; expired: number; withoutLot: number; activeLots: number; produced: boolean; stockKg: number | null }
type LotRow = { id: string; lotNumber: string; product: string; format: string; unit: string; productionDate: string; expiryDate: string | null; status: string; initial: number; remaining: number; out: number; shift: string | null; producedQty: number | null; rejectedQty: number | null; qualityStatus: string | null; sheetNumber: string | null }
type FicheRow = { date: string; sheetNumber: string; manager: string | null; qualityControl: string | null; status: string; lots: number; produced: number; rejected: number; conformKg: number; waterM3: number | null; electricityKwh: number | null; generatorLiters: number | null; outageMinutes: number | null; machineDowntimeMinutes: number | null; incidents: string | null }

const LINKS = [
  { href: "/admin/programmes-production", label: "Programmes" },
  { href: "/admin/registre-production", label: "Registre des lots" },
  { href: "/admin/fiches-production", label: "Fiches de production" },
  { href: "/admin/synthese-production", label: "Synthèse du mois" },
  { href: "/admin/production", label: "Lots en stock" },
  { href: "/admin/sorties-chambres-froides", label: "Sorties chambres froides" },
  { href: "/admin/stock", label: "Stock" },
  { href: "/admin/production-parametres", label: "Paramètres" },
]

/** Statut d'un lot de stock : icône + libellé, jamais la couleur seule. */
function LotStatus({ status, remaining }: { status: string; remaining: number }) {
  if (status === "EXPIRED") return <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700"><XCircle className="h-3.5 w-3.5" aria-hidden />Périmé</span>
  if (status !== "ACTIVE") return <span className="inline-flex items-center gap-1 text-xs font-semibold text-adm-muted"><Clock className="h-3.5 w-3.5" aria-hidden />Désactivé</span>
  if (remaining <= 0) return <span className="inline-flex items-center gap-1 text-xs font-semibold text-adm-muted"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />Épuisé</span>
  return <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />En vente</span>
}

const opt = (v: number | null | undefined, suffix = "") => (v == null ? "—" : `${n(v)}${suffix}`)

const BRAND = "var(--chart-primary)"
const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 })
const n = (v: number) => nf.format(v)
const pct = (v: number | null | undefined) => (v == null ? "—" : `${new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 1 }).format(v * 100)} %`)
const dayFr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const longDayFr = (iso: string) => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`))
const monthFr = (month: string) => { const s = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`)); return s.charAt(0).toUpperCase() + s.slice(1) }

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-tile border border-adm-line bg-adm-tile p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-adm-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold text-adm-ink">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-adm-muted">{sub}</p>}
    </div>
  )
}

/** Alerte : toujours une icône et un libellé, jamais la couleur seule. */
function Alert({ tone, children }: { tone: "warning" | "critical"; children: React.ReactNode }) {
  const cls = tone === "critical" ? "border-red-200 bg-red-50 text-red-800" : "border-amber-200 bg-amber-50 text-amber-800"
  return (
    <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${cls}`}>
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <div><span className="font-semibold">{tone === "critical" ? "À traiter : " : "Attention : "}</span>{children}</div>
    </div>
  )
}

function DayTooltip({ active, payload }: { active?: boolean; payload?: { payload: Day }[] }) {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div className="rounded-lg border border-adm-line bg-white px-3 py-2 text-xs shadow-sm">
      <p className="font-semibold text-adm-ink">{longDayFr(d.date)}</p>
      <p className="text-adm-ink/85">{n(d.conformKg)} kg conformes</p>
      <p className="text-adm-muted">{d.lots} lot{d.lots > 1 ? "s" : ""} · {n(d.rejected)} rejeté{d.rejected > 1 ? "s" : ""}</p>
    </div>
  )
}

export default function TableauProductionPage() {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7))
  const [data, setData] = useState<Dashboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [stockScope, setStockScope] = useState<"produced" | "all">("produced")
  const [outFormat, setOutFormat] = useState("all")

  useEffect(() => {
    let active = true
    const run = async () => {
      setLoading(true); setError(null)
      try {
        const res = await fetch(`/api/production-dashboard?month=${month}`, { cache: "no-store" })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || "Erreur de chargement")
        if (active) setData(json)
      } catch (e) {
        if (active) { setError(e instanceof Error ? e.message : "Erreur de chargement"); setData(null) }
      } finally { if (active) setLoading(false) }
    }
    void run()
    return () => { active = false }
  }, [month, refresh])

  const t = data?.totals
  const isCurrentMonth = data ? data.month === data.today.slice(0, 7) : false
  const rejectionRate = t && t.produced ? t.rejected / t.produced : null
  const achievement = t && t.objectiveKg ? t.conformKg / t.objectiveKg : null
  const madeProducts = data ? data.byProduct.filter((p) => p.lots > 0 || p.objective > 0) : []
  const maxBar = Math.max(1.2, ...madeProducts.map((p) => p.achievement ?? 0))
  const stockRows = data ? data.stockByFormat.filter((s) => stockScope === "all" || s.produced) : []
  const outFormatRow = data?.outputsByFormat.find((f) => f.id === outFormat) ?? null
  const outDays = data ? data.outputsByDay
    .map((d) => (outFormat === "all" ? d : { ...d, items: d.items.filter((i) => i.id === outFormat) }))
    .map((d) => ({ ...d, sold: d.items.reduce((s, i) => s + i.sold, 0), other: d.items.reduce((s, i) => s + i.other, 0) }))
    .filter((d) => d.items.length) : []
  // Graphique d'un seul format (les formats n'ont pas tous la même unité) : tous les jours du mois
  const outChart = data && outFormatRow ? data.days.map((d) => ({ date: d.date, sold: outDays.find((o) => o.date === d.date)?.sold ?? 0 })) : []
  const stockTotals = stockRows.reduce((acc, s) => ({ stock: acc.stock + s.stock, sellable: acc.sellable + s.sellable, expired: acc.expired + s.expired, withoutLot: acc.withoutLot + s.withoutLot, kg: acc.kg + (s.stockKg ?? 0) }), { stock: 0, sellable: 0, expired: 0, withoutLot: 0, kg: 0 })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-adm-ink"><Gauge className="h-6 w-6 text-blue-700" />Tableau de bord production</h1>
          <p className="text-sm text-adm-muted">Tiré du registre des lots. Les totaux tous produits sont en kg conformes.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Mois" className="rounded-lg border border-adm-line px-3 py-2 text-sm" />
          <button onClick={() => setRefresh((x) => x + 1)} className="inline-flex items-center gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-sm hover:bg-adm-head"><RefreshCw className="h-4 w-4" />Actualiser</button>
        </div>
      </div>

      <nav aria-label="Pages de la production" className="flex flex-wrap gap-2">
        {LINKS.map((l) => <Link key={l.href} href={l.href} className="rounded-full border border-adm-line bg-white px-3 py-1 text-xs font-medium text-adm-ink/85 hover:border-blue-300 hover:text-blue-800">{l.label}</Link>)}
      </nav>

      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {loading && !data && <div className="rounded-tile border border-adm-line bg-adm-tile p-8 text-center text-sm text-adm-muted">Chargement…</div>}

      {data && t && (
        <>
          {/* Alertes */}
          <div className="space-y-2">
            {data.expiredStock.units > 0 && <Alert tone="critical">{n(data.expiredStock.units)} unité(s) périmée(s) dans {data.expiredStock.lots} lot(s) sont encore comptées dans le stock. <Link href="/admin/production" className="font-medium underline">Voir les lots</Link></Alert>}
            {data.notInStock.count > 0 && <Alert tone="critical">{data.notInStock.count} lot(s) conforme(s) ne sont pas entrés en stock ({data.notInStock.lots.join(", ")}{data.notInStock.count > data.notInStock.lots.length ? "…" : ""}).</Alert>}
            {data.unlinkedParams > 0 && <Alert tone="warning">{data.unlinkedParams} produit(s) ne sont reliés à aucun format vendu : leurs lots n’entreront pas en stock. <Link href="/admin/production-parametres" className="font-medium underline">Paramètres production</Link></Alert>}
            {data.paramsWithoutObjective > 0 && <Alert tone="warning">{data.paramsWithoutObjective} produit(s) n’ont pas d’objectif journalier : leur réalisé ne peut pas être calculé. <Link href="/admin/production-parametres" className="font-medium underline">Renseigner les objectifs</Link></Alert>}
            {data.quality.enAttente > 0 && <Alert tone="warning">{data.quality.enAttente} lot(s) attendent le contrôle qualité.</Alert>}
            {data.daysWithoutSheet.length > 0 && <Alert tone="warning">{data.daysWithoutSheet.length} jour(s) ont des lots mais pas de fiche enregistrée ({data.daysWithoutSheet.map(dayFr).join(", ")}). <Link href="/admin/fiches-production" className="font-medium underline">Fiches de production</Link></Alert>}
          </div>

          {/* Indicateurs */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <Tile label={isCurrentMonth ? "Aujourd’hui" : "Jours de production"}
              value={isCurrentMonth ? `${n(data.todayRow?.conformKg ?? 0)} kg` : String(t.productionDays)}
              sub={isCurrentMonth ? `${data.todayRow?.lots ?? 0} lot(s) · objectif ${n(data.objectiveKgPerDay)} kg` : `sur ${data.daysInMonth} jours`} />
            <Tile label={`Conformes · ${monthFr(data.month)}`} value={`${n(t.conformKg)} kg`} sub={t.objectiveKg ? `objectif à date ${n(t.objectiveKg)} kg` : "pas d’objectif renseigné"} />
            <Tile label="Réalisé" value={pct(achievement)} sub={`${data.elapsedDays} jour(s) écoulé(s)`} />
            <Tile label="Lots" value={n(t.lots)} sub={`${t.productionDays} jour(s) de production${t.cancelled ? ` · ${t.cancelled} annulé(s)` : ""}`} />
            <Tile label="Taux de rejet" value={pct(rejectionRate)} sub={`${n(t.rejected)} rejeté(s) sur ${n(t.produced)}`} />
          </div>

          {/* Stock par format */}
          <section className="rounded-tile border border-adm-line bg-adm-tile p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-blue-900">Stock par format (aujourd’hui)</h2>
                <p className="text-xs text-adm-muted">Vendable = lots actifs non périmés. Le stock comptable compte aussi les lots périmés et la quantité sans lot.</p>
              </div>
              <select value={stockScope} onChange={(e) => setStockScope(e.target.value as "produced" | "all")} aria-label="Formats affichés" className="rounded-lg border border-adm-line px-2 py-1.5 text-sm">
                <option value="produced">Formats fabriqués</option>
                <option value="all">Tous les formats</option>
              </select>
            </div>
            {!stockRows.length ? <p className="py-4 text-sm text-adm-muted">Aucun format {stockScope === "produced" ? "relié à un produit fabriqué (Paramètres production)" : "actif"}.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead className="text-left text-xs uppercase text-adm-muted"><tr><th className="py-1.5">Produit · format</th><th className="py-1.5 text-right">Stock</th><th className="py-1.5 text-right">Vendable</th><th className="py-1.5 text-right">Périmé</th><th className="py-1.5 text-right">Sans lot</th><th className="py-1.5 text-right">Lots actifs</th><th className="py-1.5 text-right">Poids</th></tr></thead>
                  <tbody className="divide-y divide-adm-line">
                    {stockRows.map((s) => (
                      <tr key={s.id}>
                        <td className="py-1.5"><span className="font-medium text-adm-ink">{s.product}</span> <span className="text-adm-muted">· {s.format}</span></td>
                        <td className="py-1.5 text-right font-semibold">{n(s.stock)}{s.unit ? <span className="font-normal text-adm-muted"> {s.unit}</span> : null}</td>
                        <td className="py-1.5 text-right">{n(s.sellable)}</td>
                        <td className={`py-1.5 text-right ${s.expired ? "font-semibold text-red-700" : "text-adm-muted/70"}`}>{s.expired ? <span className="inline-flex items-center gap-1"><AlertTriangle className="h-3.5 w-3.5" aria-hidden />{n(s.expired)}</span> : "0"}</td>
                        <td className={`py-1.5 text-right ${s.withoutLot ? "text-amber-700" : "text-adm-muted/70"}`}>{n(s.withoutLot)}</td>
                        <td className="py-1.5 text-right">{s.activeLots}</td>
                        <td className="py-1.5 text-right text-adm-muted">{s.stockKg == null ? "—" : `${n(s.stockKg)} kg`}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="border-t border-adm-line font-semibold"><tr><td className="py-1.5">Total</td><td className="py-1.5 text-right">{n(stockTotals.stock)}</td><td className="py-1.5 text-right">{n(stockTotals.sellable)}</td><td className="py-1.5 text-right">{n(stockTotals.expired)}</td><td className="py-1.5 text-right">{n(stockTotals.withoutLot)}</td><td /><td className="py-1.5 text-right">{n(stockTotals.kg)} kg</td></tr></tfoot>
                </table>
              </div>
            )}
          </section>

          {/* Lots produits et leur contenu */}
          <section className="rounded-tile border border-adm-line bg-adm-tile p-4">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-blue-900">Lots produits · {monthFr(data.month)}</h2>
                <p className="text-xs text-adm-muted">Contenu de chaque lot : quantité mise en stock, déjà sortie (ventes, livraisons) et restante.</p>
              </div>
              <Link href="/admin/production" className="text-xs font-medium text-blue-700 hover:underline">Tous les lots</Link>
            </div>
            {!data.lots.length ? <p className="py-4 text-sm text-adm-muted">Aucun lot mis en stock ce mois-ci.</p> : (
              <div className="max-h-[28rem] overflow-auto">
                <table className="w-full min-w-[860px] text-sm">
                  <thead className="sticky top-0 bg-white text-left text-xs uppercase text-adm-muted"><tr><th className="py-1.5">Lot</th><th className="py-1.5">Produit · format</th><th className="py-1.5">Produit le</th><th className="py-1.5">Péremption</th><th className="py-1.5 text-right">Mis en stock</th><th className="py-1.5">Restant</th><th className="py-1.5">Qualité · poste</th><th className="py-1.5">Fiche</th><th className="py-1.5">Statut</th></tr></thead>
                  <tbody className="divide-y divide-adm-line">
                    {data.lots.map((l) => (
                      <tr key={l.id} className="align-top">
                        <td className="py-1.5 font-mono text-xs font-semibold">{l.lotNumber}</td>
                        <td className="py-1.5"><span className="font-medium text-adm-ink">{l.product}</span> <span className="text-adm-muted">· {l.format}</span></td>
                        <td className="py-1.5">{dayFr(l.productionDate)}</td>
                        <td className="py-1.5">{l.expiryDate ? dayFr(l.expiryDate) : "—"}</td>
                        <td className="py-1.5 text-right">{n(l.initial)}{l.producedQty != null ? <p className="text-xs text-adm-muted">produit {n(l.producedQty)} · rejeté {n(l.rejectedQty ?? 0)}</p> : null}</td>
                        <td className="py-1.5">
                          <span className="font-semibold text-adm-ink">{n(l.remaining)}</span><span className="text-xs text-adm-muted"> · sorti {n(l.out)}</span>
                          <div className="mt-1 h-1.5 w-24 rounded-full bg-adm-head" role="img" aria-label={`Reste ${n(l.remaining)} sur ${n(l.initial)}`}><div className="h-1.5 rounded-full" style={{ width: `${l.initial ? Math.min(100, (l.remaining / l.initial) * 100) : 0}%`, background: BRAND }} /></div>
                        </td>
                        <td className="py-1.5 text-xs text-adm-ink/85">{l.qualityStatus ?? "—"}{l.shift ? <span className="text-adm-muted"> · {l.shift}</span> : null}</td>
                        <td className="py-1.5 font-mono text-xs">{l.sheetNumber ?? "—"}</td>
                        <td className="py-1.5"><LotStatus status={l.status} remaining={l.remaining} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Formats sortis ou vendus par jour */}
          <section className="rounded-tile border border-adm-line bg-adm-tile p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-blue-900">Formats sortis ou vendus par jour · {monthFr(data.month)}</h2>
                <p className="text-xs text-adm-muted">Vendu = ventes moins ventes annulées. Autres sorties = ajustements (pertes, casse, corrections). Les transferts entre dépôt et points de vente ne sont pas comptés.</p>
              </div>
              <select value={outFormat} onChange={(e) => setOutFormat(e.target.value)} aria-label="Format" className="max-w-full rounded-lg border border-adm-line px-2 py-1.5 text-sm">
                <option value="all">Tous les formats</option>
                {data.outputsByFormat.map((f) => <option key={f.id} value={f.id}>{f.product} · {f.format}</option>)}
              </select>
            </div>
            {!data.outputsByFormat.length ? <p className="py-4 text-sm text-adm-muted">Aucune vente ni sortie ce mois-ci.</p> : (
              <div className="space-y-4">
                {outFormatRow ? (
                  <div>
                    <p className="mb-2 text-xs text-adm-muted">{outFormatRow.product} · {outFormatRow.format} : vendu par jour ({outFormatRow.unit || "unités"})</p>
                    <div className="h-48">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={outChart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap={2}>
                          <CartesianGrid vertical={false} stroke="var(--border)" />
                          <XAxis dataKey="date" tickFormatter={dayFr} tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" interval="preserveStartEnd" minTickGap={12} />
                          <YAxis tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" tickFormatter={(v: number) => n(v)} width={48} allowDecimals={false} />
                          <Tooltip labelFormatter={(v) => longDayFr(String(v))} formatter={(v) => [`${n(Number(v))} ${outFormatRow.unit}`, "Vendu"]} contentStyle={{ borderRadius: "8px", border: "1px solid #e5e7eb", fontSize: 12 }} cursor={{ fill: "rgba(31,79,163,0.06)" }} />
                          <Bar dataKey="sold" fill={BRAND} radius={[6, 6, 0, 0]} maxBarSize={22} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] text-sm">
                      <thead className="text-left text-xs uppercase text-adm-muted"><tr><th className="py-1.5">Format (total du mois)</th><th className="py-1.5 text-right">Vendu</th><th className="py-1.5 text-right">Autres sorties</th><th className="py-1.5 text-right">Jours de vente</th><th className="py-1.5 text-right">Moyenne / jour</th></tr></thead>
                      <tbody className="divide-y divide-adm-line">
                        {data.outputsByFormat.map((f) => (
                          <tr key={f.id}>
                            <td className="py-1.5"><button onClick={() => setOutFormat(f.id)} className="text-left hover:underline"><span className="font-medium text-adm-ink">{f.product}</span> <span className="text-adm-muted">· {f.format}</span></button></td>
                            <td className="py-1.5 text-right font-semibold">{n(f.sold)}{f.unit ? <span className="font-normal text-adm-muted"> {f.unit}</span> : null}</td>
                            <td className="py-1.5 text-right">{n(f.other)}</td>
                            <td className="py-1.5 text-right">{f.days}</td>
                            <td className="py-1.5 text-right">{n(f.days ? f.sold / f.days : 0)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <details open={!!outFormatRow}>
                  <summary className="cursor-pointer text-xs font-medium text-blue-700">Détail jour par jour</summary>
                  <div className="mt-2 max-h-[26rem] overflow-auto">
                    <table className="w-full min-w-[560px] text-sm">
                      <thead className="sticky top-0 bg-white text-left text-xs uppercase text-adm-muted"><tr><th className="py-1.5">Jour</th><th className="py-1.5 text-right">Vendu</th><th className="py-1.5 text-right">Autres sorties</th>{!outFormatRow && <th className="py-1.5 pl-4">Formats</th>}</tr></thead>
                      <tbody className="divide-y divide-adm-line">
                        {outDays.map((d) => (
                          <tr key={d.date} className="align-top">
                            <td className="py-1.5 capitalize">{longDayFr(d.date)}</td>
                            <td className="py-1.5 text-right font-semibold">{n(d.sold)}</td>
                            <td className="py-1.5 text-right">{n(d.other)}</td>
                            {!outFormatRow && (
                              <td className="py-1.5 pl-4 text-xs text-adm-ink/85">
                                {d.items.map((i) => <span key={i.id} className="mr-3 inline-block">{i.product} · {i.format} <span className="font-semibold text-adm-ink">{n(i.sold)}</span>{i.other ? <span className="text-adm-muted"> (+{n(i.other)} autre)</span> : null}</span>)}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </div>
            )}
          </section>

          {/* Production par jour */}
          <section className="rounded-tile border border-adm-line bg-adm-tile p-4">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-blue-900">Production conforme par jour (kg)</h2>
              {data.objectiveKgPerDay > 0 && <p className="text-xs text-adm-muted">Ligne pointillée : objectif journalier ({n(data.objectiveKgPerDay)} kg)</p>}
            </div>
            {t.lots === 0 ? <p className="py-10 text-center text-sm text-adm-muted">Aucun lot enregistré ce mois-ci.</p> : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.days} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barCategoryGap={2}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis dataKey="date" tickFormatter={dayFr} tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" interval="preserveStartEnd" minTickGap={12} />
                    <YAxis tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" tickFormatter={(v: number) => n(v)} width={56} />
                    <Tooltip content={<DayTooltip />} cursor={{ fill: "rgba(31,79,163,0.06)" }} />
                    {data.objectiveKgPerDay > 0 && <ReferenceLine y={data.objectiveKgPerDay} stroke="#6b7280" strokeDasharray="4 4" strokeWidth={1.5} />}
                    <Bar dataKey="conformKg" fill={BRAND} radius={[6, 6, 0, 0]} maxBarSize={22} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer text-xs font-medium text-blue-700">Voir les valeurs en tableau</summary>
              <div className="mt-2 max-h-64 overflow-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-adm-head text-left text-adm-muted"><tr><th className="px-2 py-1">Date</th><th className="px-2 py-1 text-right">Lots</th><th className="px-2 py-1 text-right">Produit</th><th className="px-2 py-1 text-right">Rejeté</th><th className="px-2 py-1 text-right">Conformes (kg)</th></tr></thead>
                  <tbody className="divide-y divide-adm-line">
                    {data.days.filter((d) => d.lots > 0).map((d) => <tr key={d.date}><td className="px-2 py-1">{longDayFr(d.date)}</td><td className="px-2 py-1 text-right">{d.lots}</td><td className="px-2 py-1 text-right">{n(d.produced)}</td><td className="px-2 py-1 text-right">{n(d.rejected)}</td><td className="px-2 py-1 text-right">{n(d.conformKg)}</td></tr>)}
                  </tbody>
                </table>
              </div>
            </details>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Réalisé par produit */}
            <section className="rounded-tile border border-adm-line bg-adm-tile p-4">
              <h2 className="text-sm font-semibold text-blue-900">Réalisé par produit</h2>
              <p className="mb-3 text-xs text-adm-muted">Quantité conforme du mois face à l’objectif des jours écoulés. Le trait vertical marque 100 %.</p>
              {!madeProducts.length ? <p className="py-6 text-center text-sm text-adm-muted">Aucun produit fabriqué ni objectif ce mois-ci.</p> : (
                <ul className="space-y-3">
                  {madeProducts.map((p) => (
                    <li key={p.code}>
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate font-medium text-adm-ink">{p.name}</span>
                        <span className="shrink-0 text-adm-ink/85">{n(p.conform)} {p.unit}{p.objective ? <span className="text-adm-muted"> / {n(p.objective)}</span> : null} · <span className="font-semibold text-adm-ink">{pct(p.achievement)}</span></span>
                      </div>
                      <div className="relative mt-1 h-2.5 rounded-full bg-adm-head" role="img" aria-label={`${p.name} : ${pct(p.achievement)} de l’objectif`}>
                        <div className="h-2.5 rounded-full" style={{ width: `${Math.min(100, ((p.achievement ?? 0) / maxBar) * 100)}%`, background: BRAND }} />
                        <div className="absolute inset-y-[-3px] w-0.5 bg-gray-500" style={{ left: `${(1 / maxBar) * 100}%` }} aria-hidden />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Par poste + qualité */}
            <section className="space-y-4 rounded-tile border border-adm-line bg-adm-tile p-4">
              <div>
                <h2 className="mb-2 text-sm font-semibold text-blue-900">Production par poste</h2>
                <table className="w-full text-sm">
                  <thead className="text-left text-xs uppercase text-adm-muted"><tr><th className="py-1">Poste</th><th className="py-1 text-right">Lots</th><th className="py-1 text-right">Conformes (kg)</th><th className="py-1 text-right">Taux de rejet</th></tr></thead>
                  <tbody className="divide-y divide-adm-line">
                    {data.byShift.map((s) => <tr key={s.shift}><td className="py-1.5 font-medium">{s.shift}</td><td className="py-1.5 text-right">{s.lots}</td><td className="py-1.5 text-right">{n(s.conformKg)}</td><td className="py-1.5 text-right">{pct(s.rejectionRate)}</td></tr>)}
                  </tbody>
                </table>
              </div>
              <div>
                <h2 className="mb-2 text-sm font-semibold text-blue-900">Contrôle qualité des lots</h2>
                <div className="grid grid-cols-3 gap-2 text-center text-sm">
                  <div className="rounded-lg bg-adm-head p-2"><CheckCircle2 className="mx-auto h-4 w-4 text-green-700" aria-hidden /><p className="mt-1 text-lg font-bold text-adm-ink">{data.quality.conforme}</p><p className="text-xs text-adm-muted">Conformes</p></div>
                  <div className="rounded-lg bg-adm-head p-2"><XCircle className="mx-auto h-4 w-4 text-red-700" aria-hidden /><p className="mt-1 text-lg font-bold text-adm-ink">{data.quality.nonConforme}</p><p className="text-xs text-adm-muted">Non conformes</p></div>
                  <div className="rounded-lg bg-adm-head p-2"><Clock className="mx-auto h-4 w-4 text-amber-700" aria-hidden /><p className="mt-1 text-lg font-bold text-adm-ink">{data.quality.enAttente}</p><p className="text-xs text-adm-muted">En attente</p></div>
                </div>
                {data.quality.autre > 0 && <p className="mt-2 text-xs text-adm-muted">{data.quality.autre} lot(s) sans contrôle qualité renseigné.</p>}
              </div>
            </section>
          </div>

          {/* Fiches de production */}
          <section className="rounded-tile border border-adm-line bg-adm-tile p-4">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-blue-900">Fiches de production · {monthFr(data.month)}</h2>
                <p className="text-xs text-adm-muted">Chaque fiche fait la synthèse du registre de sa journée, avec les consommations saisies.</p>
              </div>
              <Link href="/admin/fiches-production" className="text-xs font-medium text-blue-700 hover:underline">Ouvrir les fiches</Link>
            </div>
            {!data.fiches.length ? <p className="py-4 text-sm text-adm-muted">Aucune fiche enregistrée ce mois-ci.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-sm">
                  <thead className="text-left text-xs uppercase text-adm-muted"><tr><th className="py-1.5">Date</th><th className="py-1.5">Fiche</th><th className="py-1.5">Responsable</th><th className="py-1.5 text-right">Lots</th><th className="py-1.5 text-right">Conformes</th><th className="py-1.5 text-right">Rejet</th><th className="py-1.5 text-right">Eau</th><th className="py-1.5 text-right">Électricité</th><th className="py-1.5 text-right">Groupe</th><th className="py-1.5 text-right">Coupures · arrêts</th><th className="py-1.5">Incidents</th></tr></thead>
                  <tbody className="divide-y divide-adm-line">
                    {data.fiches.map((f) => (
                      <tr key={f.sheetNumber} className="align-top">
                        <td className="py-1.5 capitalize">{longDayFr(f.date)}</td>
                        <td className="py-1.5 font-mono text-xs font-semibold">{f.sheetNumber}</td>
                        <td className="py-1.5">{f.manager || "—"}{f.qualityControl ? <p className="text-xs text-adm-muted">Qualité : {f.qualityControl}</p> : null}</td>
                        <td className="py-1.5 text-right">{f.lots}</td>
                        <td className="py-1.5 text-right font-semibold">{n(f.conformKg)} kg</td>
                        <td className="py-1.5 text-right">{pct(f.produced ? f.rejected / f.produced : null)}</td>
                        <td className="py-1.5 text-right">{opt(f.waterM3, " m³")}</td>
                        <td className="py-1.5 text-right">{opt(f.electricityKwh, " kWh")}</td>
                        <td className="py-1.5 text-right">{opt(f.generatorLiters, " L")}</td>
                        <td className="py-1.5 text-right">{opt(f.outageMinutes, " min")} · {opt(f.machineDowntimeMinutes, " min")}</td>
                        <td className="max-w-[16rem] py-1.5 text-xs text-adm-muted">{f.incidents || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            {/* Lots à surveiller */}
            <section className="rounded-tile border border-adm-line bg-adm-tile p-4">
              <div className="mb-2 flex items-baseline justify-between"><h2 className="text-sm font-semibold text-blue-900">Lots non conformes ou en attente</h2><Link href="/admin/registre-production" className="text-xs font-medium text-blue-700 hover:underline">Registre</Link></div>
              {!data.nonConform.length ? <p className="py-4 text-sm text-adm-muted">Aucun ce mois-ci.</p> : (
                <ul className="divide-y divide-adm-line text-sm">
                  {data.nonConform.map((l) => (
                    <li key={l.id} className="py-2">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="font-mono text-xs font-semibold">{l.lotNumber}</span>
                        <span className={`text-xs font-semibold ${l.qualityStatus === "En attente" ? "text-amber-700" : "text-red-700"}`}>{l.qualityStatus}</span>
                      </div>
                      <p className="text-adm-ink/85">{l.productName} · {dayFr(l.date)}{l.shift ? ` · ${l.shift}` : ""} · {n(l.rejectedQty)} rejeté(s) sur {n(l.producedQty)}</p>
                      {l.observations && <p className="text-xs text-adm-muted">{l.observations}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {/* Programmes */}
            <section className="rounded-tile border border-adm-line bg-adm-tile p-4">
              <div className="mb-2 flex items-baseline justify-between"><h2 className="text-sm font-semibold text-blue-900">Programmes du mois</h2><Link href="/admin/programmes-production" className="text-xs font-medium text-blue-700 hover:underline">Programmes</Link></div>
              {!data.programs.length ? <p className="py-4 text-sm text-adm-muted">Aucun programme ce mois-ci.</p> : (
                <ul className="divide-y divide-adm-line text-sm">
                  {data.programs.map((p) => (
                    <li key={p.date} className="py-1.5">
                      <details>
                        <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2">
                          <span><span className="capitalize">{longDayFr(p.date)}</span>{p.title ? <span className="text-adm-muted"> · {p.title}</span> : null} <span className="text-xs text-adm-muted">({p.products} produit{p.products > 1 ? "s" : ""})</span></span>
                          <span className="font-semibold">{p.achievement == null ? <span className="font-normal text-adm-muted/70">à venir</span> : pct(p.achievement)}</span>
                        </summary>
                        {p.lines.length > 0 && (
                          <table className="mt-2 w-full text-xs">
                            <thead className="text-left text-adm-muted"><tr><th className="py-0.5">Produit</th><th className="py-0.5 text-right">Prévu</th><th className="py-0.5 text-right">Réalisé</th></tr></thead>
                            <tbody>{p.lines.map((l) => <tr key={l.code}><td className="py-0.5">{l.name}</td><td className="py-0.5 text-right">{n(l.planned)} {l.unit}</td><td className="py-0.5 text-right font-semibold">{n(l.realised)} {l.unit}</td></tr>)}</tbody>
                          </table>
                        )}
                      </details>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}
