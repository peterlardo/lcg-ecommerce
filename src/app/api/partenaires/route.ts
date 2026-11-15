import { NextRequest, NextResponse } from "next/server"
import { OPERATEUR_ACCUEIL_ROLE, requireManagementAccess } from "@/lib/api-auth"
import { getPrisma } from "@/lib/prisma"
import { getCurrentUser } from "@/lib/auth"
import { CASHIER_ROLES } from "@/lib/permissions"
import { clientDisplayName } from "@/lib/commercial"

export const dynamic = "force-dynamic"

const PARTNER_READ_ROLES = ["ADMIN", "STOCK_MANAGER", OPERATEUR_ACCUEIL_ROLE, ...CASHIER_ROLES]

const partnerSelect = {
  id: true,
  companyName: true,
  tradeName: true,
  contactName: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  address: true,
  notes: true,
  isActive: true,
  isPartner: true,
  discountPercent: true,
  type: true,
  category: true,
  externalB2bId: true,
  b2bStatus: true,
} as const

export async function GET(request: NextRequest) {
  const denied = await requireManagementAccess(PARTNER_READ_ROLES, [["partenaires", "view"]])
  if (denied) return denied

  const { searchParams } = new URL(request.url)
  const q = (searchParams.get("q") ?? "").trim()
  const active = searchParams.get("active")
  // scope=all : liste fusionnee (clients B2B + partenaires). Defaut = partenaires seuls
  // (consomme par les selecteurs Ventes/Commandes).
  const merged = searchParams.get("scope") === "all"

  try {
    const prisma = getPrisma()
    const conditions: Record<string, unknown>[] = [
      merged ? { OR: [{ type: "B2B" }, { isPartner: true }] } : { isPartner: true },
    ]
    if (active === "1") conditions.push({ isActive: true })
    if (q) {
      conditions.push({
        OR: [
          { companyName: { contains: q, mode: "insensitive" } },
          { tradeName: { contains: q, mode: "insensitive" } },
          { contactName: { contains: q, mode: "insensitive" } },
          { firstName: { contains: q, mode: "insensitive" } },
          { lastName: { contains: q, mode: "insensitive" } },
          { email: { contains: q, mode: "insensitive" } },
          { phone: { contains: q } },
        ],
      })
    }
    const partners = await prisma.client.findMany({
      where: { AND: conditions },
      orderBy: [{ companyName: "asc" }, { tradeName: "asc" }, { contactName: "asc" }],
      select: partnerSelect,
    })

    return NextResponse.json(partners.map((p) => ({ ...p, name: clientDisplayName(p) })))
  } catch (error) {
    console.error("GET /api/partenaires error", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  const denied = await requireManagementAccess(["ADMIN"], [["partenaires"]])
  if (denied) return denied

  const user = await getCurrentUser()
  let body: Record<string, unknown>
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Corps de requete invalide" }, { status: 400 })
  }

  const name = typeof body.name === "string" ? body.name.trim() : ""
  const companyName = typeof body.companyName === "string" ? body.companyName.trim() : ""
  if (!name && !companyName) {
    return NextResponse.json({ error: "Le nom du partenaire est requis" }, { status: 400 })
  }

  const str = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null)
  const type = body.type === "B2B" ? "B2B" : "B2C"

  try {
    const prisma = getPrisma()
    const partner = await prisma.client.create({
      data: {
        type,
        companyName: companyName || name || null,
        tradeName: str(body.tradeName),
        contactName: str(body.contactName),
        firstName: str(body.firstName),
        lastName: str(body.lastName),
        phone: str(body.phone),
        email: str(body.email),
        address: str(body.address),
        notes: str(body.notes),
        category: str(body.category),
        discountPercent: Math.max(0, Math.min(100, Math.trunc(Number(body.discountPercent) || 0))),
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : true,
        isPartner: true,
        b2bStatus: type === "B2B" ? "ACTIF" : null,
        commercialId: user?.id ?? null,
      },
      select: partnerSelect,
    })

    return NextResponse.json({ ...partner, name: clientDisplayName(partner) }, { status: 201 })
  } catch (error) {
    console.error("POST /api/partenaires error", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
