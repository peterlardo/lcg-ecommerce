/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server"
import { requireManagementAccess } from "@/lib/api-auth"
import { getPrisma } from "@/lib/prisma"
import type { FicheProductionReport, FicheProductionProgram } from "@/lib/report-types"
import { parseISODate } from "@/lib/production-excel"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

function getPeriodRange(period: string, from?: string, to?: string) {
  const today = new Date()
  const end = new Date(today); end.setUTCHours(23, 59, 59, 999)
  const start = new Date(today); start.setUTCHours(0, 0, 0, 0)
  let label = "Journée"
  switch (period) {
    case "week": start.setUTCDate(start.getUTCDate() - 6); label = "Semaine"; break
    case "month": start.setUTCDate(start.getUTCDate() - 29); label = "Mois"; break
    case "quarter": start.setUTCDate(start.getUTCDate() - 89); label = "Trimestre"; break
    case "custom":
      if (from && to && ISO_DATE.test(from) && ISO_DATE.test(to)) {
        const f = parseISODate(from)!; const t = parseISODate(to)!; t.setUTCHours(23,59,59,999)
        const days = Math.max(1, Math.round((t.getTime() - f.getTime()) / 86400000) + 1)
        const fmt = (d: Date) => d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" })
        return { from: f, to: t, dayCount: days, label: `${fmt(f)} - ${fmt(t)}` }
      }
      start.setUTCDate(start.getUTCDate() - 29); label = "Mois"; break
    default: label = "Journée"; break
  }
  const dayCount = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1)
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

    const prisma = getPrisma() as any
    const [days, entries] = await Promise.all([
      prisma.productionDaySheet.findMany({ where: { date: { gte: from, lte: to } }, orderBy: { date: "asc" } }),
      prisma.productionRegisterEntry.findMany({ where: { date: { gte: from, lte: to } }, orderBy: [{ date: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }] }),
    ])

    const dayByDate = new Map<string, any>()
    for (const s of days) dayByDate.set(s.date.toISOString().slice(0, 10), s)
    const entriesByDate = new Map<string, any[]>()
    for (const e of entries) {
      const k = e.date.toISOString().slice(0, 10)
      if (!entriesByDate.has(k)) entriesByDate.set(k, [])
      entriesByDate.get(k)!.push(e)
    }

    const byProductMap = new Map<string, { product: string; produced: number; rejected: number; conform: number; lots: number }>()
    let totalProduced = 0, totalRejected = 0, totalConform = 0, totalLots = 0
    for (const l of entries) {
      const produced = Number(l.producedQty || 0)
      const rejected = Number(l.rejectedQty || 0)
      const conform = Number(l.conformQty || 0)
      totalProduced += produced; totalRejected += rejected; totalConform += conform; totalLots += 1
      const key = l.productName || "Produit"
      const cur = byProductMap.get(key) || { product: key, produced: 0, rejected: 0, conform: 0, lots: 0 }
      cur.produced += produced; cur.rejected += rejected; cur.conform += conform; cur.lots += 1
      byProductMap.set(key, cur)
    }

    const byDay: FicheProductionReport["byDay"] = []
    const programs: FicheProductionProgram[] = []
    const cursor = new Date(from); cursor.setUTCHours(0,0,0,0)
    const end = new Date(to); end.setUTCHours(0,0,0,0)

    while (cursor <= end) {
      const dateStr = cursor.toISOString().slice(0, 10)
      const sheet = dayByDate.get(dateStr)
      const lines = entriesByDate.get(dateStr) || []
      const name = cursor.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", timeZone: "UTC" })
      const hasData = !!sheet || lines.length > 0
      const dProduced = lines.reduce((s: number,l:any)=>s+Number(l.producedQty||0),0)
      const dRejected = lines.reduce((s: number,l:any)=>s+Number(l.rejectedQty||0),0)
      const dConform = lines.reduce((s: number,l:any)=>s+Number(l.conformQty||0),0)
      const sheetNumber = sheet?.sheetNumber ?? (lines[0] ? `FP-${dateStr.slice(2,4)}${dateStr.slice(5,7)}${dateStr.slice(8,10)}` : null)
      byDay.push({ name, date: dateStr, produced: dProduced, rejected: dRejected, conform: dConform, hasFiche: hasData, sheetNumber: hasData ? sheetNumber : null })
      const team = uniq([
        sheet?.manager, sheet?.qualityControl, ...(sheet?.shifts || "").split(/[,\n;/]+/),
        ...lines.map((l:any)=>l.operator), ...lines.map((l:any)=>l.machine), ...lines.map((l:any)=>l.shift),
      ])
      programs.push({
        date: dateStr,
        sheetNumber: hasData ? sheetNumber : null,
        manager: sheet?.manager ?? null,
        qualityControl: sheet?.qualityControl ?? null,
        shifts: sheet?.shifts ?? null,
        status: sheet?.status ?? (hasData ? "SUBMITTED" : null),
        incidents: sheet?.incidents ?? null,
        hasFiche: hasData,
        consommables: {
          emptyPackaging: sheet?.emptyPackaging ?? null,
          waterM3: sheet?.waterM3 ?? null,
          electricityKwh: sheet?.electricityKwh ?? null,
          generatorLiters: sheet?.generatorLiters ?? null,
          outageMinutes: sheet?.outageMinutes ?? null,
          machineDowntimeMinutes: sheet?.machineDowntimeMinutes ?? null,
        },
        team,
        totals: { produced: dProduced, rejected: dRejected, conform: dConform, lines: lines.length },
        lines: lines.map((l:any) => ({
          id: l.id, productName: l.productName, productCode: l.productCode ?? null, shift: l.shift ?? null,
          machine: l.machine ?? null, startTime: l.startTime ?? null, endTime: l.endTime ?? null,
          producedQty: Number(l.producedQty||0), rejectedQty: Number(l.rejectedQty||0), conformQty: Number(l.conformQty||0),
          unit: l.unit ?? null, operator: l.operator ?? null, qualityStatus: l.qualityStatus ?? null,
          notes: l.observations ?? null, lotNumber: l.lotNumber ?? null,
        })),
      })
      cursor.setUTCDate(cursor.getUTCDate() + 1)
    }

    const daysWithData = byDay.filter((d) => d.hasFiche).length
    const report: FicheProductionReport = {
      period, periodLabel: label, from: from.toISOString(), to: to.toISOString(), generatedAt: new Date().toISOString(),
      summary: { fiches: daysWithData, daysWithFiche: daysWithData, daysInPeriod: byDay.length, produced: totalProduced, rejected: totalRejected, conform: totalConform, lots: totalLots },
      byProduct: Array.from(byProductMap.values()).sort((a,b)=>b.conform-a.conform),
      byDay, programs,
    }
    return NextResponse.json(report)
  } catch (error) {
    console.error("Production fiches report error:", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}