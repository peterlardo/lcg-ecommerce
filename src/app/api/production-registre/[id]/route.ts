/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { computeLineQty, durationMinutes, parseISODate, strField, timeField, intField } from "@/lib/production-excel"
import { isQualityConform, postRegisterEntryToStockTx } from "@/lib/production-register"
import { getOrCreateComptoir } from "@/lib/comptoir"
import { auth } from "@/lib/auth"

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "create"])
  if (forbidden) return forbidden
  const { id } = await params
  const prisma = await getPrisma() as any
  try {
    const existing = await prisma.productionRegisterEntry.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: "Entrée introuvable" }, { status: 404 })
    const body = await request.json()
    const date = body?.date ? parseISODate(String(body.date)) : new Date(existing.date)
    if (!date) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
    const productName = body?.productName != null ? (strField(body.productName, 120) || existing.productName) : existing.productName
    const startTime = body?.startTime !== undefined ? timeField(body.startTime) : existing.startTime
    const endTime = body?.endTime !== undefined ? timeField(body.endTime) : existing.endTime
    const dur = durationMinutes(startTime, endTime)
    const produced = body?.producedQty !== undefined ? intField(body.producedQty) : existing.producedQty
    const rejectedIn = body?.rejectedQty !== undefined ? intField(body.rejectedQty) : existing.rejectedQty
    const observations = body?.observations !== undefined ? strField(body.observations, 1000) : existing.observations
    const cancelled = body?.isCancelled === true || (produced === 0 && rejectedIn === 0 && /annul/i.test(String(observations || "")))
    const rejected = cancelled ? 0 : Math.min(rejectedIn, produced)
    const q = computeLineQty(produced, rejected)
    const qualityStatus = body?.qualityStatus !== undefined ? strField(body.qualityStatus, 50) : existing.qualityStatus

    // Un lot déjà entré en stock ne change plus de quantité, de statut qualité ni d'état :
    // le stock et les ventes s'appuient dessus. La correction passe par un ajustement de stock.
    if (existing.stockLotId) {
      const conformAfter = cancelled ? 0 : q.conform
      const locked = conformAfter !== existing.conformQty || cancelled !== existing.isCancelled
        || !isQualityConform(qualityStatus) || productName !== existing.productName
      if (locked) {
        return NextResponse.json({
          error: `Le lot ${existing.lotNumber} est déjà entré en stock : sa quantité conforme, son produit et son contrôle qualité ne peuvent plus être modifiés ici. Faites un ajustement sur la page Stock.`,
        }, { status: 409 })
      }
    }

    const session = await auth()
    const comptoir = await getOrCreateComptoir()
    const { entry, stock } = await prisma.$transaction(async (tx: any) => {
      const updated = await tx.productionRegisterEntry.update({
      where: { id },
      data: {
        // lotNumber/date/productCode NOT changed to preserve numbering/non-renumbering rule
        shift: body?.shift !== undefined ? strField(body.shift, 40) : existing.shift,
        productName, startTime, endTime, durationMinutes: dur,
        machine: body?.machine !== undefined ? strField(body.machine, 120) : existing.machine,
        producedQty: q.produced, rejectedQty: q.rejected, conformQty: cancelled ? 0 : q.conform,
        rejectionRate: cancelled ? 0 : q.rejectionRate,
        unit: body?.unit !== undefined ? (strField(body.unit, 20) || existing.unit) : existing.unit,
        operator: body?.operator !== undefined ? strField(body.operator, 150) : existing.operator,
        qualityStatus,
        observations, isCancelled: cancelled,
        sortOrder: body?.sortOrder !== undefined ? intField(body.sortOrder) : existing.sortOrder,
      },
      })
      // Devenu « Conforme » après coup : entrée en stock maintenant (une seule fois).
      const posting = await postRegisterEntryToStockTx(tx, updated, { pointOfSaleId: comptoir.id, userId: session?.user?.id ?? null })
      const fresh = posting.stocked && !updated.stockLotId ? await tx.productionRegisterEntry.findUnique({ where: { id } }) : updated
      return { entry: fresh, stock: posting }
    }, { timeout: 30000 })
    return NextResponse.json({ entry, stock })
  } catch (error) {
    console.error("production-registre [id] PUT", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}