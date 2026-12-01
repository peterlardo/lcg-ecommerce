/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * Registre des lots de production : création d'une ligne (numéro de lot L-AAMMJJ-CODE-NN)
 * et entrée automatique en stock de la quantité conforme (décision du 2026-12-01).
 *
 * Une ligne entre en stock quand : contrôle qualité « Conforme », quantité conforme > 0,
 * ligne non annulée, et produit relié à un format vendu (Paramètres production → « Format vendu »).
 * Le lot de stock porte le même numéro que le lot du registre et part au Comptoir LCG.
 */
import { createProductionForLocationTx } from "@/lib/stock-service"
import { computeLineQty, durationMinutes, lotNumberFor, normalizeCode, strField, timeField, intField } from "@/lib/production-excel"

type Tx = any

export type RegisterLine = {
  code: string
  productName: string
  startTime: string | null
  endTime: string | null
  durationMinutes: number | null
  producedQty: number
  rejectedQty: number
  conformQty: number
  rejectionRate: number
  unit: string
  shift: string | null
  machine: string | null
  operator: string | null
  qualityStatus: string | null
  observations: string | null
  isCancelled: boolean
}

/** Lit une ligne envoyée par le registre ou la fiche du jour ; null si le produit manque. */
export function parseRegisterLine(raw: any): RegisterLine | null {
  const code = normalizeCode(String(raw?.productCode || ""))
  const productName = strField(raw?.productName, 120)
  if (!code || !productName) return null
  const startTime = timeField(raw?.startTime)
  const endTime = timeField(raw?.endTime)
  const produced = intField(raw?.producedQty)
  const rejectedIn = intField(raw?.rejectedQty)
  const cancelled = produced === 0 && rejectedIn === 0 && /annul/i.test(String(raw?.observations || raw?.qualityStatus || ""))
  const rejected = cancelled ? 0 : Math.min(rejectedIn, produced)
  const qty = computeLineQty(produced, rejected)
  return {
    code, productName, startTime, endTime,
    durationMinutes: durationMinutes(startTime, endTime),
    producedQty: qty.produced, rejectedQty: qty.rejected,
    conformQty: cancelled ? 0 : qty.conform,
    rejectionRate: cancelled ? 0 : qty.rejectionRate,
    unit: strField(raw?.unit, 20) || "Kg",
    shift: strField(raw?.shift, 40), machine: strField(raw?.machine, 120),
    operator: strField(raw?.operator, 150), qualityStatus: strField(raw?.qualityStatus, 50),
    observations: strField(raw?.observations, 1000), isCancelled: cancelled,
  }
}

export function isQualityConform(status: string | null | undefined) {
  return String(status || "").trim().toLowerCase() === "conforme"
}

export type StockPosting = { stocked: boolean; lotNumber?: string; reason?: string }

/**
 * Entre en stock la quantité conforme d'une ligne du registre, une seule fois.
 * Ne lève pas d'erreur quand la ligne ne remplit pas les conditions : renvoie la raison.
 */
export async function postRegisterEntryToStockTx(
  tx: Tx,
  entry: { id: string; date: Date; lotNumber: string; productCode: string; productName: string; conformQty: number; qualityStatus: string | null; isCancelled: boolean; stockLotId?: string | null },
  { pointOfSaleId, userId }: { pointOfSaleId: string; userId: string | null },
): Promise<StockPosting> {
  if (entry.stockLotId) return { stocked: true, lotNumber: entry.lotNumber }
  if (entry.isCancelled) return { stocked: false, reason: "ligne annulée" }
  if (!isQualityConform(entry.qualityStatus)) return { stocked: false, reason: "contrôle qualité non « Conforme »" }
  if (!(entry.conformQty > 0)) return { stocked: false, reason: "aucune quantité conforme" }

  const param = await tx.productionParam.findUnique({ where: { code: entry.productCode }, select: { variantId: true } })
  if (!param?.variantId) return { stocked: false, reason: `« ${entry.productName} » n'est relié à aucun format vendu (Paramètres production)` }

  const lot = await createProductionForLocationTx(tx, {
    variantId: param.variantId,
    quantity: entry.conformQty,
    pointOfSaleId,
    movementType: "PRODUCTION",
    reason: `Registre de production — lot ${entry.lotNumber}`,
    reference: entry.lotNumber,
    notes: `Entrée automatique depuis le registre (lot ${entry.lotNumber})`,
    userId,
    lotNumber: entry.lotNumber,
    productionDate: new Date(entry.date),
  })
  await tx.productionRegisterEntry.update({ where: { id: entry.id }, data: { stockLotId: lot.id } })
  return { stocked: true, lotNumber: entry.lotNumber }
}

/** Crée une ligne du registre avec le prochain numéro de lot libre, puis l'entre en stock si elle est conforme. */
export async function createRegisterEntryTx(
  tx: Tx,
  { date, daySheetId, line, sortOrder, pointOfSaleId, userId }: { date: Date; daySheetId: string | null; line: RegisterLine; sortOrder: number; pointOfSaleId: string; userId: string | null },
): Promise<{ entry: any; stock: StockPosting }> {
  const same = await tx.productionRegisterEntry.findMany({ where: { date, productCode: line.code }, select: { lotNumber: true } })
  let seq = 1 + same.reduce((max: number, r: { lotNumber: string }) => {
    const m = String(r.lotNumber).match(/-(\d{2})$/)
    return m ? Math.max(max, Number(m[1])) : max
  }, 0)

  for (let attempt = 0; attempt < 20; attempt++, seq++) {
    const lotNumber = lotNumberFor(date, line.code, seq)
    const taken = await tx.productionLot.findUnique({ where: { lotNumber }, select: { id: true } })
    if (taken) continue
    try {
      const entry = await tx.productionRegisterEntry.create({
        data: {
          date, daySheetId, shift: line.shift, productName: line.productName, productCode: line.code,
          lotNumber, startTime: line.startTime, endTime: line.endTime, durationMinutes: line.durationMinutes,
          machine: line.machine, producedQty: line.producedQty, rejectedQty: line.rejectedQty,
          conformQty: line.conformQty, rejectionRate: line.rejectionRate, unit: line.unit,
          operator: line.operator, qualityStatus: line.qualityStatus, observations: line.observations,
          isCancelled: line.isCancelled, sortOrder,
        },
      })
      const stock = await postRegisterEntryToStockTx(tx, entry, { pointOfSaleId, userId })
      const fresh = stock.stocked ? await tx.productionRegisterEntry.findUnique({ where: { id: entry.id } }) : entry
      return { entry: fresh, stock }
    } catch (e: any) {
      // Numéro pris entre la lecture et l'écriture : on retente avec le suivant.
      if (e?.code === "P2002") continue
      throw e
    }
  }
  throw new Error("Impossible de générer un numéro de lot unique")
}
