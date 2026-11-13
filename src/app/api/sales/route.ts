import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess, getUserPointOfSaleIds, seesAllOrders, b2bOrderScope } from "@/lib/api-auth"
import { auth } from "@/lib/auth"
import { generateOrderNumber } from "@/lib/utils"
import {
  COMPTOIR_CODE,
  consumePointOfSaleStockTx,
  ensureOperationalStockLocations,
} from "@/lib/stock-service"
import { CASHIER_ROLES, isCashierRole } from "@/lib/permissions"
import { logActivity } from "@/lib/activity"
import { applyPartnerDiscount, partnerPriceFor } from "@/lib/partner-cart"
import { clientDisplayName } from "@/lib/commercial"

const PAYMENT_METHODS = ["CASH_ON_DELIVERY", "MOBILE_MONEY", "CARD"] as const

type PaymentMethod = (typeof PAYMENT_METHODS)[number]

interface SaleItemInput {
  variantId: string
  quantity: number
  unitPrice?: number
}

interface SaleRequestBody {
  customerName?: string
  customerPhone?: string
  customerEmail?: string
  paymentMethod?: string
  notes?: string
  pointOfSaleId?: string
  clientId?: string
  /** Montant encaissé maintenant (FCFA). Défaut = total (vente soldée). < total => créance ordinaire. */
  amountReceived?: number
  items?: SaleItemInput[]
}

function normalizePaymentMethod(value: unknown): PaymentMethod {
  return PAYMENT_METHODS.includes(value as PaymentMethod) ? (value as PaymentMethod) : "CASH_ON_DELIVERY"
}

function normalizeItems(value: unknown): SaleItemInput[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => {
      if (!item || typeof item !== "object") return null
      const record = item as Record<string, unknown>
      const variantId = String(record.variantId || "")
      const quantity = Math.max(1, Number(record.quantity) || 1)
      const rawUnit = Number(record.unitPrice)
      const unitPrice = Number.isFinite(rawUnit) && rawUnit >= 0 ? rawUnit : undefined
      return variantId ? { variantId, quantity, unitPrice } : null
    })
    .filter((item) => Boolean(item)) as SaleItemInput[]
}

export async function GET() {
  const forbidden = await requireManagementAccess(["ADMIN", "STOCK_MANAGER", "COMMERCIAL", "COMPTABLE", "OPERATEUR_ACCUEIL", ...CASHIER_ROLES])
  if (forbidden) return forbidden

  const session = await auth()
  const seesAll = seesAllOrders(session?.user?.role)
  const isComptableRole = session?.user?.role === "COMPTABLE"

  const posFilter = await getUserPointOfSaleIds()
  const posIds = posFilter?.posIds ?? null

  const selfId = session!.user!.id
  const sales = await getPrisma().order.findMany({
    where: {
      AND: [
        { OR: [{ notes: { startsWith: "Vente comptoir" } }, { ticketGenerated: true }] },
        isComptableRole
          ? b2bOrderScope(session?.user?.role)
          : seesAll
            ? posIds !== null
              ? { pointOfSaleId: posIds.length > 0 ? { in: posIds } : { in: [] } }
              : {}
            : isCashierRole(session?.user?.role)
              ? { OR: [{ userId: selfId }, { cashierId: selfId }] }
              : { userId: selfId },
      ],
    },
    include: {
      pointOfSale: { select: { id: true, name: true, code: true } },
      user: { select: { id: true, name: true } },
      cashier: { select: { id: true, name: true } },
      client: { select: { id: true, type: true, companyName: true, tradeName: true, contactName: true, firstName: true, lastName: true, isPartner: true } },
      items: { include: { variant: { include: { product: true } } } },
    },
    orderBy: { createdAt: "desc" },
  })

  const pendingIds = sales.filter((s) => s.paymentStatus === "PENDING").map((s) => s.id)
  const payments = pendingIds.length
    ? await getPrisma().customerPayment.findMany({
        where: { orderId: { in: pendingIds }, b2bDocumentId: null },
        select: { orderId: true, amount: true, validationStatus: true },
      })
    : []
  const paidByOrder = new Map<string, number>()
  for (const p of payments) {
    if (p.validationStatus === "VALIDATED" && p.orderId) paidByOrder.set(p.orderId, (paidByOrder.get(p.orderId) ?? 0) + p.amount)
  }
  const pendingByOrder = new Map<string, number>()
  for (const p of payments) {
    if (p.validationStatus === "PENDING" && p.orderId) pendingByOrder.set(p.orderId, (pendingByOrder.get(p.orderId) ?? 0) + p.amount)
  }

  return NextResponse.json(
    sales.map((sale) => {
      const paid = paidByOrder.get(sale.id) ?? 0
      const pendingPay = pendingByOrder.get(sale.id) ?? 0
      const balance = Math.max(0, Math.round((sale.total - paid - pendingPay) * 100) / 100)
      return {
        id: sale.id,
        orderNumber: sale.orderNumber,
        customerName: sale.customerName || "Client comptoir",
        customerPhone: sale.customerPhone || "",
        paymentMethod: sale.paymentMethod,
        paymentStatus: sale.paymentStatus,
        status: sale.status,
        total: sale.total,
        amountReceived: paid,
        balance,
        notes: sale.notes,
        createdAt: sale.createdAt.toISOString(),
        seller: sale.user ? { id: sale.user.id, name: sale.user.name } : null,
        cashier: sale.cashier ? { id: sale.cashier.id, name: sale.cashier.name } : null,
        pointOfSale: sale.pointOfSale,
        clientId: sale.clientId ?? sale.client?.id ?? null,
        clientName: sale.client ? clientDisplayName(sale.client) : null,
        clientType: sale.client?.type ?? null,
        isPartner: sale.client?.isPartner ?? false,
        items: sale.items.map((item) => ({
          id: item.id,
          name: item.variant?.product?.name ?? "Produit",
          format: item.variant?.format ?? "",
          unit: item.variant?.unit ?? null,
          quantity: item.quantity,
          price: item.price,
          total: item.total,
        })),
      }
    })
  )
}

export async function POST(request: Request) {
  // commerciaux : commandes et ventes en lecture seule (2026-10-16)
  const forbidden = await requireManagementAccess(["ADMIN", "STOCK_MANAGER", ...CASHIER_ROLES])
  if (forbidden) return forbidden

  try {
    const session = await auth()
    const sellerId = session?.user?.id ?? null

    const body = (await request.json()) as SaleRequestBody
    const items = normalizeItems(body.items)

    if (items.length === 0) {
      return NextResponse.json({ error: "Au moins un article est requis" }, { status: 400 })
    }

    const stockLocations = await ensureOperationalStockLocations()
    const defaultPointOfSaleId = stockLocations.find((location) => location.code === COMPTOIR_CODE)?.id
    const pointOfSaleId = body.pointOfSaleId || defaultPointOfSaleId

    if (!pointOfSaleId) {
      return NextResponse.json({ error: "Moyen de stockage requis" }, { status: 400 })
    }

    if (isCashierRole(session?.user?.role) && pointOfSaleId !== defaultPointOfSaleId) {
      return NextResponse.json(
        { error: "Les caissières ne peuvent vendre qu'au Comptoir LCG" },
        { status: 403 }
      )
    }

    const point = await getPrisma().pointOfSale.findUnique({ where: { id: pointOfSaleId } })
    if (!point || !point.isActive) return NextResponse.json({ error: "Moyen de stockage invalide ou inactif" }, { status: 400 })

    const variants = await getPrisma().productVariant.findMany({
      where: { id: { in: items.map((item) => item.variantId) } },
      include: { product: true },
    })
    const variantMap = new Map(variants.map((v) => [v.id, v]))

    const requestedClientId = typeof body.clientId === "string" && body.clientId ? body.clientId : null

    let saleClient: { id: string; name: string; isPartner: boolean; discountPercent: number; type: string } | null = null
    let clientPrices = new Map<string, number>()

    if (requestedClientId) {
      const found = await getPrisma().client.findFirst({
        where: { id: requestedClientId, isActive: true },
        select: {
          id: true,
          type: true,
          companyName: true,
          tradeName: true,
          contactName: true,
          firstName: true,
          lastName: true,
          email: true,
          isPartner: true,
          discountPercent: true,
          prices: { select: { variantId: true, price: true } },
        },
      })
      if (!found) return NextResponse.json({ error: "Client introuvable ou inactif." }, { status: 400 })
      saleClient = {
        id: found.id,
        name: clientDisplayName(found),
        isPartner: found.isPartner,
        discountPercent: found.discountPercent,
        type: found.type,
      }
      clientPrices = new Map(found.prices.map((p) => [p.variantId, p.price]))
    }

    const pricedItems = items.map((item) => {
      const variant = variantMap.get(item.variantId)
      if (!variant) throw new Error("Produit introuvable")
      const publicPrice = variant.price
      const requested = item.unitPrice
      const discounted = saleClient?.isPartner
        ? partnerPriceFor({ isPartner: saleClient.isPartner, discountPercent: saleClient.discountPercent }, item.variantId, publicPrice, clientPrices)
        : undefined
      const preferred = saleClient?.isPartner ? clientPrices.get(item.variantId) : undefined
      const applied = saleClient?.isPartner
        ? (requested ?? preferred ?? discounted ?? publicPrice)
        : (requested ?? publicPrice)
      return { variant, quantity: item.quantity, applied, publicPrice }
    })

    const orderNumber = generateOrderNumber()

    const order = await getPrisma().$transaction(async (tx) => {
      const subtotal = pricedItems.reduce((sum, it) => sum + it.applied * it.quantity, 0)
      const total = subtotal
      const rawReceived = Number(body.amountReceived)
      const amountReceived = Number.isFinite(rawReceived)
        ? Math.min(total, Math.max(0, Math.round(rawReceived * 100) / 100))
        : total
      if (Number.isFinite(rawReceived) && rawReceived > total + 0.01) {
        throw new Error("Le montant encaissé dépasse le total de la vente")
      }
      const isPaid = amountReceived >= total - 0.005
      const method = normalizePaymentMethod(body.paymentMethod)

      const createdOrder = await tx.order.create({
        data: {
          orderNumber,
          userId: sellerId,
          customerName: body.customerName?.trim() || (saleClient?.name ?? "Client comptoir"),
          customerEmail: body.customerEmail?.trim() || "",
          customerPhone: body.customerPhone?.trim() || "",
          clientId: saleClient?.id || null,
          paymentMethod: method,
          paymentStatus: isPaid ? "PAID" : "PENDING",
          status: "DELIVERED",
          subtotal,
          deliveryFee: 0,
          total,
          notes: ["Vente comptoir", body.notes?.trim()].filter(Boolean).join(" - "),
          pointOfSaleId,
          source: "CAISSE",
          items: {
            create: pricedItems.map((it) => ({
              productId: it.variant.productId,
              variantId: it.variant.id,
              quantity: it.quantity,
              price: it.applied,
              total: it.applied * it.quantity,
            })),
          },
        },
        include: { items: { include: { variant: { include: { product: true } } } } },
      })

      if (amountReceived > 0.005) {
        const now = new Date()
        await tx.customerPayment.create({
          data: {
            orderId: createdOrder.id,
            amount: amountReceived,
            method,
            notes: isPaid ? "Encaissement vente comptoir" : "Acompte vente comptoir (créance)",
            receivedById: sellerId,
            validationStatus: "VALIDATED",
            validatedById: sellerId,
            validatedAt: now,
          },
        })
      }

      for (const item of items) {
        const fifoResult = await consumePointOfSaleStockTx(tx, {
          variantId: item.variantId,
          pointOfSaleId,
          quantity: item.quantity,
          type: "SALE",
          reason: "Vente comptoir",
          reference: orderNumber,
          userId: sellerId,
        })
        const lotId = fifoResult.allocations[0]?.lotId ?? null

        if (lotId) {
          await tx.orderItem.updateMany({
            where: { orderId: createdOrder.id, variantId: item.variantId },
            data: { lotId },
          })
        }
      }

      return createdOrder
    })

    const adjusted = pricedItems.filter((it) => it.applied !== it.publicPrice)
    if (adjusted.length) {
      await logActivity({
        module: "ventes",
        action: "ajustement-prix",
        entity: "Order",
        entityId: order.id,
        summary: `Vente ${order.orderNumber}${saleClient ? ` (${saleClient.name})` : ""} : ${adjusted.length} ligne(s) à prix ajusté (${adjusted.map((i) => `${i.variant.format}: ${i.publicPrice}->${i.applied}`).join(", ")})`,
      })
    }

    const rawReceivedResp = Number(body.amountReceived)
    const amountReceivedResp = Number.isFinite(rawReceivedResp)
      ? Math.min(order.total, Math.max(0, Math.round(rawReceivedResp * 100) / 100))
      : order.total
    const balanceResp = Math.max(0, Math.round((order.total - amountReceivedResp) * 100) / 100)

    return NextResponse.json(
      {
        id: order.id,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        customerPhone: order.customerPhone || "",
        seller: session?.user?.name ?? null,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        status: order.status,
        subtotal: order.subtotal,
        total: order.total,
        amountReceived: amountReceivedResp,
        balance: balanceResp,
        createdAt: order.createdAt.toISOString(),
        clientId: saleClient?.id ?? null,
        items: order.items.map((item) => ({
          id: item.id,
          name: item.variant?.product?.name ?? "Produit",
          format: item.variant?.format ?? "",
          unit: item.variant?.unit ?? null,
          quantity: item.quantity,
          price: item.price,
          total: item.total,
        })),
      },
      { status: 201 }
    )
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur interne du serveur"
    const status = message.includes("Stock") || message.includes("introuvable") ? 400 : 500
    console.error("POST sale error:", error)
    return NextResponse.json({ error: message }, { status })
  }
}
