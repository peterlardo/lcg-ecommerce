import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { normalizeCode } from "@/lib/production-excel"
import { productCode } from "@/lib/lot-utils"

/** Format vendu proposé à la production, avec code de lot et poids déduits du catalogue. */
type CatalogueVariant = { id: string; label: string; productName: string; format: string; unit: string | null; suggestedCode: string; suggestedWeightKg: number }

function weightFromFormat(format: string): number {
  const m = format.replace(",", ".").match(/(\d+(?:\.\d+)?)\s*kg/i)
  return m ? Number(m[1]) : 0
}

/** Codes de lot uniques (4 caractères au plus, comme dans le numéro L-AAMMJJ-CODE-NN). */
function uniqueCode(base: string, taken: Set<string>): string {
  const root = normalizeCode(base) || "XX"
  if (!taken.has(root)) { taken.add(root); return root }
  for (const c of "ABCDEFGHJKLMNPQRSTUVWXYZ23456789") {
    const code = root.slice(0, 3) + c
    if (!taken.has(code)) { taken.add(code); return code }
  }
  return root
}

async function catalogueVariants(takenCodes: string[]): Promise<CatalogueVariant[]> {
  const variants = await getPrisma().productVariant.findMany({
    select: { id: true, format: true, unit: true, product: { select: { name: true } } },
    orderBy: [{ product: { name: "asc" } }, { format: "asc" }],
  })
  const taken = new Set(takenCodes.map((c) => c.toUpperCase()))
  return variants.map((v) => {
    const weight = weightFromFormat(v.format)
    const digits = weight ? String(weight).replace(".", "") : ""
    return {
      id: v.id,
      label: `${v.product.name} — ${v.format}`,
      productName: v.product.name,
      format: v.format,
      unit: v.unit,
      suggestedCode: uniqueCode(`${productCode(v.product.name)}${digits}`, taken),
      suggestedWeightKg: weight,
    }
  })
}

export async function GET() {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden

  const prisma = getPrisma()
  let params = await prisma.productionParam.findMany({ orderBy: { sortOrder: "asc" } })
  if (params.length === 0) {
    // Première ouverture : la production part du catalogue des ventes (un paramètre par format vendu).
    const seed = await catalogueVariants([])
    await prisma.productionParam.createMany({
      data: seed.map((v, i) => ({ name: v.label, code: v.suggestedCode, unit: v.unit || "Unité", weightKg: v.suggestedWeightKg, dailyObjective: 0, sortOrder: i + 1, variantId: v.id })),
      skipDuplicates: true,
    })
    params = await prisma.productionParam.findMany({ orderBy: { sortOrder: "asc" } })
  }
  const variants = await catalogueVariants(params.map((p) => p.code))
  return NextResponse.json({ params, variants })
}

export async function PUT(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "create"])
  if (forbidden) return forbidden

  const prisma = getPrisma()
  try {
    const body = await request.json()
    const list = Array.isArray(body?.params) ? body.params : null
    if (!list) return NextResponse.json({ error: "params requis" }, { status: 400 })

    const seenVariants = new Set<string>()
    const seenCodes = new Set<string>()
    const seenNames = new Set<string>()
    for (const p of list) {
      if (!p?.name || !p?.code) return NextResponse.json({ error: "Chaque produit doit avoir un nom et un code." }, { status: 400 })
      // Le nom est unique en base : sans ce contrôle, deux formats homonymes du catalogue donnaient « Erreur serveur ».
      const name = String(p.name).trim().toLowerCase()
      if (seenNames.has(name)) return NextResponse.json({ error: `Le nom « ${String(p.name).trim()} » est utilisé deux fois : renommez l'une des lignes.` }, { status: 400 })
      seenNames.add(name)
      if (p.dailyObjective != null && (Number(p.dailyObjective) < 0 || !Number.isFinite(Number(p.dailyObjective))))
        return NextResponse.json({ error: "Objectif invalide." }, { status: 400 })
      const code = normalizeCode(String(p.code))
      if (!code) return NextResponse.json({ error: `Code lot invalide pour « ${p.name} ».` }, { status: 400 })
      if (seenCodes.has(code)) return NextResponse.json({ error: `Le code « ${code} » est utilisé deux fois.` }, { status: 400 })
      seenCodes.add(code)
      if (p.variantId) {
        const v = String(p.variantId)
        if (seenVariants.has(v)) return NextResponse.json({ error: `Un même format vendu est relié à deux produits (« ${p.name} »).` }, { status: 400 })
        seenVariants.add(v)
      }
    }
    if (seenVariants.size > 0) {
      const found = await prisma.productVariant.count({ where: { id: { in: [...seenVariants] } } })
      if (found !== seenVariants.size) return NextResponse.json({ error: "Un format vendu choisi n'existe plus. Actualisez la page." }, { status: 400 })
    }

    await prisma.$transaction(async (tx) => {
      // Rattachements uniques : on les libère d'abord pour permettre l'échange entre deux lignes.
      await tx.productionParam.updateMany({ data: { variantId: null } })
      const keepIds: string[] = []
      for (const [i, p] of list.entries()) {
        const data = {
          name: String(p.name).trim(),
          code: normalizeCode(String(p.code)),
          unit: p.unit ? String(p.unit).trim() : "Kg",
          weightKg: Number(p.weightKg) || 0,
          dailyObjective: Math.max(0, Math.trunc(Number(p.dailyObjective) || 0)),
          sortOrder: i + 1,
          variantId: p.variantId ? String(p.variantId) : null,
        }
        let row = null as { id: string } | null
        // Pas de .catch() ici : une erreur interrompt toute la transaction Postgres.
        if (p.id && (await tx.productionParam.findUnique({ where: { id: String(p.id) }, select: { id: true } }))) {
          row = await tx.productionParam.update({ where: { id: String(p.id) }, data })
        }
        if (!row) {
          const existing = await tx.productionParam.findUnique({ where: { code: data.code } })
          row = existing
            ? await tx.productionParam.update({ where: { id: existing.id }, data })
            : await tx.productionParam.create({ data })
        }
        keepIds.push(row.id)
      }
      if (keepIds.length > 0) await tx.productionParam.deleteMany({ where: { id: { notIn: keepIds } } })
    }, { timeout: 30000 })

    const params = await prisma.productionParam.findMany({ orderBy: { sortOrder: "asc" } })
    const variants = await catalogueVariants(params.map((p) => p.code))
    return NextResponse.json({ params, variants })
  } catch (error) {
    console.error("production-params PUT", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
