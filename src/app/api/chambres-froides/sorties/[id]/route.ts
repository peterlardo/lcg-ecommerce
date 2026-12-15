import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { logActivity } from "@/lib/activity"
import { parseExitInput } from "@/lib/cold-room"

/** Corrige une sortie (le n° de bon et la date ne changent pas). */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "edit"])
  if (forbidden) return forbidden
  const { id } = await params
  try {
    const prisma = getPrisma()
    const existing = await prisma.coldRoomExit.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: "Sortie introuvable" }, { status: 404 })
    const input = parseExitInput(await request.json().catch(() => ({})))
    if (typeof input === "string") return NextResponse.json({ error: input }, { status: 400 })
    const room = await prisma.coldRoom.findUnique({ where: { id: input.coldRoomId } })
    if (!room) return NextResponse.json({ error: "Chambre froide introuvable" }, { status: 400 })
    const exit = await prisma.coldRoomExit.update({ where: { id }, data: input })
    await logActivity({ module: "production", action: "update", entity: "ColdRoomExit", entityId: id, summary: `Sortie ${existing.voucherNumber} corrigée` })
    return NextResponse.json({ exit })
  } catch (error) {
    console.error("chambres-froides/sorties [id] PUT", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}

/** Supprime une sortie saisie par erreur (aucun effet sur le stock du site). */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "delete"])
  if (forbidden) return forbidden
  const { id } = await params
  try {
    const prisma = getPrisma()
    const existing = await prisma.coldRoomExit.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: "Sortie introuvable" }, { status: 404 })
    await prisma.coldRoomExit.delete({ where: { id } })
    await logActivity({ module: "production", action: "delete", entity: "ColdRoomExit", entityId: id, summary: `Sortie ${existing.voucherNumber} supprimée (${existing.quantity} ${existing.unit ?? ""})` })
    return NextResponse.json({ ok: true })
  } catch (error) {
    console.error("chambres-froides/sorties [id] DELETE", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
