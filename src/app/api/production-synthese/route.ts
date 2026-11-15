/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { ISO_DATE_RE, parseISODate, dayLabelFr } from "@/lib/production-excel"

export async function GET(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden
  const prisma = (await getPrisma()) as any // eslint-disable-line @typescript-eslint/no-explicit-any
  const { searchParams } = new URL(request.url)
  const month = searchParams.get("month") // YYYY-MM
  let from: Date, to: Date
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    const [y, m] = month.split("-").map(Number)
    from = new Date(Date.UTC(y, m - 1, 1))
    to = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999))
  } else {
    const fromParam = searchParams.get("from"), toParam = searchParams.get("to")
    if (!fromParam || !toParam || !ISO_DATE_RE.test(fromParam) || !ISO_DATE_RE.test(toParam)) {
      return NextResponse.json({ error: "month (YYYY-MM) ou from/to requis" }, { status: 400 })
    }
    from = parseISODate(fromParam)!; to = parseISODate(toParam)!; to.setUTCHours(23,59,59,999)
  }

  const [entries, paramsList] = await Promise.all([
    prisma.productionRegisterEntry.findMany({ where: { date: { gte: from, lte: to } }, orderBy: { date: "asc" } }),
    prisma.productionParam.findMany({ orderBy: { sortOrder: "asc" } }),
  ])

  const daysMap = new Map<string, any>() // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const e of entries as any[]) { // eslint-disable-line @typescript-eslint/no-explicit-any
    const d = e.date.toISOString().slice(0, 10)
    if (!daysMap.has(d)) daysMap.set(d, { date: d, dayLabel: dayLabelFr(new Date(`${d}T00:00:00.000Z`)), byProduct: {}, totalConform: 0, totalRejected: 0, lots: 0 })
    const day = daysMap.get(d)
    day.lots += 1
    day.totalConform += e.conformQty || 0
    day.totalRejected += e.rejectedQty || 0
    day.byProduct[e.productCode] = (day.byProduct[e.productCode] || 0) + (e.conformQty || 0)
  }
  const days = Array.from(daysMap.values()).sort((a,b) => a.date.localeCompare(b.date))
  const monthTotalsByProduct: Record<string, { conform: number; rejected: number; lots: number }> = {}
  for (const p of paramsList as any[]) monthTotalsByProduct[p.code] = { conform: 0, rejected: 0, lots: 0 } // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const e of entries as any[]) { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (!monthTotalsByProduct[e.productCode]) monthTotalsByProduct[e.productCode] = { conform: 0, rejected: 0, lots: 0 }
    monthTotalsByProduct[e.productCode].conform += e.conformQty || 0
    monthTotalsByProduct[e.productCode].rejected += e.rejectedQty || 0
    monthTotalsByProduct[e.productCode].lots += 1
  }
  const monthTotal = { conform: (entries as any[]).reduce((s: number,e:any)=>s+(e.conformQty||0),0), rejected: (entries as any[]).reduce((s: number,e:any)=>s+(e.rejectedQty||0),0), lots: (entries as any[]).length } // eslint-disable-line @typescript-eslint/no-explicit-any

  return NextResponse.json({ from: from.toISOString(), to: to.toISOString(), products: paramsList, days, monthTotalsByProduct, monthTotal })
}