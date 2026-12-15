import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { auth } from "@/lib/auth"
import { logActivity } from "@/lib/activity"
import { expireOverdueLotsTx } from "@/lib/lot-utils"
import { removeExpiredLotsTx } from "@/lib/lot-expired"

export const maxDuration = 60

/**
 * Retire les lots périmés désignés, sans jamais toucher au stock :
 * chaque format (variantIds : tous ses lots périmés) ou chaque lot coché (lotIds) est retiré
 * (archivé s'il a un historique, effacé sinon, via removeExpiredLotsTx).
 * Le stock des points de vente et le stock global restent inchangés : supprimer un lot périmé
 * ne retire aucune unité du stock (demande de l'utilisateur, 2026-11-04).
 * Les lots actifs et le stock qu'ils couvrent ne changent pas.
 */
export async function POST(req: Request) {
  const guard = await requireManagementAccess(undefined, [["production", "lots"], "delete"])
  if (guard) return guard

  try {
    const body = await req.json().catch(() => ({}))
    const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x: unknown): x is string => typeof x === "string") : [])
    const variantIds = strings(body.variantIds)
    // lotIds : lots périmés choisis un par un (liste de l'onglet Cohérence), même ceux dont le reste est nul
    const lotIds = strings(body.lotIds)
    if (variantIds.length === 0 && lotIds.length === 0) return NextResponse.json({ error: "Aucun lot sélectionné" }, { status: 400 })

    const result = await getPrisma().$transaction(
      async (tx) => {
        await expireOverdueLotsTx(tx)
        const formats: { variantId: string; label: string; units: number; lots: number; archived: number }[] = []

        const selected = await tx.productionLot.findMany({
          where: { status: "EXPIRED", OR: [{ variantId: { in: variantIds } }, { id: { in: lotIds } }] },
          select: { id: true, variantId: true, remainingQuantity: true },
        })
        const byVariant = new Map<string, typeof selected>()
        for (const lot of selected) byVariant.set(lot.variantId, [...(byVariant.get(lot.variantId) ?? []), lot])

        for (const [variantId, expiredLots] of byVariant) {
          const variant = await tx.productVariant.findUnique({
            where: { id: variantId },
            select: { format: true, product: { select: { name: true } } },
          })
          if (!variant) continue

          // Le stock n'est pas modifié : le reste des lots périmés y demeure.
          const retired = await removeExpiredLotsTx(tx, expiredLots.map((l) => l.id))
          formats.push({
            variantId,
            label: `${variant.product.name} · ${variant.format}`,
            units: 0,
            lots: retired.deleted.length + retired.archived.length,
            archived: retired.archived.length,
          })
        }
        return formats
      },
      { timeout: 30000, maxWait: 10000 },
    )

    const units = result.reduce((s, f) => s + f.units, 0)
    const lots = result.reduce((s, f) => s + f.lots, 0)
    if (lots > 0) {
      await logActivity({
        module: "production",
        action: "suppression",
        entity: "ProductionLot",
        summary: `Lots périmés retirés (stock inchangé) : ${lots} lot(s) — ${result.map((f) => `${f.label} (${f.lots} lot(s))`).join(", ")}`,
      })
    }
    return NextResponse.json({ ok: true, lots, units, archived: result.reduce((s, f) => s + f.archived, 0), formats: result })
  } catch (error) {
    console.error("POST lots/expired-writeoff error:", error)
    return NextResponse.json({ error: error instanceof Error ? error.message : "Erreur serveur" }, { status: 500 })
  }
}
