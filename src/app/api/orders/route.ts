import { NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import { getPrisma } from "@/lib/prisma";
import { requireManagementAccess, getUserPointOfSaleIds, b2bOrderScope, seesOnlyOwnOrders, seesAllOrders } from "@/lib/api-auth"
import { CASHIER_ROLES, isCashierRole, isCommercialRole } from "@/lib/permissions"
import { auth } from "@/lib/auth"
import { commercialPointsOfSale } from "@/lib/settings"
import { createOrder, type OrderInput } from "@/data/store"
import { sendOrderEmail, sendOrderDevisEmail, buildOrderDevisText, type OrderMailData } from "@/lib/mailer"
import { sendWhatsAppMessage } from "@/lib/whatsapp"
import { generateOrderNumber } from "@/lib/utils"
import { pushNotification } from "@/lib/notifications"
import { DeliveryChoiceError } from "@/lib/delivery"

const PAYMENT_METHODS = ["CARD", "MOBILE_MONEY", "CASH_ON_DELIVERY"]

interface OrderItemBody {
  productId?: unknown
  variantId?: unknown
  name?: unknown
  format?: unknown
  quantity?: unknown
  price?: unknown
}

export async function GET(request: Request) {
  const forbidden = await requireManagementAccess(["ADMIN", "STOCK_MANAGER", "DELIVERY_AGENT", "COMMERCIAL", "COMPTABLE", "OPERATEUR_ACCUEIL", ...CASHIER_ROLES])
  if (forbidden) return forbidden

  try {
    const session = await auth()
    const role = session?.user?.role
    const selfId = session!.user!.id

    const posFilter = await getUserPointOfSaleIds()
    const posIds = posFilter?.posIds ?? null

    const { searchParams } = new URL(request.url)
    const userIdParam = searchParams.get("userId")?.trim() || ""
    const dateParam = searchParams.get("date")?.trim() || ""

    const posClause: Prisma.OrderWhereInput | null =
      posIds !== null ? { pointOfSaleId: posIds.length > 0 ? { in: posIds } : { in: [] } } : null

    const ownScope: Prisma.OrderWhereInput = {
      OR: [{ NOT: { notes: { startsWith: "Vente comptoir" } } }, { userId: selfId }],
    }

    const where: Prisma.OrderWhereInput =
      role === "COMPTABLE"
        ? // Filtre strict B2B : aucune commande hors client B2B.
          { AND: [b2bOrderScope(role)] }
        : seesAllOrders(role)
          ? (posClause ?? {})
          : isCashierRole(role)
            ? // La caissière voit les commandes qu'elle a créées et celles
              // qu'un opérateur lui a transmises.
              { OR: [{ userId: selfId }, { cashierId: selfId }] }
            : seesOnlyOwnOrders(role)
              ? { userId: selfId }
              : { AND: [...(posClause ? [posClause] : []), ownScope] }

    // membre d'équipe choisi : commandes qu'il a créées OU encaissées (caissière à qui elles ont été transmises)
    if (session?.user?.role === "ADMIN" && userIdParam) where.OR = [{ userId: userIdParam }, { cashierId: userIdParam }]
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      const start = new Date(`${dateParam}T00:00:00`)
      const end = new Date(`${dateParam}T23:59:59.999`)
      where.createdAt = { gte: start, lte: end }
    }

    const orders = await getPrisma().order.findMany({
      where,
      select: {
        id: true,
        userId: true,
        user: { select: { name: true } },
        orderNumber: true,
        customerName: true,
        customerEmail: true,
        customerPhone: true,
        status: true,
        paymentMethod: true,
        paymentStatus: true,
        subtotal: true,
        deliveryFee: true,
        total: true,
        notes: true,
        source: true,
        ticketGenerated: true,
        pointOfSaleId: true,
        cashierId: true,
        sentToCashierAt: true,
        cashier: { select: { id: true, name: true } },
        clientId: true,
        client: { select: { id: true, type: true, companyName: true, tradeName: true, contactName: true, firstName: true, lastName: true, isPartner: true } },
        createdAt: true,
        items: {
          select: {
            id: true,
            productId: true,
            variantId: true,
            quantity: true,
            price: true,
            total: true,
            variant: { select: { format: true, product: { select: { name: true } } } },
          },
        },
        delivery: {
          select: {
            id: true,
            status: true,
            address: true,
            city: true,
            district: true,
            scheduledDate: true,
            deliveredAt: true,
            notes: true,
            mode: true,
            fee: true,
            agentId: true,
            agent: { select: { id: true, name: true, kind: true } },
            zone: { select: { id: true, name: true } },
          },
        },
        pointOfSale: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    })
    return NextResponse.json(
      orders.map((o) => ({
        id: o.id,
        userId: o.userId ?? null,
        userName: o.user?.name ?? null,
        orderNumber: o.orderNumber,
        customerName: o.customerName ?? "",
        customerEmail: o.customerEmail ?? "",
        customerPhone: o.customerPhone ?? "",
        status: o.status,
        paymentMethod: o.paymentMethod ?? "",
        paymentStatus: o.paymentStatus,
        subtotal: o.subtotal,
        deliveryFee: o.deliveryFee,
        total: o.total,
        notes: o.notes,
        source: o.source || "WEB",
        ticketGenerated: o.ticketGenerated,
        createdAt: o.createdAt.toISOString(),
        items: o.items.map((i) => ({
          id: i.id,
          productId: i.productId,
          variantId: i.variantId,
          name: i.variant?.product?.name ?? "",
          format: i.variant?.format ?? "",
          quantity: i.quantity,
          price: i.price,
          total: i.total,
        })),
        delivery: o.delivery
          ? {
              id: o.delivery.id,
              status: o.delivery.status,
              address: o.delivery.address,
              city: o.delivery.city,
              district: o.delivery.district,
              scheduledDate: o.delivery.scheduledDate?.toISOString() ?? null,
              deliveredAt: o.delivery.deliveredAt?.toISOString() ?? null,
              notes: o.delivery.notes,
              mode: o.delivery.mode,
              fee: o.delivery.fee,
              agent: o.delivery.agent?.name ?? null,
              agentId: o.delivery.agentId,
              zone: o.delivery.zone?.name ?? null,
            }
          : null,
        pointOfSaleId: o.pointOfSaleId ?? null,
        pointOfSale: o.pointOfSale ?? null,
        cashierId: o.cashierId ?? null,
        cashierName: o.cashier?.name ?? null,
        clientId: o.clientId ?? null,
        client: o.client
          ? {
              id: o.client.id,
              type: o.client.type,
              isPartner: o.client.isPartner,
              name: o.client.companyName || o.client.tradeName || o.client.contactName || [o.client.firstName, o.client.lastName].filter(Boolean).join(" ") || "Client",
            }
          : null,

      }))
    )
  } catch (error) {
    console.error("GET orders error:", error)
    return NextResponse.json({ error: "Erreur interne du serveur" }, { status: 500 })
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const items = Array.isArray(body.items) ? body.items : []
    const deliveryMode = String(body.deliveryMode || "DELIVERY").toUpperCase() === "PICKUP" ? "PICKUP" : "DELIVERY"

    if (!body.customerName || !body.customerPhone || items.length === 0) {
      return NextResponse.json(
        { error: "Client, téléphone et articles sont requis" },
        { status: 400 }
      )
    }

    if (deliveryMode === "DELIVERY" && !body.address) {
      return NextResponse.json({ error: "Adresse de livraison requise" }, { status: 400 })
    }

    // Date de livraison prévue (AAAA-MM-JJ, facultative) : pas avant aujourd'hui, heure de Brazzaville.
    let scheduledDate: Date | null = null
    if (body.scheduledDate) {
      const day = String(body.scheduledDate)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T12:00:00+01:00`))) {
        return NextResponse.json({ error: "Date de livraison prévue invalide" }, { status: 400 })
      }
      if (day < new Date().toLocaleDateString("fr-CA", { timeZone: "Africa/Brazzaville" })) {
        return NextResponse.json({ error: "La date de livraison prévue ne peut pas être passée" }, { status: 400 })
      }
      scheduledDate = new Date(`${day}T12:00:00+01:00`)
    }

    // La zone et le livreur ne sont plus demandés au client : l'équipe LCG les
    // attribue à la confirmation. Une zone reste acceptée si elle est fournie
    // (saisie opérateur), mais n'est plus obligatoire.

    const paymentMethod = PAYMENT_METHODS.includes(body.paymentMethod)
      ? body.paymentMethod
      : "CASH_ON_DELIVERY"

    // Saisie opérateur : l'auteur est l'utilisateur connecté (cloche de notifications, visibilité)
    const operator = body.source === "OPERATOR" ? (await auth())?.user : null
    const operatorId = (operator?.id as string | undefined) ?? null

    // Commerciaux et responsable commercial : la commande est enregistrée sur l'un des points de vente réglés
    // dans Paramètres (« Points de vente des commerciaux ») ; la caisse y prendra le stock au ticket.
    let commercialPointOfSaleId: string | null = null
    if (operator && isCommercialRole(operator.role)) {
      const allowed = await commercialPointsOfSale()
      if (allowed.length > 0) {
        const wanted = typeof body.pointOfSaleId === "string" ? body.pointOfSaleId : ""
        const chosen = allowed.find((p) => p.id === wanted) ?? (allowed.length === 1 ? allowed[0] : null)
        if (!chosen) {
          return NextResponse.json({ error: `Choisissez le point de vente : ${allowed.map((p) => p.name).join(" ou ")}` }, { status: 400 })
        }
        commercialPointOfSaleId = chosen.id
      }
    }

    const requestedClientId = typeof body.clientId === "string" && body.clientId ? body.clientId : null
    let clientId: string | null = null
    if (requestedClientId) {
      const client = await getPrisma().client.findUnique({ where: { id: requestedClientId }, select: { id: true, isActive: true, isPartner: true } })
      if (!client || !client.isActive) {
        return NextResponse.json({ error: "Client introuvable ou inactif" }, { status: 400 })
      }
      if (client.isPartner) {
        const denied = operator ? await requireManagementAccess(["ADMIN", "STOCK_MANAGER", ...CASHIER_ROLES], [["partenaires"], "view"]) : true
        if (denied) return NextResponse.json({ error: "Les prix partenaires ne sont pas autorisés pour ce profil" }, { status: 403 })
      }
      clientId = client.id
    }

    const input: OrderInput = {
      orderNumber: body.orderNumber || generateOrderNumber(),
      clientId,
      userId: operatorId,
      customerName: String(body.customerName),
      customerEmail: String(body.customerEmail || ""),
      customerPhone: String(body.customerPhone),
      address: String(body.address || "Retrait sur place"),
      city: String(body.city || "Brazzaville"),
      district: body.district ? String(body.district) : undefined,
      paymentMethod,
      source: body.source === "OPERATOR" ? "OPERATOR" : "WEB",
      notes: body.notes ? String(body.notes) : undefined,
      deliveryMode,
      deliveryZoneId: deliveryMode === "DELIVERY" && body.deliveryZoneId ? String(body.deliveryZoneId) : null,
      deliveryAgentId: deliveryMode === "DELIVERY" && body.deliveryAgentId ? String(body.deliveryAgentId) : null,
      scheduledDate,
      couponCode: body.couponCode ? String(body.couponCode).trim().toUpperCase() : null,
      items: items.map((item: OrderItemBody) => ({
        productId: String(item.productId || ""),
        variantId: String(item.variantId || ""),
        name: String(item.name || "Produit"),
        format: String(item.format || ""),
        quantity: Math.max(1, Number(item.quantity) || 1),
        price: Math.max(0, Number(item.price) || 0),
      })),
    }

    if (input.items.some((item) => !item.productId || !item.variantId)) {
      return NextResponse.json({ error: "Articles invalides" }, { status: 400 })
    }

    const created = await createOrder(input)
    // point de vente du commercial, posé juste après la création (la création ne le connaît pas)
    const order = commercialPointOfSaleId
      ? { ...created, pointOfSaleId: (await getPrisma().order.update({ where: { id: created.id }, data: { pointOfSaleId: commercialPointOfSaleId }, select: { pointOfSaleId: true } })).pointOfSaleId }
      : created

    const mailData: OrderMailData = {
      orderNumber: order.orderNumber,
      createdAt: order.createdAt,
      customerName: order.customerName,
      customerPhone: order.customerPhone,
      customerEmail: order.customerEmail,
      address: input.address,
      city: input.city,
      district: input.district || "",
      paymentMethod,
      source: order.source,
      notes: order.notes || "",
      items: input.items.map((i) => ({
        name: i.name,
        format: i.format,
        quantity: i.quantity,
        price: order.items.find((oi) => oi.variantId === i.variantId)?.price ?? i.price,
      })),
      subtotal: order.subtotal,
      deliveryFee: order.deliveryFee,
      discountAmount: order.discountAmount,
      couponCode: order.couponCode,
      total: order.total,
    }

    await sendOrderEmail(mailData)
    await sendOrderDevisEmail(mailData)
    sendWhatsAppMessage(order.customerPhone, buildOrderDevisText(mailData)).catch(() => {})

    pushNotification({
      type: "new_order",
      orderNumber: order.orderNumber,
      customerName: order.customerName ?? "",
      total: order.total,
    })

    return NextResponse.json(order, { status: 201 })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erreur interne du serveur"
    const deliveryError = error instanceof DeliveryChoiceError
    const status =
      deliveryError ||
      message.includes("Stock") || message.includes("introuvable") || message.includes("Code promo") || message.includes("Montant minimum")
        ? 400
        : 500
    console.error("POST order error:", error)
    return NextResponse.json({ error: message }, { status })
  }
}
