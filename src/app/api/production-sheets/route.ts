/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { parseISODate } from "@/lib/production-excel"

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

export async function GET(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden

  const prisma = await getPrisma() as any
  const { searchParams } = new URL(request.url)
  const from = searchParams.get("from")
  const to = searchParams.get("to")

  const where: any = {}
  if (from && ISO_DATE.test(from)) {
    const d = parseISODate(from)
    if (d) where.date = { ...(where.date ?? {}), gte: d }
  }
  if (to && ISO_DATE.test(to)) {
    const d = parseISODate(to)
    if (d) { const e = new Date(d); e.setUTCHours(23,59,59,999); where.date = { ...(where.date ?? {}), lte: e } }
  }

  const days = await prisma.productionDaySheet.findMany({
    where,
    orderBy: { date: "desc" },
    take: 400,
    include: { _count: { select: { entries: true } } },
  })

  const withTotals = await Promise.all(days.map(async (s: any) => {
    const agg = await prisma.productionRegisterEntry.aggregate({
      where: { date: s.date },
      _sum: { conformQty: true, rejectedQty: true, producedQty: true },
      _count: { id: true },
    })
    return {
      id: s.id,
      date: s.date,
      sheetNumber: s.sheetNumber,
      manager: s.manager,
      status: s.status,
      lines: agg._count?.id ?? s._count?.entries ?? 0,
      conformTotal: agg._sum.conformQty ?? 0,
      rejectedTotal: agg._sum.rejectedQty ?? 0,
      producedTotal: agg._sum.producedQty ?? 0,
    }
  }))

  const dateList = days.map((s: any) => s.date)
  const entries = dateList.length
    ? await prisma.productionRegisterEntry.findMany({
        where: { date: { in: dateList } },
        select: { date: true, productName: true, producedQty: true, rejectedQty: true, conformQty: true },
      })
    : []

  const synthesisMap = new Map<string, { date: string; product: string; lots: number; produced: number; rejected: number; conform: number }>()
  for (const l of entries) {
    const dk = l.date.toISOString().slice(0, 10)
    const key = `${dk}|${l.productName}`
    const entry = synthesisMap.get(key) ?? { date: dk, product: l.productName, lots: 0, produced: 0, rejected: 0, conform: 0 }
    entry.lots += 1
    entry.produced += l.producedQty || 0
    entry.rejected += l.rejectedQty || 0
    entry.conform += l.conformQty || 0
    synthesisMap.set(key, entry)
  }

  return NextResponse.json({ sheets: withTotals, synthesis: Array.from(synthesisMap.values()) })
}