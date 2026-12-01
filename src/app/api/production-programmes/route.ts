/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { auth } from "@/lib/auth"
import { intField, normalizeCode, parseISODate, strField } from "@/lib/production-excel"

function dateRange(searchParams: URLSearchParams) {
  const where: any = {}
  const date = searchParams.get("date")
  const from = searchParams.get("from")
  const to = searchParams.get("to")
  if (date) {
    const d = parseISODate(date)
    if (!d) return null
    where.date = d
  }
  if (from) {
    const d = parseISODate(from)
    if (d) where.date = { ...(where.date || {}), gte: d }
  }
  if (to) {
    const d = parseISODate(to)
    if (d) {
      const e = new Date(d)
      e.setUTCHours(23, 59, 59, 999)
      where.date = { ...(where.date || {}), lte: e }
    }
  }
  return where
}

export async function GET(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden
  const { searchParams } = new URL(request.url)
  const where = dateRange(searchParams)
  if (!where) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
  const prisma = (await getPrisma()) as any  

  const [programs, params] = await Promise.all([
    prisma.productionProgram.findMany({
      where,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      include: { lines: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] } },
    }),
    prisma.productionParam.findMany({ orderBy: { sortOrder: "asc" } }),
  ])
  // Réalisé = quantités conformes saisies au registre ces jours-là (lots annulés exclus)
  const dates = programs.map((p: any) => p.date)
  const done = dates.length
    ? await prisma.productionRegisterEntry.groupBy({
        by: ["date", "productCode"],
        where: { date: { in: dates }, isCancelled: false },
        _sum: { conformQty: true },
        _count: { _all: true },
      })
    : []
  const realised: Record<string, Record<string, { conform: number; lots: number }>> = {}
  for (const r of done as any[]) {
    const key = new Date(r.date).toISOString().slice(0, 10)
    realised[key] = realised[key] || {}
    realised[key][r.productCode] = { conform: r._sum?.conformQty || 0, lots: r._count?._all || 0 }
  }
  return NextResponse.json({ programs, params, realised })
}

export async function POST(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "create"])
  if (forbidden) return forbidden
  const session = await auth()
  const prisma = (await getPrisma()) as any  
  try {
    const body = await request.json()
    const date = parseISODate(String(body?.date || ""))
    if (!date) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
    const lines = Array.isArray(body?.lines) ? body.lines : []
    if (lines.length === 0) return NextResponse.json({ error: "Ajoutez au moins une ligne au programme" }, { status: 400 })

    const prepared = lines.map((line: any) => {  
      const code = normalizeCode(String(line?.productCode || ""))
      const productName = strField(line?.productName, 120)
      if (!code || !productName) return null
      return {
        productCode: code,
        productName,
        unit: strField(line?.unit, 20) || "Kg",
        plannedQty: intField(line?.plannedQty),
        shift: strField(line?.shift, 40),
        observations: strField(line?.observations, 1000),
      }
    })
    if (prepared.some((line: any) => !line)) {  
      return NextResponse.json({ error: "Produit/code requis pour chaque ligne" }, { status: 400 })
    }
    const validLines = prepared.filter(Boolean) as { productCode: string; productName: string; unit: string; plannedQty: number; shift: string | null; observations: string | null }[]

    const title = strField(body?.title, 150)
    const notes = strField(body?.notes, 4000)
    const status = strField(body?.status, 30) || "SUBMITTED"

    const program = await prisma.$transaction(async (tx: any) => {  
      const saved = await tx.productionProgram.upsert({
        where: { date },
        update: { title, notes, status },
        create: { date, title, notes, status, createdById: session?.user?.id ?? null },
      })
      await tx.productionProgramLine.deleteMany({ where: { programId: saved.id } })
      await tx.productionProgramLine.createMany({
        data: validLines.map((line, index) => ({
          programId: saved.id,
          productCode: line.productCode,
          productName: line.productName,
          unit: line.unit,
          plannedQty: line.plannedQty,
          shift: line.shift,
          observations: line.observations,
          sortOrder: index,
        })),
      })
      return tx.productionProgram.findUnique({
        where: { id: saved.id },
        include: { lines: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] } },
      })
    }, { timeout: 30000 })

    return NextResponse.json({ program }, { status: 201 })
  } catch (error) {
    console.error("production-programmes POST", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
