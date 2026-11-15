/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { auth } from "@/lib/auth"
import { computeLineQty, daySheetNumberFor, durationMinutes, lotNumberFor, normalizeCode, parseISODate, strField, timeField, intField } from "@/lib/production-excel"

export async function GET(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden
  const prisma = await getPrisma() as any
  const { searchParams } = new URL(request.url)
  const date = searchParams.get("date")
  const from = searchParams.get("from")
  const to = searchParams.get("to")
  const where: any = {}
  if (date) { const d = parseISODate(date); if (!d) return NextResponse.json({ error: "Date invalide" }, { status: 400 }); where.date = d }
  if (from) { const d = parseISODate(from); if (d) where.date = { ...(where.date || {}), gte: d } }
  if (to) { const d = parseISODate(to); if (d) { const e = new Date(d); e.setUTCHours(23,59,59,999); where.date = { ...(where.date || {}), lte: e } } }

  const entries = await prisma.productionRegisterEntry.findMany({ where, orderBy: [{ date: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }] })
  return NextResponse.json({ entries })
}

export async function POST(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "create"])
  if (forbidden) return forbidden
  const session = await auth()
  const prisma = await getPrisma() as any
  try {
    const body = await request.json()
    const date = parseISODate(String(body?.date || ""))
    if (!date) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
    const code = normalizeCode(String(body?.productCode || ""))
    const productName = strField(body?.productName, 120)
    if (!code || !productName) return NextResponse.json({ error: "Produit/code requis" }, { status: 400 })

    const startTime = timeField(body?.startTime)
    const endTime = timeField(body?.endTime)
    const dur = durationMinutes(startTime, endTime)
    const produced = intField(body?.producedQty)
    const rejectedIn = intField(body?.rejectedQty)
    const cancelled = produced === 0 && rejectedIn === 0 && /annul/i.test(String(body?.observations || body?.qualityStatus || ""))
    const rejected = cancelled ? 0 : Math.min(rejectedIn, produced)
    const q = computeLineQty(produced, rejected)

    const sheet = await prisma.productionDaySheet.upsert({
      where: { date },
      update: {},
      create: { date, sheetNumber: daySheetNumberFor(date), status: "SUBMITTED", createdById: session?.user?.id ?? null },
    })

    const entry = await prisma.$transaction(async (tx: any) => {
      const same = await tx.productionRegisterEntry.findMany({ where: { date, productCode: code }, select: { lotNumber: true } })
      let maxSeq = 0
      for (const r of same) {
        const m = String(r.lotNumber).match(/-(\d{2})$/); if (m) maxSeq = Math.max(maxSeq, Number(m[1]))
      }
      let seq = maxSeq + 1
      for (let attempt = 0; attempt < 20; attempt++) {
        const lotNumber = lotNumberFor(date, code, seq)
        try {
          return await tx.productionRegisterEntry.create({
            data: {
              date, daySheetId: sheet.id, shift: strField(body?.shift, 40), productName, productCode: code,
              lotNumber, startTime, endTime, durationMinutes: dur, machine: strField(body?.machine, 120),
              producedQty: q.produced, rejectedQty: q.rejected, conformQty: cancelled ? 0 : q.conform,
              rejectionRate: cancelled ? 0 : q.rejectionRate, unit: strField(body?.unit, 20) || "Kg",
              operator: strField(body?.operator, 150), qualityStatus: strField(body?.qualityStatus, 50),
              observations: strField(body?.observations, 1000), isCancelled: cancelled, sortOrder: intField(body?.sortOrder),
            },
          })
        } catch (e: any) {
          if (e?.code === "P2002") { seq++; continue }
          throw e
        }
      }
      throw new Error("Impossible de générer un numéro de lot unique")
    })

    return NextResponse.json({ entry }, { status: 201 })
  } catch (error) {
    console.error("production-registre POST", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}