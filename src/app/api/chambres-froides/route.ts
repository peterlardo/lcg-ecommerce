import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { strField } from "@/lib/production-excel"
import { MAX_COLD_ROOMS } from "@/lib/cold-room"

/** Chambres froides du dépôt (4 au plus). */
export async function GET() {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden
  try {
    const rooms = await getPrisma().coldRoom.findMany({ orderBy: [{ sortOrder: "asc" }, { code: "asc" }] })
    return NextResponse.json({ rooms, max: MAX_COLD_ROOMS })
  } catch (error) {
    console.error("chambres-froides GET", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}

/** Ajoute une chambre froide : CF3, puis CF4. */
export async function POST(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "edit"])
  if (forbidden) return forbidden
  try {
    const body = await request.json().catch(() => ({}))
    const prisma = getPrisma()
    const rooms = await prisma.coldRoom.findMany({ select: { code: true, sortOrder: true } })
    if (rooms.length >= MAX_COLD_ROOMS) return NextResponse.json({ error: `${MAX_COLD_ROOMS} chambres froides au plus` }, { status: 400 })
    let n = rooms.length + 1
    while (rooms.some((r) => r.code === `CF${n}`)) n++
    const room = await prisma.coldRoom.create({
      data: { code: `CF${n}`, name: strField(body?.name, 80) || `Chambre froide ${n}`, sortOrder: Math.max(0, ...rooms.map((r) => r.sortOrder)) + 1 },
    })
    return NextResponse.json({ room }, { status: 201 })
  } catch (error) {
    console.error("chambres-froides POST", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
