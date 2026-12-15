import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { SHIFTS_DEFAULT } from "@/lib/production-excel"

/**
 * Tableau de bord de la production (lecture seule) : tiré du registre des lots, des paramètres,
 * des programmes et des lots de stock. Les produits ayant des unités différentes, les cumuls
 * tous produits confondus sont exprimés en kg conformes (quantité conforme × poids du produit).
 */

const isoDay = (d: Date) => d.toISOString().slice(0, 10)
/** Date du jour à Brazzaville (UTC+1), au format AAAA-MM-JJ. */
const todayBrazzaville = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Brazzaville" }).format(new Date())

export async function GET(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden

  const today = todayBrazzaville()
  const month = new URL(request.url).searchParams.get("month") || today.slice(0, 7)
  if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: "Mois invalide (AAAA-MM)" }, { status: 400 })
  const [y, m] = month.split("-").map(Number)
  const from = new Date(Date.UTC(y, m - 1, 1))
  const to = new Date(Date.UTC(y, m, 0, 23, 59, 59, 999))
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  // Jours écoulés : tout le mois s'il est passé, jusqu'à aujourd'hui s'il est en cours, 0 s'il est à venir.
  const elapsedDays = month < today.slice(0, 7) ? daysInMonth : month > today.slice(0, 7) ? 0 : Number(today.slice(8, 10))

  try {
    const prisma = getPrisma()
    const startToday = new Date(`${today}T00:00:00Z`)
    // Mouvements horodatés en UTC : le jour de Brazzaville (UTC+1) commence à 23:00 UTC la veille.
    const HOUR = 3600_000
    const localDay = (d: Date) => isoDay(new Date(d.getTime() + HOUR))
    const [params, entries, programs, expired, variants, sellableByVariant, expiredByVariant, monthLots, sheets, movements] = await Promise.all([
      prisma.productionParam.findMany({ orderBy: { sortOrder: "asc" } }),
      prisma.productionRegisterEntry.findMany({
        where: { date: { gte: from, lte: to } },
        orderBy: [{ date: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
        select: { id: true, date: true, shift: true, productCode: true, productName: true, lotNumber: true, producedQty: true, rejectedQty: true, conformQty: true, unit: true, qualityStatus: true, observations: true, isCancelled: true, stockLotId: true },
      }),
      prisma.productionProgram.findMany({
        where: { date: { gte: from, lte: to } },
        orderBy: { date: "asc" },
        select: { date: true, title: true, lines: { select: { productCode: true, plannedQty: true } } },
      }),
      prisma.productionLot.aggregate({ where: { status: "EXPIRED", remainingQuantity: { gt: 0 } }, _sum: { remainingQuantity: true }, _count: true }),
      // Stock par format vendu
      prisma.productVariant.findMany({
        select: { id: true, format: true, unit: true, stock: true, product: { select: { name: true, isActive: true } }, productionParam: { select: { name: true, weightKg: true } } },
      }),
      // Part vendable : lots actifs, non périmés, avec un reste
      prisma.productionLot.groupBy({
        by: ["variantId"],
        where: { status: "ACTIVE", remainingQuantity: { gt: 0 }, OR: [{ expiryDate: null }, { expiryDate: { gte: startToday } }] },
        _sum: { remainingQuantity: true }, _count: true,
      }),
      // Part périmée : lots expirés (statut ou date dépassée) qui gardent un reste
      prisma.productionLot.groupBy({
        by: ["variantId"],
        where: { remainingQuantity: { gt: 0 }, OR: [{ status: "EXPIRED" }, { status: "ACTIVE", expiryDate: { lt: startToday } }] },
        _sum: { remainingQuantity: true },
      }),
      // Lots produits dans le mois et leur contenu
      prisma.productionLot.findMany({
        where: { productionDate: { gte: from, lte: to } },
        orderBy: { productionDate: "desc" },
        take: 60,
        select: {
          id: true, lotNumber: true, initialQuantity: true, remainingQuantity: true, productionDate: true, expiryDate: true, status: true,
          variant: { select: { format: true, unit: true, product: { select: { name: true } } } },
          registerEntry: { select: { shift: true, producedQty: true, rejectedQty: true, qualityStatus: true, daySheet: { select: { sheetNumber: true } } } },
        },
      }),
      // Fiches de production du mois
      prisma.productionDaySheet.findMany({
        where: { date: { gte: from, lte: to } },
        orderBy: { date: "desc" },
        select: { date: true, sheetNumber: true, manager: true, qualityControl: true, status: true, waterM3: true, electricityKwh: true, generatorLiters: true, outageMinutes: true, machineDowntimeMinutes: true, incidents: true },
      }),
      // Sorties de stock du mois : ventes, ventes annulées (remises en stock), autres sorties
      prisma.stockMovement.findMany({
        where: { type: { in: ["SALE", "CANCEL_RESTOCK", "ADJUSTMENT_OUT"] }, createdAt: { gte: new Date(from.getTime() - HOUR), lt: new Date(Date.UTC(y, m, 1) - HOUR) } },
        select: { variantId: true, type: true, quantity: true, createdAt: true },
      }),
    ])

    const weight = new Map(params.map((p) => [p.code, p.weightKg || 0]))
    const active = entries.filter((e) => !e.isCancelled)
    const kg = (code: string, qty: number) => qty * (weight.get(code) || 0)
    const objectiveKgPerDay = params.reduce((s, p) => s + (p.dailyObjective || 0) * (p.weightKg || 0), 0)

    // Production par jour (tous les jours du mois, même vides)
    const days = Array.from({ length: daysInMonth }, (_, i) => ({ date: isoDay(new Date(Date.UTC(y, m - 1, i + 1))), lots: 0, produced: 0, rejected: 0, conformKg: 0 }))
    for (const e of active) {
      const d = days[e.date.getUTCDate() - 1]
      d.lots += 1; d.produced += e.producedQty; d.rejected += e.rejectedQty; d.conformKg += kg(e.productCode, e.conformQty)
    }

    // Par produit : réalisé du mois face à l'objectif des jours écoulés
    const byProduct = params.map((p) => {
      const rows = active.filter((e) => e.productCode === p.code)
      const conform = rows.reduce((s, e) => s + e.conformQty, 0)
      const produced = rows.reduce((s, e) => s + e.producedQty, 0)
      const rejected = rows.reduce((s, e) => s + e.rejectedQty, 0)
      const objective = (p.dailyObjective || 0) * elapsedDays
      return {
        code: p.code, name: p.name, unit: p.unit, linked: !!p.variantId, lots: rows.length, produced, rejected, conform,
        conformKg: conform * (p.weightKg || 0), objective, achievement: objective > 0 ? conform / objective : null,
      }
    })

    // Par poste
    const byShift = SHIFTS_DEFAULT.map((shift) => {
      const rows = active.filter((e) => e.shift === shift)
      const produced = rows.reduce((s, e) => s + e.producedQty, 0)
      const rejected = rows.reduce((s, e) => s + e.rejectedQty, 0)
      return { shift, lots: rows.length, produced, rejected, conformKg: rows.reduce((s, e) => s + kg(e.productCode, e.conformQty), 0), rejectionRate: produced ? rejected / produced : null }
    })

    // Contrôle qualité
    const quality = { conforme: 0, nonConforme: 0, enAttente: 0, autre: 0 }
    for (const e of active) {
      const q = (e.qualityStatus || "").trim().toLowerCase()
      if (q === "conforme") quality.conforme++
      else if (q === "non conforme") quality.nonConforme++
      else if (q === "en attente") quality.enAttente++
      else quality.autre++
    }

    const totals = {
      lots: active.length,
      cancelled: entries.length - active.length,
      produced: active.reduce((s, e) => s + e.producedQty, 0),
      rejected: active.reduce((s, e) => s + e.rejectedQty, 0),
      conformKg: active.reduce((s, e) => s + kg(e.productCode, e.conformQty), 0),
      objectiveKg: objectiveKgPerDay * elapsedDays,
      productionDays: days.filter((d) => d.lots > 0).length,
    }
    const todayRow = month === today.slice(0, 7) ? days[Number(today.slice(8, 10)) - 1] : null

    const toLine = (e: (typeof entries)[number]) => ({ id: e.id, date: isoDay(e.date), lotNumber: e.lotNumber, productName: e.productName, shift: e.shift, producedQty: e.producedQty, rejectedQty: e.rejectedQty, conformQty: e.conformQty, unit: e.unit, qualityStatus: e.qualityStatus, observations: e.observations })
    const nonConform = active.filter((e) => ["non conforme", "en attente"].includes((e.qualityStatus || "").trim().toLowerCase())).reverse().slice(0, 10).map(toLine)
    // Lots conformes dont la quantité n'est pas entrée en stock (produit non relié à un format vendu)
    const notInStock = active.filter((e) => !e.stockLotId && e.conformQty > 0 && (e.qualityStatus || "").trim().toLowerCase() === "conforme")

    // Programmes : prévu face au réalisé (moyenne des lignes, plafonnée à 100 %)
    const programRows = programs.map((p) => {
      const date = isoDay(p.date)
      const lines = p.lines.filter((l) => l.plannedQty > 0)
      const done = (code: string) => active.filter((e) => isoDay(e.date) === date && e.productCode === code).reduce((s, e) => s + e.conformQty, 0)
      const achievement = lines.length && date <= today ? lines.reduce((s, l) => s + Math.min(1, done(l.productCode) / l.plannedQty), 0) / lines.length : null
      const detail = lines.map((l) => {
        const param = params.find((x) => x.code === l.productCode)
        const realised = done(l.productCode)
        return { code: l.productCode, name: param?.name ?? l.productCode, unit: param?.unit ?? "", planned: l.plannedQty, realised }
      })
      return { date, title: p.title, products: p.lines.length, achievement, lines: detail }
    })

    // Stock par format : comptable, vendable (lots actifs non périmés), périmé, sans lot
    const sellMap = new Map(sellableByVariant.map((g) => [g.variantId, { qty: g._sum.remainingQuantity ?? 0, lots: g._count }]))
    const expMap = new Map(expiredByVariant.map((g) => [g.variantId, g._sum.remainingQuantity ?? 0]))
    const stockByFormat = variants
      .filter((v) => v.product.isActive)
      .map((v) => {
        const sellable = sellMap.get(v.id)?.qty ?? 0
        const expiredQty = expMap.get(v.id) ?? 0
        return {
          id: v.id, product: v.product.name, format: v.format, unit: v.unit ?? "", stock: v.stock,
          sellable, expired: expiredQty, withoutLot: Math.max(0, v.stock - sellable - expiredQty), activeLots: sellMap.get(v.id)?.lots ?? 0,
          produced: !!v.productionParam, stockKg: v.productionParam ? v.stock * (v.productionParam.weightKg || 0) : null,
        }
      })
      .sort((a, b) => Number(b.produced) - Number(a.produced) || a.product.localeCompare(b.product, "fr") || a.format.localeCompare(b.format, "fr"))

    // Lots produits dans le mois : ce qu'ils contiennent encore et ce qui en est sorti
    const lots = monthLots.map((l) => ({
      id: l.id, lotNumber: l.lotNumber, product: l.variant.product.name, format: l.variant.format, unit: l.variant.unit ?? "",
      productionDate: isoDay(l.productionDate), expiryDate: l.expiryDate ? isoDay(l.expiryDate) : null,
      status: l.status !== "EXPIRED" && l.expiryDate && l.expiryDate < startToday ? "EXPIRED" : l.status,
      initial: l.initialQuantity, remaining: l.remainingQuantity, out: l.initialQuantity - l.remainingQuantity,
      shift: l.registerEntry?.shift ?? null, producedQty: l.registerEntry?.producedQty ?? null, rejectedQty: l.registerEntry?.rejectedQty ?? null,
      qualityStatus: l.registerEntry?.qualityStatus ?? null, sheetNumber: l.registerEntry?.daySheet?.sheetNumber ?? null,
    }))

    // Fiches de production : la journée vue par le registre + les consommations saisies
    const fiches = sheets.map((s) => {
      const date = isoDay(s.date)
      const d = days[s.date.getUTCDate() - 1]
      return {
        date, sheetNumber: s.sheetNumber, manager: s.manager, qualityControl: s.qualityControl, status: s.status,
        lots: d?.lots ?? 0, produced: d?.produced ?? 0, rejected: d?.rejected ?? 0, conformKg: d?.conformKg ?? 0,
        waterM3: s.waterM3, electricityKwh: s.electricityKwh, generatorLiters: s.generatorLiters,
        outageMinutes: s.outageMinutes, machineDowntimeMinutes: s.machineDowntimeMinutes, incidents: s.incidents,
      }
    })
    // Formats sortis ou vendus par jour (vendu = ventes − ventes annulées ; autres = ajustements de sortie)
    const variantLabel = new Map(variants.map((v) => [v.id, { product: v.product.name, format: v.format, unit: v.unit ?? "" }]))
    const outByDay = new Map<string, Map<string, { sold: number; other: number }>>()
    for (const mv of movements) {
      const day = localDay(mv.createdAt)
      const perVariant = outByDay.get(day) ?? new Map<string, { sold: number; other: number }>()
      const cell = perVariant.get(mv.variantId) ?? { sold: 0, other: 0 }
      if (mv.type === "SALE") cell.sold += mv.quantity
      else if (mv.type === "CANCEL_RESTOCK") cell.sold -= mv.quantity
      else cell.other += mv.quantity
      perVariant.set(mv.variantId, cell)
      outByDay.set(day, perVariant)
    }
    const label = (id: string) => variantLabel.get(id) ?? { product: "Format retiré", format: "", unit: "" }
    const outputsByDay = [...outByDay.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([date, perVariant]) => {
        const items = [...perVariant.entries()].filter(([, c]) => c.sold || c.other).map(([id, c]) => ({ id, ...label(id), ...c })).sort((a, b) => b.sold + b.other - (a.sold + a.other))
        return { date, sold: items.reduce((s, i) => s + i.sold, 0), other: items.reduce((s, i) => s + i.other, 0), items }
      })
      .filter((d) => d.items.length)
    const totalsByFormat = new Map<string, { sold: number; other: number; days: number }>()
    for (const d of outputsByDay) for (const i of d.items) {
      const t = totalsByFormat.get(i.id) ?? { sold: 0, other: 0, days: 0 }
      t.sold += i.sold; t.other += i.other; t.days += 1
      totalsByFormat.set(i.id, t)
    }
    const outputsByFormat = [...totalsByFormat.entries()].map(([id, t]) => ({ id, ...label(id), ...t })).sort((a, b) => b.sold - a.sold)

    // Jours avec des lots mais sans fiche enregistrée
    const daysWithoutSheet = days.filter((d) => d.lots > 0 && !fiches.some((f) => f.date === d.date)).map((d) => d.date)

    return NextResponse.json({
      month, today, daysInMonth, elapsedDays, objectiveKgPerDay,
      totals, todayRow, days, byProduct, byShift, quality, nonConform,
      notInStock: { count: notInStock.length, lots: notInStock.slice(0, 10).map((e) => e.lotNumber) },
      unlinkedParams: params.filter((p) => !p.variantId).length,
      paramsWithoutObjective: params.filter((p) => !p.dailyObjective).length,
      expiredStock: { lots: expired._count, units: expired._sum.remainingQuantity ?? 0 },
      programs: programRows,
      stockByFormat, lots, fiches, daysWithoutSheet, outputsByDay, outputsByFormat,
    })
  } catch (error) {
    console.error("production-dashboard GET", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
