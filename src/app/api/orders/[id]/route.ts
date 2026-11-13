import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma";
import { requireManagementAccess, isRestrictedOrder, isComptable, COMPTABLE_STATUS } from "@/lib/api-auth"
import { CASHIER_ROLES } from "@/lib/permissions"
import { auth } from "@/lib/auth"
import { logActivity } from "@/lib/activity"
import { sendStatusChangeEmail } from "@/lib/mailer"
import { pushNotification } from "@/lib/notifications"
import {
  consumePointOfSaleStockTx,
  restoreLotAllocationsByReferenceTx,
  restockPointOfSaleStockTx,
} from "@/lib/stock-service"

const VALID_STATUS = [
  "PENDING",
  "SENT_TO_CASHIER",
  "CONFIRMED",
  "PROCESSING",
  "READY",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
]

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const forbidden = await requireManagementAccess(["ADMIN", "STOCK_MANAGER", "DELIVERY_AGENT", "COMMERCIAL", "COMPTABLE", "OPERATEUR_ACCUEIL", ...CASHIER_ROLES])
  if (forbidden) return forbidden
  try {
    const { id } = await params
    const order = await getPrisma().order.findUnique({
      where: { id },
      include: {
        items: { include: { variant: { include: { product: true } } } },
        delivery: true,
        pointOfSale: { select: { id: true, name: true, code: true } },
        user: { select: { id: true, name: true } },
        cashier: { select: { id: true, name: true } },
        client: { select: { id: true, type: true, companyName: true, tradeName: true, contactName: true, firstName: true, lastName: true, isPartner: true } },
      },
    })
    if (!order) return NextResponse.json({ error: "Commande introuvable" }, { status: 404 })

    const accessSession = await auth()
    if (isRestrictedOrder(order, accessSession?.user?.role, accessSession?.user?.id)) {
      return NextResponse.json({ error: "Commande introuvable" }, { status: 404 })
    }

    return NextResponse.json({
      id: order.id,
      orderNumber: order.orderNumber,
      customerName: order.customerName,
      customerEmail: order.customerEmail,
      customerPhone: order.customerPhone,
      status: order.status,
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      source: order.source,
      subtotal: order.subtotal,
      deliveryFee: order.deliveryFee,
      total: order.total,
      createdAt: order.createdAt.toISOString(),
      notes: order.notes,
      pointOfSaleId: order.pointOfSaleId,
      pointOfSale: order.pointOfSale,
      cashierId: order.cashierId ?? null,
      cashierName: order.cashier?.name ?? null,
      sentToCashierAt: order.sentToCashierAt ? order.sentToCashierAt.toISOString() : null,
      delivery: order.delivery,
      seller: order.user ? { id: order.user.id, name: order.user.name } : null,
      items: order.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        name: item.variant?.product?.name ?? "Produit",
        format: item.variant?.format ?? "",
        quantity: item.quantity,
        price: item.price,
        total: item.total,
      })),
    })
  } catch (error) {
    console.error("GET order error:", error)
    return NextResponse.json({ error: "Erreur interne" }, { status: 500 })
  }
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const forbidden = await requireManagementAccess(["ADMIN", "STOCK_MANAGER", "DELIVERY_AGENT", "COMPTABLE"])
  if (forbidden) return forbidden

  try {
    const { id } = await params
    const body = await req.json()
    const { status, pointOfSaleId, userId } = body
    const actor = await auth()
    const actorId = actor?.user?.id ?? null
    let beforeStatus: string | undefined

    if (status !== undefined && !VALID_STATUS.includes(status)) {
      return NextResponse.json({ error: "Statut invalide" }, { status: 400 })
    }

    // Responsable comptable : ni confirmation (débite le stock) ni annulation
    // (remet du stock) — uniquement l'avancement/l'état de facturation.
    if (isComptable(actor?.user?.role) && !COMPTABLE_STATUS.includes(status)) {
      return NextResponse.json({ error: "Statut non autorise pour ce role" }, { status: 403 })
    }

    const order = await getPrisma().$transaction(async (tx) => {
      const previous = await tx.order.findUnique({
        where: { id },
        select: {
          items: true, paymentStatus: true, status: true,
          orderNumber: true, source: true, pointOfSaleId: true,
          notes: true, userId: true, clientId: true, cashierId: true,
          client: { select: { type: true } },
        },
      })

      if (!previous) throw new Error("Commande introuvable")
      beforeStatus = previous.status

      if (isRestrictedOrder(previous, actor?.user?.role, actorId ?? undefined)) {
        throw new Error("Commande introuvable")
      }

      if (status === "CONFIRMED" && previous.status === "PENDING") {
        if (!pointOfSaleId) {
          throw new Error("Veuillez sélectionner un point de vente pour confirmer la commande")
        }

        const pos = await tx.pointOfSale.findUnique({
          where: { id: pointOfSaleId },
          select: { id: true, name: true, isActive: true },
        })
        if (!pos || !pos.isActive) {
          throw new Error("Point de vente introuvable ou inactif")
        }

        for (const item of previous.items) {
          // Commandes issues d'une pré-commande : débit uniquement à la facturation.
          if (previous.source === "RESERVATION") break

          try {
            const fifoResult = await consumePointOfSaleStockTx(tx, {
              variantId: item.variantId,
              pointOfSaleId,
              quantity: item.quantity,
              type: "SALE",
              reason: `Vente commande ${previous.orderNumber}`,
              reference: previous.orderNumber,
              userId: actorId,
            })

            if (fifoResult.allocations.length > 0) {
              await tx.orderItem.update({
                where: { id: item.id },
                data: { lotId: fifoResult.allocations[0].lotId },
              })
            }
          } catch (stockError) {
            // Vérification de stock réservée à la vente POS : on ne bloque jamais.
            console.warn(
              `Confirmation commande ${previous.orderNumber} sans débit stock:`,
              stockError instanceof Error ? stockError.message : stockError
            )
          }
        }

        await tx.order.update({
          where: { id },
          data: { pointOfSaleId },
        })
      }

      if (status === "CANCELLED" && previous.status !== "CANCELLED") {
        // Les commandes issues d'une pré-commande ne consomment le stock qu'au
        // moment de la facturation : aucune restitution automatique ici.
        const isReservationSource = previous.source === "RESERVATION"
        const lotAllocations = isReservationSource
          ? []
          : await tx.lotAllocation.findMany({
              where: { reference: previous.orderNumber },
            })
        const statusSetStock = ["CONFIRMED", "PROCESSING", "READY", "OUT_FOR_DELIVERY", "DELIVERED"].includes(previous.status)
        const shouldRestock = isReservationSource ? false : statusSetStock || lotAllocations.length > 0

        if (shouldRestock && previous.pointOfSaleId) {
          for (const item of previous.items) {
            await restockPointOfSaleStockTx(tx, {
              variantId: item.variantId,
              pointOfSaleId: previous.pointOfSaleId,
              quantity: item.quantity,
              type: "CANCEL_RESTOCK",
              reason: "Retour stock après annulation commande",
              reference: previous.orderNumber,
              userId: actorId,
            })
          }
        } else if (shouldRestock) {
          for (const item of previous.items) {
            await tx.productVariant.update({
              where: { id: item.variantId },
              data: { stock: { increment: item.quantity } },
            })

            await tx.stockMovement.create({
              data: {
                variantId: item.variantId,
                type: "RETURN",
                quantity: item.quantity,
                reason: "Retour stock après annulation commande",
                reference: previous.orderNumber,
              },
            })
          }
        }

        if (lotAllocations.length > 0) {
          await restoreLotAllocationsByReferenceTx(tx, previous.orderNumber)
        }
      }

      const updateData: Record<string, string | boolean | null> = {}
      if (status !== undefined) updateData.status = status

      if (userId !== undefined) {
        if (userId === null) {
          updateData.userId = null
        } else if (typeof userId === "string" && userId.trim()) {
          const exists = await tx.user.findUnique({ where: { id: userId.trim() }, select: { id: true } })
          if (exists) updateData.userId = exists.id
        }
      }

      if (status === "OUT_FOR_DELIVERY" || status === "DELIVERED") {
        if (previous.paymentStatus !== "PAID") updateData.paymentStatus = "PAID"
      }
      if (status === "CANCELLED" && previous.paymentStatus === "PAID") {
        updateData.paymentStatus = "REFUNDED"
      }
      if (status === "DELIVERED" && previous.source === "WEB") {
        updateData.ticketGenerated = true
      }

      const updated = await tx.order.update({ where: { id }, data: updateData })

      if (status === "OUT_FOR_DELIVERY") {
        await tx.delivery.updateMany({ where: { orderId: id }, data: { status: "IN_TRANSIT" } })
      }
      if (status === "DELIVERED") {
        await tx.delivery.updateMany({
          where: { orderId: id },
          data: { status: "DELIVERED", deliveredAt: new Date() },
        })
      }
      if (status === "CANCELLED") {
        await tx.delivery.updateMany({ where: { orderId: id }, data: { status: "FAILED" } })
      }

      return updated
    })

    const fullOrder = await getPrisma().order.findUnique({
      where: { id },
      select: {
        orderNumber: true, customerName: true, customerEmail: true,
        total: true, items: { select: { quantity: true, price: true, variant: { select: { format: true, product: { select: { name: true } } } } } },
      },
    })
    if (fullOrder && status !== undefined) {
      sendStatusChangeEmail({
        orderNumber: fullOrder.orderNumber,
        customerName: fullOrder.customerName ?? "",
        customerEmail: fullOrder.customerEmail ?? "",
        newStatus: status,
        total: fullOrder.total,
        items: fullOrder.items.map((i) => ({ name: i.variant?.product?.name ?? "Produit", format: i.variant?.format ?? "", quantity: i.quantity, price: i.price })),
      }).catch(() => {})
      pushNotification({
        type: "status_change",
        orderNumber: fullOrder.orderNumber,
        customerName: fullOrder.customerName ?? "",
        newStatus: status,
        total: fullOrder.total,
      })
    }

    if (actorId && fullOrder) {
      if (status !== undefined && status !== beforeStatus) {
        await logActivity({
          module: "commandes",
          action: "Changement de statut",
          entity: "order",
          entityId: id,
          summary: `Commande ${fullOrder.orderNumber} : ${beforeStatus ?? "?"} → ${status}`,
          userId: actorId,
        })
      }
      if (userId !== undefined) {
        await logActivity({
          module: "commandes",
          action: "Affectation",
          entity: "order",
          entityId: id,
          summary: `Commande ${fullOrder.orderNumber} réaffectée`,
          userId: actorId,
        })
      }
    }

    const enriched = await getPrisma().order.findUnique({
      where: { id: order.id },
      select: { id: true, status: true, userId: true, user: { select: { name: true } } },
    })
    return NextResponse.json({ id: enriched?.id ?? order.id, status: enriched?.status ?? order.status, userId: enriched?.userId ?? null, userName: enriched?.user?.name ?? null })
  } catch (error) {
    const message = error instanceof Error ? error.message : "Commande introuvable ou erreur serveur"
    const status = message.includes("introuvable") ? 404 : message.includes("Stock") || message.includes("point de vente") ? 400 : 500
    console.error("PATCH order error:", error)
    return NextResponse.json({ error: message }, { status })
  }
}

/** Statuts d'une commande qui n'a encore rien engagé : pas de stock sorti, pas d'encaissement. */
const DELETABLE_STATUS = ["PENDING", "SENT_TO_CASHIER"]

/**
 * Suppression définitive d'une commande, par l'administrateur (décision du 2026-10-16).
 *
 * - Sans corps de requête : commande qui n'a rien engagé (ni payée, ni ticket, ni confirmée, ni sortie de
 *   stock, ni issue d'une pré-commande). Sinon on l'annule (le stock est rendu et la trace reste au rapport).
 * - Avec `{ restoreStock: true }` : suppression d'un TICKET DE CAISSE (vente comptoir déjà encaissée).
 *   Le stock réellement sorti est rendu au point de vente (ou au stock global) : la vente quitte les
 *   totaux du jour, sans laisser d'unités manquantes. Le journal d'activité garde la trace nominative
 *   (client, montant, nom du vendeur) et mentionne si du stock a été rendu.
 *   Une commande issue d'un document B2B ne se supprime pas ici : elle se gère dans les bons B2B.
 */
export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const forbidden = await requireManagementAccess(["ADMIN"])
  if (forbidden) return forbidden

  try {
    const { id } = await params
    const body = (await req.json().catch(() => null)) as { restoreStock?: boolean } | null
    const restoreStock = body?.restoreStock === true
    const prisma = getPrisma()
    const session = await auth()
    const actorId = session?.user?.id
    const order = await prisma.order.findUnique({
      where: { id },
      select: {
        id: true, orderNumber: true, status: true, paymentStatus: true, ticketGenerated: true,
        source: true, customerName: true, total: true, pointOfSaleId: true, clientId: true,
        client: { select: { type: true } },
        items: { select: { variantId: true, quantity: true } },
      },
    })
    if (!order) return NextResponse.json({ error: "Commande introuvable" }, { status: 404 })

    const [movements, allocations] = await Promise.all([
      prisma.stockMovement.count({ where: { reference: order.orderNumber } }),
      prisma.lotAllocation.count({ where: { reference: order.orderNumber } }),
    ])

    if (restoreStock) {
      if (order.client?.type === "B2B") {
        return NextResponse.json(
          { error: `${order.orderNumber} est rattachée à un client B2B : elle se supprime depuis les bons B2B.` },
          { status: 409 }
        )
      }

      // Le stock rendu suit ce qui est réellement sorti (mouvements et lots au nom de la vente) : une vente
      // jamais débitée (commande payée mais non facturée) se supprime telle quelle, sans créer de stock.
      const shouldRestock = movements > 0 || allocations > 0

      await prisma.$transaction(async (tx) => {
        if (shouldRestock) {
          if (order.pointOfSaleId) {
            for (const item of order.items) {
              await restockPointOfSaleStockTx(tx, {
                variantId: item.variantId,
                pointOfSaleId: order.pointOfSaleId,
                quantity: item.quantity,
                type: "CANCEL_RESTOCK",
                reason: `Retour stock après suppression du ticket ${order.orderNumber}`,
                reference: order.orderNumber,
                userId: actorId,
              })
            }
          } else {
            for (const item of order.items) {
              await tx.productVariant.update({
                where: { id: item.variantId },
                data: { stock: { increment: item.quantity } },
              })
              await tx.stockMovement.create({
                data: {
                  variantId: item.variantId,
                  type: "RETURN",
                  quantity: item.quantity,
                  reason: `Retour stock après suppression du ticket ${order.orderNumber}`,
                  reference: order.orderNumber,
                  userId: actorId,
                },
              })
            }
          }
          if (allocations > 0) await restoreLotAllocationsByReferenceTx(tx, order.orderNumber)
        }

        await tx.order.delete({ where: { id } })
      })

      await logActivity({
        module: "commandes",
        action: "Suppression",
        entity: "order",
        entityId: id,
        summary: `Ticket ${order.orderNumber} supprimé (${order.customerName ?? "client comptoir"}, ${order.total} FCFA)${shouldRestock ? " · stock rendu" : ""}`,
        userId: actorId,
      })

      return NextResponse.json({ deleted: true, orderNumber: order.orderNumber, restoredStock: shouldRestock })
    }

    const reason =
      order.paymentStatus === "PAID" || order.paymentStatus === "REFUNDED" ? "elle est payée"
      : order.ticketGenerated ? "son ticket est émis"
      : order.source === "RESERVATION" ? "elle vient d'une pré-commande"
      : movements > 0 || allocations > 0 ? "du stock a déjà été sorti pour elle"
      : !DELETABLE_STATUS.includes(order.status) ? "elle est déjà confirmée ou en cours"
      : null
    if (reason) {
      return NextResponse.json(
        { error: `${order.orderNumber} ne peut pas être supprimée : ${reason}. Annulez-la plutôt (le stock est rendu et la trace reste dans les rapports).` },
        { status: 409 }
      )
    }

    // les lignes et la livraison prévue partent avec la commande (suppression en cascade)
    await prisma.order.delete({ where: { id } })
    await logActivity({
      module: "commandes",
      action: "Suppression",
      entity: "order",
      entityId: id,
      summary: `Commande en attente ${order.orderNumber} supprimée (${order.customerName ?? "client"}, ${order.total} FCFA)`,
    })
    return NextResponse.json({ deleted: true, orderNumber: order.orderNumber })
  } catch (error) {
    console.error("DELETE order error:", error)
    return NextResponse.json({ error: "Erreur interne du serveur" }, { status: 500 })
  }
}
