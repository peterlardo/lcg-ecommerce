import { NextResponse } from "next/server"
import { requireManagementAccess } from "@/lib/api-auth"
import { getPrisma } from "@/lib/prisma"
import type { FicheProductionReport, FicheProductionProgram } from "@/lib/report-types"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function getPeriodRange(period: string, from?: string, to?: string) {
  const today = new Date()
  const end = new Date(today)
  end.setHours(23, 59, 59, 999)
  const start = new Date(today)
  start.setHours(0, 0, 0, 0)

  let dayCount = 1
  let label = "Journée"
  switch (period) {
    case "week":
      dayCount = 7
      start.setDate(start.getDate() - 6)
      label = "Semaine"
      break
    case "month":
      dayCount = 30
      start.setDate(start.getDate() - 29)
      label = "Mois"
      break
    case "quarter":
      dayCount = 90
      start.setDate(start.getDate() - 89)
      label = "Trimestre"
      break
    case "custom":
      if (from && to && ISO_DATE.test(from) && ISO_DATE.test(to)) {
        const f = new Date(from)
        f.setHours(0, 0, 0, 0)
        const t = new Date(to)
        t.setHours(23, 59, 59, 999)
        const days = Math.max(1, Math.round((t.getTime() - f.getTime()) / 86400000) + 1)
        const fmt = (d: Date) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" })
        return { from: f, to: t, dayCount: days, label: `${fmt(f)} - ${fmt(t)}` }
      }
      dayCount = 30
      start.setDate(start.getDate() - 29)
      label = "Mois"
      break
    case "day":
    default:
      dayCount = 1
      label = "Journée"
      break
  }
  return { from: start, to: end, dayCount, label }
}

function uniq(values: Array<string | null | undefined>) {
  return Array.from(new Set(values.map((v) => (v || "").trim()).filter(Boolean)))
}

export async function GET(request: Request) {
  const denied = await requireManagementAccess(undefined, [["production", "rapports"], "view"])
  if (denied) return denied

  try {
    const { searchParams } = new URL(request.url)
    const period = searchParams.get("period") || "month"
    const fromParam = searchParams.get("from") || undefined
    const toParam = searchParams.get("to") || undefined
    const { from, to, label } = getPeriodRange(period, fromParam, toParam)

    const prisma = getPrisma()
    const sheets = await prisma.productionSheet.findMany({
      where: { date: { gte: from, lte: to } },
      include: { lines: true },
      orderBy: { date: "asc" },
    })

    const sheetByDate = new Map<string, (typeof sheets)[number]>()
    for (const s of sheets) sheetByDate.set(s.date.toISOString().slice(0, 10), s)

    const byProductMap = new Map<string, { product: string; produced: number; rejected: number; conform: number; lots: number }>()
    let totalProduced = 0, totalRejected = 0, totalConform = 0, totalLots = 0

    for (const sheet of sheets) {
      for (const l of sheet.lines) {
        const produced = Number(l.producedQty || 0)
        const rejected = Number(l.rejectedQty || 0)
        const conform = Number(l.conformQty || 0)
        totalProduced += produced
        totalRejected += rejected
        totalConform += conform
        totalLots += 1
        const key = l.productName || "Produit"
        const cur = byProductMap.get(key) || { product: key, produced: 0, rejected: 0, conform: 0, lots: 0 }
        cur.produced += produced
        cur.rejected += rejected
        cur.conform += conform
        cur.lots += 1
        byProductMap.set(key, cur)
      }
    }

    const byDay: FicheProductionReport["byDay"] = []
    const programs: FicheProductionProgram[] = []
    const cursor = new Date(from)
    cursor.setHours(0, 0, 0, 0)
    const end = new Date(to)
    end.setHours(0, 0, 0, 0)

    while (cursor <= end) {
      const dateStr = cursor.toISOString().slice(0, 10)
      const sheet = sheetByDate.get(dateStr)
      const name = cursor.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })
      if (!sheet) {
        byDay.push({ name, date: dateStr, produced: 0, rejected: 0, conform: 0, hasFiche: false, sheetNumber: null })
        programs.push({
          date: dateStr,
          sheetNumber: null,
          manager: null,
          qualityControl: null,
          shifts: null,
          status: null,
          incidents: null,
          hasFiche: false,
          consommables: { emptyPackaging: null, waterM3: null, electricityKwh: null, generatorLiters: null, outageMinutes: null, machineDowntimeMinutes: null },
          team: [],
          totals: { produced: 0, rejected: 0, conform: 0, lines: 0 },
          lines: [],
        })
      } else {
        let dProduced = 0, dRejected = 0, dConform = 0
        for (const l of sheet.lines) {
          dProduced += Number(l.producedQty || 0)
          dRejected += Number(l.rejectedQty || 0)
          dConform += Number(l.conformQty || 0)
        }
        byDay.push({ name, date: dateStr, produced: dProduced, rejected: dRejected, conform: dConform, hasFiche: true, sheetNumber: sheet.sheetNumber })
        const team = uniq([
          sheet.manager,
          sheet.qualityControl,
          ...(sheet.shifts || "").split(/[,\n;/]+/),
          ...sheet.lines.map((l) => l.operator),
          ...sheet.lines.map((l) => l.machine),
          ...sheet.lines.map((l) => l.shift),
        ])
        programs.push({
          date: dateStr,
          sheetNumber: sheet.sheetNumber,
          manager: sheet.manager ?? null,
          qualityControl: sheet.qualityControl ?? null,
          shifts: sheet.shifts ?? null,
          status: sheet.status ?? null,
          incidents: sheet.incidents ?? null,
          hasFiche: true,
          consommables: {
            emptyPackaging: sheet.emptyPackaging ?? null,
            waterM3: sheet.waterM3 ?? null,
            electricityKwh: sheet.electricityKwh ?? null,
            generatorLiters: sheet.generatorLiters ?? null,
            outageMinutes: sheet.outageMinutes ?? null,
            machineDowntimeMinutes: sheet.machineDowntimeMinutes ?? null,
          },
          team,
          totals: { produced: dProduced, rejected: dRejected, conform: dConform, lines: sheet.lines.length },
          lines: sheet.lines.map((l) => ({
            id: l.id,
            productName: l.productName,
            productCode: l.productCode ?? null,
            shift: l.shift ?? null,
            machine: l.machine ?? null,
            startTime: l.startTime ?? null,
            endTime: l.endTime ?? null,
            producedQty: Number(l.producedQty || 0),
            rejectedQty: Number(l.rejectedQty || 0),
            conformQty: Number(l.conformQty || 0),
            unit: l.unit ?? null,
            operator: l.operator ?? null,
            qualityStatus: l.qualityStatus ?? null,
            notes: l.notes ?? null,
          })),
        })
      }
      cursor.setDate(cursor.getDate() + 1)
    }

    const report: FicheProductionReport = {
      period,
      periodLabel: label,
      from: from.toISOString(),
      to: to.toISOString(),
      generatedAt: new Date().toISOString(),
      summary: {
        fiches: sheets.length,
        daysWithFiche: sheets.length,
        daysInPeriod: byDay.length,
        produced: totalProduced,
        rejected: totalRejected,
        conform: totalConform,
        lots: totalLots,
      },
      byProduct: Array.from(byProductMap.values()).sort((a, b) => b.conform - a.conform),
      byDay,
      programs,
    }

    return NextResponse.json(report)
  } catch (error) {
    console.error("Production fiches report error:", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}