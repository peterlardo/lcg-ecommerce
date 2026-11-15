import { NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import { getPrisma } from "@/lib/prisma"
import { auth } from "@/lib/auth"
import {
  requireManagementAccess,
  getUserPointOfSaleIds,
  seesOnlyOwnOrders,
  seesAllOrders,
  isComptable,
  b2bOrderScope,
} from "@/lib/api-auth"
import { todayInBrazzaville } from "@/lib/delivery-slots"
import type { OrdersReport } from "@/lib/report-types"

export const dynamic = "force-dynamic"

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 24 * 60 * 60 * 1000

const addDays = (day: string, count: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10)
const frDate = (day: string) => day.split("-").reverse().join("/")
// Le serveur tourne en UTC : les journées sont bornées à l'heure de Brazzaville.
const dayStart = (day: string) => new Date(`${day}T00:00:00+01:00`)

function getPeriodDays(period: string, fromParam: string | null, toParam: string | null) {
  if (period === "custom" && fromParam && toParam && DAY_RE.test(fromParam) && DAY_RE.test(toParam)) {
    return fromParam <= toParam ? { from: fromParam, to: toParam } : { from: toParam, to: fromParam }
  }
  const today = todayInBrazzaville()
  const span = period === "day" ? 1 : period === "week" ? 7 : period === "quarter" ? 90 : 30
  return { from: addDays(today, 1 - span), to: today }
}

/** Rapport complet : toutes les commandes émises sur la période, annulées comprises, sans plafond. */
export async function GET(request: Request) {
  const forbidden = await requireManagementAccess(
    ["ADMIN", "STOCK_MANAGER", "DELIVERY_AGENT", "COMMERCIAL", "COMPTABLE", "OPERATEUR_ACCUEIL"],
    [["rapports"]],
  )
  if (forbidden) return forbidden

  try {
    const { searchParams } = new URL(request.url)
    const { from, to } = getPeriodDays(
      searchParams.get("period") || "month",
      searchParams.get("from"),
      searchParams.get("to"),
    )

    const session = await auth()
    const role = session?.user?.role
    const selfId = session!.user!.id

    const posFilter = await getUserPointOfSaleIds()
    const allowedPosIds = posFilter?.posIds ?? null
    const prisma = getPrisma()

    const pointsOfSale = await prisma.pointOfSale.findMany({
      where: { isActive: true, ...(allowedPosIds !== null ? { id: { in: allowedPosIds } } : {}) },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    })
    const selectedPos = pointsOfSale.find((p) => p.id === searchParams.get("pos")) ?? null
    const selectedClause: Prisma.OrderWhereInput = selectedPos ? { pointOfSaleId: selectedPos.id } : {}
    const posIds = selectedPos ? [selectedPos.id] : allowedPosIds

    const ownScope: Prisma.OrderWhereInput = {
      OR: [{ NOT: { notes: { startsWith: "Vente comptoir" } } }, { userId: selfId }],
    }
    const scope: Prisma.OrderWhereInput = isComptable(role)
      ? { AND: [b2bOrderScope(role), selectedClause] }
      : seesAllOrders(role)
        ? posIds !== null ? { pointOfSaleId: { in: posIds } } : {}
        : seesOnlyOwnOrders(role)
          ? { AND: [{ OR: [{ userId: selfId }, { cashierId: selfId }] }, selectedClause] }
          : { AND: [...(posIds !== null ? [{ pointOfSaleId: { in: posIds } }] : []), ownScope] }

    const orders = await prisma.order.findMany({
      where: { AND: [{ createdAt: { gte: dayStart(from), lt: dayStart(addDays(to, 1)) } }, scope] },
      select: {
        id: true,
        orderNumber: true,
        createdAt: true,
        customerName: true,
        customerPhone: true,
        source: true,
        status: true,
        paymentMethod: true,
        paymentStatus: true,
        subtotal: true,
        deliveryFee: true,
        discountAmount: true,
        total: true,
        pointOfSale: { select: { name: true } },
        user: { select: { name: true } },
        cashier: { select: { name: true } },
        items: {
          select: {
            quantity: true,
            price: true,
            total: true,
            product: { select: { name: true } },
            variant: { select: { format: true } },
          },
        },
        delivery: {
          select: {
            mode: true,
            status: true,
            scheduledDate: true,
            agent: { select: { name: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    })

    const report: OrdersReport = {
      from,
      to,
      label: from === to ? `Le ${frDate(from)}` : `Du ${frDate(from)} au ${frDate(to)}`,
      generatedAt: new Date().toISOString(),
      selectedPos,
      orders: orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        createdAt: o.createdAt.toISOString(),
        customerName: o.customerName,
        customerPhone: o.customerPhone,
        source: o.source,
        pointOfSale: o.pointOfSale?.name ?? null,
        operator: o.user?.name ?? null,
        // pour une vente faite directement en caisse, la caissière est son auteur
        cashier: o.cashier?.name ?? (o.source === "CAISSE" ? o.user?.name ?? null : null),
        status: o.status,
        paymentMethod: o.paymentMethod,
        paymentStatus: o.paymentStatus,
        items: o.items.map((i) => ({
          productName: i.product.name,
          format: i.variant.format,
          quantity: i.quantity,
          unitPrice: i.price,
          amount: i.total,
        })),
        subtotal: o.subtotal,
        deliveryFee: o.deliveryFee,
        discountAmount: o.discountAmount,
        total: o.total,
        deliveryMode: o.delivery?.mode ?? null,
        deliveryStatus: o.delivery?.status ?? null,
        deliveryAgent: o.delivery?.agent?.name ?? null,
        scheduledDate: o.delivery?.scheduledDate?.toISOString() ?? null,
      })),
    }
    return NextResponse.json(report)
  } catch (error) {
    console.error("GET orders report error:", error)
    return NextResponse.json({ error: "Erreur interne du serveur" }, { status: 500 })
  }
}
