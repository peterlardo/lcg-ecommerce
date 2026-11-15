/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { auth } from "@/lib/auth"
import { dayLabelFr, daySheetNumberFor, parseISODate, strField, floatField, intField } from "@/lib/production-excel"

export async function GET(_req: Request, { params }: { params: Promise<{ date: string }> }) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden
  const { date: dateParam } = await params
  const date = parseISODate(dateParam)
  if (!date) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
  const prisma = await getPrisma() as any

  const [sheet, entries, paramsList] = await Promise.all([
    prisma.productionDaySheet.findUnique({ where: { date } }),
    prisma.productionRegisterEntry.findMany({ where: { date }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    prisma.productionParam.findMany({ orderBy: { sortOrder: "asc" } }),
  ])

  // compat shape: sheet + lines (mapped from registre) for old consumers
  const lines = entries.map((e: any) => ({
    id: e.id,
    productName: e.productName,
    productCode: e.productCode,
    shift: e.shift,
    machine: e.machine,
    startTime: e.startTime,
    endTime: e.endTime,
    producedQty: e.producedQty,
    rejectedQty: e.rejectedQty,
    conformQty: e.conformQty,
    unit: e.unit,
    operator: e.operator,
    qualityStatus: e.qualityStatus,
    notes: e.observations,
    lotNumber: e.lotNumber,
    isCancelled: e.isCancelled,
  }))

  return NextResponse.json({
    sheet: sheet ? { ...sheet, date: sheet.date, lines } : null,
    params: paramsList,
    dayLabel: dayLabelFr(date),
  })
}

export async function PUT(request: Request, { params }: { params: Promise<{ date: string }> }) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "create"])
  if (forbidden) return forbidden
  const { date: dateParam } = await params
  const date = parseISODate(dateParam)
  if (!date) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
  const session = await auth()
  const prisma = await getPrisma() as any
  try {
    const body = await request.json()
    // In new model, lines are managed via registre; PUT here updates fiche-du-jour (day sheet) fields only.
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
      status: "SUBMITTED",
      sheetNumber: daySheetNumberFor(date),
    }
    const sheet = await prisma.productionDaySheet.upsert({
      where: { date },
      update: data,
      create: { date, ...data, createdById: session?.user?.id ?? null },
    })
    const entries = await prisma.productionRegisterEntry.findMany({ where: { date }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] })
    const lines = entries.map((e: any) => ({ ...e, notes: e.observations }))
    return NextResponse.json({ sheet: { ...sheet, lines } })
  } catch (error) {
    console.error("production-sheets/[date] PUT", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}