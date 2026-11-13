import { NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import { getPrisma } from "@/lib/prisma"
import { clientDisplayName } from "@/lib/commercial"

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url)
    const q = searchParams.get("q")?.trim() || ""
    const category = searchParams.get("category")?.trim() || ""

    const where: Prisma.ClientWhereInput = { type: "B2B", isActive: true }
    if (q) {
      where.OR = [
        { companyName: { contains: q, mode: "insensitive" } },
        { tradeName: { contains: q, mode: "insensitive" } },
        { contactName: { contains: q, mode: "insensitive" } },
        { firstName: { contains: q, mode: "insensitive" } },
        { lastName: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
        { email: { contains: q, mode: "insensitive" } },
      ]
    }
    if (category) where.category = category

    const clients = await getPrisma().client.findMany({
      where,
      orderBy: [{ companyName: "asc" }, { tradeName: "asc" }, { contactName: "asc" }],
      select: {
        id: true,
        companyName: true,
        tradeName: true,
        contactName: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        address: true,
        city: true,
        category: true,
        creditLimit: true,
        b2bStatus: true,
        isActive: true,
        isPartner: true,
        discountPercent: true,
        externalB2bId: true,
      },
    })

    return NextResponse.json(
      clients.map((c) => ({
        id: c.id,
        name: clientDisplayName(c),
        email: c.email,
        phone: c.phone ?? "",
        address: c.address,
        city: c.city,
        category: c.category ?? "",
        creditLimit: c.creditLimit ?? 0,
        status: c.b2bStatus ?? "ACTIF",
        isActive: c.isActive,
        isPartner: c.isPartner,
        discountPercent: c.discountPercent,
        externalB2bId: c.externalB2bId,
      }))
    )
  } catch (error) {
    console.error("GET /api/clients-b2b error:", error)
    return NextResponse.json(
      { error: "Erreur lors du chargement des clients" },
      { status: 500 }
    )
  }
}
