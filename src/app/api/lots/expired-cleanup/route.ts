import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { logActivity } from "@/lib/activity"
import { removeExpiredLotsTx } from "@/lib/lot-expired"

export const maxDuration = 60

/**
 * Nettoie les formats désignés : retire leurs lots expirés restants
 * (archivés s'ils ont servi à des ventes ou des mouvements, effacés sinon).
 * Le stock des points de vente et le stock global ne sont jamais modifiés :
 * supprimer un lot périmé ne retire aucune unité du stock.
 */
export async function POST(req: Request) {
  const guard = await requireManagementAccess(undefined, [["production", "lots"], "delete"])
  if (guard) return guard

  try {
    const body = await req.json().catch(() => ({}))
    const variantIds = Array.isArray(body.variantIds) ? body.variantIds.filter((v: unknown) => typeof v === "string") : []

    if (variantIds.length === 0) {
      return NextResponse.json({ error: "Aucun format sélectionné" }, { status: 400 })
    }

    const prisma = getPrisma()

    const result = await prisma.$transaction(
      async (tx) => {
        const expired = await tx.productionLot.findMany({
          where: { variantId: { in: variantIds }, status: "EXPIRED", remainingQuantity: { gt: 0 } },
          select: { id: true },
        })
        // Un lot cité par des ventes, des mouvements ou des allocations est archivé (choix de l'utilisateur,
        // 2026-10-23 : garder l'historique des ventes) ; seuls les lots sans historique sont effacés.
        const retired = await removeExpiredLotsTx(tx, expired.map((l) => l.id))
        const lots = [
          ...retired.deleted.map((l) => ({ ...l, archived: false })),
          ...retired.archived.map((l) => ({ ...l, archived: true })),
        ]

        return { deleted: lots.length, removed: [] as { variantId: string; units: number }[], lots }
      },
      { timeout: 30000, maxWait: 10000 },
    )

    for (const lot of result.lots) {
      await logActivity({
        module: "production",
        action: lot.archived ? "archivage" : "suppression",
        entity: "ProductionLot",
        entityId: lot.id,
        summary: `${lot.archived ? "Archivage (lié à des ventes ou mouvements)" : "Suppression"} du lot périmé ${lot.lotNumber} (${lot.initialQuantity} unités produites, reste ${lot.remainingQuantity}) - nettoyé depuis onglet Cohérence (SANS LOT)`,
      })
    }
    const removedUnits = result.removed.reduce((s, r) => s + r.units, 0)
    if (removedUnits > 0) {
      await logActivity({
        module: "production",
        action: "suppression",
        entity: "StockMovement",
        summary: `Suppression de ${removedUnits} unité(s) de stock sans lot sur ${result.removed.length} format(s) - onglet Cohérence`,
      })
    }

    // « deleted » : lots retirés de la liste (effacés ou archivés), comme l'attend l'écran
    return NextResponse.json({ ok: true, deleted: result.deleted, archived: result.lots.filter((l) => l.archived).length, removedUnits, removed: result.removed })
  } catch (error) {
    console.error("POST lots/expired-cleanup error:", error)
    return NextResponse.json({ error: error instanceof Error ? error.message : "Erreur serveur" }, { status: 500 })
  }
}
