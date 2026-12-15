"use client"

import { useDeferredValue, useEffect, useMemo, useState } from "react"
import { useSession } from "next-auth/react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { isCommercialManager, isCommercialRole, isProductionRole } from "@/lib/permissions"
import { RECEIPT_METHOD_LABEL } from "@/lib/payment-methods"
import {
  AlertCircle,
  ArrowRight,
  BarChart3,
  Boxes,
  CheckCircle2,
  ChevronDown,
  Clock,
  CircleDollarSign,
  ClipboardList,
  Factory,
  MapPin,
  Package,
  Plus,
  Search,
  ShoppingCart,
  Truck,
} from "lucide-react"
import { LotsSituationCards } from "@/components/admin/lots-situation-cards"
import { formatPrice } from "@/lib/utils"
import { LOW_STOCK_THRESHOLD } from "@/lib/stock-threshold"
import { pollEconomically } from "@/lib/polling"

interface ReportData {
  summary: { todayRevenue: number; todayOrders: number; todayOrdersDelivered: number; stockUnits: number; deliveriesInProgress: number; lowStock: number; pendingReservations: number; totalReservations: number; totalDeliveries: number; deliveredToday: number; todayDeliveries: number; todayReservations: number; todayReservationsPending: number; cashExpected: number; revenue7: number; revenue30: number; orders7: number; orders30: number; avgOrder: number; topProduct: string; todayInDelivery: number; todayConfirmed: number; todayItems: number; yesterdayItems: number; todayProducts: { name: string; quantity: number; revenue: number }[]; todayWaiting?: number; todaySalesByCashier?: { id: string | null; name: string; sales: number; items: number; revenue: number; byMethod: Record<string, number> }[] }
  daily: { name: string; revenu: number; commandes: number }[]
  salesByDay: { name: string; revenu: number; commandes: number }[]
  paymentBreakdown: { method: string; total: number; count: number }[]
  paymentBreakdown30: { method: string; total: number; count: number }[]
  topProducts: { name: string; quantity: number; revenue: number }[]
  trendDays: { label: string; commandes: number; montant: number }[]
  trendWeeks: { label: string; range?: string; commandes: number; montant: number; details: { orderNumber: string; customerName: string; total: number; paymentMethod: string }[] }[]
  trendMonths: { label: string; commandes: number; montant: number }[]
  ordersByStatus: { status: string; count: number; total: number }[]
  reservationsByStatus: { pending: number; confirmed: number; cancelled: number; total: number }
  reservations: { id: string; client: string; type: string; date: string; heure: string; status: string }[]
  weeklyCommandes: { name: string; date: string; commandes: number; montant: number; details: { orderNumber: string; customerName: string; total: number; paymentMethod: string }[] }[]
  weeklyPrecommandes: { name: string; date: string; precommandes: number }[]
  weeklyLivraisons: { name: string; date: string; livraisons: number; livrees: number; details: { orderNumber: string; customer: string; status: string; address: string }[] }[]
  stockAlerts: { variantId: string; productName: string; format: string; stock: number; categoryName: string }[]
  periodLabel: string
  weekOffset: number
  weekStart: string
  weekEnd: string
  livraisonWeekStart: string
  livraisonWeekEnd: string
}

interface Order {
  id: string; orderNumber: string; customerName: string; status: string; total: number;
  createdAt: string; source: string; paymentMethod: string; paymentStatus: string;
  pointOfSaleId: string | null; pointOfSale?: { name: string } | null;
  userId?: string | null; userName?: string | null;
  /** caissière à qui la commande a été transmise (c'est elle qui l'encaisse) */
  cashierId?: string | null; cashierName?: string | null;
  items: { name: string; format: string; quantity: number; price: number; total: number }[]
}

/**
 * Qui a encaissé : la caissière à qui la commande a été transmise ; pour une vente faite directement en caisse,
 * l'auteur de la vente. Qui a créé : l'auteur de la commande (opérateur, commercial, caissière).
 */
function cashierOf(order: Order): string | null {
  return order.cashierName ?? (order.source === "CAISSE" ? order.userName ?? null : null)
}

interface Reservation { id: string; client: string; type: string; date: string; heure: string; status: string; source: string }

const sourceLabels: Record<string, { label: string; className: string }> = {
  WEB: { label: "En ligne", className: "bg-teal-100 text-teal-700" },
  OPERATOR: { label: "Opérateur", className: "bg-violet-100 text-violet-700" },
}

/** Jour du navigateur (Brazzaville sur les postes de LCG), au format AAAA-MM-JJ : sert au lien « commandes du jour ». */
function todayKey(): string {
  return new Date().toLocaleDateString("fr-CA")
}

/** La commande a-t-elle été passée aujourd'hui ? */
function isToday(iso: string): boolean {
  return new Date(iso).toDateString() === new Date().toDateString()
}

/** Commande en attente : ni annulée, ni payée, ni partie en livraison (même règle que le chiffre d'affaires). */
function isWaiting(order: { status: string; paymentStatus: string }): boolean {
  return order.status !== "CANCELLED" && order.paymentStatus !== "PAID" && order.status !== "OUT_FOR_DELIVERY" && order.status !== "DELIVERED"
}

function formatSaleTime(iso: string): string {
  const d = new Date(iso)
  if (d.toDateString() === new Date().toDateString()) {
    return d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })
  }
  return d.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" })
}

const roleLabels: Record<string, string> = {
  ADMIN: "Administrateur",
  STOCK_MANAGER: "Gestionnaire de stock",
  DELIVERY_AGENT: "Agent de livraison",
  CUSTOMER: "Client",
}

const SALES_PER_PAGE = 6
const TREND_PER_PAGE = 4

export default function DashboardPage() {
  const { data: session } = useSession()
  const [report, setReport] = useState<ReportData | null>(null)
  const [orders, setOrders] = useState<Order[]>([])
  const [reservations, setReservations] = useState<Reservation[]>([])
  const [loading, setLoading] = useState(true)
  const [trendMode, setTrendMode] = useState<"jour" | "semaine" | "mois">("semaine")
  const [saleClient, setSaleClient] = useState("")
  const [saleDate, setSaleDate] = useState("")
  const [saleUserId, setSaleUserId] = useState("")
  const [salesPage, setSalesPage] = useState(1)
  const [trendClient, setTrendClient] = useState("")
  const [trendDate, setTrendDate] = useState("")
  const [trendUserId, setTrendUserId] = useState("")
  const [trendPage, setTrendPage] = useState(1)
  const [realTimeScope,setRealTimeScope]=useState("formats")
  const [realTimeFormats,setRealTimeFormats]=useState<any[]>([])
  const [realTimeCommandees,setRealTimeCommandees]=useState<any[]>([])
  const [realTimeVendeurs,setRealTimeVendeurs]=useState<any[]>([])
  const [realTimeOperateurs,setRealTimeOperateurs]=useState<any[]>([])
  const [realTimeLoading,setRealTimeLoading]=useState(false)
  const [realTimePage, setRealTimePage] = useState(1)
  const RT_PER_PAGE = 5 as const

  const [teamUsers, setTeamUsers] = useState<{ id: string; name: string }[]>([])
  const deferredTrendClient = useDeferredValue(trendClient.trim())

  useEffect(() => {
    if (session?.user?.role !== "ADMIN") return
    const controller = new AbortController()
    fetch("/api/users", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => { if (Array.isArray(data)) setTeamUsers(data.map((u: { id: string; name: string }) => ({ id: u.id, name: u.name }))) })
      .catch(() => {})
    return () => { controller.abort() }
  }, [session?.user?.role])

  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      try {
        const trendQuery = new URLSearchParams()
        if (deferredTrendClient) trendQuery.set("client", deferredTrendClient)
        if (trendDate) trendQuery.set("date", trendDate)
        if (session?.user?.role === "ADMIN" && trendUserId) trendQuery.set("userId", trendUserId)
        const trendUrl = trendQuery.toString() ? `/api/reports?${trendQuery.toString()}` : "/api/reports"
        const [reportRes, ordersRes, reservationsRes] = await Promise.all([
          fetch(trendUrl, { signal: controller.signal }),
          fetch("/api/orders", { signal: controller.signal }),
          fetch("/api/reservations", { signal: controller.signal }),
        ])
        if (reportRes.ok) setReport(await reportRes.json())
        if (ordersRes.ok) setOrders(await ordersRes.json())
        if (reservationsRes.ok) setReservations(await reservationsRes.json())
      } catch (error) {
        if (!controller.signal.aborted) console.error("Erreur dashboard:", error)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void init()
    // Trois listes complètes à chaque relecture : une fois par minute, et seulement onglet visible
    const stopPolling = pollEconomically(() => { void init() }, 60000)
    return () => { controller.abort(); stopPolling() }
  }, [deferredTrendClient, trendDate, trendUserId, session?.user?.role])
  const loadRealTime = async (signal?: AbortSignal) => {
    try {
      setRealTimeLoading(true)
      const [ordersRes, salesRes] = await Promise.all([
        fetch('/api/orders?limit=1000', { signal }),
        fetch('/api/sales?limit=1000', { signal }),
      ])
      const orders = ordersRes.ok ? await ordersRes.json() : []
      const sales = salesRes.ok ? await salesRes.json() : []
      const ords = Array.isArray(orders) ? orders : (orders?.orders || [])
      const aggFormats = new Map<string, any>()
      for (const o of ords) {
        for (const it of (o.items||[])) {
          const key = String(it.format||'')
          const a = aggFormats.get(key)||{format:key,count:0,qty:0,total:0}
          a.count++; a.qty+=Number(it.quantity||0); a.total+=Number(it.total||0)
          aggFormats.set(key,a)
        }
      }
      setRealTimeFormats(Array.from(aggFormats.values()) as unknown as any[])
      setRealTimeCommandees(ords.slice(0,200))
      const aggV = new Map<string, any>()
      for (const o of ords) {
        const key = o.userId || o.userName || 'unknown'
        const a = aggV.get(key)||{key,name:o.userName||o.userId||'Vendeur inconnu',count:0,qty:0,total:0}
        a.count++; a.total+=Number(o.total||0); a.qty+=(o.items||[]) .reduce((s:any,i:any)=>s+Number(i.quantity||0),0)
        aggV.set(key,a)
      }
      setRealTimeVendeurs(Array.from(aggV.values()))
      const aggO = new Map<string, any>()
      for (const o of ords) {
        const key = o.openedById || o.userId || 'unknown'
        const a = aggO.get(key)||{key,name:o.openedByName||o.userName||'Opérateur inconnu',count:0,qty:0,total:0}
        a.count++; a.total+=Number(o.total||0); a.qty+=(o.items||[]) .reduce((s:any,i:any)=>s+Number(i.quantity||0),0)
        aggO.set(key,a)
      }
      setRealTimeOperateurs(Array.from(aggO.values()))
    } finally {
      setRealTimeLoading(false)
    }
  }

  useEffect(() => {
    const c = new AbortController()
    // requête annulée (changement de page, relecture) : rien à signaler ; sinon on garde la trace
    const onError = (error: unknown) => { if (!c.signal.aborted) console.error("Erreur ventes en temps réel:", error) }
    loadRealTime(c.signal).catch(onError)
    // 2 × 1000 lignes à chaque relecture : toutes les 2 minutes, onglet visible seulement
    const stopPolling = pollEconomically(() => { loadRealTime(c.signal).catch(onError) }, 120000)
    return ()=>{c.abort(); stopPolling()}
  }, [])

  const role = session?.user?.role
  const isAdmin = role === "ADMIN"
  // Commerciaux « terrain » : leur tableau de bord est le tableau de bord commercial (leurs clients,
  // devis, objectif, créances) — demande du 2026-10-16 ; on les y conduit. Le RESPONSABLE_COMMERCIAL
  // reste sur ce tableau de bord général des ventes (demande du 2026-12-09).
  const router = useRouter()
  useEffect(() => {
    if (isCommercialRole(role) && !isCommercialManager(role)) router.replace("/admin/commercial")
    // Profil « PRODUCTION ET QUALITE » : son tableau de bord est le tableau de bord production.
    else if (isProductionRole(role)) router.replace("/admin/tableau-production")
  }, [role, router])
  const userPermissions = session?.user?.permissions ?? []
  const visibleModules = isAdmin ? [] : userPermissions.filter((p) => p.canView).map((p) => p.module)

  const summary = report?.summary
  // Articles du jour : détail par produit des articles vendus aujourd'hui
  const todayArticles = summary?.todayProducts ?? []

  // Commandes en attente DU JOUR (demande du 2026-10-16) : passées aujourd'hui, ni payées ni livrées,
  // les plus récentes d'abord
  const pendingOrders = useMemo(
    () => orders
      .filter((order) => isToday(order.createdAt) && isWaiting(order))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [orders]
  )
  const todayOrdersHref = `/admin/commandes?jour=${todayKey()}`

  // Suppression d'une commande en attente : administrateur seulement ; le serveur refuse toute commande
  // qui a déjà engagé quelque chose (paiement, ticket, stock) et propose de l'annuler.
  const [deleting, setDeleting] = useState<string | null>(null)
  // section « Commandes en attente du jour » : pliée par défaut (demande du 2026-10-16)
  const [pendingOpen, setPendingOpen] = useState(false)
  const [pendingNotice, setPendingNotice] = useState<{ ok: boolean; text: string } | null>(null)
  // section « Dernières ventes » : le retrait d'un ticket de caisse rend le stock sorti et sort la vente des totaux
  const [saleNotice, setSaleNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const deleteOrder = async (order: Order) => {
    if (deleting || !window.confirm(`Supprimer définitivement la commande ${order.orderNumber} (${order.customerName || "client"}, ${formatPrice(order.total)}) ?`)) return
    setDeleting(order.id)
    setPendingNotice(null)
    try {
      const res = await fetch(`/api/orders/${order.id}`, { method: "DELETE" })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setPendingNotice({ ok: false, text: data?.error || "Suppression impossible" })
        return
      }
      setOrders((current) => current.filter((o) => o.id !== order.id))
      setPendingNotice({ ok: true, text: `Commande ${order.orderNumber} supprimée.` })
    } catch {
      setPendingNotice({ ok: false, text: "Connexion au serveur impossible : rien n'a été supprimé" })
    } finally {
      setDeleting(null)
    }
  }

  // Suppression d'un ticket de caisse depuis « Dernières ventes » : administrateur seulement ; le serveur
  // rend le stock réellement sorti et la vente quitte les totaux du jour.
  const deleteSale = async (order: Order) => {
    if (deleting || !window.confirm(`Supprimer le ticket ${order.orderNumber} (${order.customerName || "Client"}, ${formatPrice(order.total)}) ?\n\nLe stock vendu sera rendu et la vente quittera les totaux de la journée.`)) return
    setDeleting(order.id)
    setSaleNotice(null)
    try {
      const res = await fetch(`/api/orders/${order.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ restoreStock: true }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setSaleNotice({ ok: false, text: data?.error || "Suppression impossible" })
        return
      }
      setOrders((current) => current.filter((o) => o.id !== order.id))
      setSaleNotice({ ok: true, text: `Ticket ${order.orderNumber} supprimé${data?.restoredStock ? " · stock rendu" : ""}.` })
    } catch {
      setSaleNotice({ ok: false, text: "Connexion au serveur impossible : rien n'a été supprimé" })
    } finally {
      setDeleting(null)
    }
  }

  // Situation complète du jour : ventes, commandes, articles, attente, livraisons
  const soldToday = summary?.todayOrdersDelivered ?? 0
  const stats: { label: string; value: string; detail: string; icon: typeof Clock; tone: string; href?: string; hrefLabel?: string }[] = [
    { label: "Ventes du jour", value: formatPrice(summary?.todayRevenue ?? 0), detail: `Chiffre d'affaires de ${soldToday} commande${soldToday > 1 ? "s" : ""} payée${soldToday > 1 ? "s" : ""} ou livrée${soldToday > 1 ? "s" : ""}`, icon: CircleDollarSign, tone: "bg-lime-highlight text-adm-ink" },
    { label: "Commandes du jour", value: String(summary?.todayOrders ?? 0), detail: `${soldToday} vendue${soldToday > 1 ? "s" : ""} · ${summary?.todayWaiting ?? pendingOrders.length} en attente`, icon: ShoppingCart, tone: "text-adm-accent bg-primary/10" },
    { label: "Articles vendus", value: String(summary?.todayItems ?? 0), detail: `Payés ou livrés · hier : ${summary?.yesterdayItems ?? 0}`, icon: Boxes, tone: "text-green-600 bg-green-100" },
    { label: "Commandes en attente", value: String(pendingOrders.length), detail: pendingOrders.length > 0 ? "Du jour, à traiter" : "Aucune commande en attente aujourd'hui", icon: Clock, tone: "text-yellow-600 bg-yellow-100" },
    { label: "Livraisons du jour", value: String(summary?.deliveredToday ?? 0), detail: `${summary?.todayInDelivery ?? 0} en cours de livraison`, icon: Truck, tone: "text-orange-600 bg-orange-100" },
  ]

  // « Dernières ventes » : seulement ce qui est vendu (payé ou livré), comme le chiffre d'affaires.
  // Une commande pas encore payée est dans « Commandes en attente », jamais dans les deux listes.
  const filteredSales = useMemo(() => {
    const query = saleClient.trim().toLowerCase()
    return orders.filter((order) => {
      if (order.status === "CANCELLED" || isWaiting(order)) return false
      if (query && !order.customerName.toLowerCase().includes(query)) return false
      if (saleDate && new Date(order.createdAt).toDateString() !== new Date(`${saleDate}T00:00:00`).toDateString()) return false
      // membre d'équipe : ventes qu'il a encaissées (caissière à qui la commande a été transmise) ou créées.
      // Avant, seul l'auteur comptait : une caissière qui encaisse les commandes de l'accueil ne voyait rien.
      if (saleUserId && order.userId !== saleUserId && order.cashierId !== saleUserId) return false
      return true
    })
  }, [orders, saleClient, saleDate, saleUserId])

  const isSalesFiltered = Boolean(saleClient.trim() || saleDate || saleUserId)
  const salesTotalPages = Math.max(1, Math.ceil(filteredSales.length / SALES_PER_PAGE))
  const salesPageIndex = Math.min(salesPage, salesTotalPages)
  const pagedSales = useMemo(
    () => filteredSales.slice((salesPageIndex - 1) * SALES_PER_PAGE, salesPageIndex * SALES_PER_PAGE),
    [filteredSales, salesPageIndex]
  )
  const memberOptions = useMemo(() => {
    if (!isAdmin) return []
    if (teamUsers.length > 0) return teamUsers
    const map = new Map<string, string>()
    for (const order of orders) {
      if (order.userId && order.userName && !map.has(order.userId)) map.set(order.userId, order.userName)
    }
    return Array.from(map, ([id, name]) => ({ id, name }))
  }, [isAdmin, teamUsers, orders])

  const emptySalesMessage = isSalesFiltered
    ? "Aucune vente ne correspond à ces critères."
    : "Aucune vente pour le moment."

  const trendRows = useMemo(() => {
    const rows = trendMode === "jour"
      ? (report?.trendDays ?? [])
      : trendMode === "semaine" ? (report?.trendWeeks ?? []) : (report?.trendMonths ?? [])
    return [...rows].reverse()
  }, [report, trendMode])

  const isTrendFiltered = Boolean(trendClient.trim() || trendDate || trendUserId)
  const trendTotalPages = Math.max(1, Math.ceil(trendRows.length / TREND_PER_PAGE))
  const trendPageIndex = Math.min(trendPage, trendTotalPages)
  const pagedTrend = useMemo(
    () => trendRows.slice((trendPageIndex - 1) * TREND_PER_PAGE, trendPageIndex * TREND_PER_PAGE),
    [trendRows, trendPageIndex]
  )
  const maxTrendMontant = useMemo(() => Math.max(1, ...trendRows.map((r) => r.montant)), [trendRows])
  const trendTotalCommandes = useMemo(() => trendRows.reduce((sum, r) => sum + r.commandes, 0), [trendRows])
  const trendTotalMontant = useMemo(() => trendRows.reduce((sum, r) => sum + r.montant, 0), [trendRows])

  return (
    <div className="space-y-4 sm:space-y-6">
      <section>
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="text-sm font-medium text-adm-muted">Bonjour, {session?.user?.name || "Administrateur"}</p>
            <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-adm-ink sm:text-4xl">Tableau de bord{!isAdmin ? " personnel" : ""}</h1>
            <p className="mt-2 text-sm text-adm-muted">Vue d&apos;ensemble</p>
            {!isAdmin && role && (
              <div className="mt-3 inline-flex flex-wrap items-center gap-2 rounded-full bg-adm-soft px-3 py-1 text-xs font-semibold text-adm-ink">
                <MapPin className="h-3.5 w-3.5" />
                {roleLabels[role] || role}
                {visibleModules.length > 0 && <span>· {visibleModules.length} module(s)</span>}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-adm-muted">{new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-lime-highlight px-3 py-1 text-xs font-bold text-adm-ink">
              <span className="size-1.5 rounded-full bg-current" />
              Auto-refresh 15s
            </span>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-5">
        {stats.map((stat, index) => {
          const Icon = stat.icon
          return (
            <div key={stat.label} className={`min-w-0 rounded-tile border border-adm-line p-3 shadow-card-soft sm:p-4 ${index === 0 ? "col-span-2 bg-linear-to-br from-adm-tile to-adm-soft sm:col-span-1" : "bg-adm-tile"}`}>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold leading-snug text-adm-muted">{stat.label}</p>
                <div className={`grid size-8 shrink-0 place-items-center rounded-xl sm:size-10 ${stat.tone}`}><Icon className="size-4 sm:size-5" /></div>
              </div>
              <p className="mt-2 wrap-break-word font-display text-xl font-bold tracking-tight text-adm-ink tabular-nums sm:text-2xl">{stat.value}</p>
              <p className="mt-2 text-xs text-adm-muted">{stat.detail}</p>
              {stat.href && (
                <Link href={stat.href} className="mt-3 flex min-h-11 w-full items-center justify-center rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-2 py-2 text-center text-sm font-semibold leading-tight text-white shadow-sm hover:opacity-90">
                  <span>{stat.hrefLabel}</span>
                </Link>
              )}
              {stat.label === "Articles vendus" && todayArticles.length > 0 && (
                <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto border-t border-adm-line pt-2">
                  {todayArticles.map((article) => (
                    <li key={article.name} className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate text-adm-muted" title={article.name}>{article.name}</span>
                      <span className="shrink-0 font-semibold text-adm-ink">{article.quantity}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )
        })}
      </div>

      <LotsSituationCards />

      {/* Ventes du jour par caissière : payé ou livré, attribué à la caissière qui a encaissé */}
      {(() => {
        const rows = summary?.todaySalesByCashier ?? []
        if (rows.length === 0) return null
        const total = rows.reduce((acc, r) => ({ sales: acc.sales + r.sales, items: acc.items + r.items, revenue: acc.revenue + r.revenue }), { sales: 0, items: 0, revenue: 0 })
        return (
          <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
            <h2 className="text-lg font-bold text-adm-ink sm:text-xl">Ventes du jour par caissière</h2>
            <p className="mt-1 text-sm text-adm-muted">Ventes payées ou livrées aujourd&apos;hui, attribuées à la caissière qui les a encaissées</p>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b border-adm-line text-xs font-semibold uppercase tracking-wide text-adm-muted">
                    <th className="py-2 pr-3">Caissière</th>
                    <th className="py-2 pr-3 text-right">Ventes</th>
                    <th className="py-2 pr-3 text-right">Articles</th>
                    <th className="py-2 pr-3">Moyens de paiement</th>
                    <th className="py-2 pr-3 text-right">Montant</th>
                    <th className="py-2" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {rows.map((r) => (
                    <tr key={r.id ?? "sans"}>
                      <td className={`py-2.5 pr-3 font-semibold ${r.id ? "text-adm-ink" : "text-adm-muted"}`}>{r.name}</td>
                      <td className="py-2.5 pr-3 text-right">{r.sales}</td>
                      <td className="py-2.5 pr-3 text-right">{r.items}</td>
                      <td className="py-2.5 pr-3 text-xs text-adm-muted">
                        {Object.entries(r.byMethod).map(([method, amount]) => `${method === "AUTRE" ? "Moyen non précisé" : RECEIPT_METHOD_LABEL[method] ?? method} ${formatPrice(amount)}`).join(" · ")}
                      </td>
                      <td className="whitespace-nowrap py-2.5 pr-3 text-right text-base font-bold text-adm-ink">{formatPrice(r.revenue)}</td>
                      <td className="py-2.5 text-right">
                        {r.id && (
                          <button
                            type="button"
                            onClick={() => {
                              // « Dernières ventes » filtrée sur cette caissière et sur aujourd'hui
                              setSaleUserId(r.id ?? "")
                              setSaleDate(todayKey())
                              setSaleClient("")
                              setSalesPage(1)
                              document.getElementById("dernieres-ventes")?.scrollIntoView({ behavior: "smooth", block: "start" })
                            }}
                            className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-lg border border-primary/30 bg-primary/5 px-3 text-sm font-semibold text-adm-accent hover:bg-adm-soft"
                          >
                            Voir ses ventes <ArrowRight className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-adm-line font-bold text-adm-ink">
                    <td className="py-2.5 pr-3">Total</td>
                    <td className="py-2.5 pr-3 text-right">{total.sales}</td>
                    <td className="py-2.5 pr-3 text-right">{total.items}</td>
                    <td className="py-2.5 pr-3" />
                    <td className="whitespace-nowrap py-2.5 pr-3 text-right text-base">{formatPrice(total.revenue)}</td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        )
      })()}

      {pendingOrders.length > 0 && (
        <section className="rounded-tile border border-yellow-200 bg-yellow-50/50 p-3 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            {/* en-tête cliquable : la section est pliée par défaut */}
            <button
              type="button"
              onClick={() => setPendingOpen((open) => !open)}
              aria-expanded={pendingOpen}
              className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-yellow-100"><Clock className="h-4 w-4 text-yellow-600" /></div>
              <div className="min-w-0">
                <h2 className="font-semibold text-yellow-900">Commandes en attente du jour ({pendingOrders.length})</h2>
                <p className="mt-0.5 text-xs text-yellow-700">
                  {formatPrice(pendingOrders.reduce((sum, o) => sum + o.total, 0))} pas encore payés ni livrés · {pendingOpen ? "toucher pour replier" : "toucher pour afficher"}
                </p>
              </div>
              <ChevronDown className={`ml-auto h-5 w-5 shrink-0 text-yellow-700 transition-transform ${pendingOpen ? "rotate-180" : ""}`} />
            </button>
            <Link href={todayOrdersHref} className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-yellow-700 hover:underline">Commandes du jour <ArrowRight className="h-3.5 w-3.5" /></Link>
          </div>
          {pendingNotice && (
            <p role="status" className={`mt-3 rounded-lg border px-3 py-2 text-sm ${pendingNotice.ok ? "border-green-200 bg-green-50 text-green-700" : "border-red-200 bg-red-50 text-red-700"}`}>{pendingNotice.text}</p>
          )}
          {pendingOpen && (<>
          <div className="mt-3 divide-y divide-yellow-200 sm:mt-4">
            {pendingOrders.slice(0, 6).map((order) => (
              <div key={order.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-adm-ink">
                    {order.customerName || "Client"}
                    <span className="ml-2 font-mono text-xs font-normal text-adm-muted">{order.orderNumber}</span>
                  </p>
                  <p className="truncate text-xs text-adm-muted">{formatSaleTime(order.createdAt)} · {order.items.length} article{order.items.length > 1 ? "s" : ""}</p>
                  {/* qui a créé la commande, et à quelle caissière elle a été transmise */}
                  {(order.userName || order.cashierName) && (
                    <p className="truncate text-xs text-adm-muted">
                      {order.userName ? <>Créée par <span className="font-semibold text-adm-ink">{order.userName}</span></> : null}
                      {order.cashierName ? <>{order.userName ? " · " : ""}transmise à <span className="font-semibold text-adm-ink">{order.cashierName}</span></> : null}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-semibold text-yellow-800">En attente</span>
                  <span className="whitespace-nowrap text-sm font-semibold text-adm-ink">{formatPrice(order.total)}</span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => deleteOrder(order)}
                      disabled={deleting !== null}
                      className="inline-flex min-h-11 items-center rounded-lg border border-red-200 bg-white px-3 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      {deleting === order.id ? "Suppression…" : "Supprimer"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {pendingOrders.length > 6 && (
            <p className="mt-2 text-xs text-yellow-700">
              … et {pendingOrders.length - 6} autre{pendingOrders.length - 6 > 1 ? "s" : ""} : <Link href={todayOrdersHref} className="font-semibold underline">voir les commandes du jour</Link>
            </p>
          )}
          </>)}
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <section id="dernieres-ventes" className="flex scroll-mt-24 flex-col rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-adm-ink sm:text-xl">Dernières ventes</h2>
              <p className="mt-1 text-xs text-adm-muted">Clients, quantités et montants des dernières ventes</p>
            </div>
            <Link href="/admin/commandes" className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-adm-accent hover:underline">Voir tout <ArrowRight className="h-3.5 w-3.5" /></Link>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-2 sm:mt-4">
            <label htmlFor="sales-client" className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-[220px]">
              <span className="text-xs font-semibold uppercase tracking-wider text-adm-muted">Nom du client</span>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adm-muted" aria-hidden="true" />
                <input
                  id="sales-client"
                  type="text"
                  value={saleClient}
                  onChange={(e) => { setSaleClient(e.target.value); setSalesPage(1) }}
                  placeholder="Rechercher un client..."
                  className="h-9 w-full rounded-lg border border-adm-line bg-background pl-9 pr-3 text-sm text-adm-ink placeholder:text-adm-muted focus:border-primary focus:outline-none"
                />
              </div>
            </label>
            <label htmlFor="sales-date" className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-adm-muted">Date de la vente</span>
              <input
                id="sales-date"
                type="date"
                value={saleDate}
                onChange={(e) => { setSaleDate(e.target.value); setSalesPage(1) }}
                className="h-9 rounded-lg border border-adm-line bg-background px-2.5 text-sm text-adm-ink focus:border-primary focus:outline-none"
              />
            </label>
            {isAdmin && (
              <label htmlFor="sales-user" className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-[200px]">
                <span className="text-xs font-semibold uppercase tracking-wider text-adm-muted">Membre d&apos;équipe</span>
                <select
                  id="sales-user"
                  value={saleUserId}
                  onChange={(e) => { setSaleUserId(e.target.value); setSalesPage(1) }}
                  className="h-9 w-full rounded-lg border border-adm-line bg-background px-2.5 text-sm text-adm-ink focus:border-primary focus:outline-none"
                >
                  <option value="">Tous les membres</option>
                  {memberOptions.map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                  {memberOptions.length === 0 && <option disabled>Aucun membre disponible</option>}
                </select>
              </label>
            )}
            {isSalesFiltered && (
              <button
                onClick={() => { setSaleClient(""); setSaleDate(""); setSaleUserId(""); setSalesPage(1) }}
                className="h-9 rounded-lg border border-adm-line bg-background px-3 text-xs font-medium text-adm-ink transition-colors hover:bg-adm-head"
              >
                Réinitialiser
              </button>
            )}
          </div>

          {saleNotice && (
            <p className={`mt-3 rounded-lg border px-3 py-2 text-sm ${saleNotice.ok ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-red-200 bg-red-50 text-red-700"}`}>
              {saleNotice.text}
            </p>
          )}

          <div className="mt-3 flex-1 divide-y divide-border">
            {pagedSales.map((order) => {
              const quantity = order.items.reduce((sum, item) => sum + item.quantity, 0)
              const articles = order.items.map((item) => `${item.quantity}× ${item.name}${item.format ? ` (${item.format})` : ""}`).join(" · ")
              return (
                <div key={order.id} className="flex items-center justify-between gap-3 py-2.5 sm:py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-adm-ink">
                      {order.customerName || "Client"}
                      <span className="ml-2 text-xs font-normal text-adm-muted">{formatSaleTime(order.createdAt)}</span>
                    </p>
                    <p className="truncate text-xs text-adm-muted">{articles || order.orderNumber}</p>
                    {/* qui a encaissé la vente, et qui a créé la commande quand ce n'est pas la même personne */}
                    {(cashierOf(order) || order.userName) && (
                      <p className="truncate text-xs text-adm-muted">
                        {cashierOf(order) ? <>Encaissée par <span className="font-semibold text-adm-ink">{cashierOf(order)}</span></> : null}
                        {order.userName && order.userName !== cashierOf(order) ? <>{cashierOf(order) ? " · " : ""}Créée par <span className="font-semibold text-adm-ink">{order.userName}</span></> : null}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                    <span className="rounded-full bg-adm-head px-2 py-0.5  font-semibold text-adm-ink sm:px-2.5 sm:py-1 ">
                      {quantity} article{quantity > 1 ? "s" : ""}
                    </span>
                    <span className="whitespace-nowrap text-sm font-semibold text-adm-ink sm:text-base">{formatPrice(order.total)}</span>
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={() => deleteSale(order)}
                        disabled={deleting !== null}
                        title="Supprimer ce ticket de caisse (le stock vendu est rendu)"
                        className="inline-flex min-h-11 items-center rounded-lg border border-red-200 bg-white px-2.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                      >
                        {deleting === order.id ? "Suppression…" : "Supprimer"}
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
            {loading && filteredSales.length === 0 && (
              <div role="status" aria-live="polite" className="space-y-3 py-3">
                <p className="text-center text-sm text-adm-muted">Chargement des dernières ventes…</p>
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex animate-pulse items-center justify-between gap-3">
                    <div className="space-y-2"><div className="h-3 w-40 rounded-full bg-adm-head" /><div className="h-3 w-64 rounded-full bg-adm-head" /></div>
                    <div className="h-8 w-24 rounded-full bg-adm-head" />
                  </div>
                ))}
              </div>
            )}
            {!loading && filteredSales.length === 0 && (
              <p className="py-8 text-center text-sm text-adm-muted">{emptySalesMessage}</p>
            )}
          </div>

          {filteredSales.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-adm-line pt-3">
              <p className="min-w-0 text-xs text-adm-muted">
                {filteredSales.length} vente{filteredSales.length > 1 ? "s" : ""}
                {salesTotalPages > 1 && ` · Page ${salesPageIndex}/${salesTotalPages}`}
              </p>
              {salesTotalPages > 1 && (
                <div className="flex shrink-0 items-center gap-1">
                  <button onClick={() => setSalesPage(1)} disabled={salesPageIndex <= 1} aria-label="Première page" className="rounded-md px-1.5 py-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&laquo;</button>
                  <button onClick={() => setSalesPage(salesPageIndex - 1)} disabled={salesPageIndex <= 1} aria-label="Page précédente" className="rounded-md px-1.5 py-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&lsaquo;</button>
                  {Array.from({ length: salesTotalPages }, (_, i) => i + 1).filter((p) => p === 1 || p === salesTotalPages || Math.abs(p - salesPageIndex) <= 1).reduce<(number | string)[]>((acc, p, i, arr) => { if (i > 0 && typeof arr[i - 1] === "number" && p - (arr[i - 1] as number) > 1) acc.push("..."); acc.push(p); return acc; }, []).map((p, i) => typeof p === "string" ? <span key={`e${i}`} className="px-1 sm:px-1.5 text-xs text-adm-muted">…</span> : <button key={p} onClick={() => setSalesPage(p)} aria-current={p === salesPageIndex ? "page" : undefined} className={`min-w-[24px] sm:min-w-[28px] rounded-md px-1.5 sm:px-2 py-1 sm:py-1.5 text-xs font-medium transition-colors ${p === salesPageIndex ? "bg-linear-to-r from-adm-accent to-adm-deep text-primary-foreground" : "text-adm-muted hover:bg-adm-head"}`}>{p}</button>)}
                  <button onClick={() => setSalesPage(salesPageIndex + 1)} disabled={salesPageIndex >= salesTotalPages} aria-label="Page suivante" className="rounded-md px-1.5 py-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&rsaquo;</button>
                  <button onClick={() => setSalesPage(salesTotalPages)} disabled={salesPageIndex >= salesTotalPages} aria-label="Dernière page" className="rounded-md px-1.5 py-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&raquo;</button>
                </div>
              )}
            </div>
          )}
        </section>

        <section className="flex flex-col rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="font-semibold text-adm-ink">Commandes par semaine / mois</h2>
              <p className="mt-1 text-xs text-adm-muted">
                {trendMode === "jour" ? "Volume et montant des ventes sur les trente derniers jours" : `Volume et montant des ventes sur les douze dernières ${trendMode === "semaine" ? "semaines" : "mois"}`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <div className="flex rounded-lg border border-adm-line bg-adm-head p-1">
                {(["jour", "semaine", "mois"] as const).map((mode) => (
                  <button
                    key={mode}
                    onClick={() => { setTrendMode(mode); setTrendPage(1) }}
                    aria-pressed={trendMode === mode}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors ${trendMode === mode ? "bg-adm-tile text-adm-ink shadow-sm" : "text-adm-muted hover:text-adm-ink"}`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
              <BarChart3 className="hidden h-5 w-5 text-adm-accent sm:block" />
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-end gap-2 sm:mt-4">
            <label htmlFor="trend-client" className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-[220px]">
              <span className="text-xs font-semibold uppercase tracking-wider text-adm-muted">Nom du client</span>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adm-muted" aria-hidden="true" />
                <input
                  id="trend-client"
                  type="text"
                  value={trendClient}
                  onChange={(e) => { setTrendClient(e.target.value); setTrendPage(1) }}
                  placeholder="Rechercher un client..."
                  className="h-9 w-full rounded-lg border border-adm-line bg-background pl-9 pr-3 text-sm text-adm-ink placeholder:text-adm-muted focus:border-primary focus:outline-none"
                />
              </div>
            </label>
            <label htmlFor="trend-date" className="flex flex-col gap-1">
              <span className="text-xs font-semibold uppercase tracking-wider text-adm-muted">Date de la vente</span>
              <input
                id="trend-date"
                type="date"
                value={trendDate}
                onChange={(e) => { setTrendDate(e.target.value); setTrendPage(1) }}
                className="h-9 rounded-lg border border-adm-line bg-background px-2.5 text-sm text-adm-ink focus:border-primary focus:outline-none"
              />
            </label>
            {isAdmin && (
              <label htmlFor="trend-user" className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-[200px]">
                <span className="text-xs font-semibold uppercase tracking-wider text-adm-muted">Membre d&apos;équipe</span>
                <select
                  id="trend-user"
                  value={trendUserId}
                  onChange={(e) => { setTrendUserId(e.target.value); setTrendPage(1) }}
                  className="h-9 w-full rounded-lg border border-adm-line bg-background px-2.5 text-sm text-adm-ink focus:border-primary focus:outline-none"
                >
                  <option value="">Tous les membres</option>
                  {memberOptions.map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                  {memberOptions.length === 0 && <option disabled>Aucun membre disponible</option>}
                </select>
              </label>
            )}
            {isTrendFiltered && (
              <button
                onClick={() => { setTrendClient(""); setTrendDate(""); setTrendUserId(""); setTrendPage(1) }}
                className="h-9 rounded-lg border border-adm-line bg-adm-head px-3 text-xs font-medium text-adm-muted transition-colors hover:text-adm-ink"
              >
                Réinitialiser
              </button>
            )}
          </div>

          <div className="mt-3 flex-1 space-y-3 sm:mt-4 sm:space-y-4">
            {pagedTrend.map((row) => (
              <div key={row.label}>
                <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                  <span className="truncate font-medium text-adm-ink">{row.label}</span>
                  <span className="shrink-0 text-xs text-adm-muted">{row.commandes} commande{row.commandes > 1 ? "s" : ""} · <span className="font-semibold text-adm-ink">{formatPrice(row.montant)}</span></span>
                </div>
                <div className="h-2 rounded-full bg-adm-head">
                  <div className="h-2 rounded-full bg-linear-to-r from-adm-accent to-adm-deep transition-all" style={{ width: `${Math.min(100, Math.max(row.montant > 0 ? 6 : 0, (row.montant / maxTrendMontant) * 100))}%` }} />
                </div>
              </div>
            ))}
            {!loading && trendRows.length === 0 && (
              <p className="py-8 text-center text-sm text-adm-muted">
                {isTrendFiltered ? "Aucune commande ne correspond à ces critères." : "Pas encore de ventes."}
              </p>
            )}
          </div>

          {trendRows.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-adm-line pt-3">
              <p className="min-w-0 text-xs text-adm-muted">
                {trendTotalCommandes} commande{trendTotalCommandes > 1 ? "s" : ""} · {formatPrice(trendTotalMontant)}
                {trendTotalPages > 1 && ` · Page ${trendPageIndex}/${trendTotalPages}`}
              </p>
              {trendTotalPages > 1 && (
                <div className="flex shrink-0 items-center gap-1">
                  <button onClick={() => setTrendPage(1)} disabled={trendPageIndex <= 1} aria-label="Première page" className="rounded-md px-1.5 py-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&laquo;</button>
                  <button onClick={() => setTrendPage(trendPageIndex - 1)} disabled={trendPageIndex <= 1} aria-label="Page précédente" className="rounded-md px-1.5 py-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&lsaquo;</button>
                  {Array.from({ length: trendTotalPages }, (_, i) => i + 1).filter((p) => p === 1 || p === trendTotalPages || Math.abs(p - trendPageIndex) <= 1).reduce<(number | string)[]>((acc, p, i, arr) => { if (i > 0 && typeof arr[i - 1] === "number" && p - (arr[i - 1] as number) > 1) acc.push("..."); acc.push(p); return acc; }, []).map((p, i) => typeof p === "string" ? <span key={`te${i}`} className="px-1 sm:px-1.5 text-xs text-adm-muted">…</span> : <button key={p} onClick={() => setTrendPage(p)} aria-current={p === trendPageIndex ? "page" : undefined} className={`min-w-[24px] sm:min-w-[28px] rounded-md px-1.5 sm:px-2 py-1 sm:py-1.5 text-xs font-medium transition-colors ${p === trendPageIndex ? "bg-linear-to-r from-adm-accent to-adm-deep text-primary-foreground" : "text-adm-muted hover:bg-adm-head"}`}>{p}</button>)}
                  <button onClick={() => setTrendPage(trendPageIndex + 1)} disabled={trendPageIndex >= trendTotalPages} aria-label="Page suivante" className="rounded-md px-1.5 py-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&rsaquo;</button>
                  <button onClick={() => setTrendPage(trendTotalPages)} disabled={trendPageIndex >= trendTotalPages} aria-label="Dernière page" className="rounded-md px-1.5 py-1 sm:px-2.5 sm:py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&raquo;</button>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {(report?.stockAlerts ?? []).length > 0 && (
        <section className="rounded-tile border border-orange-200 bg-orange-50/50 p-3 sm:p-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-orange-100"><AlertCircle className="h-4 w-4 text-orange-600" /></div>
              <div><h2 className="font-semibold text-orange-900">Alertes stock bas</h2><p className="mt-0.5 text-xs text-orange-700">{report!.stockAlerts.length} produit(s) en rupture ou stock faible</p></div>
            </div>
            <Link href="/admin/stock" className="inline-flex items-center gap-1 text-xs font-semibold text-orange-700 hover:underline">Gérer le stock <ArrowRight className="h-3.5 w-3.5" /></Link>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {report!.stockAlerts.map((alert) => (
              <div key={alert.variantId} className="flex items-center justify-between rounded-lg border border-orange-200 bg-white px-3 py-2 sm:px-4 sm:py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-adm-ink">{alert.productName}</p>
                  <p className="min-w-0 text-xs text-adm-muted">{alert.format} · {alert.categoryName}</p>
                </div>
                <div className={`ml-3 shrink-0 rounded-full px-2.5 py-1 text-xs font-bold ${alert.stock <= 0 ? "bg-red-100 text-red-700" : alert.stock <= LOW_STOCK_THRESHOLD ? "bg-orange-100 text-orange-700" : "bg-yellow-100 text-yellow-700"}`}>
                  {alert.stock <= 0 ? "Rupture" : `${alert.stock} unités`}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-semibold text-adm-ink">Ventes en temps réel</h2>
            <p className="mt-1 text-xs text-adm-muted">Consultez les ventes par format, les commandes et les quantités par vendeur/opérateur accueil</p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={realTimeScope}
              onChange={(e) => { setRealTimeScope(e.target.value as any); setRealTimePage(1) }}
              className="rounded-lg border border-adm-line bg-background px-2 py-1.5 text-xs font-medium text-adm-ink outline-none focus:ring-2 focus:ring-primary/30"
            >
              <option value="formats">Ventes par format de produit</option>
              <option value="commandees">Ventes commandées</option>
              <option value="vendeurs">Quantités par vendeur</option>
              <option value="operateurs">Quantités par opérateur accueil</option>
            </select>
            <button
              onClick={() => { setRealTimePage(1); loadRealTime().catch((error) => console.error("Erreur ventes en temps réel:", error)) }}
              className="inline-flex items-center gap-1 rounded-lg border border-adm-line bg-background px-2 py-1.5 text-xs font-medium text-adm-ink hover:bg-adm-head"
            >
              Actualiser
            </button>
          </div>
        </div>
        <div className="mt-3 sm:mt-4">
          {realTimeScope === 'formats' && (
            <div className="space-y-2">
              {(realTimeFormats as any[]).slice((realTimePage-1)*RT_PER_PAGE, realTimePage*RT_PER_PAGE).map((f:any, i:number) => (
                <div key={i} className="flex items-center justify-between rounded-lg bg-adm-head px-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-adm-ink">{f.format || 'Sans format'}</p>
                    <p className="text-xs text-adm-muted">{f.count} ligne(s) · {f.qty} unité(s)</p>
                  </div>
                  <span className="text-sm font-semibold text-adm-ink">{formatPrice(f.total||0)}</span>
                </div>
              ))}
              {!realTimeLoading && (realTimeFormats as any[]).length === 0 && (
                <p className="py-6 text-center text-sm text-adm-muted">Aucune donnée pour le moment.</p>
              )}
            </div>
          )}
          {realTimeScope === 'commandees' && (
            <div className="space-y-2">
              {(realTimeCommandees as any[]).slice((realTimePage-1)*RT_PER_PAGE, realTimePage*RT_PER_PAGE).map((o:any) => (
                <div key={o.id} className="flex items-center justify-between rounded-lg bg-adm-head px-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-adm-ink">{o.orderNumber}</p>
                    <p className="text-xs text-adm-muted">{o.customerName} · {new Date(o.createdAt).toLocaleString('fr-FR')}</p>
                  </div>
                  <span className="text-sm font-semibold text-adm-ink">{formatPrice(o.total||0)}</span>
                </div>
              ))}
              {!realTimeLoading && (realTimeCommandees as any[]).length === 0 && (
                <p className="py-6 text-center text-sm text-adm-muted">Aucune commande trouvée.</p>
              )}
            </div>
          )}
          {realTimeScope === 'vendeurs' && (
            <div className="space-y-2">
              {(realTimeVendeurs as any[]).slice((realTimePage-1)*RT_PER_PAGE, realTimePage*RT_PER_PAGE).map((v:any) => (
                <div key={v.key} className="flex items-center justify-between rounded-lg bg-adm-head px-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-adm-ink">{v.name || 'Vendeur inconnu'}</p>
                    <p className="text-xs text-adm-muted">{v.count} vente(s) · {v.qty} unité(s)</p>
                  </div>
                  <span className="text-sm font-semibold text-adm-ink">{formatPrice(v.total||0)}</span>
                </div>
              ))}
              {!realTimeLoading && (realTimeVendeurs as any[]).length === 0 && (
                <p className="py-6 text-center text-sm text-adm-muted">Aucun vendeur avec des ventes.</p>
              )}
            </div>
          )}
          {realTimeScope === 'operateurs' && (
            <div className="space-y-2">
              {(realTimeOperateurs as any[]).slice((realTimePage-1)*RT_PER_PAGE, realTimePage*RT_PER_PAGE).map((op:any) => (
                <div key={op.key} className="flex items-center justify-between rounded-lg bg-adm-head px-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-adm-ink">{op.name || 'Opérateur inconnu'}</p>
                    <p className="text-xs text-adm-muted">{op.count} vente(s) · {op.qty} unité(s)</p>
                  </div>
                  <span className="text-sm font-semibold text-adm-ink">{formatPrice(op.total||0)}</span>
                </div>
              ))}
              {!realTimeLoading && (realTimeOperateurs as any[]).length === 0 && (
                <p className="py-6 text-center text-sm text-adm-muted">Aucun opérateur avec des ventes.</p>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5"><div className="flex items-center justify-between"><div><h2 className="font-semibold text-adm-ink">Actions rapides</h2><p className="mt-1 text-xs text-adm-muted">Accéder aux opérations courantes</p></div><CheckCircle2 className="h-5 w-5 text-adm-accent" /></div><div className="mt-4 grid grid-cols-2 gap-2 sm:mt-5 sm:gap-3 lg:grid-cols-5"><Link href="/admin/ventes" className="flex items-center gap-2 rounded-lg border border-adm-line p-2.5 hover:bg-adm-head sm:gap-3 sm:p-3"><ShoppingCart className="h-4 w-4 text-adm-accent" /><span className="text-xs font-medium text-adm-ink sm:text-sm">Nouvelle vente</span></Link><Link href="/admin/produits" className="flex items-center gap-2 rounded-lg border border-adm-line p-2.5 hover:bg-adm-head sm:gap-3 sm:p-3"><Plus className="h-4 w-4 text-adm-accent" /><span className="text-xs font-medium text-adm-ink sm:text-sm">Produit</span></Link><Link href="/admin/stock" className="flex items-center gap-2 rounded-lg border border-adm-line p-2.5 hover:bg-adm-head sm:gap-3 sm:p-3"><ClipboardList className="h-4 w-4 text-adm-accent" /><span className="text-xs font-medium text-adm-ink sm:text-sm">Stock</span></Link><Link href="/admin/production" className="flex items-center gap-2 rounded-lg border border-adm-line p-2.5 hover:bg-adm-head sm:gap-3 sm:p-3"><Factory className="h-4 w-4 text-adm-accent" /><span className="text-xs font-medium text-adm-ink sm:text-sm">Production</span></Link><Link href="/admin/rapports" className="flex items-center gap-2 rounded-lg border border-adm-line p-2.5 hover:bg-adm-head sm:gap-3 sm:p-3"><Package className="h-4 w-4 text-adm-accent" /><span className="text-xs font-medium text-adm-ink sm:text-sm">Rapports</span></Link></div></section>
    </div>
  )
}
