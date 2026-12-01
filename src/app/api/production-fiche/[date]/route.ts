 
import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { dayLabelFr, daySheetNumberFor, parseISODate, strField, floatField, intField } from "@/lib/production-excel"

/* eslint-disable @typescript-eslint/no-explicit-any */
function aggregateByProduct(entries: any[], paramsList: any[]) {
  const map = new Map<string, any>()
  for (const p of paramsList) {
    map.set(p.code, { code: p.code, name: p.name, unit: p.unit, weightKg: p.weightKg, objective: p.dailyObjective, lots: 0, produced: 0, rejected: 0, conform: 0, conformWeight: 0 })
  }
  for (const e of entries) {
    if (e.isCancelled) continue // un lot annulé reste visible au détail mais ne compte pas dans les totaux
    const key = e.productCode || "?"
    const cur = map.get(key) || { code: key, name: e.productName || key, unit: e.unit || "", weightKg: 0, objective: 0, lots: 0, produced: 0, rejected: 0, conform: 0, conformWeight: 0 }
    cur.lots += 1
    cur.produced += e.producedQty || 0
    cur.rejected += e.rejectedQty || 0
    cur.conform += e.conformQty || 0
    cur.conformWeight = Math.round((cur.conformWeight + (e.conformQty || 0) * (cur.weightKg || 0)) * 100) / 100
    map.set(key, cur)
  }
  return Array.from(map.values()).map((r) => ({
    ...r,
    rejectionRate: r.produced > 0 ? Math.round((r.rejected / r.produced) * 1000) / 10 : 0,
    achievement: r.objective > 0 ? Math.round((r.conform / r.objective) * 1000) / 10 : null,
  }))
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function GET(_req: Request, { params }: { params: Promise<{ date: string }> }) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden
  const { date: dateParam } = await params
  const date = parseISODate(dateParam)
  if (!date) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
  const prisma = (await getPrisma()) as any // eslint-disable-line @typescript-eslint/no-explicit-any

  const [daySheet, entries, paramsList] = await Promise.all([
    prisma.productionDaySheet.findUnique({ where: { date } }),
    prisma.productionRegisterEntry.findMany({ where: { date }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    prisma.productionParam.findMany({ orderBy: { sortOrder: "asc" } }),
  ])

  const byProduct = aggregateByProduct(entries, paramsList)
  const totals = byProduct.reduce((a, r) => ({ lots: a.lots + r.lots, produced: a.produced + r.produced, rejected: a.rejected + r.rejected, conform: a.conform + r.conform }), { lots: 0, produced: 0, rejected: 0, conform: 0 })

  return NextResponse.json({
    date: dateParam,
    dayLabel: dayLabelFr(date),
    sheetNumber: daySheet?.sheetNumber || daySheetNumberFor(date),
    sheet: daySheet || null,
    entries,
    byProduct,
    totals,
    params: paramsList,
  })
}

// Pas de POST : la fiche du jour est un rapport du registre ; les lots se saisissent dans /admin/registre-production.

export async function PUT(request: Request, { params }: { params: Promise<{ date: string }> }) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "create"])
  if (forbidden) return forbidden
  const { date: dateParam } = await params
  const date = parseISODate(dateParam)
  if (!date) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
  const { auth } = await import("@/lib/auth")
  const session = await auth()
  const prisma = (await getPrisma()) as any // eslint-disable-line @typescript-eslint/no-explicit-any
  try {
    const body = await request.json()
    const data = {
      manager: strField(body?.manager, 150),
      qualityControl: strField(body?.qualityControl, 150),
      shifts: strField(body?.shifts, 200),
      emptyPackaging: body?.emptyPackaging == null || body.emptyPackaging === "" ? null : intField(body.emptyPackaging),
      waterM3: floatField(body?.waterM3),
      electricityKwh: floatField(body?.electricityKwh),
      generatorLiters: floatField(body?.generatorLiters),
      outageMinutes: body?.outageMinutes == null || body.outageMinutes === "" ? null : intField(body.outageMinutes),
      machineDowntimeMinutes: body?.machineDowntimeMinutes == null || body.machineDowntimeMinutes === "" ? null : intField(body.machineDowntimeMinutes),
      incidents: strField(body?.incidents, 4000),
      status: strField(body?.status, 30) || "SUBMITTED",
      sheetNumber: daySheetNumberFor(date),
    }
    const sheet = await prisma.productionDaySheet.upsert({
      where: { date },
      update: data,
      create: { date, ...data, createdById: session?.user?.id ?? null },
    })
    return NextResponse.json({ sheet })
  } catch (error) {
    console.error("production-fiche PUT", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}