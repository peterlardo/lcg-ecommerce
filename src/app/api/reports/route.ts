import { NextResponse } from "next/server"
import { LOW_STOCK_THRESHOLD } from "@/lib/stock-threshold"
import type { Prisma } from "@prisma/client"
import { getPrisma } from "@/lib/prisma";
import { requireManagementAccess, getUserPointOfSaleIds, saleMovementsFilter, isComptable, b2bOrderScope, seesOnlyOwnOrders, seesAllOrders } from "@/lib/api-auth"
import { auth } from "@/lib/auth"

function startOfDay(date: Date) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  return d
}

function dayKey(date: Date) {
  return startOfDay(date).toISOString().slice(0, 10)
}

function shortDay(date: Date) {
  return date.toLocaleDateString("fr-FR", { weekday: "short" }).replace(".", "")
}

function daysArray(from: Date, count: number) {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(from)
    d.setDate(from.getDate() + i)
    return d
  })
}

function getPeriodRange(period: string, now: Date, fromParam?: string | null, toParam?: string | null) {
  const today = startOfDay(now)
  const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
  if (period === "custom" && fromParam && toParam && DAY_RE.test(fromParam) && DAY_RE.test(toParam)) {
    const from = startOfDay(new Date(fromParam + "T00:00:00"))
    const to = startOfDay(new Date(toParam + "T00:00:00"))
    if (!Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime())) {
      const [a, b] = from <= to ? [from, to] : [to, from]
      const dayCount = Math.round((b.getTime() - a.getTime()) / 86400000) + 1
      const fmt = (d: Date) => d.toLocaleDateString("fr-FR")
      return { from: a, to: b, label: `Du ${fmt(a)} au ${fmt(b)}`, dayCount }
    }
  }
  switch (period) {
    case "day":
      return { from: today, to: today, label: "Journée", dayCount: 1 }
    case "week": {
      const from = new Date(today)
      from.setDate(today.getDate() - 6)
      return { from, to: today, label: "Semaine", dayCount: 7 }
    }
    case "quarter": {
      const from = new Date(today)
      from.setDate(today.getDate() - 89)
      return { from, to: today, label: "Trimestre", dayCount: 90 }
    }
    case "month":
    default: {
      const from = new Date(today)
      from.setDate(today.getDate() - 29)
      return { from, to: today, label: "Mois", dayCount: 30 }
    }
  }
}

const supplyTypes = ["IN", "PRODUCTION", "TRANSFER_IN", "RETURN"]

// Une vente entre dans le chiffre d'affaires dès qu'elle est encaissée (ticket établi à la caisse),
// et au plus tard quand la commande part en livraison. Ne compter que les commandes livrées laissait
// de côté tout ce que la caisse encaisse sur place : ces commandes restent « envoyées à la caisse ».
const REVENUE_STATUSES = ["OUT_FOR_DELIVERY", "DELIVERED"] as const
const isRevenue = (o: { status: string; paymentStatus?: string | null }) =>
  o.paymentStatus === "PAID" || (REVENUE_STATUSES as readonly string[]).includes(o.status)

const orderSelect = {
  id: true,
  orderNumber: true,
  customerName: true,
  customerPhone: true,
  status: true,
  paymentMethod: true,
  paymentStatus: true,
  total: true,
  source: true,
  pointOfSaleId: true,
  createdAt: true,
  // qui a créé la commande, et la caissière qui l'a encaissée (ventes du jour par caissière)
  userId: true,
  cashierId: true,
  user: { select: { name: true } },
  cashier: { select: { name: true } },
  items: {
    select: {
      id: true,
      productId: true,
      quantity: true,
      price: true,
      total: true,
      variant: { select: { format: true, product: { select: { name: true } } } },
    },
  },
} as const

const variantSelect = {
  id: true,
  format: true,
  price: true,
  stock: true,
  product: { select: { name: true, category: { select: { name: true } } } },
} as const

const movementSelect = {
  id: true,
  type: true,
  quantity: true,
  reason: true,
  reference: true,
  createdAt: true,
  variant: { select: { format: true, product: { select: { name: true } } } },
  pointOfSale: { select: { name: true } },
} as const

const reservationSelect = {
  id: true,
  client: true,
  type: true,
  date: true,
  heure: true,
  status: true,
  pointOfSaleId: true,
  createdAt: true,
} as const

const deliverySelect = {
  id: true,
  status: true,
  address: true,
  deliveredAt: true,
  createdAt: true,
  order: { select: { orderNumber: true, customerName: true } },
} as const

const cashSessionSelect = {
  id: true,
  status: true,
  openedAt: true,
  openingBalance: true,
  closingBalance: true,
  pointOfSale: { select: { name: true, code: true } },
} as const

const lotSelect = {
  id: true,
  lotNumber: true,
  initialQuantity: true,
  remainingQuantity: true,
  productionDate: true,
  expiryDate: true,
  status: true,
  notes: true,
  createdAt: true,
  variant: { select: { format: true, price: true, product: { select: { name: true, category: { select: { name: true } } } } } },
  _count: { select: { allocations: true } },
} as const

export async function GET(request: Request) {
  const forbidden = await requireManagementAccess(["ADMIN", "STOCK_MANAGER", "DELIVERY_AGENT", "COMMERCIAL", "COMPTABLE", "OPERATEUR_ACCUEIL"], [["rapports"]])
  if (forbidden) return forbidden

  try {
    const { searchParams } = new URL(request.url)
    const period = searchParams.get("period") || "month"
    const fromParam = searchParams.get("from")
    const toParam = searchParams.get("to")
    const weekOffset = parseInt(searchParams.get("weekOffset") || "0", 10)
    const livraisonWeekOffset = parseInt(searchParams.get("livraisonWeekOffset") || "0", 10)
    const clientParam = (searchParams.get("client") || "").trim()
    const dateParam = searchParams.get("date") || ""
    const userIdParam = searchParams.get("userId") || ""

    const posFilter = await getUserPointOfSaleIds()
    const allowedPosIds = posFilter?.posIds ?? null

    const session = await auth()
    const role = session?.user?.role
    const selfId = session!.user!.id

    // Points de vente actifs (Comptoir LCG, Stock Mobile…) visibles par l'utilisateur.
    const pointsOfSale = await getPrisma().pointOfSale.findMany({
      where: { isActive: true, ...(allowedPosIds !== null ? { id: { in: allowedPosIds } } : {}) },
      select: { id: true, name: true, code: true },
      orderBy: { name: "asc" },
    })
    // ?pos=<id> : rapport d'un seul point de vente ; absent ou "all" : tous.
    const posParam = searchParams.get("pos") || "all"
    const selectedPos = pointsOfSale.find((p) => p.id === posParam) ?? null
    const posIds = selectedPos ? [selectedPos.id] : allowedPosIds

    const posClause =
      posIds !== null
        ? { pointOfSaleId: posIds.length > 0 ? { in: posIds } : { in: [] } }
        : null
    // Emplacements dont on additionne le stock réel (PointOfSaleStock).
    const stockPosIds = selectedPos ? [selectedPos.id] : pointsOfSale.map((p) => p.id)

    const ownScope: Prisma.OrderWhereInput = {
      OR: [{ NOT: { notes: { startsWith: "Vente comptoir" } } }, { userId: selfId }],
    }

    const b2bOnly = isComptable(role)
    const b2bScope = b2bOrderScope(role)

    const orderPosFilter: Prisma.OrderWhereInput = b2bOnly
      ? // Filtre strict B2B : les rapports du comptable ne portent que sur
        // les commandes des clients B2B.
          b2bScope
      : seesAllOrders(role)
        ? (posClause ?? {})
        : seesOnlyOwnOrders(role)
          ? { OR: [{ userId: selfId }, { cashierId: selfId }] }
          : { AND: [...(posClause ? [posClause] : []), ownScope] }

    // Mouvements de stock : masque aux non-ADMIN les ventes comptoir des autres
    // vendeurs (leur reference = numero de commande d'autrui).
    const movementFilter: Prisma.StockMovementWhereInput = {
      ...saleMovementsFilter(role, selfId),
      ...(selectedPos ? { pointOfSaleId: selectedPos.id } : {}),
      ...(b2bOnly
        ? { reference: { in: (await getPrisma().order.findMany({ where: b2bScope, select: { orderNumber: true } })).map((o) => o.orderNumber) } }
        : {}),
    }

    const now = new Date()
    const todayStart = startOfDay(now)
    const { from: periodFrom, to: periodTo, dayCount, label: periodLabel } = getPeriodRange(period, now, fromParam, toParam)
    // Sans borne de fin, une période personnalisée comptait aussi les commandes postérieures.
    const periodEnd = new Date(periodTo)
    periodEnd.setHours(23, 59, 59, 999)

    const sevenDaysAgo = new Date(todayStart)
    sevenDaysAgo.setDate(todayStart.getDate() - 6)

    const weekStart = new Date(todayStart)
    weekStart.setDate(todayStart.getDate() - todayStart.getDay() + 1 - (weekOffset * 7))
    const weekEnd = new Date(weekStart)
    weekEnd.setDate(weekStart.getDate() + 6)
    weekEnd.setHours(23, 59, 59, 999)

    const livraisonWeekStart = new Date(todayStart)
    livraisonWeekStart.setDate(todayStart.getDate() - todayStart.getDay() + 1 - (livraisonWeekOffset * 7))
    const livraisonWeekEnd = new Date(livraisonWeekStart)
    livraisonWeekEnd.setDate(livraisonWeekStart.getDate() + 6)
    livraisonWeekEnd.setHours(23, 59, 59, 999)

    const trendFrom = new Date(todayStart)
    trendFrom.setMonth(trendFrom.getMonth() - 12)

    const thirtyDaysAgo = new Date(todayStart)
    thirtyDaysAgo.setDate(todayStart.getDate() - 29)

    // Filtres de la carte « Commandes par semaine / mois » (appliques uniquement aux series trend)
    const trendCreatedAt: { gte: Date; lte?: Date } = { gte: trendFrom }
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      const dayFrom = startOfDay(new Date(`${dateParam}T00:00:00`))
      if (!Number.isNaN(dayFrom.getTime())) {
        const dayTo = new Date(dayFrom)
        dayTo.setHours(23, 59, 59, 999)
        trendCreatedAt.gte = dayFrom
        trendCreatedAt.lte = dayTo
      }
    }
    const trendFilter: Record<string, unknown> = { createdAt: trendCreatedAt }
    if (clientParam) trendFilter.customerName = { contains: clientParam, mode: "insensitive" }
    // membre d'équipe choisi : commandes qu'il a créées OU encaissées (caissière à qui elles ont été transmises)
    if (session?.user?.role === "ADMIN" && userIdParam) trendFilter.OR = [{ userId: userIdParam }, { cashierId: userIdParam }]

    const deliveryPosFilter: Prisma.DeliveryWhereInput = selectedPos ? { order: { pointOfSaleId: selectedPos.id } } : {}

    // Comparaison entre points de vente : toujours tous les PDV visibles, quel que soit le filtre.
    const comparisonOrderFilter: Prisma.OrderWhereInput = b2bOnly
      ? b2bScope
      : seesAllOrders(role)
        ? {}
        : seesOnlyOwnOrders(role)
          ? { OR: [{ userId: selfId }, { cashierId: selfId }] }
          : { AND: [...(allowedPosIds !== null ? [{ pointOfSaleId: { in: allowedPosIds } }] : []), ownScope] }

    const [recentOrders, allOrders, variantsRaw, movements, reservations, deliveries, cashSessions, lots, weekOrders, weekReservations, weekDeliveries, trendOrders, posStocks, revenueByPos] = await Promise.all([
      getPrisma().order.findMany({
        where: { createdAt: { gte: sevenDaysAgo }, ...orderPosFilter },
        select: orderSelect,
        orderBy: { createdAt: "asc" },
      }),
      getPrisma().order.findMany({
        where: { createdAt: { gte: periodFrom, lte: periodEnd }, ...orderPosFilter },
        select: orderSelect,
        orderBy: { createdAt: "asc" },
      }),
      getPrisma().productVariant.findMany({ select: variantSelect }),
      getPrisma().stockMovement.findMany({
        where: { createdAt: { gte: periodFrom }, ...movementFilter },
        select: movementSelect,
        orderBy: { createdAt: "desc" },
      }),
      getPrisma().reservation.findMany({ where: posIds !== null ? { pointOfSaleId: posIds.length > 0 ? { in: posIds } : { in: [] } } : {}, select: reservationSelect, orderBy: { createdAt: "desc" }, take: 100 }),
      getPrisma().delivery.findMany({ where: deliveryPosFilter, select: deliverySelect, orderBy: { createdAt: "desc" }, take: 100 }),
      getPrisma().cashSession.findMany({
        where: { openedAt: { gte: periodFrom }, ...(posIds !== null ? { pointOfSaleId: posIds.length > 0 ? { in: posIds } : { in: [] } } : {}) },
        select: cashSessionSelect,
        orderBy: { openedAt: "desc" },
      }),
      getPrisma().productionLot.findMany({
        select: lotSelect,
        orderBy: { createdAt: "desc" },
        take: 200,
      }),
      getPrisma().order.findMany({
        where: { createdAt: { gte: weekStart, lte: weekEnd }, ...orderPosFilter },
        select: orderSelect,
        orderBy: { createdAt: "asc" },
      }),
      getPrisma().reservation.findMany({
        where: { createdAt: { gte: weekStart, lte: weekEnd }, ...(posIds !== null ? { pointOfSaleId: posIds.length > 0 ? { in: posIds } : { in: [] } } : {}) },
        select: reservationSelect,
        orderBy: { createdAt: "asc" },
      }),
      getPrisma().delivery.findMany({
        where: { createdAt: { gte: livraisonWeekStart, lte: livraisonWeekEnd }, ...deliveryPosFilter },
        select: deliverySelect,
        orderBy: { createdAt: "asc" },
      }),
      getPrisma().order.findMany({
        where: { ...orderPosFilter, ...trendFilter },
        select: { createdAt: true, total: true, status: true, orderNumber: true, customerName: true, paymentMethod: true },
        orderBy: { createdAt: "asc" },
      }),
      getPrisma().pointOfSaleStock.findMany({
        where: { pointOfSaleId: { in: pointsOfSale.map((p) => p.id) } },
        select: { variantId: true, pointOfSaleId: true, quantity: true },
      }),
      getPrisma().order.groupBy({
        by: ["pointOfSaleId"],
        where: {
          AND: [
            { createdAt: { gte: periodFrom, lte: periodEnd }, status: { not: "CANCELLED" }, OR: [{ status: { in: [...REVENUE_STATUSES] } }, { paymentStatus: "PAID" }] },
            comparisonOrderFilter,
          ],
        },
        _sum: { total: true },
        _count: { _all: true },
      }),
    ])

    // Stock réel = somme des emplacements retenus (et non l'ancien champ global ProductVariant.stock).
    const stockOf = (variantId: string, ids: string[]) =>
      posStocks.filter((s) => s.variantId === variantId && ids.includes(s.pointOfSaleId)).reduce((sum, s) => sum + s.quantity, 0)
    const variants = variantsRaw.map((v) => ({
      ...v,
      stock: stockOf(v.id, stockPosIds),
      stockByPos: Object.fromEntries(pointsOfSale.map((p) => [p.id, stockOf(v.id, [p.id])])),
    }))

    const byPointOfSale = pointsOfSale.map((p) => {
      const row = revenueByPos.find((r) => r.pointOfSaleId === p.id)
      return {
        id: p.id,
        name: p.name,
        code: p.code,
        revenue: row?._sum.total ?? 0,
        orders: row?._count._all ?? 0,
        stockUnits: posStocks.filter((s) => s.pointOfSaleId === p.id).reduce((sum, s) => sum + s.quantity, 0),
      }
    })

    const activeRecent = recentOrders.filter((o) => o.status !== "CANCELLED")
    const activeRecentDelivered = activeRecent.filter(isRevenue)
    const activeAll = allOrders.filter((o) => o.status !== "CANCELLED")
    const activeAllDelivered = activeAll.filter(isRevenue)
    const todayOrders = activeRecent.filter((o) => o.createdAt >= todayStart)
    const todayOrdersDelivered = activeRecentDelivered.filter((o) => o.createdAt >= todayStart)
    const todayInDelivery = todayOrders.filter((o) => o.status === "OUT_FOR_DELIVERY")
    const todayConfirmed = todayOrders.filter((o) => o.status === "CONFIRMED")

    const yesterdayStart = new Date(todayStart)
    yesterdayStart.setDate(todayStart.getDate() - 1)
    // Articles vendus : même périmètre que le chiffre d'affaires du jour (commandes payées ou livrées).
    // Avant, les commandes encore en attente y étaient comptées : la carte ne collait pas aux ventes du jour.
    const yesterdayOrdersSold = activeRecentDelivered.filter((o) => o.createdAt >= yesterdayStart && o.createdAt < todayStart)
    const countItems = (list: typeof activeRecent) => list.reduce((sum, o) => sum + o.items.reduce((sub, i) => sub + i.quantity, 0), 0)
    const todayItems = countItems(todayOrdersDelivered)
    const yesterdayItems = countItems(yesterdayOrdersSold)
    // commandes du jour encore en attente (ni payées, ni livrées) : le reste des commandes du jour
    const todayWaiting = todayOrders.length - todayOrdersDelivered.length

    // Détail des articles vendus aujourd'hui : même périmètre que todayItems, regroupé par produit.
    const todayProductTotals = new Map<string, { name: string; quantity: number; revenue: number }>()
    for (const order of todayOrdersDelivered) {
      for (const item of order.items) {
        const name = item.variant?.product?.name ?? "Produit"
        const cur = todayProductTotals.get(item.productId) ?? { name, quantity: 0, revenue: 0 }
        cur.quantity += item.quantity
        cur.revenue += item.total
        todayProductTotals.set(item.productId, cur)
      }
    }
    const todayProducts = Array.from(todayProductTotals.values()).sort((a, b) => b.quantity - a.quantity)

    // Ventes du jour par caissière (même périmètre que le chiffre d'affaires) : la caissière à qui la commande
    // a été transmise ; pour une vente faite directement en caisse, son auteur. Les ventes en ligne payées ou
    // livrées sans passer par une caissière sont regroupées à part.
    const cashierTotals = new Map<string, { id: string | null; name: string; sales: number; items: number; revenue: number; byMethod: Record<string, number> }>()
    for (const order of todayOrdersDelivered) {
      const cashierId = order.cashierId ?? (order.source === "CAISSE" ? order.userId : null)
      const cashierName = order.cashierId ? order.cashier?.name : order.source === "CAISSE" ? order.user?.name : null
      const key = cashierId ?? "__sans__"
      const row = cashierTotals.get(key) ?? {
        id: cashierId,
        name: cashierName ?? (cashierId ? "Caissière sans nom" : "Sans caissière (en ligne, livraison)"),
        sales: 0, items: 0, revenue: 0, byMethod: {},
      }
      row.sales += 1
      row.items += order.items.reduce((sum, i) => sum + i.quantity, 0)
      row.revenue += order.total
      const method = order.paymentMethod ?? "AUTRE"
      row.byMethod[method] = (row.byMethod[method] ?? 0) + order.total
      cashierTotals.set(key, row)
    }
    const todaySalesByCashier = Array.from(cashierTotals.values()).sort((a, b) => (a.id === null ? 1 : b.id === null ? -1 : b.revenue - a.revenue))

    const todayDeliveries = deliveries.filter((d) => d.createdAt >= todayStart)
    const todayReservations = reservations.filter((r) => r.createdAt >= todayStart)
    const todayReservationsPending = todayReservations.filter((r) => r.status === "PENDING")

    const activeWeekOrders = weekOrders.filter((o) => o.status !== "CANCELLED")

    const weeklyCommandes = daysArray(weekStart, 7).map((date) => {
      const key = dayKey(date)
      const dayOrders = activeWeekOrders.filter((o) => dayKey(o.createdAt) === key)
      return {
        name: shortDay(date),
        date: key,
        commandes: dayOrders.length,
        montant: dayOrders.reduce((s, o) => s + o.total, 0),
        details: dayOrders.map((o) => ({ orderNumber: o.orderNumber, customerName: o.customerName, total: o.total, paymentMethod: o.paymentMethod })),
      }
    })

    const weeklyPrecommandes = daysArray(weekStart, 7).map((date) => {
      const key = dayKey(date)
      const dayRes = weekReservations.filter((r) => dayKey(r.createdAt) === key)
      return {
        name: shortDay(date),
        date: key,
        precommandes: dayRes.length,
      }
    })

    const weeklyLivraisons = daysArray(weekStart, 7).map((date) => {
      const key = dayKey(date)
      const dayDel = weekDeliveries.filter((d) => dayKey(d.createdAt) === key)
      return {
        name: shortDay(date),
        date: key,
        livraisons: dayDel.length,
        livrees: dayDel.filter((d) => d.status === "DELIVERED").length,
        details: dayDel.map((d) => ({ orderNumber: d.order?.orderNumber ?? "—", customer: d.order?.customerName ?? "Client", status: d.status, address: d.address })),
      }
    })

    const revenue7 = activeRecentDelivered.reduce((s, o) => s + o.total, 0)
    const revenue30 = activeAllDelivered.reduce((s, o) => s + o.total, 0)
    const todayRevenue = todayOrdersDelivered.reduce((s, o) => s + o.total, 0)
    const cashExpected = todayOrders.filter((o) => o.paymentMethod === "CASH_ON_DELIVERY" && o.paymentStatus === "PAID").reduce((s, o) => s + o.total, 0)

    const daily7 = daysArray(sevenDaysAgo, 7).map((date) => {
      const key = dayKey(date)
      const dayOrders = activeRecentDelivered.filter((o) => dayKey(o.createdAt) === key)
      return { name: shortDay(date), date: key, revenu: dayOrders.reduce((s, o) => s + o.total, 0), commandes: dayOrders.length }
    })

    const daily30 = daysArray(periodFrom, dayCount).map((date) => {
      const key = dayKey(date)
      const dayOrders = activeAllDelivered.filter((o) => dayKey(o.createdAt) === key)
      return { name: date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }), date: key, revenu: dayOrders.reduce((s, o) => s + o.total, 0), commandes: dayOrders.length }
    })

    const productTotals = new Map<string, { name: string; quantity: number; revenue: number }>()
    for (const order of activeRecentDelivered) {
      for (const item of order.items) {
        const name = item.variant?.product?.name ?? "Produit"
        const cur = productTotals.get(item.productId) ?? { name, quantity: 0, revenue: 0 }
        cur.quantity += item.quantity
        cur.revenue += item.total
        productTotals.set(item.productId, cur)
      }
    }
    const topProducts = Array.from(productTotals.values()).sort((a, b) => b.quantity - a.quantity).slice(0, 10)

    const activeTrend = trendOrders.filter((o) => o.status !== "CANCELLED")

    const trendDays = daysArray(thirtyDaysAgo, 30).map((date) => {
      const key = dayKey(date)
      const inDay = activeTrend.filter((o) => dayKey(o.createdAt) === key)
      const isToday = key === dayKey(todayStart)
      const isYesterday = key === dayKey(sevenDaysAgo)
      return {
        label: isToday ? "Aujourd'hui" : isYesterday ? "Hier" : date.toLocaleDateString("fr-FR", { day: "2-digit", month: "short" }),
        commandes: inDay.length,
        montant: inDay.reduce((s, o) => s + o.total, 0),
      }
    })

    const trendWeeks = Array.from({ length: 12 }, (_, i) => {
      const start = new Date(todayStart)
      start.setDate(todayStart.getDate() - ((todayStart.getDay() + 6) % 7) - (11 - i) * 7)
      const end = new Date(start)
      end.setDate(start.getDate() + 6)
      end.setHours(23, 59, 59, 999)
      const inWeek = activeTrend.filter((o) => o.createdAt >= start && o.createdAt <= end)
      return {
        label: i === 11 ? "Cette semaine" : `Sem. du ${start.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })}`,
        range: `${start.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })} — ${end.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })}`,
        commandes: inWeek.length,
        montant: inWeek.reduce((s, o) => s + o.total, 0),
        details: inWeek.map((o) => ({ orderNumber: o.orderNumber, customerName: o.customerName, total: o.total, paymentMethod: o.paymentMethod })),
      }
    })

    const trendMonths = Array.from({ length: 12 }, (_, i) => {
      const start = new Date(todayStart.getFullYear(), todayStart.getMonth() - (11 - i), 1)
      const end = new Date(todayStart.getFullYear(), todayStart.getMonth() - (11 - i) + 1, 0, 23, 59, 59, 999)
      const inMonth = activeTrend.filter((o) => o.createdAt >= start && o.createdAt <= end)
      return {
        label: i === 11 ? "Ce mois" : start.toLocaleDateString("fr-FR", { month: "short", year: "2-digit" }),
        commandes: inMonth.length,
        montant: inMonth.reduce((s, o) => s + o.total, 0),
      }
    })

    const paymentBreakdown = ["CASH_ON_DELIVERY", "MOBILE_MONEY", "CARD"].map((method) => ({
      method,
      total: todayOrdersDelivered.filter((o) => o.paymentMethod === method).reduce((s, o) => s + o.total, 0),
      count: todayOrdersDelivered.filter((o) => o.paymentMethod === method).length,
    }))

    const paymentBreakdown30 = ["CASH_ON_DELIVERY", "MOBILE_MONEY", "CARD"].map((method) => ({
      method,
      total: activeAllDelivered.filter((o) => o.paymentMethod === method).reduce((s, o) => s + o.total, 0),
      count: activeAllDelivered.filter((o) => o.paymentMethod === method).length,
    }))

    const stockAlerts = variants.filter((v) => v.stock <= LOW_STOCK_THRESHOLD).map((v) => ({
      variantId: v.id, productName: v.product.name, format: v.format, stock: v.stock, categoryName: v.product.category?.name ?? "Sans categorie",
    })).sort((a, b) => a.stock - b.stock)

    const stockByCategory = Array.from(
      variants.reduce((map, v) => {
        const cat = v.product.category?.name ?? "Sans categorie"
        const cur = map.get(cat) ?? { name: cat, totalStock: 0, variants: 0 }
        cur.totalStock += v.stock
        cur.variants++
        map.set(cat, cur)
        return map
      }, new Map<string, { name: string; totalStock: number; variants: number }>())
    ).map(([, v]) => v)

    const allStockVariants = variants.map((v) => ({
      productName: v.product.name, format: v.format, stock: v.stock, stockByPos: v.stockByPos, price: v.price, categoryName: v.product.category?.name ?? "Sans categorie",
    })).sort((a, b) => a.stock - b.stock)

    const salesByDay = daily30.map((d) => ({ ...d, ventes: activeAllDelivered.filter((o) => dayKey(o.createdAt) === d.date).reduce((s, o) => s + o.total, 0) }))

    // Chaque production écrit un mouvement global (sans point de vente) puis un mouvement par point de vente servi.
    // Vue d'ensemble : seul le mouvement global est additionné, sinon chaque lot compte deux fois.
    // Avec un point de vente choisi, la requête ne ramène déjà que ses mouvements.
    const countedMovements = selectedPos ? movements : movements.filter((m) => !(m.type === "PRODUCTION" && m.pointOfSale))

    const supplyMovements = countedMovements.filter((m) => supplyTypes.includes(m.type))
    const supplyByDay = daysArray(periodFrom, dayCount).map((date) => {
      const key = dayKey(date)
      const dayM = supplyMovements.filter((m) => dayKey(m.createdAt) === key)
      return { name: date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }), date: key, quantity: dayM.reduce((s, m) => s + m.quantity, 0) }
    })

    const supplyByType = supplyTypes.map((type) => {
      const filtered = supplyMovements.filter((m) => m.type === type)
      return { type, quantity: filtered.reduce((s, m) => s + m.quantity, 0), count: filtered.length }
    })

    const ordersByStatus = ["PENDING", "CONFIRMED", "PROCESSING", "READY", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"].map((status) => {
      const filtered = activeAll.filter((o) => o.status === status)
      return { status, count: filtered.length, total: filtered.reduce((s, o) => s + o.total, 0) }
    }).filter((s) => s.count > 0)

    const ordersByDay = daysArray(periodFrom, dayCount).map((date) => {
      const key = dayKey(date)
      const dayOrders = activeAllDelivered.filter((o) => dayKey(o.createdAt) === key)
      return { name: date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }), date: key, commandes: dayOrders.length, revenu: dayOrders.reduce((s, o) => s + o.total, 0) }
    })

    const reservationsByStatus = {
      pending: reservations.filter((r) => r.status === "PENDING").length,
      confirmed: reservations.filter((r) => r.status === "CONFIRMED").length,
      cancelled: reservations.filter((r) => r.status === "CANCELLED").length,
      total: reservations.length,
    }

    const reservationsByDay = daysArray(periodFrom, dayCount).map((date) => {
      const key = dayKey(date)
      return { name: date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }), date: key, reservations: reservations.filter((r) => dayKey(r.createdAt) === key).length }
    })

    const productionByDay = daysArray(periodFrom, dayCount).map((date) => {
      const key = dayKey(date)
      return { name: date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }), date: key, quantity: countedMovements.filter((m) => m.type === "PRODUCTION" && dayKey(m.createdAt) === key).reduce((s, m) => s + m.quantity, 0) }
    })

    const productionSummary = {
      totalProduced: countedMovements.filter((m) => m.type === "PRODUCTION").reduce((s, m) => s + m.quantity, 0),
      productionCount: countedMovements.filter((m) => m.type === "PRODUCTION").length,
      totalIn: movements.filter((m) => ["IN", "RETURN"].includes(m.type)).reduce((s, m) => s + m.quantity, 0),
      totalLoss: movements.filter((m) => m.type === "LOSS").reduce((s, m) => s + m.quantity, 0),
      totalAdjustOut: movements.filter((m) => m.type === "ADJUSTMENT_OUT").reduce((s, m) => s + m.quantity, 0),
    }

    const cashSessionsByDay = daysArray(periodFrom, dayCount).map((date) => {
      const key = dayKey(date)
      const daySessions = cashSessions.filter((s) => dayKey(s.openedAt) === key)
      const totalOpening = daySessions.reduce((sum, s) => sum + s.openingBalance, 0)
      const closedSessions = daySessions.filter((s) => s.closingBalance !== null)
      const totalClosing = closedSessions.reduce((sum, s) => sum + (s.closingBalance ?? 0), 0)
      return { name: date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" }), date: key, sessions: daySessions.length, openingTotal: totalOpening, closingTotal: closedSessions.length > 0 ? totalClosing : null, gap: closedSessions.length > 0 ? totalClosing - totalOpening : null }
    })

    const cashSessionsSummary = {
      totalSessions: cashSessions.length,
      openSessions: cashSessions.filter((s) => s.status === "OPEN").length,
      closedSessions: cashSessions.filter((s) => s.status === "CLOSED").length,
      totalOpening: cashSessions.reduce((sum, s) => sum + s.openingBalance, 0),
      totalClosing: cashSessions.filter((s) => s.closingBalance !== null).reduce((sum, s) => sum + (s.closingBalance ?? 0), 0),
    }

    const recentMovements = movements.slice(0, 50).map((m) => ({
      id: m.id, type: m.type, quantity: m.quantity, reason: m.reason ?? "", reference: m.reference ?? "",
      productName: m.variant.product.name, format: m.variant.format, pointOfSale: m.pointOfSale?.name ?? null, createdAt: m.createdAt.toISOString(),
    }))

    // Détail des ventes : une ligne PAR ARTICLE vendu (produit, format, quantité,
    // montant, client, caissière, date) pour la période sélectionnée.
    const SALE_DETAIL_LIMIT = 1000
    const salesDetailRows = allOrders
      .filter((o) => o.status !== "CANCELLED")
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
      .flatMap((o) =>
        o.items.map((i) => ({
          id: i.id,
          createdAt: o.createdAt.toISOString(),
          orderNumber: o.orderNumber,
          productName: i.variant?.product?.name ?? "Produit",
          format: i.variant?.format ?? "-",
          quantity: i.quantity,
          amount: i.total,
          customerName: o.customerName,
          customerPhone: o.customerPhone ?? null,
          cashier: o.cashier?.name ?? (o.source === "CAISSE" ? o.user?.name ?? null : null),
        })),
      )

    // Ventes par format (1kg, 2kg, 5kg…) sur TOUS les ordres de la période —
    // agrégation serveur dédiée, sans le plafond de 1000 lignes de salesDetails.
    const salesByFormatMap = new Map<string, { format: string; quantity: number; revenue: number; orders: Set<string> }>()
    for (const o of allOrders) {
      if (o.status === "CANCELLED") continue
      for (const i of o.items) {
        const format = i.variant?.format ?? "-"
        let entry = salesByFormatMap.get(format)
        if (!entry) {
          entry = { format, quantity: 0, revenue: 0, orders: new Set<string>() }
          salesByFormatMap.set(format, entry)
        }
        entry.quantity += i.quantity
        entry.revenue += i.total
        entry.orders.add(o.orderNumber)
      }
    }
    const salesByFormat = Array.from(salesByFormatMap.values())
      .map((e) => ({ format: e.format, quantity: e.quantity, revenue: e.revenue, orders: e.orders.size }))
      .sort((a, b) => b.revenue - a.revenue)

    return NextResponse.json({
      period,
      periodLabel,
      pointsOfSale: pointsOfSale.map((p) => ({ id: p.id, name: p.name })),
      selectedPos: selectedPos ? { id: selectedPos.id, name: selectedPos.name } : null,
      byPointOfSale,
      weekOffset,
      weekStart: weekStart.toISOString(),
      weekEnd: weekEnd.toISOString(),
      livraisonWeekStart: livraisonWeekStart.toISOString(),
      livraisonWeekEnd: livraisonWeekEnd.toISOString(),
      summary: {
        revenue7, revenue30, todayRevenue, orders7: activeRecent.length, orders30: activeAll.length, todayOrders: todayOrders.length, todayOrdersDelivered: todayOrdersDelivered.length,
        avgOrder: activeAllDelivered.length ? Math.round(revenue30 / activeAllDelivered.length) : 0, topProduct: topProducts[0]?.name ?? "-",
        stockUnits: variants.reduce((s, v) => s + v.stock, 0), totalVariants: variants.length,
        todayInDelivery: todayInDelivery.length,
        todayConfirmed: todayConfirmed.length,
        todayItems,
        yesterdayItems,
        todayProducts,
        todayWaiting,
        todaySalesByCashier,
        lowStock: stockAlerts.filter((i) => i.stock > 0).length, outOfStock: stockAlerts.filter((i) => i.stock <= 0).length,
        pendingReservations: reservations.filter((r) => r.status === "PENDING").length,
        totalReservations: reservations.length,
        deliveriesInProgress: deliveries.filter((d) => ["ASSIGNED", "PICKED_UP", "IN_TRANSIT"].includes(d.status)).length,
        totalDeliveries: deliveries.length,
        deliveredToday: deliveries.filter((d) => d.status === "DELIVERED" && d.deliveredAt && d.deliveredAt >= todayStart).length,
        todayDeliveries: todayDeliveries.length,
        todayReservations: todayReservations.length,
        todayReservationsPending: todayReservationsPending.length,
        cashExpected, cashGap: 0,
        totalProduced: productionSummary.totalProduced, totalLoss: productionSummary.totalLoss,
      },
      daily7, daily30, salesByDay, topProducts, trendDays, trendWeeks, trendMonths, paymentBreakdown, paymentBreakdown30,
      stockAlerts, stockByCategory, allStockVariants,
      supplyByDay, supplyByType, supplyMovements: recentMovements.filter((m) => supplyTypes.includes(m.type)),
      ordersByStatus, ordersByDay,
      reservationsByStatus, reservationsByDay, reservations: reservations.map((r) => ({ id: r.id, client: r.client, type: r.type, date: r.date, heure: r.heure, status: r.status })),
      weeklyCommandes, weeklyPrecommandes, weeklyLivraisons,
      productionByDay, productionSummary, productionMovements: recentMovements.filter((m) => m.type === "PRODUCTION"),
      lots: lots.map((l) => ({
        id: l.id, lotNumber: l.lotNumber, initialQuantity: l.initialQuantity, remainingQuantity: l.remainingQuantity,
        productionDate: l.productionDate.toISOString(), expiryDate: l.expiryDate?.toISOString() ?? null,
        status: l.status, notes: l.notes, createdAt: l.createdAt.toISOString(),
        productName: l.variant.product.name, format: l.variant.format, price: l.variant.price,
        categoryName: l.variant.product.category?.name ?? null,
        allocationCount: l._count.allocations,
      })),
      lotSummary: {
        totalLots: lots.length,
        activeLots: lots.filter((l) => l.status === "ACTIVE").length,
        totalRemaining: lots.reduce((s, l) => s + l.remainingQuantity, 0),
        totalProduced: lots.reduce((s, l) => s + l.initialQuantity, 0),
      },
      cashSessionsByDay, cashSessionsSummary,
      recentMovements,
      salesDetails: salesDetailRows.slice(0, SALE_DETAIL_LIMIT),
      salesDetailsTotal: salesDetailRows.length,
      salesByFormat,
      deliveries: deliveries.map((d) => ({ id: d.id, orderNumber: d.order?.orderNumber ?? "", customer: d.order?.customerName ?? "Client", status: d.status, address: d.address })),
    })
  } catch (error) {
    console.error("GET reports error:", error)
    return NextResponse.json({ error: "Erreur interne du serveur" }, { status: 500 })
  }
}
