import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { strField } from "@/lib/production-excel"

/** Renomme une chambre froide ou la met hors service (ses sorties passées restent au registre). */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "edit"])
  if (forbidden) return forbidden
  const { id } = await params
  try {
    const body = await request.json().catch(() => ({}))
    const data: { name?: string; isActive?: boolean } = {}
    if (body?.name !== undefined) {
      const name = strField(body.name, 80)
      if (!name) return NextResponse.json({ error: "Le nom est obligatoire" }, { status: 400 })
      data.name = name
    }
    if (typeof body?.isActive === "boolean") data.isActive = body.isActive
    const room = await getPrisma().coldRoom.update({ where: { id }, data })
    return NextResponse.json({ room })
  } catch (error) {
    console.error("chambres-froides [id] PUT", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
