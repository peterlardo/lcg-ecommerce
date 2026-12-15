"use client"

import { useEffect, useState } from "react"
import {
  BarChart3, CalendarDays, Clock, Download,
  FileSpreadsheet, Package, RefreshCw, Search, ShoppingCart, TrendingUp, WalletCards,
} from "lucide-react"
import {
  Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts"
import type { TooltipValueType } from "recharts"
import { formatPrice } from "@/lib/utils"
import {
  exportVentesPDF, exportVentesExcel,
  exportStocksPDF, exportStocksExcel,
  exportApproPDF, exportApproExcel,
  exportReservationsPDF, exportReservationsExcel,
  exportProductionPDF, exportProductionExcel,
  exportCaissePDF, exportCaisseExcel,
  exportLotsPDF, exportLotsExcel,
  exportJourneePDF, exportJourneeExcel,
  exportGlobalPDF, exportGlobalExcel,
  exportColdRoomPDF, exportColdRoomExcel,
} from "@/lib/report-export"
import type { ReportPayload, JourneeReport, GlobalReport, OrdersReport, FicheProductionReport, ColdRoomReport } from "@/lib/report-types"
import { LOW_STOCK_THRESHOLD } from "@/lib/stock-threshold"
import { GlobalReportView } from "@/components/admin/global-report-view"
import { OrdersReportView } from "@/components/admin/orders-report-view"
import { DateRangePicker } from "@/components/admin/date-range-picker"

type Tab = "global" | "journee" | "ventes" | "stocks" | "appro" | "commandes" | "reservations" | "production" | "chambres-froides" | "lots" | "caisse"

const tabList: { id: Tab; label: string }[] = [
  { id: "global", label: "Global" },
  { id: "journee", label: "Journée" },
  { id: "commandes", label: "Commandes" },
  { id: "ventes", label: "Ventes" },
  { id: "stocks", label: "Stocks" },
  { id: "appro", label: "Approvisionnements" },
  { id: "reservations", label: "Pré-commandes" },
  { id: "production", label: "Production" },
  { id: "chambres-froides", label: "Sorties chambres froides" },
  { id: "lots", label: "Lots" },
  { id: "caisse", label: "Caisse" },
]

const PAYMENT: Record<string, string> = { CASH_ON_DELIVERY: "Especes", MOBILE_MONEY: "Mobile Money", CARD: "Carte" }
const COLORS = ["var(--chart-primary)", "var(--chart-secondary)", "var(--chart-tertiary)"]
const STATUS_LBL: Record<string, string> = { PENDING: "En attente", SENT_TO_CASHIER: "Envoyee a la caisse", CONFIRMED: "Confirmee", PROCESSING: "En cours", READY: "Prete", OUT_FOR_DELIVERY: "En livraison", DELIVERED: "Livre", CANCELLED: "Annulee" }
const STATUS_BG: Record<string, string> = { PENDING: "bg-yellow-100 text-yellow-800", SENT_TO_CASHIER: "bg-sky-100 text-sky-800", CONFIRMED: "bg-blue-100 text-blue-800", PROCESSING: "bg-indigo-100 text-indigo-800", READY: "bg-green-100 text-green-800", OUT_FOR_DELIVERY: "bg-purple-100 text-purple-800", DELIVERED: "bg-green-100 text-green-800", CANCELLED: "bg-red-100 text-red-800" }

const todayIso = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
// Date.now() est impur en cours de rendu : coupure calculée une fois au chargement du module.
const EXPIRY_CUTOFF_MS = Date.now() + 30 * 86400000
const SUPPLY_LBL: Record<string, string> = { IN: "Entree", PRODUCTION: "Production", TRANSFER_IN: "Transfert", RETURN: "Retour" }
const LOT_STATUS: Record<string, string> = { ACTIVE: "Actif", EXHAUSTED: "Epuise", EXPIRED: "Expire", DISABLED: "Désactivé" }

const ax = { tick: { fontSize: 12 }, stroke: "var(--muted-foreground)" }
const tt = { contentStyle: { borderRadius: "12px", border: "1px solid var(--border)", background: "var(--card)" } }

function KpiCard({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone?: "warn" | "danger" }) {
  const box = tone === "danger" ? "border-red-200 bg-red-50/50" : tone === "warn" ? "border-yellow-200 bg-yellow-50/50" : "border-adm-line bg-white"
  const labelCls = tone === "danger" ? "text-red-700" : tone === "warn" ? "text-yellow-700" : "text-adm-muted"
  const valueCls = tone === "danger" ? "text-red-800" : tone === "warn" ? "text-yellow-800" : "text-adm-ink"
  return (
    <div className={`rounded-tile border p-4 ${box}`}>
      <p className={`text-xs font-medium ${labelCls}`}>{label}</p>
      <p className={`mt-1 text-lg font-bold ${valueCls}`}>{value}</p>
      {hint && <p className={`text-xs ${tone ? labelCls : "text-adm-muted"}`}>{hint}</p>}
    </div>
  )
}

export default function RapportsPage() {
  const [data, setData] = useState<ReportPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [tab, setTab] = useState<Tab>("ventes")
  const [period, setPeriod] = useState<string>("month")
  // Période personnalisée (calendrier) : bornes de dates.
  const [fromDate, setFromDate] = useState<string>("")
  const [toDate, setToDate] = useState<string>("")
  // "all" = tous les points de vente, sinon id du point de vente.
  const [pos, setPos] = useState<string>("all")
  // Onglet « Journée » : date sélectionnée + rapport consolidé du jour.
  const [dayDate, setDayDate] = useState<string>(todayIso())
  const [dayData, setDayData] = useState<JourneeReport | null>(null)
  const [dayError, setDayError] = useState("")
  // Onglet « Global » : synthèse consolidée de tous les processus.
  const [globalData, setGlobalData] = useState<GlobalReport | null>(null)
  const [globalLoading, setGlobalLoading] = useState(false)
  const [globalError, setGlobalError] = useState("")
  // Rapport « Commandes » : toutes les commandes émises sur la période.
  const [ordersData, setOrdersData] = useState<OrdersReport | null>(null)
  const [ordersLoading, setOrdersLoading] = useState(false)
  const [ordersError, setOrdersError] = useState("")
  // Onglet « Production » : fiches/programmes de production (jour/semaine/mois).
  const [prodFichesData, setProdFichesData] = useState<FicheProductionReport | null>(null)
  const [prodFichesLoading, setProdFichesLoading] = useState(false)
  const [prodFichesError, setProdFichesError] = useState("")
  // Onglet « Sorties chambres froides » : jour ou mois.
  const [coldRoomMode, setColdRoomMode] = useState<"day" | "month">("day")
  const [coldRoomDayDate, setColdRoomDayDate] = useState<string>(todayIso())
  const [coldRoomMonth, setColdRoomMonth] = useState<string>(todayIso().slice(0, 7))
  const [coldRoomData, setColdRoomData] = useState<ColdRoomReport | null>(null)
  const [coldRoomLoading, setColdRoomLoading] = useState(false)
  const [coldRoomError, setColdRoomError] = useState("")
  // Onglet « Ventes » : détail par article vendu (recherche + affichage étendu).
  const [salesDetailQuery, setSalesDetailQuery] = useState("")
  const [salesDetailsAll, setSalesDetailsAll] = useState(false)

  const periods = [
    { id: "day", label: "Journée" },
    { id: "week", label: "Semaine" },
    { id: "month", label: "Mois" },
    { id: "quarter", label: "Trimestre" },
    { id: "custom", label: "Personnalisée" },
  ]

  const periodParams = (p: string, posId: string, from?: string, to?: string) => {
    const params = new URLSearchParams({ period: p, pos: posId })
    if (p === "custom") {
      if (from) params.set("from", from)
      if (to) params.set("to", to)
    }
    return params
  }

  const load = async (p?: string, posId?: string, from?: string, to?: string) => {
    const params = periodParams(p ?? period, posId ?? pos, from ?? fromDate, to ?? toDate)
    try {
      const res = await fetch(`/api/reports?${params}`)
      if (!res.ok) throw new Error("Impossible de charger les rapports")
      setData(await res.json())
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur")
    } finally {
      setLoading(false)
    }
  }

  const handlePeriodChange = (newPeriod: string) => {
    setPeriod(newPeriod)
    if (newPeriod === "custom" && (!fromDate || !toDate)) return
    setLoading(true)
    load(newPeriod)
  }

  const handleRangeChange = (range: { from: string; to: string }) => {
    setFromDate(range.from)
    setToDate(range.to)
    if (range.from && range.to) {
      setPeriod("custom")
      setLoading(true)
      load("custom", undefined, range.from, range.to)
    }
  }

  const handlePosChange = (posId: string) => {
    setPos(posId)
    setLoading(true)
    load(undefined, posId)
  }

  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      try {
        const res = await fetch("/api/reports?period=month", { signal: controller.signal })
        if (!res.ok) throw new Error("Impossible de charger les rapports")
        setData(await res.json())
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : "Erreur")
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void init()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (tab !== "journee") return
    const controller = new AbortController()
    const init = async () => {
      try {
        const params = new URLSearchParams({ date: dayDate, pos })
        const res = await fetch(`/api/reports/journee?${params}`, { signal: controller.signal })
        if (!res.ok) throw new Error("Impossible de charger le rapport du jour")
        setDayData(await res.json())
        setDayError("")
      } catch (err) {
        if (!controller.signal.aborted) {
          setDayError(err instanceof Error ? err.message : "Erreur")
        }
      }
    }
    void init()
    return () => controller.abort()
  }, [tab, dayDate, pos])

  const refreshDay = async () => {
    try {
      const params = new URLSearchParams({ date: dayDate, pos })
      const res = await fetch(`/api/reports/journee?${params}`)
      if (!res.ok) throw new Error("Impossible de charger le rapport du jour")
      setDayData(await res.json())
      setDayError("")
    } catch (err) {
      setDayError(err instanceof Error ? err.message : "Erreur")
    }
  }

  const handleDayDateChange = (value: string) => {
    setDayDate(value)
    setDayData(null)
  }

  const fetchGlobal = async (signal?: AbortSignal) => {
    try {
      const params = periodParams(period, pos)
      const res = await fetch(`/api/reports/global?${params}`, { signal })
      if (!res.ok) throw new Error("Impossible de charger le rapport global")
      setGlobalData(await res.json())
      setGlobalError("")
    } catch (err) {
      if (!signal?.aborted) setGlobalError(err instanceof Error ? err.message : "Erreur")
    } finally {
      if (!signal?.aborted) setGlobalLoading(false)
    }
  }

  useEffect(() => {
    if (tab !== "global") return
    const controller = new AbortController()
    const init = async () => {
      setGlobalLoading(true)
      await fetchGlobal(controller.signal)
    }
    void init()
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, period, pos, fromDate, toDate])

  const customPeriodIncomplete = period === "custom" && (!fromDate || !toDate)

  const fetchOrders = async (signal?: AbortSignal) => {
    try {
      const params = periodParams(period, pos, fromDate, toDate)
      const res = await fetch(`/api/reports/commandes?${params}`, { signal })
      if (!res.ok) throw new Error("Impossible de charger le rapport des commandes")
      setOrdersData(await res.json())
      setOrdersError("")
    } catch (err) {
      if (!signal?.aborted) setOrdersError(err instanceof Error ? err.message : "Erreur")
    } finally {
      if (!signal?.aborted) setOrdersLoading(false)
    }
  }

  useEffect(() => {
    if (tab !== "commandes") return
    if (customPeriodIncomplete) return
    const controller = new AbortController()
    const init = async () => {
      setOrdersLoading(true)
      await fetchOrders(controller.signal)
    }
    void init()
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, period, pos, fromDate, toDate])

  const fetchProdFiches = async (signal?: AbortSignal) => {
    try {
      const params = periodParams(period, pos, fromDate, toDate)
      const res = await fetch(`/api/reports/production-fiches?${params}`, { signal })
      if (!res.ok) throw new Error("Impossible de charger le rapport des fiches de production")
      setProdFichesData(await res.json())
      setProdFichesError("")
    } catch (err) {
      if (!signal?.aborted) setProdFichesError(err instanceof Error ? err.message : "Erreur")
    } finally {
      if (!signal?.aborted) setProdFichesLoading(false)
    }
  }

  useEffect(() => {
    if (tab !== "production") return
    if (customPeriodIncomplete) return
    const controller = new AbortController()
    const init = async () => {
      setProdFichesLoading(true)
      await fetchProdFiches(controller.signal)
    }
    void init()
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, period, pos, fromDate, toDate])

  const fetchColdRoom = async (signal?: AbortSignal) => {
    try {
      const query = coldRoomMode === "day" ? `date=${coldRoomDayDate}` : `month=${coldRoomMonth}`
      const res = await fetch(`/api/chambres-froides/sorties?${query}`, { signal })
      if (!res.ok) throw new Error("Impossible de charger les sorties chambres froides")
      const body = await res.json()
      setColdRoomData(coldRoomMode === "day" ? { mode: "day", data: body } : { mode: "month", data: body })
      setColdRoomError("")
    } catch (err) {
      if (!signal?.aborted) setColdRoomError(err instanceof Error ? err.message : "Erreur")
    } finally {
      if (!signal?.aborted) setColdRoomLoading(false)
    }
  }

  useEffect(() => {
    if (tab !== "chambres-froides") return
    const controller = new AbortController()
    const init = async () => {
      setColdRoomLoading(true)
      await fetchColdRoom(controller.signal)
    }
    void init()
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, coldRoomMode, coldRoomDayDate, coldRoomMonth])

  const s = data?.summary
  // Colonnes de stock par point de vente, quand le rapport couvre tous les points de vente.
  const posColumns = pos === "all" && (data?.pointsOfSale.length ?? 0) > 1 ? data!.pointsOfSale : []

  // Valeurs derivees des cartes KPI (calculees une fois, quel que soit l'onglet affiche).
  const salesQtyTotal = (data?.salesByFormat ?? []).reduce((a, f) => a + f.quantity, 0)
  const stockValue = (data?.allStockVariants ?? []).reduce((a, v) => a + v.stock * v.price, 0)
  const topCategory = [...(data?.stockByCategory ?? [])].sort((a, b) => b.totalStock - a.totalStock)[0]
  const supplyTotal = (data?.supplyByType ?? []).reduce((a, t) => a + t.quantity, 0)
  const pertesTotal = (s?.totalLoss ?? 0) + (data?.productionSummary?.totalAdjustOut ?? 0)
  const conformRate =
    prodFichesData && prodFichesData.summary.produced > 0
      ? Math.round((prodFichesData.summary.conform / prodFichesData.summary.produced) * 1000) / 10
      : 0
  const lotsValue = (data?.lots ?? []).reduce((a, l) => a + l.remainingQuantity * (l.price ?? 0), 0)
  const lotsExpiring = (data?.lots ?? []).filter(
    (l) => l.status === "ACTIVE" && l.expiryDate && new Date(l.expiryDate).getTime() <= EXPIRY_CUTOFF_MS,
  ).length
  const cashGapTotal = (data?.cashSessionsByDay ?? []).reduce((a, d) => a + (d.gap ?? 0), 0)

  const exportPDF = () => {
    if (tab === "global") { if (globalData) exportGlobalPDF(globalData); return }
    if (tab === "journee") { if (dayData) exportJourneePDF(dayData); return }
    if (tab === "production") { if (prodFichesData) exportProductionPDF(data, prodFichesData); return }
    if (tab === "chambres-froides") { if (coldRoomData) exportColdRoomPDF(coldRoomData); return }
    if (!data) return
    switch (tab) {
      case "ventes": exportVentesPDF(data); break
      case "stocks": exportStocksPDF(data); break
      case "appro": exportApproPDF(data); break
      case "reservations": exportReservationsPDF(data); break
      case "caisse": exportCaissePDF(data); break
      case "lots": exportLotsPDF(data); break
    }
  }

  const exportExcel = () => {
    if (tab === "global") { if (globalData) exportGlobalExcel(globalData); return }
    if (tab === "journee") { if (dayData) exportJourneeExcel(dayData); return }
    if (tab === "production") { if (prodFichesData) exportProductionExcel(data, prodFichesData); return }
    if (tab === "chambres-froides") { if (coldRoomData) exportColdRoomExcel(coldRoomData); return }
    if (!data) return
    switch (tab) {
      case "ventes": exportVentesExcel(data); break
      case "stocks": exportStocksExcel(data); break
      case "appro": exportApproExcel(data); break
      case "reservations": exportReservationsExcel(data); break
      case "caisse": exportCaisseExcel(data); break
      case "lots": exportLotsExcel(data); break
    }
  }

  // Détail des ventes (une ligne par article vendu) : recherche + pagination d'affichage.
  const salesDetails = data?.salesDetails ?? []
  const salesDetailQueryTrim = salesDetailQuery.trim().toLowerCase()
  const salesDetailFiltered = salesDetailQueryTrim
    ? salesDetails.filter((line) =>
        [line.productName, line.format, line.orderNumber, line.customerName, line.customerPhone, line.cashier].some((value) =>
          (value ?? "").toLowerCase().includes(salesDetailQueryTrim),
        ),
      )
    : salesDetails
  const salesDetailShown = salesDetailsAll ? salesDetailFiltered : salesDetailFiltered.slice(0, 100)
  const salesDetailDate = (iso: string) =>
    new Date(iso).toLocaleString("fr-FR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-adm-ink">Rapports</h1>
          <p className="mt-1 text-sm text-adm-muted">Tableaux de bord detailles par domaine.</p>
        </div>
        <button onClick={() => (tab === "journee" ? refreshDay() : tab === "global" ? fetchGlobal() : tab === "commandes" ? (customPeriodIncomplete ? undefined : fetchOrders()) : tab === "production" ? (customPeriodIncomplete ? undefined : fetchProdFiches()) : tab === "chambres-froides" ? fetchColdRoom() : load())} className="inline-flex items-center gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-xs sm:text-sm font-medium text-adm-ink/85 hover:bg-adm-head">
          <RefreshCw className="h-4 w-4" /> Actualiser
        </button>
        {!loading && tab !== "commandes" && (data || (tab === "global" && globalData) || (tab === "production" && prodFichesData) || (tab === "chambres-froides" && coldRoomData)) && (
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={exportPDF} disabled={tab === "production" && !prodFichesData} className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs sm:text-sm font-medium text-red-700 hover:bg-red-100 transition-colors disabled:opacity-50">
              <Download className="h-4 w-4" /> PDF
            </button>
            <button onClick={exportExcel} disabled={tab === "production" && !prodFichesData} className="inline-flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-xs sm:text-sm font-medium text-green-700 hover:bg-green-100 transition-colors disabled:opacity-50">
              <FileSpreadsheet className="h-4 w-4" /> Excel
            </button>
          </div>
        )}
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-2 py-2 sm:px-4 sm:py-3 text-sm text-red-700">{error}</div>}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-tile border border-blue-200 bg-blue-50 p-3">
        <div className="flex items-center gap-2">
          <label htmlFor="report-type" className="shrink-0 text-sm font-medium text-adm-muted">Rapport :</label>
          <select
            id="report-type"
            value={tab}
            onChange={(e) => setTab(e.target.value as Tab)}
            className="min-w-[180px] rounded-lg border border-adm-line bg-white px-3 py-2 text-sm font-medium text-adm-ink focus:border-adm-accent focus:outline-none"
          >
            {tabList.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </div>

        {tab === "journee" ? (
          <div className="flex items-center gap-2">
            <CalendarDays className="h-4 w-4 text-adm-muted/70" />
            <span className="shrink-0 text-sm font-medium text-adm-muted">Journée :</span>
            <input
              type="date"
              value={dayDate}
              max={todayIso()}
              onChange={(e) => handleDayDateChange(e.target.value)}
              className="rounded-lg border border-adm-line bg-white px-3 py-1.5 text-sm text-adm-ink focus:border-adm-accent focus:outline-none"
            />
            {dayData && <span className="text-xs text-adm-muted/70">({dayData.label})</span>}
          </div>
        ) : tab === "chambres-froides" ? (
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="cold-room-mode" className="shrink-0 text-sm font-medium text-adm-muted">Vue :</label>
              <select
                id="cold-room-mode"
                value={coldRoomMode}
                onChange={(e) => setColdRoomMode(e.target.value as "day" | "month")}
                className="min-w-[100px] rounded-lg border border-adm-line bg-white px-3 py-2 text-sm font-medium text-adm-ink focus:border-adm-accent focus:outline-none"
              >
                <option value="day">Jour</option>
                <option value="month">Mois</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-adm-muted/70" />
              <span className="shrink-0 text-sm font-medium text-adm-muted">{coldRoomMode === "day" ? "Date :" : "Mois :"}</span>
              {coldRoomMode === "day" ? (
                <input
                  type="date"
                  value={coldRoomDayDate}
                  max={todayIso()}
                  onChange={(e) => setColdRoomDayDate(e.target.value)}
                  className="rounded-lg border border-adm-line bg-white px-3 py-1.5 text-sm text-adm-ink focus:border-adm-accent focus:outline-none"
                />
              ) : (
                <input
                  type="month"
                  value={coldRoomMonth}
                  max={todayIso().slice(0, 7)}
                  onChange={(e) => setColdRoomMonth(e.target.value)}
                  className="rounded-lg border border-adm-line bg-white px-3 py-1.5 text-sm text-adm-ink focus:border-adm-accent focus:outline-none"
                />
              )}
            </div>
            {coldRoomData && (
              <span className="text-xs text-adm-muted/70">
                ({coldRoomData.mode === "day" ? coldRoomData.data.date : coldRoomData.data.month})
              </span>
            )}
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2">
              <label htmlFor="report-period" className="shrink-0 text-sm font-medium text-adm-muted">Période :</label>
              <select
                id="report-period"
                value={period}
                onChange={(e) => handlePeriodChange(e.target.value)}
                className="min-w-[160px] rounded-lg border border-adm-line bg-white px-3 py-2 text-sm font-medium text-adm-ink focus:border-adm-accent focus:outline-none"
              >
                {periods.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
            </div>
            {period === "custom" && (
              <DateRangePicker
                value={{ from: fromDate, to: toDate }}
                onChange={handleRangeChange}
                max={new Date()}
              />
            )}
            {data?.periodLabel && <span className="min-w-0 text-xs text-adm-muted/70">({data.periodLabel})</span>}
          </>
        )}

        {tab !== "chambres-froides" && ((tab === "global" ? globalData?.pointsOfSale.length : data?.pointsOfSale.length) ?? 0) > 1 && (
          <div className="flex items-center gap-2">
            <label htmlFor="report-pos" className="shrink-0 text-sm font-medium text-adm-muted">Point de vente :</label>
            <select
              id="report-pos"
              value={pos}
              onChange={(e) => handlePosChange(e.target.value)}
              className="min-w-[160px] rounded-lg border border-adm-line bg-white px-3 py-2 text-sm font-medium text-adm-ink focus:border-adm-accent focus:outline-none"
            >
              {[{ id: "all", name: "Tous" }, ...((tab === "global" ? globalData?.pointsOfSale : data?.pointsOfSale) ?? [])].map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </div>
        )}
      </div>

      {tab !== "chambres-froides" && (data?.byPointOfSale.length ?? 0) > 1 && (
        <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
          <h2 className="mb-3 text-xs sm:text-sm font-semibold text-adm-ink">Par point de vente ({data?.periodLabel ?? "Mois"})</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {data?.byPointOfSale.map((p) => {
              const totalRevenue = data.byPointOfSale.reduce((sum, x) => sum + x.revenue, 0)
              const share = totalRevenue > 0 ? Math.round((p.revenue / totalRevenue) * 100) : 0
              return (
                <button key={p.id} onClick={() => handlePosChange(pos === p.id ? "all" : p.id)} className={`rounded-lg border p-3 text-left transition-colors ${pos === p.id ? "border-adm-accent bg-adm-soft" : "border-adm-line hover:bg-adm-head"}`}>
                  <p className="text-sm font-semibold text-adm-ink">{p.name}</p>
                  <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div><p className="text-adm-muted">CA</p><p className="font-bold text-adm-ink">{formatPrice(p.revenue)}</p><p className="text-adm-muted/70">{share} %</p></div>
                    <div><p className="text-adm-muted">Commandes</p><p className="font-bold text-adm-ink">{p.orders}</p></div>
                    <div><p className="text-adm-muted">Stock</p><p className="font-bold text-adm-ink">{p.stockUnits} u.</p></div>
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      )}

      {loading ? (
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-8 text-center text-xs sm:text-sm text-adm-muted">Chargement...</div>
      ) : (
        <>
          {tab === "global" && (
            globalError ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{globalError}</div>
            ) : !globalData ? (
              <div className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-8 text-center text-xs sm:text-sm text-adm-muted">
                {globalLoading ? "Chargement du rapport global..." : "Aucune donnée."}
              </div>
            ) : (
              <GlobalReportView data={globalData} />
            )
          )}

          {tab === "journee" && (
            dayError ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{dayError}</div>
            ) : !dayData ? (
              <div className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-8 text-center text-xs sm:text-sm text-adm-muted">Chargement du rapport du jour...</div>
            ) : (
              <div className="space-y-4 sm:space-y-6">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">CA du jour</p><p className="mt-1 text-lg font-bold text-adm-ink">{formatPrice(dayData.summary.revenue)}</p></div>
                  <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Commandes</p><p className="mt-1 text-lg font-bold text-adm-ink">{dayData.summary.orders}</p></div>
                  <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Articles vendus</p><p className="mt-1 text-lg font-bold text-adm-ink">{dayData.summary.items}</p></div>
                  <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Panier moyen</p><p className="mt-1 text-lg font-bold text-adm-ink">{formatPrice(dayData.summary.avgOrder)}</p></div>
                  <KpiCard label="Annulees" value={dayData.summary.cancelled} tone="danger" />
                  <KpiCard label="Payees" value={dayData.summary.paidOrders} />
                  <KpiCard label="Ecart caisse" value={formatPrice(dayData.cashSummary.totalGap)} tone={dayData.cashSummary.totalGap !== 0 ? "warn" : undefined} hint={`${dayData.cashSummary.sessions} session(s)`} />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
                  <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                    <h2 className="mb-4 flex items-center gap-2 text-xs sm:text-sm font-semibold text-adm-ink"><WalletCards className="h-4 w-4" /> Encaissements par mode</h2>
                    <div className="space-y-2">
                      {dayData.paymentBreakdown.length === 0 && <p className="text-sm text-adm-muted/70">Aucun encaissement.</p>}
                      {dayData.paymentBreakdown.map((p) => (
                        <div key={p.method} className="flex items-center justify-between rounded-lg bg-adm-head p-2 sm:p-3 text-xs sm:text-sm">
                          <div className="min-w-0"><p className="truncate font-medium">{PAYMENT[p.method] ?? p.method}</p><p className="text-xs text-adm-muted">{p.count} tx(s)</p></div>
                          <span className="font-semibold">{formatPrice(p.amount)}</span>
                        </div>
                      ))}
                    </div>
                  </section>
                  <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                    <h2 className="mb-4 flex items-center gap-2 text-xs sm:text-sm font-semibold text-adm-ink"><ShoppingCart className="h-4 w-4" /> Commandes par statut</h2>
                    <div className="space-y-2">
                      {dayData.ordersByStatus.length === 0 && <p className="text-sm text-adm-muted/70">Aucune commande.</p>}
                      {dayData.ordersByStatus.map((item) => (
                        <div key={item.status} className="flex items-center justify-between rounded-lg bg-adm-head px-2 py-2 sm:px-4 sm:py-3 text-xs sm:text-sm">
                          <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_BG[item.status] ?? "bg-adm-head text-adm-ink/85"}`}>{STATUS_LBL[item.status] ?? item.status}</span>
                          <div className="text-right"><p className="font-semibold">{item.count} cmd(s)</p><p className="text-xs text-adm-muted">{formatPrice(item.total)}</p></div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
                  <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                    <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Par point de vente</h2>
                    <div className="space-y-2">
                      {dayData.byPointOfSale.length === 0 && <p className="text-sm text-adm-muted/70">Aucune donnée.</p>}
                      {dayData.byPointOfSale.map((p) => (
                        <div key={p.id} className="flex items-center justify-between rounded-lg bg-adm-head p-2 sm:p-3 text-xs sm:text-sm">
                          <span className="font-medium text-adm-ink">{p.name}</span>
                          <div className="text-right"><p className="font-semibold">{formatPrice(p.revenue)}</p><p className="text-xs text-adm-muted">{p.orders} cmd(s)</p></div>
                        </div>
                      ))}
                    </div>
                  </section>
                  <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                    <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Par caissier</h2>
                    <div className="space-y-2">
                      {dayData.byCashier.length === 0 && <p className="text-sm text-adm-muted/70">Aucune donnée.</p>}
                      {dayData.byCashier.map((c) => (
                        <div key={c.id} className="flex items-center justify-between rounded-lg bg-adm-head p-2 sm:p-3 text-xs sm:text-sm">
                          <span className="font-medium text-adm-ink">{c.name}</span>
                          <div className="text-right"><p className="font-semibold">{formatPrice(c.revenue)}</p><p className="text-xs text-adm-muted">{c.orders} cmd(s)</p></div>
                        </div>
                      ))}
                    </div>
                  </section>
                </div>

                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 flex items-center gap-2 text-xs sm:text-sm font-semibold text-adm-ink"><Package className="h-4 w-4" /> Top produits du jour</h2>
                  <div className="space-y-2">
                    {dayData.topProducts.length === 0 && <p className="text-sm text-adm-muted/70">Aucune vente.</p>}
                    {dayData.topProducts.map((p) => (
                      <div key={p.name} className="flex items-center justify-between rounded-lg bg-adm-head p-2 sm:p-3 text-xs sm:text-sm">
                        <span className="font-medium text-adm-ink">{p.name}</span>
                        <div className="text-right"><span className="font-semibold">{p.quantity}</span><p className="text-xs text-adm-muted">{formatPrice(p.amount)}</p></div>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Sessions de caisse</h2>
                  <div className="overflow-x-auto max-h-80">
                    <table className="w-full text-xs sm:text-sm">
                      <thead className="sticky top-0 bg-adm-head"><tr>
                        <th className="px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Caissier</th>
                        <th className="hidden sm:table-cell px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">PDV</th>
                        <th className="px-2 py-2 sm:px-4 sm:py-2 text-center text-xs font-semibold uppercase text-adm-muted">Statut</th>
                        <th className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Fond</th>
                        <th className="hidden sm:table-cell px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Cloture</th>
                        <th className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Ecart</th>
                      </tr></thead>
                      <tbody className="divide-y divide-adm-line">
                        {dayData.cashSessions.length === 0 && <tr><td colSpan={6} className="px-4 py-3 text-center text-adm-muted/70">Aucune session.</td></tr>}
                        {dayData.cashSessions.map((c) => (
                          <tr key={c.id}>
                            <td className="px-2 py-2 sm:px-4 sm:py-2">{c.cashier ?? "-"}</td>
                            <td className="hidden sm:table-cell px-2 py-2 sm:px-4 sm:py-2 text-adm-muted">{c.pointOfSale}</td>
                            <td className="px-2 py-2 sm:px-4 sm:py-2 text-center"><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${c.status === "OPEN" ? "bg-green-100 text-green-700" : "bg-adm-head text-adm-muted"}`}>{c.status === "OPEN" ? "Ouverte" : "Fermee"}</span></td>
                            <td className="px-2 py-2 sm:px-4 sm:py-2 text-right">{formatPrice(c.openingBalance)}</td>
                            <td className="hidden sm:table-cell px-2 py-2 sm:px-4 sm:py-2 text-right">{c.closingBalance !== null ? formatPrice(c.closingBalance) : "-"}</td>
                            <td className={`px-2 py-2 sm:px-4 sm:py-2 text-right font-bold ${c.gap === null || c.gap === 0 ? "" : c.gap > 0 ? "text-blue-600" : "text-red-600"}`}>{c.gap !== null ? (c.gap > 0 ? "+" : "") + formatPrice(c.gap) : "-"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Détail des commandes ({dayData.orders.length})</h2>
                  <div className="overflow-x-auto max-h-96">
                    <table className="w-full min-w-[720px] text-xs sm:text-sm">
                      <thead className="sticky top-0 bg-adm-head"><tr>
                        <th className="px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Heure</th>
                        <th className="px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">N°</th>
                        <th className="px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Client</th>
                        <th className="px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Caissier</th>
                        <th className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Art.</th>
                        <th className="px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Paiement</th>
                        <th className="px-2 py-2 sm:px-4 sm:py-2 text-center text-xs font-semibold uppercase text-adm-muted">Statut</th>
                        <th className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Montant</th>
                      </tr></thead>
                      <tbody className="divide-y divide-adm-line">
                        {dayData.orders.length === 0 && <tr><td colSpan={8} className="px-4 py-3 text-center text-adm-muted/70">Aucune commande ce jour.</td></tr>}
                        {dayData.orders.map((o) => (
                          <tr key={o.id}>
                            <td className="px-2 py-2 sm:px-4 sm:py-2 text-adm-muted">{new Date(o.createdAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</td>
                            <td className="px-2 py-2 sm:px-4 sm:py-2 font-mono text-xs font-semibold text-adm-accent">{o.orderNumber}</td>
                            <td className="px-2 py-2 sm:px-4 sm:py-2">{o.customerName ?? "-"}</td>
                            <td className="px-2 py-2 sm:px-4 sm:py-2 text-adm-muted">{o.cashier ?? "-"}</td>
                            <td className="px-2 py-2 sm:px-4 sm:py-2 text-right">{o.items}</td>
                            <td className="px-2 py-2 sm:px-4 sm:py-2 text-adm-muted">{PAYMENT[o.paymentMethod ?? ""] ?? o.paymentMethod ?? "-"}</td>
                            <td className="px-2 py-2 sm:px-4 sm:py-2 text-center"><span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_BG[o.status] ?? "bg-adm-head text-adm-ink/85"}`}>{STATUS_LBL[o.status] ?? o.status}</span></td>
                            <td className="px-2 py-2 sm:px-4 sm:py-2 text-right font-bold">{formatPrice(o.total)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>
            )
          )}

          {tab === "ventes" && (
            <div className="space-y-4 sm:space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">CA 7j</p><p className="mt-1 text-lg font-bold text-adm-ink">{formatPrice(s?.revenue7 ?? 0)}</p></div>
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">CA {data?.periodLabel ?? "Mois"}</p><p className="mt-1 text-lg font-bold text-adm-ink">{formatPrice(s?.revenue30 ?? 0)}</p></div>
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Commandes {data?.periodLabel ?? "Mois"}</p><p className="mt-1 text-lg font-bold text-adm-ink">{s?.orders30 ?? 0}</p></div>
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Panier moyen</p><p className="mt-1 text-lg font-bold text-adm-ink">{formatPrice(s?.avgOrder ?? 0)}</p></div>
                <KpiCard label={`Articles vendus (${data?.periodLabel ?? "Periode"})`} value={salesQtyTotal} />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 flex items-center gap-2 text-xs sm:text-sm font-semibold text-adm-ink"><BarChart3 className="h-4 w-4" /> CA (7j)</h2>
                  <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={data?.daily7 ?? []}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="name" {...ax} /><YAxis {...ax} /><Tooltip formatter={(v: TooltipValueType | undefined) => [formatPrice(Number(v)), "Revenu"]} {...tt} /><Bar dataKey="revenu" fill="var(--chart-primary)" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
                </section>
                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 flex items-center gap-2 text-xs sm:text-sm font-semibold text-adm-ink"><TrendingUp className="h-4 w-4" /> Ventes ({data?.periodLabel ?? "30j"})</h2>
                  <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={data?.salesByDay ?? []}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" minTickGap={8} interval="preserveStartEnd" /><YAxis {...ax} /><Tooltip formatter={(v: TooltipValueType | undefined) => [formatPrice(Number(v)), "Ventes"]} {...tt} /><Bar dataKey="ventes" fill="var(--chart-secondary)" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
                </section>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3">
                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 flex items-center gap-2 text-xs sm:text-sm font-semibold text-adm-ink"><Package className="h-4 w-4" /> Top produits</h2>
                  <div className="space-y-2">{(data?.topProducts ?? []).slice(0, 8).map((p) => <div key={p.name} className="flex items-center justify-between rounded-lg bg-adm-head p-2 sm:p-3 text-xs sm:text-sm"><span className="font-medium text-adm-ink">{p.name}</span><div className="text-right"><span className="font-semibold">{p.quantity}</span><p className="text-xs text-adm-muted">{formatPrice(p.revenue)}</p></div></div>)}</div>
                </section>
                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 flex items-center gap-2 text-xs sm:text-sm font-semibold text-adm-ink"><WalletCards className="h-4 w-4" /> Paiements ({data?.periodLabel ?? "30j"})</h2>
                  <div className="space-y-2">{(data?.paymentBreakdown30 ?? []).map((p) => <div key={p.method} className="flex items-center justify-between rounded-lg bg-adm-head p-2 sm:p-3 text-xs sm:text-sm"><div className="min-w-0"><p className="truncate font-medium">{PAYMENT[p.method] ?? p.method}</p><p className="text-xs text-adm-muted">{p.count} tx(s)</p></div><span className="font-semibold">{formatPrice(p.total)}</span></div>)}</div>
                </section>
                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 flex items-center gap-2 text-xs sm:text-sm font-semibold text-adm-ink"><WalletCards className="h-4 w-4" /> Repartition</h2>
                  <div className="h-56"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={data?.paymentBreakdown30 ?? []} dataKey="total" nameKey="method" innerRadius={40} outerRadius={65} paddingAngle={3}>{(data?.paymentBreakdown30 ?? []).map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip formatter={(v: TooltipValueType | undefined) => formatPrice(Number(v))} /></PieChart></ResponsiveContainer></div>
                </section>
              </div>
              {(data?.salesByFormat?.length ?? 0) > 0 && (
                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 flex items-center gap-2 text-xs sm:text-sm font-semibold text-adm-ink"><Package className="h-4 w-4" /> Quantités vendues par format</h2>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
                    {data!.salesByFormat!.map((row) => (
                      <div key={row.format} className="rounded-lg border border-adm-line bg-adm-head p-3">
                        <p className="truncate text-xs font-medium text-adm-muted">{row.format}</p>
                        <p className="mt-1 text-lg font-bold text-adm-ink">{row.quantity.toLocaleString("fr-FR")} <span className="text-xs font-medium text-adm-muted">u.</span></p>
                        <p className="mt-1 text-xs text-adm-muted">{formatPrice(row.revenue)}</p>
                        <p className="text-[11px] text-adm-muted/70">{row.orders} cmd(s)</p>
                      </div>
                    ))}
                  </div>
                </section>
              )}
              <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-adm-ink"><Package className="h-4 w-4" /> Détail des ventes</h2>
                  <span className="text-xs text-adm-muted">{salesDetailFiltered.length} article(s) vendu(s)</span>
                </div>
                <div className="relative mb-3 max-w-sm">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adm-muted/70" />
                  <input
                    type="text"
                    value={salesDetailQuery}
                    onChange={(e) => { setSalesDetailQuery(e.target.value); setSalesDetailsAll(false) }}
                    placeholder="Produit, format, client, téléphone, caissière..."
                    className="h-9 w-full rounded-lg border border-adm-line bg-adm-head pl-9 pr-3 text-sm focus:border-primary focus:bg-white focus:outline-none"
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[720px] text-left text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-adm-line text-[11px] uppercase tracking-wide text-adm-muted">
                        <th className="px-2 py-2 font-medium">Date</th>
                        <th className="px-2 py-2 font-medium">Produit</th>
                        <th className="px-2 py-2 font-medium">Format</th>
                        <th className="px-2 py-2 text-right font-medium">Qté</th>
                        <th className="px-2 py-2 text-right font-medium">Montant</th>
                        <th className="px-2 py-2 font-medium">Client</th>
                        <th className="px-2 py-2 font-medium">Téléphone</th>
                        <th className="px-2 py-2 font-medium">Caissière</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-adm-line">
                      {salesDetailShown.map((line) => (
                        <tr key={line.id} className="hover:bg-adm-head">
                          <td className="whitespace-nowrap px-2 py-2 text-adm-muted">{salesDetailDate(line.createdAt)}</td>
                          <td className="px-2 py-2 font-medium text-adm-ink">{line.productName}</td>
                          <td className="px-2 py-2 text-adm-ink/85">{line.format}</td>
                          <td className="px-2 py-2 text-right font-semibold tabular-nums text-adm-ink">{line.quantity}</td>
                          <td className="whitespace-nowrap px-2 py-2 text-right font-medium tabular-nums text-adm-ink">{formatPrice(line.amount)}</td>
                          <td className="px-2 py-2 text-adm-ink/85">{line.customerName || <span className="text-adm-muted/70">—</span>}</td>
                          <td className="whitespace-nowrap px-2 py-2 text-adm-ink/85">{line.customerPhone || <span className="text-adm-muted/70">—</span>}</td>
                          <td className="px-2 py-2 text-adm-ink/85">{line.cashier || <span className="text-adm-muted/70">—</span>}</td>
                        </tr>
                      ))}
                      {salesDetailShown.length === 0 && (
                        <tr><td colSpan={8} className="px-2 py-8 text-center text-sm text-adm-muted/70">Aucune vente sur la période.</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
                {salesDetailFiltered.length > 100 && (
                  <div className="mt-3 flex items-center justify-between border-t border-adm-line pt-3">
                    <p className="text-xs text-adm-muted">
                      {salesDetailsAll ? `${salesDetailFiltered.length} ligne(s) affichée(s)` : `100 premières lignes sur ${salesDetailFiltered.length}`}
                      {(data?.salesDetailsTotal ?? 0) > salesDetails.length && ` · ${data?.salesDetailsTotal} au total`}
                    </p>
                    <button
                      onClick={() => setSalesDetailsAll(!salesDetailsAll)}
                      className="rounded-lg border border-adm-line bg-white px-3 py-1.5 text-xs font-medium text-adm-ink/85 hover:bg-adm-head"
                    >
                      {salesDetailsAll ? "Réduire" : "Tout afficher"}
                    </button>
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === "stocks" && (
            <div className="space-y-4 sm:space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Unites stock</p><p className="mt-1 text-lg font-bold text-adm-ink">{s?.stockUnits ?? 0}</p></div>
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Variantes</p><p className="mt-1 text-lg font-bold text-adm-ink">{s?.totalVariants ?? 0}</p></div>
                <div className="rounded-tile border border-yellow-200 bg-yellow-50/50 p-4"><p className="text-xs font-medium text-yellow-700">Stock faible</p><p className="mt-1 text-lg font-bold text-yellow-800">{s?.lowStock ?? 0}</p></div>
                <div className="rounded-tile border border-red-200 bg-red-50/50 p-4"><p className="text-xs font-medium text-red-700">Rupture</p><p className="mt-1 text-lg font-bold text-red-800">{s?.outOfStock ?? 0}</p></div>
                <KpiCard label="Valeur du stock" value={formatPrice(stockValue)} />
                <KpiCard label="Categories" value={(data?.stockByCategory ?? []).length} hint={topCategory ? `Top : ${topCategory.name}` : undefined} />
                <KpiCard label="Top categorie" value={topCategory ? `${topCategory.totalStock} u.` : "-"} hint={topCategory?.name} />
              </div>
              <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Stock par categorie</h2>
                  <div className="h-64"><ResponsiveContainer width="100%" height="100%"><BarChart data={data?.stockByCategory ?? []}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="name" {...ax} /><YAxis {...ax} /><Tooltip {...tt} /><Bar dataKey="totalStock" fill="var(--chart-primary)" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
                </section>
                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Alertes stock</h2>
                  <div className="space-y-2 max-h-64 overflow-y-auto">{(data?.stockAlerts ?? []).map((a) => <div key={a.variantId} className={`flex items-center justify-between rounded-lg p-2 sm:p-3 text-xs sm:text-sm ${a.stock <= 0 ? "bg-red-50" : "bg-yellow-50"}`}><div><p className="font-medium">{a.productName}</p><p className="text-xs text-adm-muted">{a.format}</p></div><span className={`font-bold ${a.stock <= 0 ? "text-red-600" : "text-yellow-700"}`}>{a.stock}</span></div>)}</div>
                </section>
              </div>
              <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Toutes les variantes</h2>
                <div className="overflow-x-auto max-h-80"><table className="w-full text-xs sm:text-sm"><thead className="sticky top-0 bg-adm-head"><tr><th className="px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Produit</th><th className="px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Format</th><th className="hidden sm:table-cell px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Categorie</th>{posColumns.map((p) => <th key={p.id} className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">{p.name}</th>)}<th className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">{posColumns.length > 0 ? "Total" : "Stock"}</th></tr></thead><tbody className="divide-y divide-adm-line">{(data?.allStockVariants ?? []).map((v, i) => <tr key={i} className={v.stock <= 0 ? "bg-red-50/40" : v.stock <= LOW_STOCK_THRESHOLD ? "bg-yellow-50/40" : ""}><td className="px-2 py-2 sm:px-4 sm:py-2">{v.productName}</td><td className="px-2 py-2 sm:px-4 sm:py-2 text-adm-muted">{v.format}</td><td className="hidden sm:table-cell px-2 py-2 sm:px-4 sm:py-2 text-adm-muted">{v.categoryName}</td>{posColumns.map((p) => <td key={p.id} className="px-2 py-2 sm:px-4 sm:py-2 text-right text-adm-ink/85">{v.stockByPos?.[p.id] ?? 0}</td>)}<td className={`px-2 py-2 sm:px-4 sm:py-2 text-right font-bold ${v.stock <= 0 ? "text-red-600" : v.stock <= LOW_STOCK_THRESHOLD ? "text-yellow-700" : ""}`}>{v.stock}</td></tr>)}</tbody></table></div>
              </section>
            </div>
          )}

          {tab === "appro" && (
            <div className="space-y-4 sm:space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {(data?.supplyByType ?? []).filter((t) => t.quantity > 0).map((t) => <div key={t.type} className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">{SUPPLY_LBL[t.type] ?? t.type}</p><p className="mt-1 text-lg font-bold text-adm-ink">{t.quantity} u.</p><p className="text-xs text-adm-muted">{t.count} mvmt(s)</p></div>)}
                <KpiCard label="Total entrees (periode)" value={`${supplyTotal} u.`} />
                <KpiCard label="Pertes & ajustements" value={pertesTotal} tone={pertesTotal > 0 ? "warn" : undefined} />
              </div>
              <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Approvisionnements ({data?.periodLabel ?? "Mois"})</h2>
                <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={data?.supplyByDay ?? []}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" minTickGap={8} interval="preserveStartEnd" /><YAxis {...ax} /><Tooltip {...tt} /><Bar dataKey="quantity" fill="var(--chart-secondary)" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
              </section>
              <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Mouvements</h2>
                <div className="space-y-2 max-h-80 overflow-y-auto">{(data?.supplyMovements ?? []).map((m) => <div key={m.id} className="flex items-center justify-between rounded-lg bg-adm-head px-2 py-2 sm:px-4 sm:py-2.5 text-xs sm:text-sm"><div className="min-w-0"><p className="truncate font-medium">{m.productName} ({m.format})</p><p className="text-xs text-adm-muted">{m.reason || m.reference || "-"}</p></div><div className="flex items-center gap-2 sm:gap-3"><span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-700">{SUPPLY_LBL[m.type] ?? m.type}</span><span className="font-bold">+{m.quantity}</span><span className="text-xs text-adm-muted"><Clock className="inline h-3 w-3" /> {new Date(m.createdAt).toLocaleDateString("fr-FR")}</span></div></div>)}</div>
              </section>
            </div>
          )}

          {tab === "commandes" && (
            customPeriodIncomplete ? (
              <div className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-8 text-center text-xs sm:text-sm text-adm-muted">Choisissez les dates de début et de fin.</div>
            ) : ordersError ? (
              <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{ordersError}</div>
            ) : !ordersData || ordersLoading ? (
              <div className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-8 text-center text-xs sm:text-sm text-adm-muted">Chargement du rapport des commandes...</div>
            ) : (
              <OrdersReportView report={ordersData} />
            )
          )}

          {tab === "reservations" && (
            <div className="space-y-4 sm:space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Total</p><p className="mt-1 text-lg font-bold text-adm-ink">{data?.reservationsByStatus?.total ?? 0}</p></div>
                <div className="rounded-tile border border-yellow-200 bg-yellow-50/50 p-4"><p className="text-xs font-medium text-yellow-700">En attente</p><p className="mt-1 text-lg font-bold text-yellow-800">{data?.reservationsByStatus?.pending ?? 0}</p></div>
                <div className="rounded-tile border border-green-200 bg-green-50/50 p-4"><p className="text-xs font-medium text-green-700">Confirmees</p><p className="mt-1 text-lg font-bold text-green-800">{data?.reservationsByStatus?.confirmed ?? 0}</p></div>
                <div className="rounded-tile border border-red-200 bg-red-50/50 p-4"><p className="text-xs font-medium text-red-700">Annulees</p><p className="mt-1 text-lg font-bold text-red-800">{data?.reservationsByStatus?.cancelled ?? 0}</p></div>
                <KpiCard label="Aujourd'hui" value={s?.todayReservations ?? 0} hint={s ? `dont ${s.todayReservationsPending} en attente` : undefined} />
              </div>
              <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Pré-commandes / jour</h2>
                <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={data?.reservationsByDay ?? []}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" minTickGap={8} interval="preserveStartEnd" /><YAxis {...ax} /><Tooltip {...tt} /><Bar dataKey="reservations" fill="var(--chart-tertiary)" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
              </section>
              <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Dernières pré-commandes</h2>
                <div className="space-y-2 max-h-80 overflow-y-auto">{(data?.reservations ?? []).map((r) => <div key={r.id} className="flex items-center justify-between rounded-lg bg-adm-head px-2 py-2 sm:px-4 sm:py-2.5 text-xs sm:text-sm"><div className="min-w-0"><p className="truncate font-medium">{r.client}</p><p className="text-xs text-adm-muted">{r.type} - {r.date} a {r.heure}</p></div><span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_BG[r.status] ?? "bg-adm-head"}`}>{STATUS_LBL[r.status] ?? r.status}</span></div>)}</div>
              </section>
            </div>
          )}

          {tab === "production" && (
            <div className="space-y-4 sm:space-y-6">
              {customPeriodIncomplete ? (
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-8 text-center text-xs sm:text-sm text-adm-muted">Choisissez les dates de debut et de fin.</div>
              ) : prodFichesError ? (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{prodFichesError}</div>
              ) : !prodFichesData || prodFichesLoading ? (
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-8 text-center text-xs sm:text-sm text-adm-muted">Chargement des fiches de production...</div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
                    <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Fiches</p><p className="mt-1 text-lg font-bold text-adm-ink">{prodFichesData.summary.fiches}</p><p className="text-xs text-adm-muted">{prodFichesData.summary.daysWithFiche} jour(s) / {prodFichesData.summary.daysInPeriod}</p></div>
                    <div className="rounded-tile border border-green-200 bg-green-50/50 p-4"><p className="text-xs font-medium text-green-700">Conforme</p><p className="mt-1 text-lg font-bold text-green-800">{prodFichesData.summary.conform}</p></div>
                    <div className="rounded-tile border border-red-200 bg-red-50/50 p-4"><p className="text-xs font-medium text-red-700">Rejete</p><p className="mt-1 text-lg font-bold text-red-800">{prodFichesData.summary.rejected}</p></div>
                    <div className="rounded-tile border border-blue-200 bg-blue-50/50 p-4"><p className="text-xs font-medium text-blue-700">Total produit</p><p className="mt-1 text-lg font-bold text-blue-800">{prodFichesData.summary.produced}</p></div>
                    <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Produits / lots</p><p className="mt-1 text-lg font-bold text-adm-ink">{prodFichesData.summary.lots}</p></div>
                    <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Periode</p><p className="mt-1 text-sm font-bold text-adm-ink">{prodFichesData.periodLabel}</p></div>
                    <KpiCard label="Taux de conformite" value={`${conformRate} %`} hint={`conforme / produit`} />
                  </div>

                  <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                    <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Evolution production (fiches) / jour</h2>
                    <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={prodFichesData.byDay}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" minTickGap={8} interval="preserveStartEnd" /><YAxis {...ax} /><Tooltip {...tt} /><Legend /><Bar dataKey="conform" name="Conforme" fill="var(--chart-secondary)" radius={[6, 6, 0, 0]} /><Bar dataKey="rejected" name="Rejete" fill="#ef4444" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
                  </section>

                  {prodFichesData.byProduct.length > 0 && (
                    <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                      <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Production par produit</h2>
                      <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-xs sm:text-sm"><thead className="bg-adm-head"><tr><th className="px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Produit</th><th className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Lots</th><th className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Produit</th><th className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Rejete</th><th className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Conforme</th></tr></thead><tbody className="divide-y divide-adm-line">{prodFichesData.byProduct.map((p) => <tr key={p.product}><td className="px-2 py-2 sm:px-4 sm:py-2 font-medium">{p.product}</td><td className="px-2 py-2 sm:px-4 sm:py-2 text-right">{p.lots}</td><td className="px-2 py-2 sm:px-4 sm:py-2 text-right">{p.produced}</td><td className="px-2 py-2 sm:px-4 sm:py-2 text-right text-red-700">{p.rejected}</td><td className="px-2 py-2 sm:px-4 sm:py-2 text-right font-semibold text-green-700">{p.conform}</td></tr>)}</tbody></table></div>
                    </section>
                  )}

                  <section className="space-y-3 sm:space-y-4">
                    <h2 className="text-xs sm:text-sm font-semibold text-adm-ink">Programmes de production / jour</h2>
                    {prodFichesData.programs.map((p) => (
                      <div key={p.date} className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div>
                            <p className="font-semibold text-adm-ink">{new Date(p.date).toLocaleDateString("fr-FR", { weekday: "long", day: "2-digit", month: "long", year: "numeric" })}</p>
                            <p className="text-xs text-adm-muted">{p.sheetNumber ? `Fiche ${p.sheetNumber}` : "Aucune fiche"}{p.status ? ` · ${p.status}` : ""}</p>
                          </div>
                          {p.sheetNumber ? (
                            <div className="text-xs sm:text-sm text-adm-ink/85"><span className="font-semibold text-green-700">Conforme {p.totals.conform}</span> · <span className="text-red-700">Rejete {p.totals.rejected}</span> · Produit {p.totals.produced}</div>
                          ) : (
                            <span className="rounded-full bg-adm-head px-2 py-0.5 text-xs font-semibold text-adm-muted">Jour sans fiche</span>
                          )}
                        </div>
                        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 text-xs sm:text-sm">
                          <div className="rounded-lg bg-adm-head p-3"><p className="text-xs font-semibold uppercase text-adm-muted">Responsable</p><p className="mt-1 font-medium">{p.manager || "-"}</p><p className="text-adm-muted">Controle qualite: {p.qualityControl || "-"}</p></div>
                          <div className="rounded-lg bg-adm-head p-3"><p className="text-xs font-semibold uppercase text-adm-muted">Equipe</p><p className="mt-1">{p.team.length ? p.team.join(", ") : (p.shifts || "-")}</p>{p.shifts && <p className="text-adm-muted">Quart(s): {p.shifts}</p>}</div>
                          <div className="rounded-lg bg-adm-head p-3"><p className="text-xs font-semibold uppercase text-adm-muted">Consommables</p><p className="mt-1">Emballages: {p.consommables.emptyPackaging ?? "-"} · Eau: {p.consommables.waterM3 ?? "-"} m3</p><p>Elec.: {p.consommables.electricityKwh ?? "-"} kWh · Groupe: {p.consommables.generatorLiters ?? "-"} L</p><p className="text-adm-muted">Arrets: {p.consommables.outageMinutes ?? "-"} min · Pannes: {p.consommables.machineDowntimeMinutes ?? "-"} min</p></div>
                          <div className="rounded-lg bg-adm-head p-3"><p className="text-xs font-semibold uppercase text-adm-muted">Incidents / lots</p><p className="mt-1">{p.incidents || "Aucun incident"}</p><p className="text-adm-muted">Lignes/lots: {p.totals.lines}</p></div>
                        </div>
                        {p.lines.length > 0 ? (
                          <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[720px] text-xs sm:text-sm"><thead className="bg-adm-head"><tr><th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Produit</th><th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Quart / Machine</th><th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Equipe</th><th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Produit</th><th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Rejete</th><th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Conforme</th><th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Qualite</th></tr></thead><tbody className="divide-y divide-adm-line">{p.lines.map((l, i) => <tr key={l.id || i}><td className="px-2 py-2"><p className="font-medium">{l.productName}</p><p className="text-xs text-adm-muted">{l.productCode || "-"}{l.unit ? ` · ${l.unit}` : ""}</p></td><td className="px-2 py-2">{[l.shift, l.machine].filter(Boolean).join(" / ") || "-"}{(l.startTime || l.endTime) ? <p className="text-xs text-adm-muted">{l.startTime || "?"} - {l.endTime || "?"}</p> : null}</td><td className="px-2 py-2">{l.operator || "-"}</td><td className="px-2 py-2 text-right">{l.producedQty}</td><td className="px-2 py-2 text-right text-red-700">{l.rejectedQty}</td><td className="px-2 py-2 text-right font-semibold text-green-700">{l.conformQty}</td><td className="px-2 py-2">{l.qualityStatus || "-"}{l.notes ? <p className="text-xs text-adm-muted">{l.notes}</p> : null}</td></tr>)}</tbody></table></div>
                        ) : (
                          <p className="mt-3 text-xs sm:text-sm text-adm-muted">Aucun lot/produit renseigne pour ce jour.</p>
                        )}
                      </div>
                    ))}
                  </section>
                </>
              )}

              <div className="space-y-4 sm:space-y-6 pt-2 border-t border-adm-line">
                <h2 className="text-sm font-semibold text-adm-ink">Mouvements de stock (production)</h2>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Total produit ({data?.periodLabel ?? "Mois"})</p><p className="mt-1 text-lg font-bold text-adm-ink">{data?.productionSummary?.totalProduced ?? 0}</p></div>
                  <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Ordres</p><p className="mt-1 text-lg font-bold text-adm-ink">{data?.productionSummary?.productionCount ?? 0}</p></div>
                  <div className="rounded-tile border border-blue-200 bg-blue-50/50 p-4"><p className="text-xs font-medium text-blue-700">Entrees stock</p><p className="mt-1 text-lg font-bold text-blue-800">{data?.productionSummary?.totalIn ?? 0}</p></div>
                  <div className="rounded-tile border border-red-200 bg-red-50/50 p-4"><p className="text-xs font-medium text-red-700">Pertes</p><p className="mt-1 text-lg font-bold text-red-800">{data?.productionSummary?.totalLoss ?? 0}</p></div>
                  <KpiCard label="Ajustements sortants" value={data?.productionSummary?.totalAdjustOut ?? 0} />
                </div>
                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Production stock / jour</h2>
                  <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={data?.productionByDay ?? []}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" minTickGap={8} interval="preserveStartEnd" /><YAxis {...ax} /><Tooltip {...tt} /><Bar dataKey="quantity" fill="var(--chart-secondary)" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer></div>
                </section>
                <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                  <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Derniers mouvements production</h2>
                  <div className="space-y-2 max-h-80 overflow-y-auto">{(data?.productionMovements ?? []).map((m) => <div key={m.id} className="flex items-center justify-between rounded-lg bg-adm-head px-2 py-2 sm:px-4 sm:py-2.5 text-xs sm:text-sm"><div className="min-w-0"><p className="truncate font-medium">{m.productName} ({m.format})</p><p className="text-xs text-adm-muted">{m.reason || "-"}</p></div><div className="flex items-center gap-2 sm:gap-3"><span className="font-bold">+{m.quantity}</span><span className="text-xs text-adm-muted">{new Date(m.createdAt).toLocaleDateString("fr-FR")}</span></div></div>)}</div>
                </section>
              </div>
            </div>
          )}

          {tab === "chambres-froides" && (
            <div className="space-y-4 sm:space-y-6">
              {coldRoomError ? (
                <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{coldRoomError}</div>
              ) : !coldRoomData || coldRoomLoading ? (
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-8 text-center text-xs sm:text-sm text-adm-muted">Chargement des sorties chambres froides...</div>
              ) : coldRoomData.mode === "day" ? (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Chambres</p><p className="mt-1 text-lg font-bold text-adm-ink">{coldRoomData.data.rooms.length}</p></div>
                    <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Bons de sortie</p><p className="mt-1 text-lg font-bold text-adm-ink">{coldRoomData.data.exits.length}</p></div>
                    <div className="rounded-tile border border-blue-200 bg-blue-50/50 p-4"><p className="text-xs font-medium text-blue-700">Quantite sortie</p><p className="mt-1 text-lg font-bold text-blue-800">{coldRoomData.data.exits.reduce((total, exit) => total + exit.quantity, 0)}</p></div>
                    <div className="rounded-tile border border-yellow-200 bg-yellow-50/50 p-4"><p className="text-xs font-medium text-yellow-700">Ecart site</p><p className="mt-1 text-lg font-bold text-yellow-800">{coldRoomData.data.comparison.reduce((total, row) => total + row.gap, 0)}</p></div>
                  </div>
                  <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                    <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Sorties du {new Date(`${coldRoomData.data.date}T12:00:00`).toLocaleDateString("fr-FR")}</h2>
                    {coldRoomData.data.exits.length === 0 ? (
                      <p className="text-xs sm:text-sm text-adm-muted">Aucune sortie enregistree pour cette journee.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full min-w-[900px] text-xs sm:text-sm">
                          <thead className="bg-adm-head"><tr>
                            <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Bon</th>
                            <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Heure</th>
                            <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Chambre</th>
                            <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Produit</th>
                            <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Format</th>
                            <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Lot</th>
                            <th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Quantite</th>
                            <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Motif</th>
                            <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Destination</th>
                            <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Magasinier</th>
                          </tr></thead>
                          <tbody className="divide-y divide-adm-line">
                            {coldRoomData.data.exits.map((exit) => (
                              <tr key={exit.id}>
                                <td className="px-2 py-2 font-mono text-xs font-semibold text-adm-accent">{exit.voucherNumber}</td>
                                <td className="px-2 py-2">{exit.time}</td>
                                <td className="px-2 py-2">{exit.coldRoom.code}</td>
                                <td className="px-2 py-2 font-medium">{exit.product}</td>
                                <td className="px-2 py-2 text-adm-muted">{exit.format}</td>
                                <td className="px-2 py-2 font-mono text-xs">{exit.lotNumber || "-"}</td>
                                <td className="px-2 py-2 text-right font-semibold">{exit.quantity} {exit.unit}</td>
                                <td className="px-2 py-2">{exit.reason}</td>
                                <td className="px-2 py-2 text-adm-muted">{exit.destination || "-"}</td>
                                <td className="px-2 py-2 text-adm-muted">{exit.storekeeper || "-"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                  <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                    <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Rapprochement avec le site</h2>
                    <div className="overflow-x-auto">
                      <table className="w-full min-w-[760px] text-xs sm:text-sm">
                        <thead className="bg-adm-head"><tr>
                          <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Produit</th>
                          <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Format</th>
                          <th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Enregistre</th>
                          <th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Ventes</th>
                          <th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Transferts</th>
                          <th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Autres</th>
                          <th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Site</th>
                          <th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Ecart</th>
                        </tr></thead>
                        <tbody className="divide-y divide-adm-line">
                          {coldRoomData.data.comparison.map((row) => (
                            <tr key={row.variantId}>
                              <td className="px-2 py-2 font-medium">{row.product}</td>
                              <td className="px-2 py-2 text-adm-muted">{row.format}</td>
                              <td className="px-2 py-2 text-right">{row.registered} {row.unit}</td>
                              <td className="px-2 py-2 text-right">{row.sold}</td>
                              <td className="px-2 py-2 text-right">{row.transfers}</td>
                              <td className="px-2 py-2 text-right">{row.other}</td>
                              <td className="px-2 py-2 text-right">{row.siteTotal}</td>
                              <td className={`px-2 py-2 text-right font-semibold ${row.gap === 0 ? "text-adm-muted" : "text-red-600"}`}>{row.gap > 0 ? "+" : ""}{row.gap}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Chambres</p><p className="mt-1 text-lg font-bold text-adm-ink">{coldRoomData.data.rooms.length}</p></div>
                    <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Jours avec sorties</p><p className="mt-1 text-lg font-bold text-adm-ink">{coldRoomData.data.report.length}</p></div>
                    <div className="rounded-tile border border-blue-200 bg-blue-50/50 p-4"><p className="text-xs font-medium text-blue-700">Quantite sortie</p><p className="mt-1 text-lg font-bold text-blue-800">{coldRoomData.data.report.reduce((total, day) => total + day.rows.reduce((sum, row) => sum + row.total, 0), 0)}</p></div>
                    <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Mois</p><p className="mt-1 text-lg font-bold text-adm-ink">{coldRoomData.data.month}</p></div>
                  </div>
                  <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                    <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Sorties par jour et par chambre</h2>
                    {coldRoomData.data.report.length === 0 ? (
                      <p className="text-xs sm:text-sm text-adm-muted">Aucune sortie enregistree pour ce mois.</p>
                    ) : (
                      <div className="overflow-x-auto max-h-[520px]">
                        <table className="w-full min-w-[860px] text-xs sm:text-sm">
                          <thead className="sticky top-0 bg-adm-head"><tr>
                            <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Date</th>
                            <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Produit</th>
                            <th className="px-2 py-2 text-left text-xs font-semibold uppercase text-adm-muted">Format</th>
                            {coldRoomData.data.rooms.map((room) => <th key={room.id} className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">{room.code}</th>)}
                            <th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Total</th>
                            <th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Ventes</th>
                            <th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Transferts</th>
                            <th className="px-2 py-2 text-right text-xs font-semibold uppercase text-adm-muted">Autres</th>
                          </tr></thead>
                          <tbody className="divide-y divide-adm-line">
                            {coldRoomData.data.report.flatMap((day) => day.rows.map((row) => (
                              <tr key={`${day.date}-${row.variantId}`}>
                                <td className="px-2 py-2">{new Date(`${day.date}T12:00:00`).toLocaleDateString("fr-FR")}</td>
                                <td className="px-2 py-2 font-medium">{row.product}</td>
                                <td className="px-2 py-2 text-adm-muted">{row.format}</td>
                                {coldRoomData.data.rooms.map((room) => <td key={room.id} className="px-2 py-2 text-right">{row.byRoom[room.code] ?? 0}</td>)}
                                <td className="px-2 py-2 text-right font-semibold">{row.total} {row.unit}</td>
                                <td className="px-2 py-2 text-right">{row.site.sold}</td>
                                <td className="px-2 py-2 text-right">{row.site.transfers}</td>
                                <td className="px-2 py-2 text-right">{row.site.other}</td>
                              </tr>
                            )))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </section>
                </>
              )}
            </div>
          )}

          {tab === "lots" && (
            <div className="space-y-4 sm:space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Total lots</p><p className="mt-1 text-lg font-bold text-adm-ink">{data?.lotSummary?.totalLots ?? 0}</p></div>
                <div className="rounded-tile border border-green-200 bg-green-50/50 p-4"><p className="text-xs font-medium text-green-700">Lots actifs</p><p className="mt-1 text-lg font-bold text-green-800">{data?.lotSummary?.activeLots ?? 0}</p></div>
                <div className="rounded-tile border border-blue-200 bg-blue-50/50 p-4"><p className="text-xs font-medium text-blue-700">Total produit</p><p className="mt-1 text-lg font-bold text-blue-800">{data?.lotSummary?.totalProduced ?? 0}</p></div>
                <div className="rounded-tile border border-orange-200 bg-orange-50/50 p-4"><p className="text-xs font-medium text-orange-700">Stock restant</p><p className="mt-1 text-lg font-bold text-orange-800">{data?.lotSummary?.totalRemaining ?? 0}</p></div>
                <KpiCard label="Valeur du stock restant" value={formatPrice(lotsValue)} />
                <KpiCard label="Expirent < 30 j" value={lotsExpiring} tone={lotsExpiring > 0 ? "warn" : undefined} />
              </div>
              <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Tous les lots</h2>
                <div className="overflow-x-auto max-h-96">                <table className="w-full min-w-[520px] text-xs sm:text-sm"><thead className="sticky top-0 bg-adm-head"><tr>
                  <th className="px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Numero</th>
                  <th className="px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Produit</th>
                  <th className="hidden sm:table-cell px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Produit (qte)</th>
                  <th className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Restant</th>
                  <th className="px-2 py-2 sm:px-4 sm:py-2 text-center text-xs font-semibold uppercase text-adm-muted">Statut</th>
                  <th className="hidden md:table-cell px-2 py-2 sm:px-4 sm:py-2 text-center text-xs font-semibold uppercase text-adm-muted">Allocations</th>
                  <th className="hidden md:table-cell px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Production</th>
                  <th className="hidden md:table-cell px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Expiration</th>
                </tr></thead><tbody className="divide-y divide-adm-line">{(data?.lots ?? []).map((l) => <tr key={l.id}>
                  <td className="px-2 py-2 sm:px-4 sm:py-2 font-mono text-xs font-semibold text-adm-accent">{l.lotNumber}</td>
                  <td className="px-2 py-2 sm:px-4 sm:py-2">{l.productName}</td>
                  <td className="hidden sm:table-cell px-2 py-2 sm:px-4 sm:py-2 text-right">{l.initialQuantity}</td>
                  <td className={`px-2 py-2 sm:px-4 sm:py-2 text-right font-bold ${l.remainingQuantity === 0 ? "text-adm-muted/70" : ""}`}>{l.remainingQuantity}</td>
                  <td className="px-2 py-2 sm:px-4 sm:py-2 text-center"><span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${l.status === "ACTIVE" ? "bg-green-100 text-green-700" : l.status === "EXPIRED" ? "bg-red-100 text-red-700" : "bg-adm-head text-adm-muted"}`}>{LOT_STATUS[l.status] ?? l.status}</span></td>
                  <td className="hidden md:table-cell px-2 py-2 sm:px-4 sm:py-2 text-center text-adm-muted">{l.allocationCount}</td>
                  <td className="hidden md:table-cell px-2 py-2 sm:px-4 sm:py-2 text-adm-muted">{new Date(l.productionDate).toLocaleDateString("fr-FR")}</td>
                  <td className="hidden md:table-cell px-2 py-2 sm:px-4 sm:py-2 text-adm-muted">{l.expiryDate ? new Date(l.expiryDate).toLocaleDateString("fr-FR") : "-"}</td>
                </tr>)}</tbody></table></div>
              </section>
            </div>
          )}

          {tab === "caisse" && (
            <div className="space-y-4 sm:space-y-6">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Sessions</p><p className="mt-1 text-lg font-bold text-adm-ink">{data?.cashSessionsSummary?.totalSessions ?? 0}</p></div>
                <div className="rounded-tile border border-green-200 bg-green-50/50 p-4"><p className="text-xs font-medium text-green-700">Ouvertes</p><p className="mt-1 text-lg font-bold text-green-800">{data?.cashSessionsSummary?.openSessions ?? 0}</p></div>
                <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Fermees</p><p className="mt-1 text-lg font-bold text-adm-ink">{data?.cashSessionsSummary?.closedSessions ?? 0}</p></div>
                <div className="rounded-tile border border-blue-200 bg-blue-50/50 p-4"><p className="text-xs font-medium text-blue-700">Solde total</p><p className="mt-1 text-lg font-bold text-blue-800">{formatPrice(data?.cashSessionsSummary?.totalOpening ?? 0)}</p></div>
                <KpiCard label="Cloture totale" value={formatPrice(data?.cashSessionsSummary?.totalClosing ?? 0)} />
                <KpiCard label="Attendu (jour)" value={formatPrice(s?.cashExpected ?? 0)} hint="encaissement espèces attendu" />
                <KpiCard label="Ecart" value={formatPrice(cashGapTotal)} tone={cashGapTotal !== 0 ? "warn" : undefined} hint="cloture - ouverture (jours fermes)" />
              </div>
              <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Sessions / jour</h2>
                <div className="h-72"><ResponsiveContainer width="100%" height="100%"><BarChart data={data?.cashSessionsByDay ?? []}><CartesianGrid strokeDasharray="3 3" stroke="var(--border)" /><XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" minTickGap={8} interval="preserveStartEnd" /><YAxis {...ax} /><Tooltip {...tt} /><Bar dataKey="sessions" fill="var(--chart-primary)" radius={[6, 6, 0, 0]} name="Sessions" /></BarChart></ResponsiveContainer></div>
              </section>
              <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
                <h2 className="mb-4 text-xs sm:text-sm font-semibold text-adm-ink">Recapitulatif</h2>
                <div className="overflow-x-auto max-h-80"><table className="w-full text-xs sm:text-sm"><thead className="sticky top-0 bg-adm-head"><tr><th className="px-2 py-2 sm:px-4 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Date</th><th className="hidden sm:table-cell px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Sessions</th><th className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Ouverture</th><th className="hidden sm:table-cell px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Cloture</th><th className="px-2 py-2 sm:px-4 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Ecart</th></tr></thead><tbody className="divide-y divide-adm-line">{(data?.cashSessionsByDay ?? []).map((d) => <tr key={d.date}><td className="px-2 py-2 sm:px-4 sm:py-2">{d.name}</td><td className="hidden sm:table-cell px-2 py-2 sm:px-4 sm:py-2 text-right">{d.sessions}</td><td className="px-2 py-2 sm:px-4 sm:py-2 text-right">{formatPrice(d.openingTotal)}</td><td className="hidden sm:table-cell px-2 py-2 sm:px-4 sm:py-2 text-right">{d.closingTotal !== null ? formatPrice(d.closingTotal) : "-"}</td><td className={`px-2 py-2 sm:px-4 sm:py-2 text-right font-bold ${d.gap === null || d.gap === 0 ? "" : d.gap > 0 ? "text-blue-600" : "text-red-600"}`}>{d.gap !== null ? (d.gap > 0 ? "+" : "") + formatPrice(d.gap) : "-"}</td></tr>)}</tbody></table></div>
              </section>
            </div>
          )}
        </>
      )}
    </div>
  )
}
