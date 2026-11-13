import { NextResponse } from "next/server"
import { requireManagementAccess } from "@/lib/api-auth"
import { getPrisma } from "@/lib/prisma"
import { seesAllB2b, type SessionUser } from "@/lib/commercial"

const EARTH_RADIUS_KM = 6371

function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLng = toRad(lng2 - lng1)
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2
  return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

function clientName(c: { companyName?: string | null; tradeName?: string | null; contactName?: string | null; firstName?: string | null; lastName?: string | null; email?: string | null }) {
  return c.companyName || c.tradeName || c.contactName || [c.firstName, c.lastName].filter(Boolean).join(" ") || c.email || "(sans nom)"
}

export async function PATCH(request: Request) {
  const forbidden = await requireManagementAccess(["ADMIN", "COMMERCIAL"])
  if (forbidden) return forbidden

  try {
    const body = (await request.json()) as { id?: string; type?: string; latitude?: number | null; longitude?: number | null }
    const id = body.id?.trim()
    if (!id) return NextResponse.json({ error: "Client manquant" }, { status: 400 })

    const lat = body.latitude
    const lng = body.longitude
    if (
      typeof lat !== "number" ||
      typeof lng !== "number" ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return NextResponse.json({ error: "Coordonnées invalides" }, { status: 400 })
    }

    const res = await getPrisma().client.updateMany({ where: { id }, data: { latitude: lat, longitude: lng } })
    if (res.count === 0) return NextResponse.json({ error: "Client introuvable" }, { status: 404 })
    return NextResponse.json({ ok: true, client: { id, latitude: lat, longitude: lng } })
  } catch (error) {
    console.error("PATCH /api/clients/zone error:", error)
    return NextResponse.json({ error: "Erreur interne" }, { status: 500 })
  }
}

export async function GET(request: Request) {
  const forbidden = await requireManagementAccess(["ADMIN", "COMMERCIAL", "COMPTABLE"])
  if (forbidden) return forbidden

  try {
    const session = await (await import("@/lib/auth")).auth()
    const { searchParams } = new URL(request.url)
    const requestedId = searchParams.get("commercialId")?.trim() || ""
    const isComptableRole = session?.user?.role === "COMPTABLE"
    const typeFilter = isComptableRole ? "B2B" : searchParams.get("type")?.trim() || ""

    if (searchParams.get("missing") === "1") {
      if (isComptableRole) return NextResponse.json({ error: "Acces non autorise" }, { status: 403 })
      const rows = await getPrisma().client.findMany({
        where: { isActive: true, OR: [{ latitude: null }, { longitude: null }] },
        select: { id: true, type: true, companyName: true, tradeName: true, contactName: true, firstName: true, lastName: true, email: true, phone: true, address: true, city: true, category: true },
        orderBy: { updatedAt: "desc" },
        take: 300,
      })
      return NextResponse.json({
        missing: rows.map((c) => ({ id: c.id, type: c.type, name: clientName(c), category: c.category, phone: c.phone, address: c.address, city: c.city })),
        notice: null,
      })
    }

    if (searchParams.get("scope") === "all") {
      const all = seesAllB2b(session?.user as SessionUser)
      const rows = await getPrisma().client.findMany({
        where: { type: "B2B", isActive: true, ...(all ? {} : { commercialId: session?.user?.id ?? "__aucun__" }) },
        select: { id: true, companyName: true, tradeName: true, contactName: true, phone: true, address: true, city: true, latitude: true, longitude: true, commercial: { select: { name: true, email: true } } },
      })
      const clients: { id: string; name: string; phone: string | null; city: string | null; address: string | null; commercialName: string | null; latitude: number; longitude: number }[] = []
      let withoutGeo = 0
      for (const c of rows) {
        if (c.latitude == null || c.longitude == null) { withoutGeo++; continue }
        clients.push({ id: c.id, name: clientName(c), phone: c.phone, city: c.city, address: c.address, commercialName: c.commercial ? c.commercial.name || c.commercial.email : null, latitude: c.latitude, longitude: c.longitude })
      }
      return NextResponse.json({ clients, withoutGeo, notice: null })
    }

    const commercialId = requestedId || (session?.user?.role === "COMMERCIAL" ? session.user.id : "")
    if (!commercialId) return NextResponse.json({ error: "Commercial non spécifié" }, { status: 400 })

    const commercial = await getPrisma().user.findUnique({
      where: { id: commercialId },
      select: { id: true, name: true, email: true, operationZone: true, zoneLat: true, zoneLng: true, zoneRadiusKm: true },
    })
    if (!commercial) return NextResponse.json({ error: "Commercial introuvable" }, { status: 404 })

    const zone = { name: commercial.operationZone || null, lat: commercial.zoneLat ?? null, lng: commercial.zoneLng ?? null, radiusKm: commercial.zoneRadiusKm ?? 10 }
    if (zone.lat === null || zone.lng === null) return NextResponse.json({ zone, clients: [], notice: null })

    const wantsB2B = typeFilter !== "B2C"
    const wantsOther = typeFilter !== "B2B"
    const typeClause = wantsB2B && wantsOther ? {} : wantsB2B ? { type: "B2B" as const } : { type: { not: "B2B" as const } }
    const rows = await getPrisma().client.findMany({
      where: { isActive: true, latitude: { not: null }, longitude: { not: null }, ...typeClause },
      select: { id: true, type: true, companyName: true, tradeName: true, contactName: true, firstName: true, lastName: true, email: true, phone: true, address: true, city: true, category: true, latitude: true, longitude: true },
    })

    const inZone = rows
      .map((c) => {
        const distance = haversine(zone.lat as number, zone.lng as number, c.latitude as number, c.longitude as number)
        return {
          id: c.id,
          type: c.type,
          companyName: c.companyName,
          tradeName: c.tradeName,
          contactName: c.contactName,
          firstName: c.firstName,
          lastName: c.lastName,
          email: c.email,
          phone: c.phone,
          address: c.address,
          city: c.city,
          category: c.category,
          latitude: c.latitude as number,
          longitude: c.longitude as number,
          geoSource: null,
          geoConfidence: null,
          distanceKm: Math.round(distance * 10) / 10,
        }
      })
      .filter((c) => c.distanceKm <= (zone.radiusKm as number))
      .sort((a, b) => a.distanceKm - b.distanceKm)

    return NextResponse.json({ zone, clients: inZone, notice: null })
  } catch (error) {
    console.error("GET /api/clients/zone error:", error)
    return NextResponse.json({ error: "Erreur interne" }, { status: 500 })
  }
}
