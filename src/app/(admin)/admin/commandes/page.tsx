"use client"

import { useEffect, useState, useCallback } from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import {
  Archive,
  ShoppingCart,
  ChevronDown,
  Search,
  Plus,
  X,
  Receipt,
  BellRing,
  CheckCircle2,
  CalendarClock,
} from "lucide-react"
import { formatPrice, getStatusLabel, getStatusColor } from "@/lib/utils"
import { isArchivedOrder } from "@/lib/archives"
import { isCommercialRole } from "@/lib/permissions"
import type { Product } from "@/data/products"
import { pollEconomically } from "@/lib/polling"
import { applyPartnerDiscount } from "@/lib/partner-cart"

// « Confirmée » est devenu « Commandes prévues » ; « En production », « Prête » et « En livraison »
// sont retirés (demande du 2026-10-24) : ces commandes restent visibles dans « Toutes ».
const PLANNED_TAB = "Commandes prévues"
const statusFilters = [
  "Toutes",
  "En attente",
  "Commande envoyée à la Caisse",
  PLANNED_TAB,
  "Livrée",
  "Annulée",
]

interface OrderItem {
  productId: string
  variantId: string
  name: string
  format: string
  quantity: number
  price: number
  total: number
}

interface Order {
  id: string
  orderNumber: string
  customerName: string
  customerEmail: string
  customerPhone: string
  status: string
  paymentMethod: string
  paymentStatus: string
  source: string
  total: number
  createdAt: string
  userId?: string | null
  userName?: string | null
  ticketGenerated?: boolean
  items: OrderItem[]
  delivery: { address: string; city: string; district: string | null; notes: string | null; scheduledDate?: string | null; mode?: string } | null
  pointOfSaleId: string | null
  pointOfSale?: { name: string } | null
  cashierId?: string | null
  cashierName?: string | null
  clientId?: string | null
  client?: { id: string; type?: string; isPartner?: boolean; name?: string } | null
}

const orderStatusLabel = (order: Order): string =>
  order.status === "SENT_TO_CASHIER" && order.cashierName
    ? `Commande envoyée à la caissière ${order.cashierName}`
    : getStatusLabel(order.status)

/** La commande a été transmise à la caisse (elle le reste une fois la caisse passée à la suite). */
const isSentToCashier = (order: Order): boolean => Boolean(order.cashierId) || order.status === "SENT_TO_CASHIER"

/** Jour (AAAA-MM-JJ) à l'heure de Brazzaville. */
const brazzavilleDay = (date: Date | string = new Date()): string =>
  new Date(date).toLocaleDateString("fr-CA", { timeZone: "Africa/Brazzaville" })

/** Jour de livraison prévu de la commande, s'il a été saisi. */
const plannedDay = (order: Order): string | null =>
  order.delivery?.scheduledDate ? brazzavilleDay(order.delivery.scheduledDate) : null

/**
 * Commande prévue un autre jour qu'aujourd'hui et pas encore partie en livraison :
 * elle remonte dans l'onglet « Commandes prévues » (demande du 2026-10-24).
 */
const isPlannedOtherDay = (order: Order, today: string): boolean => {
  const day = plannedDay(order)
  return Boolean(day) && day !== today && !["OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"].includes(order.status)
}

/** Date prévue lisible, à l'heure de Brazzaville : « samedi 25/10/2026 ». */
const formatPlannedDay = (date: string): string =>
  new Date(date).toLocaleDateString("fr-FR", { timeZone: "Africa/Brazzaville", weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" })

/** Commande de l'onglet « Commandes prévues » : confirmée, ou prévue un autre jour qu'aujourd'hui. */
const isPlannedOrder = (order: Order, today: string): boolean => order.status === "CONFIRMED" || isPlannedOtherDay(order, today)

const paymentLabels: Record<string, string> = {
  CARD: "Carte bancaire",
  MOBILE_MONEY: "Mobile Money",
  CASH_ON_DELIVERY: "Paiement à la livraison",
}

const sourceLabels: Record<string, { label: string; className: string }> = {
  WEB: { label: "En ligne", className: "bg-teal-100 text-teal-700" },
  OPERATOR: { label: "Opérateur", className: "bg-violet-100 text-violet-700" },
}

const paymentStatusConfig: Record<string, { label: string; className: string }> = {
  PAID: { label: "Réglée", className: "bg-green-100 text-green-700" },
  PENDING: { label: "En attente", className: "bg-amber-100 text-amber-700" },
  REFUNDED: { label: "Remboursée", className: "bg-red-100 text-red-700" },
}

interface DraftItem {
  productId: string
  variantId: string
  quantity: number
}

function formatDate(iso: string): string {
  const d = new Date(iso)
  return `${d.toLocaleDateString("fr-FR")} à ${d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}`
}

const EMPTY_ORDER_FORM = { customerName: "", customerPhone: "", customerEmail: "", address: "", district: "", paymentMethod: "CASH_ON_DELIVERY", notes: "", deliveryMode: "DELIVERY", deliveryZoneId: "", scheduledDate: "", clientId: "" }

/** Client partenaire (unifi�, B2B/B2C) et ses prix sp�ciaux. */
interface PartnerClientOption {
  id: string
  name: string
  type?: string
  phone: string | null
  isPartner?: boolean
  discountPercent: number
}

export default function CommandesPage() {
  const [orders, setOrders] = useState<Order[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState("Toutes")
  const [searchName, setSearchName] = useState("")
  const [searchCode, setSearchCode] = useState("")
  const [expanded, setExpanded] = useState<string | null>(null)
  const [showModal, setShowModal] = useState(false)
  const [form, setForm] = useState(EMPTY_ORDER_FORM)
  const [zones, setZones] = useState<{ id: string; name: string; baseFee: number }[]>([])
  const [draftItems, setDraftItems] = useState<DraftItem[]>([{ productId: "", variantId: "", quantity: 1 }])
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState("")
  const [partnerClients, setPartnerClients] = useState<PartnerClientOption[]>([])
  const [partnerPrices, setPartnerPrices] = useState<Record<string, number>>({})
  const [users, setUsers] = useState<{ id: string; name: string; role: string; email: string; isActive?: boolean }[]>([])
  const [assigning, setAssigning] = useState<string | null>(null)
  const [assignError, setAssignError] = useState("")
  const [page, setPage] = useState(1)
  const PER_PAGE = 5
  const { data: session } = useSession()
  const role = (session?.user as { role?: string } | undefined)?.role
  // Profils qui transmettent leurs commandes à la caisse (ils n'établissent pas le ticket eux-mêmes) :
  // l'accueil, les commerciaux et le responsable commercial (mis en lecture seule le 2026-10-16,
  // création rétablie le 2026-10-23 à la demande de l'utilisateur)
  const isOperateur = role === "OPERATEUR_ACCUEIL" || isCommercialRole(role)
  const [cashiers, setCashiers] = useState<{ id: string; name: string | null; email: string; role: string }[]>([])
  const [sendCashier, setSendCashier] = useState<Record<string, string>>({})
  const [sending, setSending] = useState<string | null>(null)
  const [sendError, setSendError] = useState("")
  const [sendFailedId, setSendFailedId] = useState<string | null>(null)
  const load = useCallback(async () => {
    try {
      const ordersRes = await fetch("/api/orders")
      if (ordersRes.ok) setOrders(await ordersRes.json())
    } catch (error) {
      console.error("Erreur chargement commandes:", error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      try {
        const ordersRes = await fetch("/api/orders", { signal: controller.signal })
        if (!controller.signal.aborted && ordersRes.ok) setOrders(await ordersRes.json())
        const prodRes = await fetch("/api/produits?all=1", { signal: controller.signal })
        if (!controller.signal.aborted && prodRes.ok) setProducts(await prodRes.json())
        const optionsRes = await fetch("/api/delivery-options", { signal: controller.signal })
        if (!controller.signal.aborted && optionsRes.ok) setZones((await optionsRes.json()).zones ?? [])
        try {
          const usersRes = await fetch("/api/utilisateurs", { signal: controller.signal })
          if (!controller.signal.aborted && usersRes.ok) setUsers(await usersRes.json())
        } catch {}
        try {
          const cashiersRes = await fetch("/api/cashiers", { signal: controller.signal })
          if (!controller.signal.aborted && cashiersRes.ok) setCashiers(await cashiersRes.json())
        } catch {}
        // clients partenaires actifs (unifiés) : seulement pour les profils qui y ont accès
        try {
          const partnersRes = await fetch("/api/partenaires?active=1", { signal: controller.signal })
          if (!controller.signal.aborted && partnersRes.ok) setPartnerClients(await partnersRes.json())
        } catch {}
      } catch (error) {
        if (!controller.signal.aborted) console.error("Erreur chargement commandes:", error)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void init()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    // Liste complète des commandes : toutes les 30 s, onglet visible seulement (les nouvelles commandes arrivent par les notifications)
    return pollEconomically(() => { void load() }, 30000)
  }, [load])

  // Commerciaux et responsable commercial : points de vente où enregistrer leurs commandes (« Compte LCG »,
  // « LCG Mobile »…, réglés dans Paramètres) ; le premier est proposé par défaut
  const [commercialPoints, setCommercialPoints] = useState<{ id: string; name: string }[]>([])
  const [orderPointId, setOrderPointId] = useState("")
  useEffect(() => {
    if (!showModal || !isCommercialRole(role)) return
    const controller = new AbortController()
    fetch("/api/points-de-vente/commerciaux", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : { points: [] }))
      .then((data: { points?: { id: string; name: string }[] }) => {
        const points = data.points ?? []
        setCommercialPoints(points)
        setOrderPointId((current) => (points.some((p) => p.id === current) ? current : points[0]?.id ?? ""))
      })
      .catch(() => {})
    return () => controller.abort()
  }, [showModal, role])

  // Arrivée depuis le tableau de bord (« Voir les commandes du jour ») : ?jour=AAAA-MM-JJ
  const [dayFilter, setDayFilter] = useState("")
  useEffect(() => {
    const jour = new URLSearchParams(window.location.search).get("jour")
    // eslint-disable-next-line react-hooks/set-state-in-effect -- état initial tiré de l'adresse
    if (jour && /^\d{4}-\d{2}-\d{2}$/.test(jour)) setDayFilter(jour)
    // arrivée depuis la cloche (« N commandes prévues ») : ?onglet=prevues
    if (new URLSearchParams(window.location.search).get("onglet") === "prevues") setActiveTab(PLANNED_TAB)
  }, [])
  const localDay = (iso: string) => new Date(iso).toLocaleDateString("fr-CA")

  // Suppression d'une commande en attente (administrateur) : le serveur refuse si elle est payée,
  // a son ticket, est confirmée ou a déjà sorti du stock.
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deleteNotice, setDeleteNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const deleteOrder = async (order: Order) => {
    if (deletingId || !window.confirm(`Supprimer définitivement la commande ${order.orderNumber} (${order.customerName}, ${formatPrice(order.total)}) ?`)) return
    setDeletingId(order.id)
    setDeleteNotice(null)
    try {
      const res = await fetch(`/api/orders/${order.id}`, { method: "DELETE" })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setDeleteNotice({ ok: false, text: data?.error || "Suppression impossible" })
        return
      }
      setOrders((current) => current.filter((o) => o.id !== order.id))
      setDeleteNotice({ ok: true, text: `Commande ${order.orderNumber} supprimée.` })
    } catch {
      setDeleteNotice({ ok: false, text: "Connexion au serveur impossible : rien n'a été supprimé" })
    } finally {
      setDeletingId(null)
    }
  }

  // les commandes d'un jour précis sont toutes montrées, même archivées
  const activeOrders = orders.filter(
    (order) => (dayFilter ? localDay(order.createdAt) === dayFilter : !isArchivedOrder(order))
  )

  // onglet « Commandes prévues » : les commandes confirmées, plus toutes celles prévues un autre jour qu'aujourd'hui
  const today = brazzavilleDay()
  const inTab = (order: Order, tab: string): boolean =>
    tab === PLANNED_TAB
      ? isPlannedOrder(order, today)
      : tab === "Toutes" || getStatusLabel(order.status) === tab
  // commande prévue pas encore payée : « Envoyer à la caisse » directement sur la carte (demande du 2026-10-24),
  // pour l'administrateur et les profils qui transmettent leurs commandes à la caisse
  const canSendPlanned = (order: Order): boolean =>
    order.paymentStatus !== "PAID" && isPlannedOrder(order, today) && (role === "ADMIN" || isOperateur)

  const filtered = activeOrders.filter((order) => {
    const matchesTab = inTab(order, activeTab)
    const matchesName =
      !searchName || order.customerName.toLowerCase().includes(searchName.toLowerCase())
    const matchesCode =
      !searchCode || order.orderNumber.toLowerCase().includes(searchCode.toLowerCase())
    return matchesTab && matchesName && matchesCode
  })
  // dans « Commandes prévues », celles qui ont une date passent en tête, de la plus proche à la plus lointaine
  if (activeTab === PLANNED_TAB) {
    filtered.sort((a, b) => {
      const da = isPlannedOtherDay(a, today) ? plannedDay(a)! : "9999-12-31"
      const db = isPlannedOtherDay(b, today) ? plannedDay(b)! : "9999-12-31"
      return da.localeCompare(db)
    })
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE))
  const currentPage = Math.min(page, totalPages)
  const paged = filtered.slice((currentPage - 1) * PER_PAGE, currentPage * PER_PAGE)

  const handleSearchName = (v: string) => { setSearchName(v); setPage(1) }
  const handleSearchCode = (v: string) => { setSearchCode(v); setPage(1) }
  const handleTab = (t: string) => { setActiveTab(t); setPage(1)   }

  const handleAssign = async (orderId: string, userId: string | null) => {
    setAssigning(orderId)
    setAssignError("")
    try {
      const res = await fetch(`/api/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setAssignError(data.error || "Erreur lors de l'affectation")
        setAssigning(null)
        return
      }
      await load()
    } catch (error) {
      console.error("Erreur affectation:", error)
      setAssignError("Erreur interne")
    } finally {
      setAssigning(null)
    }
  }

  const handleSendToCashier = async (orderId: string) => {
    const cashierId = sendCashier[orderId]
    if (!cashierId) return
    setSending(orderId)
    setSendError("")
    setSendFailedId(null)
    try {
      const res = await fetch(`/api/orders/${orderId}/send`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cashierId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setSendError(data.error || "Erreur lors de l'envoi")
        setSendFailedId(orderId)
        return
      }
      await load()
    } catch (error) {
      console.error("Erreur envoi caisse:", error)
      setSendError("Erreur interne")
      setSendFailedId(orderId)
    } finally {
      setSending(null)
    }
  }

  const addDraftItem = () => {
    setDraftItems([...draftItems, { productId: "", variantId: "", quantity: 1 }])
  }

  const updateDraftItem = (index: number, patch: Partial<DraftItem>) => {
    setDraftItems((prev) =>
      prev.map((item, i) => (i === index ? { ...item, ...patch } : item))
    )
  }

  const removeDraftItem = (index: number) => {
    setDraftItems((prev) => prev.filter((_, i) => i !== index))
  }

  // Prix d'un format : prix spécial ClientPrice du client partenaire (isPartner) choisi, sinon prix public moins sa remise
  // (même règle que la page Ventes ; le serveur recalcule de son côté)
  const selectedPartnerClient = partnerClients.find((p) => p.id === form.clientId) ?? null
  const unitPriceOf = (variant: { id: string; price: number }): number =>
    selectedPartnerClient?.isPartner
      ? partnerPrices[variant.id] ?? applyPartnerDiscount(variant.price, selectedPartnerClient.discountPercent)
      : variant.price

  const choosePartnerClient = async (clientId: string) => {
    const partner = partnerClients.find((p) => p.id === clientId) ?? null
    setPartnerPrices({})
    setForm((prev) => ({
      ...prev,
      clientId,
      customerName: prev.customerName || partner?.name || "",
      customerPhone: prev.customerPhone || partner?.phone || "",
    }))
    if (!partner?.isPartner) return
    try {
      const res = await fetch(`/api/partenaires/${partner.id}/prix`)
      if (!res.ok) return
      const data: { products?: { variants?: { id: string; partnerPrice: number | null }[] }[] } = await res.json()
      const map: Record<string, number> = {}
      for (const product of data.products ?? []) {
        for (const variant of product.variants ?? []) {
          if (typeof variant.partnerPrice === "number") map[variant.id] = variant.partnerPrice
        }
      }
      setPartnerPrices(map)
    } catch {}
  }

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError("")
    setSubmitting(true)
    try {
      const items = draftItems
        .filter((item) => item.productId && item.variantId)
        .map((item) => {
          const product = products.find((p) => p.id === item.productId)
          const variant = product?.variants.find((v) => v.id === item.variantId)
          return {
            productId: item.productId,
            variantId: item.variantId,
            name: product?.name || "Produit",
            format: variant?.format || "",
            quantity: item.quantity,
            price: variant ? unitPriceOf(variant) : 0,
          }
        })

      const pickup = form.deliveryMode === "PICKUP"
      if (!form.customerName || !form.customerPhone || (!pickup && !form.address) || items.length === 0) {
        setFormError("Client, téléphone, adresse et au moins un article sont requis")
        setSubmitting(false)
        return
      }
      if (!pickup && !form.deliveryZoneId) {
        setFormError("Choisissez une zone de livraison")
        setSubmitting(false)
        return
      }

      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          address: pickup ? "Retrait sur place" : form.address,
          deliveryZoneId: pickup ? null : form.deliveryZoneId,
          clientId: form.clientId || null,
          source: "OPERATOR",
          items,
          ...(orderPointId ? { pointOfSaleId: orderPointId } : {}),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setFormError(data.error || "Erreur lors de la création")
        setSubmitting(false)
        return
      }
      setShowModal(false)
      setForm(EMPTY_ORDER_FORM)
      setPartnerPrices({})
      setDraftItems([{ productId: "", variantId: "", quantity: 1 }])
      await load()
    } catch (error) {
      console.error("Erreur création commande:", error)
      setFormError("Erreur interne, réessayez")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="text-xl sm:text-2xl font-bold text-adm-ink">Commandes</h1>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-end">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70" />
            <input
              type="text"
              placeholder="Nom du client..."
              value={searchName}
              onChange={(e) => handleSearchName(e.target.value)}
              className="w-full sm:w-56 pl-9 pr-4 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
            />
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70" />
            <input
              type="text"
              placeholder="Code commande..."
              value={searchCode}
              onChange={(e) => handleSearchCode(e.target.value)}
              className="w-full sm:w-56 pl-9 pr-4 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
            />
          </div>
          <Link
            href="/admin/archives"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-adm-ink/85 bg-white border border-adm-field hover:bg-adm-head rounded-lg transition-colors"
          >
            <Archive className="h-4 w-4" />
            Archives
          </Link>
          <button
            onClick={() => setShowModal(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-linear-to-r from-adm-accent to-adm-deep hover:opacity-90 rounded-lg transition-colors"
          >
            <Plus className="h-4 w-4" />
            Nouvelle commande
          </button>
        </div>
      </div>

      {dayFilter && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-tile border border-primary/30 bg-primary/5 px-3 py-2 sm:px-4">
          <p className="text-sm font-semibold text-adm-accent">
            Commandes du {new Date(`${dayFilter}T12:00:00`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" })} : {activeOrders.length}
            <span className="font-normal text-adm-muted"> · {activeOrders.filter((o) => o.paymentStatus === "PAID").length} payée{activeOrders.filter((o) => o.paymentStatus === "PAID").length > 1 ? "s" : ""}</span>
          </p>
          <button type="button" onClick={() => { setDayFilter(""); setPage(1); window.history.replaceState(null, "", "/admin/commandes") }} className="min-h-11 rounded-lg border border-adm-field bg-white px-4 text-sm font-semibold text-adm-ink/85 hover:bg-adm-head">
            Toutes les dates
          </button>
        </div>
      )}
      {deleteNotice && (
        <p role="status" className={`rounded-lg border px-3 py-2 text-sm ${deleteNotice.ok ? "border-green-200 bg-green-50 text-green-700" : "border-red-200 bg-red-50 text-red-700"}`}>{deleteNotice.text}</p>
      )}

      <div className="flex gap-2 overflow-x-auto pb-2">
        {statusFilters.map((tab) => (
          <button
            key={tab}
            onClick={() => handleTab(tab)}
            className={`px-4 py-2 text-sm font-medium rounded-lg whitespace-nowrap transition-colors ${
              activeTab === tab
                ? "bg-linear-to-r from-adm-accent to-adm-deep text-white"
                : "bg-white text-adm-muted border border-adm-line hover:bg-adm-head"
            }`}
          >
            {tab}
            {tab !== "Toutes" && (
              <span className="ml-1.5 text-xs opacity-70">
                ({activeOrders.filter((o) => inTab(o, tab)).length})
              </span>
            )}
          </button>
        ))}
      </div>

      <div className="space-y-4">
        {loading && (
          <div className="bg-adm-tile rounded-tile border border-adm-line p-4 sm:p-8 text-center">
            <p className="text-sm text-adm-muted">Chargement des commandes...</p>
          </div>
        )}
        {!loading && paged.map((order) => (
          <div
            key={order.id}
            // commande prévue un autre jour qu'aujourd'hui : fond bleu clair (demande du 2026-10-24)
            className={`rounded-tile border overflow-hidden ${
              isPlannedOtherDay(order, today) ? "bg-blue-50 border-blue-200" : "bg-white border-adm-line"
            }`}
          >
            <button
              onClick={() => setExpanded(expanded === order.id ? null : order.id)}
              className="w-full text-left p-3 sm:p-4 hover:bg-adm-head transition-colors"
            >
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1 flex-wrap">
                    <ShoppingCart className="h-4 w-4 text-adm-muted/70" />
                    <span className="text-sm font-mono font-medium text-adm-ink">
                      {order.orderNumber}
                    </span>
                    <span
                      className={`px-2 py-0.5 text-xs font-medium rounded-full ${
                        sourceLabels[order.source]?.className || "bg-adm-head text-adm-muted"
                      }`}
                    >
                      {sourceLabels[order.source]?.label || order.source || "En ligne"}
                    </span>
                    {order.paymentStatus && (
                      <span
                        className={`px-2 py-0.5 text-xs font-medium rounded-full ${
                          paymentStatusConfig[order.paymentStatus]?.className || "bg-adm-head text-adm-muted"
                        }`}
                      >
                        {paymentStatusConfig[order.paymentStatus]?.label || order.paymentStatus}
                      </span>
                    )}
                    {order.status && (
                      <span
                        className={`px-2 py-0.5 text-xs font-medium rounded-full ${
                          getStatusColor(order.status) || "bg-adm-head text-adm-muted"
                        }`}
                      >
                        {orderStatusLabel(order)}
                      </span>
                    )}
                    {/* date de livraison (ou de retrait) prévue, quand elle a été saisie */}
                    {order.delivery?.scheduledDate && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">
                        <CalendarClock className="h-3.5 w-3.5" />
                        {order.delivery.mode === "PICKUP" ? "Retrait prévu le" : "Livraison prévue le"} {formatPlannedDay(order.delivery.scheduledDate)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="break-words text-xs sm:text-sm font-medium text-adm-ink/85">{order.customerName}</p>
                    {order.client?.isPartner && (
                      <span
                        title="Client partenaire lié à cette commande"
                        className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800"
                      >
                        Partenaire : {order.client.name || order.customerName}
                      </span>
                    )}
                  </div>
                  {/* qui a créé la commande, et qui l'a encaissée (caissière à qui elle a été transmise, ou vente faite en caisse) */}
                  {(() => {
                    const cashier = order.cashierName ?? (order.source === "CAISSE" ? order.userName ?? null : null)
                    if (!order.userName && !cashier) return null
                    return (
                      <p className="break-words text-xs text-adm-muted">
                        {order.userName && order.userName !== cashier ? <>Créée par <span className="font-semibold text-adm-ink/85">{order.userName}</span></> : null}
                        {cashier ? <>{order.userName && order.userName !== cashier ? " · " : ""}{order.paymentStatus === "PAID" ? "encaissée par" : "transmise à"} <span className="font-semibold text-adm-ink/85">{cashier}</span></> : null}
                      </p>
                    )
                  })()}
                </div>
                <div className="flex items-center gap-2 sm:gap-3 shrink-0">
                  {!isOperateur && (
                    <Link
                      href={(order.paymentStatus === "PAID" && order.ticketGenerated) ? `/admin/commandes/${order.id}/facture` : order.paymentStatus === "PAID" ? "#" : `/admin/commandes/${order.id}/facture`}
                      onClick={(e) => {
                        e.stopPropagation()
                        if (order.paymentStatus === "PAID") e.preventDefault()
                      }}
                      aria-disabled={order.paymentStatus === "PAID"}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border rounded-lg transition-colors ${order.paymentStatus === "PAID" ? "bg-adm-head text-adm-muted/70 border-adm-line cursor-not-allowed" : "text-adm-accent bg-adm-soft hover:bg-adm-soft border-adm-accent/30"}`}
                    >
                      <Receipt className="h-3.5 w-3.5" />
                      {order.paymentStatus === "PAID" ? "Ticket de caisse" : "Établir le ticket de caisse"}
                    </Link>
                  )}
                  {isOperateur && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        setExpanded(expanded === order.id ? null : order.id)
                      }}
                      title={isSentToCashier(order) && order.cashierName ? `Transmise à ${order.cashierName}` : undefined}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                        isSentToCashier(order)
                          ? "border border-green-200 bg-green-50 text-green-700 hover:bg-green-100"
                          : "text-white bg-linear-to-r from-adm-accent to-adm-deep hover:opacity-90"
                      }`}
                    >
                      {isSentToCashier(order) ? <CheckCircle2 className="h-3.5 w-3.5" /> : <BellRing className="h-3.5 w-3.5" />}
                      {isSentToCashier(order) ? "Commande envoyée" : "Envoyer à la caisse"}
                    </button>
                  )}
                  <div className="hidden sm:block text-right">
                    <p className="text-sm font-semibold text-adm-ink">
                      {formatPrice(order.total)}
                    </p>
                    <p className="text-xs text-adm-muted">{formatDate(order.createdAt)}</p>
                  </div>
                  <ChevronDown
                    className={`h-5 w-5 text-adm-muted/70 transition-transform ${
                      expanded === order.id ? "rotate-180" : ""
                    }`}
                  />
                </div>
              </div>
            </button>

            {canSendPlanned(order) && (
              <div className="flex flex-col gap-2 border-t border-blue-200 px-3 py-2.5 sm:flex-row sm:items-center sm:px-4">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-adm-deep sm:shrink-0">
                  <BellRing className="h-4 w-4" />
                  {order.cashierName ? <>Transmise à {order.cashierName}</> : "Envoyer à la caisse"}
                </p>
                <select
                  aria-label={`Caissière pour la commande ${order.orderNumber}`}
                  className="min-h-11 flex-1 rounded-lg border border-adm-field bg-white px-3 py-2 text-base focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent sm:text-sm"
                  value={sendCashier[order.id] ?? ""}
                  disabled={sending === order.id}
                  onChange={(e) => setSendCashier((prev) => ({ ...prev, [order.id]: e.target.value }))}
                >
                  <option value="">{cashiers.length === 0 ? "Aucune caissière disponible" : "Choisir une caissière…"}</option>
                  {cashiers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name ?? c.email}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={sending === order.id || !sendCashier[order.id] || sendCashier[order.id] === order.cashierId}
                  onClick={() => handleSendToCashier(order.id)}
                  className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
                >
                  <BellRing className="h-4 w-4" />
                  {sending === order.id ? "Envoi…" : order.cashierId ? "Changer de caissière" : "Envoyer à la caisse"}
                </button>
                {sendError && sendFailedId === order.id &&<p className="text-xs text-red-600 sm:basis-full">{sendError}</p>}
              </div>
            )}

            {expanded === order.id && (
              <div className="border-t border-adm-line bg-adm-head p-3 sm:p-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <h4 className="text-xs font-semibold text-adm-muted uppercase tracking-wider mb-2">
                      Articles
                    </h4>
                    <div className="space-y-2">
                      {order.items.map((item, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between text-sm bg-white p-2 rounded-lg border border-adm-line gap-2"
                        >
                          <span className="min-w-0 break-words text-adm-ink/85">
                            {item.name}
                            {item.format ? ` — ${item.format}` : ""}
                          </span>
                          <span className="text-adm-muted">x{item.quantity}</span>
                          <span className="font-medium text-adm-ink">
                            {formatPrice(item.total)}
                          </span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between text-sm font-semibold pt-2 border-t border-adm-line">
                        <span className="text-adm-ink">Total</span>
                        <span className="text-adm-ink">
                          {formatPrice(order.total)}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div>
                    <h4 className="text-xs font-semibold text-adm-muted uppercase tracking-wider mb-2">
                      Informations de livraison
                    </h4>
                    <div className="space-y-2 text-sm bg-white p-2.5 sm:p-3 rounded-lg border border-adm-line">
                      <p className="break-words text-adm-ink/85">
                        <span className="font-medium text-adm-muted">Adresse: </span>
                        {order.delivery
                          ? `${order.delivery.address}${order.delivery.district ? ` — ${order.delivery.district}` : ""} (${order.delivery.city})`
                          : "—"}
                      </p>
                      {order.delivery?.scheduledDate && (
                        <p className="text-adm-ink/85">
                          <span className="font-medium text-adm-muted">{order.delivery.mode === "PICKUP" ? "Retrait prévu : " : "Livraison prévue : "}</span>
                          <span className="font-semibold text-blue-800">{formatPlannedDay(order.delivery.scheduledDate)}</span>
                        </p>
                      )}
                      <p className="text-adm-ink/85">
                        <span className="font-medium text-adm-muted">Paiement: </span>
                        {paymentLabels[order.paymentMethod] || order.paymentMethod || "—"}
                      </p>
                      {order.pointOfSale && (
                        <p className="text-adm-ink/85">
                          <span className="font-medium text-adm-muted">Point de vente: </span>
                          {order.pointOfSale.name}
                        </p>
                      )}
                      {order.paymentStatus && (
                        <p className="text-adm-ink/85">
                          <span className="font-medium text-adm-muted">Statut paiement: </span>
                          <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded-full ${
                            paymentStatusConfig[order.paymentStatus]?.className || "bg-adm-head text-adm-muted"
                          }`}>
                            {paymentStatusConfig[order.paymentStatus]?.label || order.paymentStatus}
                          </span>
                        </p>
                      )}
                      <p className="break-words text-adm-ink/85">
                        <span className="font-medium text-adm-muted">Créé par: </span>
                        {order.userName || "Système"}
                      </p>
                      <p className="break-words text-adm-ink/85">
                        <span className="font-medium text-adm-muted">Client: </span>
                        {order.customerEmail || "email non renseigné"} | {order.customerPhone}
                      </p>
                      {order.delivery?.notes && (
                        <p className="text-adm-ink/85">
                          <span className="font-medium text-adm-muted">Notes: </span>
                          {order.delivery.notes}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 space-y-3">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <select
                          className="flex-1 rounded-lg border border-adm-field px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                          defaultValue={order.userId ?? ""}
                          disabled={assigning === order.id}
                          onChange={(e) => {
                            const v = e.target.value
                            handleAssign(order.id, v === "" ? null : v)
                          }}
                        >
                          <option value="">Non assigné</option>
                          {users
                            .filter((u) => u.isActive !== false)
                            .map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name} ({u.role})
                              </option>
                            ))}
                        </select>
                      </div>
                      {assignError && assigning !== order.id && (
                        <p className="text-xs text-red-600">{assignError}</p>
                      )}
                      {!isOperateur && (
                        <Link
                          href={order.paymentStatus === "PAID" ? "#" : `/admin/commandes/${order.id}/facture`}
                          aria-disabled={order.paymentStatus === "PAID"}
                          className={`inline-flex items-center justify-center gap-2 w-full px-4 py-2.5 text-sm font-semibold rounded-lg transition-colors ${order.paymentStatus === "PAID" ? "bg-adm-head text-adm-muted/70 cursor-not-allowed" : "text-white bg-linear-to-r from-adm-accent to-adm-deep hover:opacity-90"}`}
                          onClick={(e) => { if (order.paymentStatus === "PAID") e.preventDefault() }}
                        >
                          <Receipt className="h-4 w-4" />
                          {order.paymentStatus === "PAID" ? "Ticket de caisse établi" : "Établir la facture"}
                        </Link>
                      )}

                      {/* administrateur : suppression d'une commande en attente (le serveur refuse si elle a engagé quelque chose) */}
                      {role === "ADMIN" && order.paymentStatus !== "PAID" && (order.status === "PENDING" || order.status === "SENT_TO_CASHIER") && (
                        <button
                          type="button"
                          onClick={() => deleteOrder(order)}
                          disabled={deletingId !== null}
                          className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-red-200 bg-white px-4 text-sm font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50"
                        >
                          {deletingId === order.id ? "Suppression…" : "Supprimer cette commande en attente"}
                        </button>
                      )}

                      {isOperateur && !canSendPlanned(order) && (
                        <div className="space-y-2 rounded-lg border border-adm-accent/30 bg-adm-soft/60 p-2.5">
                          <p className="flex items-center gap-1.5 text-xs font-semibold text-adm-deep">
                            <BellRing className="h-3.5 w-3.5" />
                            {isSentToCashier(order) ? "Commande envoyée à la caisse" : "Transmettre à la caisse"}
                          </p>
                          {order.cashierName && (
                            <p className="text-xs text-adm-accent">
                              Transmise à <span className="font-semibold">{order.cashierName}</span>
                            </p>
                          )}
                          <div className="flex flex-col sm:flex-row gap-2">
                            <select
                              className="flex-1 rounded-lg border border-adm-field px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                              value={sendCashier[order.id] ?? ""}
                              disabled={sending === order.id}
                              onChange={(e) => setSendCashier((prev) => ({ ...prev, [order.id]: e.target.value }))}
                            >
                              <option value="">Choisir une caissière…</option>
                              {cashiers.map((c) => (
                                <option key={c.id} value={c.id}>
                                  {c.name ?? c.email} ({c.role})
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              disabled={sending === order.id || !sendCashier[order.id] || sendCashier[order.id] === order.cashierId}
                              onClick={() => handleSendToCashier(order.id)}
                              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg text-white bg-linear-to-r from-adm-accent to-adm-deep hover:opacity-90 disabled:opacity-50"
                            >
                              <BellRing className="h-4 w-4" />
                              {sending === order.id ? "Envoi…" : isSentToCashier(order) ? "Changer de caissière" : "Envoyer à la caisse"}
                            </button>
                          </div>
                          {cashiers.length === 0 && (
                            <p className="text-xs text-adm-muted">Aucune caissière disponible.</p>
                          )}
                          {sendError && sending !== order.id && (
                            <p className="text-xs text-red-600">{sendError}</p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        ))}
        {!loading && filtered.length === 0 && (
          <div className="bg-adm-tile rounded-tile border border-adm-line p-4 sm:p-8 text-center">
            <ShoppingCart className="h-10 w-10 text-adm-muted/70 mx-auto mb-3" />
            <p className="text-sm text-adm-muted">Aucune commande trouvée</p>
          </div>
        )}
        {!loading && filtered.length > 0 && (
          <div className="flex flex-col sm:flex-row items-center justify-between rounded-tile border border-adm-line bg-adm-tile px-3 py-2 sm:px-4 sm:py-3 gap-2 sm:gap-0">
            <p className="text-xs text-adm-muted">
              {filtered.length} résultat{filtered.length > 1 ? "s" : ""} · Page {currentPage}/{totalPages}
            </p>
            <div className="flex min-w-0 max-w-full items-center gap-1 overflow-x-auto">
              <button onClick={() => setPage(1)} disabled={currentPage <= 1} className="rounded-md px-2.5 py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&laquo;</button>
              <button onClick={() => setPage(currentPage - 1)} disabled={currentPage <= 1} className="rounded-md px-2.5 py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&lsaquo;</button>
              {Array.from({ length: totalPages }, (_, i) => i + 1).filter((p) => p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1).reduce<(number | string)[]>((acc, p, i, arr) => { if (i > 0 && typeof arr[i - 1] === "number" && p - (arr[i - 1] as number) > 1) acc.push("..."); acc.push(p); return acc; }, []).map((p, i) => typeof p === "string" ? <span key={`e${i}`} className="px-1.5 text-xs text-adm-muted/70">…</span> : <button key={p} onClick={() => setPage(p)} className={`min-w-[28px] rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${p === currentPage ? "bg-linear-to-r from-adm-accent to-adm-deep text-white" : "text-adm-muted hover:bg-adm-head"}`}>{p}</button>)}
              <button onClick={() => setPage(currentPage + 1)} disabled={currentPage >= totalPages} className="rounded-md px-2.5 py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&rsaquo;</button>
              <button onClick={() => setPage(totalPages)} disabled={currentPage >= totalPages} className="rounded-md px-2.5 py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&raquo;</button>
            </div>
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4 overflow-y-auto">
          <div className="bg-white sm:rounded-tile rounded-t-2xl shadow-xl w-full sm:max-w-2xl max-w-full max-h-[90vh] sm:max-h-none my-0 sm:my-8 overflow-y-auto">
            <div className="flex items-center justify-between px-4 py-3 sm:px-6 sm:py-4 border-b border-adm-line">
              <div>
                <h2 className="text-base sm:text-lg font-bold text-adm-ink">Nouvelle commande</h2>
                <p className="text-xs text-adm-muted mt-0.5">Saisie opérateur — source : Opérateur</p>
              </div>
              <button
                onClick={() => setShowModal(false)}
                className="p-2 rounded-lg text-adm-muted/70 hover:text-adm-muted hover:bg-adm-head transition-colors"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateOrder} className="p-4 sm:p-6 space-y-4 sm:space-y-5">
              {/* client partenaire unifié : ses prix spéciaux s'appliquent aux articles */}
              {partnerClients.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                  <label htmlFor="order-partner" className="block text-xs font-semibold text-amber-900 uppercase tracking-wider mb-1.5">Client partenaire (prix spéciaux)</label>
                  <select
                    id="order-partner"
                    value={form.clientId}
                    onChange={(e) => choosePartnerClient(e.target.value)}
                    className="w-full min-h-11 px-3 py-2.5 text-base sm:text-sm border border-adm-field rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                  >
                    <option value="">Aucun - prix public</option>
                    {partnerClients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}{p.type ? ` (${p.type})` : ""}{p.discountPercent ? ` · remise ${p.discountPercent} %` : ""}
                      </option>
                    ))}
                  </select>
                  {selectedPartnerClient?.isPartner && (
                    <p className="mt-1 text-xs text-amber-900">
                      Client partenaire sélectionné : {selectedPartnerClient.name}. Prix spéciaux ClientPrice appliqués, sinon prix public moins remise.
                    </p>
                  )}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-adm-muted uppercase tracking-wider mb-1.5">Client *</label>
                  <input
                    type="text"
                    value={form.customerName}
                    onChange={(e) => setForm({ ...form, customerName: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                    placeholder="Nom du client"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-adm-muted uppercase tracking-wider mb-1.5">Téléphone *</label>
                  <input
                    type="text"
                    value={form.customerPhone}
                    onChange={(e) => setForm({ ...form, customerPhone: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                    placeholder="+242..."
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-adm-muted uppercase tracking-wider mb-1.5">Email</label>
                  <input
                    type="email"
                    value={form.customerEmail}
                    onChange={(e) => setForm({ ...form, customerEmail: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                    placeholder="optionnel"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-adm-muted uppercase tracking-wider mb-1.5">Paiement</label>
                  <select
                    value={form.paymentMethod}
                    onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                  >
                    <option value="CASH_ON_DELIVERY">Paiement à la livraison</option>
                    <option value="MOBILE_MONEY">Mobile Money</option>
                    <option value="CARD">Carte bancaire</option>
                  </select>
                </div>
                {/* commerciaux et responsable commercial : point de vente de la commande (réglé dans Paramètres) */}
                {isCommercialRole(role) && commercialPoints.length > 0 && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-adm-muted uppercase tracking-wider mb-1.5">Point de vente</label>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {commercialPoints.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setOrderPointId(p.id)}
                          aria-pressed={orderPointId === p.id}
                          className={`min-h-11 rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors ${orderPointId === p.id ? "border-primary bg-linear-to-r from-adm-accent to-adm-deep text-white" : "border-adm-field bg-white text-adm-ink/85 hover:bg-adm-head"}`}
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>
                    <p className="mt-1 text-xs text-adm-muted">La caisse prendra le stock sur ce point de vente au moment du ticket.</p>
                  </div>
                )}
                <div className="sm:col-span-2 grid grid-cols-2 gap-2">
                  {([["DELIVERY", "Livraison à domicile"], ["PICKUP", "Retrait sur place"]] as const).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setForm({ ...form, deliveryMode: mode })}
                      className={`min-h-11 rounded-lg border-2 px-3 text-sm font-semibold transition-colors ${
                        form.deliveryMode === mode ? "border-adm-accent bg-adm-soft text-adm-accent" : "border-adm-line text-adm-muted hover:bg-adm-head"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="order-scheduled-date" className="block text-xs font-semibold text-adm-muted uppercase tracking-wider mb-1.5">
                    {form.deliveryMode === "PICKUP" ? "Date de retrait prévue" : "Date de livraison prévue"}
                  </label>
                  <input
                    id="order-scheduled-date"
                    type="date"
                    min={brazzavilleDay()}
                    value={form.scheduledDate}
                    onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })}
                    className="w-full min-h-11 px-3 py-2.5 text-base sm:text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                  />
                  <p className="mt-1 text-xs text-adm-muted">Une commande prévue un autre jour qu&apos;aujourd&apos;hui apparaît dans l&apos;onglet « Commandes prévues ».</p>
                </div>
                {form.deliveryMode === "DELIVERY" && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-adm-muted uppercase tracking-wider mb-1.5">Zone de livraison *</label>
                  <select
                    required
                    value={form.deliveryZoneId}
                    onChange={(e) => setForm({ ...form, deliveryZoneId: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                  >
                    <option value="">Choisir une zone...</option>
                    {zones.map((zone) => (
                      <option key={zone.id} value={zone.id}>
                        {zone.name} — {formatPrice(zone.baseFee)}
                      </option>
                    ))}
                  </select>
                </div>
                )}
                {form.deliveryMode === "DELIVERY" && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-adm-muted uppercase tracking-wider mb-1.5">Adresse de livraison *</label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                    placeholder="Quartier, rue..."
                  />
                </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-adm-muted uppercase tracking-wider mb-1.5">Quartier / District</label>
                  <input
                    type="text"
                    value={form.district}
                    onChange={(e) => setForm({ ...form, district: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-adm-muted uppercase tracking-wider mb-1.5">Notes</label>
                  <input
                    type="text"
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    className="w-full px-3 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="block text-xs font-semibold text-adm-muted uppercase tracking-wider">Articles *</label>
                  <button
                    type="button"
                    onClick={addDraftItem}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-adm-accent hover:text-adm-accent"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Ajouter un article
                  </button>
                </div>
                <div className="space-y-2">
                  {draftItems.map((item, index) => {
                    const product = products.find((p) => p.id === item.productId)
                    const variants = product?.variants || []
                    const variant = variants.find((v) => v.id === item.variantId)
                    return (
                      <div key={index} className="flex flex-col sm:flex-row gap-2 items-stretch sm:items-center bg-adm-head p-2.5 rounded-lg border border-adm-line">
                        <select
                          value={item.productId}
                          onChange={(e) => {
                            const productId = e.target.value
                            const firstVariant = products.find((p) => p.id === productId)?.variants[0]
                            updateDraftItem(index, { productId, variantId: firstVariant?.id || "" })
                          }}
                          className="flex-1 px-3 py-2 text-sm border border-adm-field rounded-lg bg-white focus:outline-none"
                        >
                          <option value="">Produit...</option>
                          {products.map((p) => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                          ))}
                        </select>
                        <select
                          value={item.variantId}
                          onChange={(e) => updateDraftItem(index, { variantId: e.target.value })}
                          className="flex-1 px-3 py-2 text-sm border border-adm-field rounded-lg bg-white focus:outline-none"
                          disabled={!item.productId}
                        >
                          <option value="">Format...</option>
                          {variants.map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.format} — {formatPrice(unitPriceOf(v))}{unitPriceOf(v) !== v.price ? ` (public ${formatPrice(v.price)})` : ""}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min={1}
                          value={item.quantity}
                          onChange={(e) => updateDraftItem(index, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                          className="w-20 px-3 py-2 text-sm border border-adm-field rounded-lg bg-white focus:outline-none"
                        />
                        <span className="text-sm font-semibold text-adm-ink w-28 text-right sm:text-left">
                          {variant ? formatPrice(unitPriceOf(variant) * item.quantity) : ""}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeDraftItem(index)}
                          disabled={draftItems.length === 1}
                          className="p-2 rounded-lg text-adm-muted/70 hover:text-red-600 hover:bg-red-50 transition-colors disabled:opacity-30"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>

              {formError && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">
                  {formError}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2 border-t border-adm-line">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2.5 text-sm font-semibold text-adm-muted bg-adm-head hover:bg-adm-soft rounded-lg transition-colors"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-linear-to-r from-adm-accent to-adm-deep hover:opacity-90 rounded-lg transition-colors disabled:opacity-60"
                >
                  {submitting ? "Création..." : "Créer la commande"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  )
}
