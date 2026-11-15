import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { DEFAULT_PRODUCTION_PARAMS } from "@/lib/production-excel"

export async function GET() {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden

  const prisma = await getPrisma()
  let params = await prisma.productionParam.findMany({ orderBy: { sortOrder: "asc" } })
  if (params.length === 0) {
    await prisma.productionParam.createMany({
      data: DEFAULT_PRODUCTION_PARAMS.map((p, i) => ({ ...p, sortOrder: i + 1 })),
      skipDuplicates: true,
    })
    params = await prisma.productionParam.findMany({ orderBy: { sortOrder: "asc" } })
  }
  return NextResponse.json({ params })
}

export async function PUT(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "create"])
  if (forbidden) return forbidden

  const prisma = await getPrisma()
  try {
    const body = await request.json()
    const list = Array.isArray(body?.params) ? body.params : null
    if (!list) return NextResponse.json({ error: "params requis" }, { status: 400 })

    for (const p of list) {
      if (!p?.name || !p?.code) return NextResponse.json({ error: "Chaque produit doit avoir un nom et un code." }, { status: 400 })
      if (p.dailyObjective != null && (Number(p.dailyObjective) < 0 || !Number.isFinite(Number(p.dailyObjective))))
        return NextResponse.json({ error: "Objectif invalide." }, { status: 400 })
    }

    const keepIds: string[] = []
    for (const [i, p] of list.entries()) {
      const data = {
        name: String(p.name).trim(),
        code: String(p.code).trim().toUpperCase(),
        unit: p.unit ? String(p.unit).trim() : "Kg",
        weightKg: Number(p.weightKg) || 0,
        dailyObjective: Math.max(0, Math.trunc(Number(p.dailyObjective) || 0)),
        sortOrder: i + 1,
      }
      let row = null as { id: string } | null
      if (p.id) row = await prisma.productionParam.update({ where: { id: String(p.id) }, data }).catch(() => null)
      if (!row) {
        const existing = await prisma.productionParam.findUnique({ where: { code: data.code } })
        row = existing
          ? await prisma.productionParam.update({ where: { id: existing.id }, data: { ...data, name: data.name } })
          : await prisma.productionParam.create({ data })
      }
      keepIds.push(row.id)
    }
    if (keepIds.length > 0) await prisma.productionParam.deleteMany({ where: { id: { notIn: keepIds } } })

    const params = await prisma.productionParam.findMany({ orderBy: { sortOrder: "asc" } })
    return NextResponse.json({ params })
  } catch (error) {
    console.error("production-params PUT", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}