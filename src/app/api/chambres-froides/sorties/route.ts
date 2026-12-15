import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { auth } from "@/lib/auth"
import { logActivity } from "@/lib/activity"
import { parseISODate } from "@/lib/production-excel"
import { COMPTOIR_CODE } from "@/lib/comptoir"
import { brazzavilleDay, brazzavilleDayBounds, nextVoucherNumber, parseExitInput, SITE_OUT_TYPES, voucherPrefix } from "@/lib/cold-room"

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Brazzaville" }).format(new Date())
const isoDay = (d: Date) => d.toISOString().slice(0, 10)

type SiteOut = { sold: number; transfers: number; other: number }
const emptySite = (): SiteOut => ({ sold: 0, transfers: 0, other: 0 })
/** Ajoute un mouvement du site : ventes nettes (ventes − annulations), transferts, autres sorties. */
function applySite(s: SiteOut, mv: { type: string; quantity: number }) {
  if (mv.type === "SALE") s.sold += mv.quantity
  else if (mv.type === "CANCEL_RESTOCK") s.sold -= mv.quantity
  else if (mv.type === "TRANSFER_OUT") s.transfers += mv.quantity
  else s.other += mv.quantity
}

/**
 * ?date=AAAA-MM-JJ : sorties saisies du jour + sorties enregistrées par le site au dépôt (rapprochement).
 * ?month=AAAA-MM   : rapport du mois, par jour et par format.
 */
export async function GET(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden
  const sp = new URL(request.url).searchParams
  const month = sp.get("month")
  const prisma = getPrisma()

  try {
    const comptoir = await prisma.pointOfSale.findUnique({ where: { code: COMPTOIR_CODE }, select: { id: true } })
    const label = (v: { format: string; unit: string | null; product: { name: string } }) => ({ product: v.product.name, format: v.format, unit: v.unit ?? "" })
    const siteOutputs = async (start: Date, end: Date) => {
      if (!comptoir) return [] as { variantId: string; type: string; quantity: number; createdAt: Date }[]
      return prisma.stockMovement.findMany({
        where: { pointOfSaleId: comptoir.id, type: { in: [...SITE_OUT_TYPES] }, createdAt: { gte: start, lt: end } },
        select: { variantId: true, type: true, quantity: true, createdAt: true },
      })
    }

    if (month) {
      if (!/^\d{4}-\d{2}$/.test(month)) return NextResponse.json({ error: "Mois invalide (AAAA-MM)" }, { status: 400 })
      const [y, m] = month.split("-").map(Number)
      const from = new Date(Date.UTC(y, m - 1, 1))
      const to = new Date(Date.UTC(y, m, 1))
      const [rooms, exits, movements] = await Promise.all([
        prisma.coldRoom.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }),
        prisma.coldRoomExit.findMany({
          where: { date: { gte: from, lt: to } },
          select: { date: true, quantity: true, reason: true, variantId: true, coldRoom: { select: { code: true } }, variant: { select: { format: true, unit: true, product: { select: { name: true } } } } },
        }),
        siteOutputs(brazzavilleDayBounds(from).start, brazzavilleDayBounds(to).start),
      ])
      type Cell = { variantId: string; product: string; format: string; unit: string; byRoom: Record<string, number>; byReason: Record<string, number>; total: number; site: SiteOut }
      const days = new Map<string, Map<string, Cell>>()
      const cellFor = (date: string, variantId: string, info: { product: string; format: string; unit: string }) => {
        const perDay = days.get(date) ?? new Map<string, Cell>()
        const cell = perDay.get(variantId) ?? { variantId, ...info, byRoom: {}, byReason: {}, total: 0, site: emptySite() }
        perDay.set(variantId, cell); days.set(date, perDay)
        return cell
      }
      for (const e of exits) {
        const c = cellFor(isoDay(e.date), e.variantId, label(e.variant))
        c.byRoom[e.coldRoom.code] = (c.byRoom[e.coldRoom.code] ?? 0) + e.quantity
        c.byReason[e.reason] = (c.byReason[e.reason] ?? 0) + e.quantity
        c.total += e.quantity
      }
      if (movements.length) {
        const variants = await prisma.productVariant.findMany({ where: { id: { in: [...new Set(movements.map((mv) => mv.variantId))] } }, select: { id: true, format: true, unit: true, product: { select: { name: true } } } })
        const vmap = new Map(variants.map((v) => [v.id, label(v)]))
        for (const mv of movements) applySite(cellFor(brazzavilleDay(mv.createdAt), mv.variantId, vmap.get(mv.variantId) ?? { product: "Format retiré", format: "", unit: "" }).site, mv)
      }
      const report = [...days.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, perDay]) => ({
        date,
        rows: [...perDay.values()].sort((a, b) => a.product.localeCompare(b.product, "fr") || a.format.localeCompare(b.format, "fr")),
      }))
      return NextResponse.json({ month, rooms, report })
    }

    // Vue d'un jour
    const day = parseISODate(sp.get("date") || today())
    if (!day) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
    const { start, end } = brazzavilleDayBounds(day)
    const [rooms, exits, variants, lots, movements] = await Promise.all([
      prisma.coldRoom.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] }),
      prisma.coldRoomExit.findMany({
        where: { date: day },
        orderBy: [{ voucherNumber: "asc" }],
        include: { coldRoom: { select: { code: true, name: true } }, variant: { select: { format: true, unit: true, product: { select: { name: true } } } } },
      }),
      prisma.productVariant.findMany({
        where: { product: { isActive: true } },
        select: { id: true, format: true, unit: true, stock: true, product: { select: { name: true } }, productionParam: { select: { id: true } } },
      }),
      prisma.productionLot.findMany({
        where: { remainingQuantity: { gt: 0 }, status: "ACTIVE" },
        orderBy: { productionDate: "asc" },
        select: { lotNumber: true, variantId: true, remainingQuantity: true, expiryDate: true },
      }),
      siteOutputs(start, end),
    ])
    const site = new Map<string, SiteOut>()
    for (const mv of movements) {
      const s = site.get(mv.variantId) ?? emptySite()
      applySite(s, mv)
      site.set(mv.variantId, s)
    }
    const registered = new Map<string, number>()
    for (const e of exits) registered.set(e.variantId, (registered.get(e.variantId) ?? 0) + e.quantity)
    const vinfo = new Map(variants.map((v) => [v.id, label(v)]))
    for (const e of exits) if (!vinfo.has(e.variantId)) vinfo.set(e.variantId, label(e.variant))
    const comparison = [...new Set([...registered.keys(), ...site.keys()])].map((id) => {
      const s = site.get(id) ?? emptySite()
      const reg = registered.get(id) ?? 0
      const siteTotal = s.sold + s.transfers + s.other
      return { variantId: id, ...(vinfo.get(id) ?? { product: "Format retiré", format: "", unit: "" }), registered: reg, ...s, siteTotal, gap: reg - siteTotal }
    }).sort((a, b) => a.product.localeCompare(b.product, "fr") || a.format.localeCompare(b.format, "fr"))

    return NextResponse.json({
      date: isoDay(day), rooms,
      exits: exits.map((e) => ({ ...e, date: isoDay(e.date), product: e.variant.product.name, format: e.variant.format })),
      variants: variants
        .map((v) => ({ id: v.id, ...label(v), stock: v.stock, produced: !!v.productionParam }))
        .sort((a, b) => Number(b.produced) - Number(a.produced) || a.product.localeCompare(b.product, "fr") || a.format.localeCompare(b.format, "fr")),
      lots: lots.map((l) => ({ lotNumber: l.lotNumber, variantId: l.variantId, remaining: l.remainingQuantity, expiryDate: l.expiryDate ? isoDay(l.expiryDate) : null })),
      comparison,
    })
  } catch (error) {
    console.error("chambres-froides/sorties GET", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}

/** Enregistre une sortie (n° de bon attribué automatiquement). Sans effet sur le stock du site. */
export async function POST(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "create"])
  if (forbidden) return forbidden
  try {
    const body = await request.json().catch(() => ({}))
    const day = parseISODate(String(body?.date || today()))
    if (!day) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
    const input = parseExitInput(body)
    if (typeof input === "string") return NextResponse.json({ error: input }, { status: 400 })
    const prisma = getPrisma()
    const [room, variant] = await Promise.all([
      prisma.coldRoom.findUnique({ where: { id: input.coldRoomId } }),
      prisma.productVariant.findUnique({ where: { id: input.variantId }, select: { id: true, unit: true, format: true, product: { select: { name: true } } } }),
    ])
    if (!room || !room.isActive) return NextResponse.json({ error: "Chambre froide introuvable ou hors service" }, { status: 400 })
    if (!variant) return NextResponse.json({ error: "Format introuvable" }, { status: 400 })
    const session = await auth()

    // Numéro de bon : le suivant du jour ; on réessaie si deux saisies simultanées prennent le même.
    for (let attempt = 0; attempt < 3; attempt++) {
      const taken = await prisma.coldRoomExit.findMany({ where: { voucherNumber: { startsWith: voucherPrefix(day) } }, select: { voucherNumber: true } })
      const voucherNumber = nextVoucherNumber(day, taken.map((t) => t.voucherNumber))
      try {
        const exit = await prisma.coldRoomExit.create({
          data: { ...input, unit: input.unit || variant.unit, date: day, voucherNumber, createdById: session?.user?.id ?? null },
        })
        await logActivity({ module: "production", action: "create", entity: "ColdRoomExit", entityId: exit.id, summary: `Sortie ${voucherNumber} (${room.code}) : ${input.quantity} × ${variant.product.name} ${variant.format} — ${input.reason}` })
        return NextResponse.json({ exit }, { status: 201 })
      } catch (error) {
        if ((error as { code?: string })?.code !== "P2002") throw error
      }
    }
    return NextResponse.json({ error: "Numéro de bon déjà pris, réessayez" }, { status: 409 })
  } catch (error) {
    console.error("chambres-froides/sorties POST", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
