/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { parseISODate } from "@/lib/production-excel"

export async function GET(_request: Request, { params }: { params: Promise<{ date: string }> }) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden
  const { date: dateParam } = await params
  const date = parseISODate(dateParam)
  if (!date) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
  const prisma = (await getPrisma()) as any  
  const program = await prisma.productionProgram.findUnique({
    where: { date },
    include: { lines: { orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] } },
  })
  if (!program) return NextResponse.json({ error: "Programme introuvable" }, { status: 404 })
  return NextResponse.json({ program })
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ date: string }> }) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "create"])
  if (forbidden) return forbidden
  const { date: dateParam } = await params
  const date = parseISODate(dateParam)
  if (!date) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
  const prisma = (await getPrisma()) as any  
  try {
    await prisma.productionProgram.delete({ where: { date } })
    return NextResponse.json({ ok: true })
  } catch (error: any) {  
    if (error?.code === "P2025") return NextResponse.json({ error: "Programme introuvable" }, { status: 404 })
    console.error("production-programmes DELETE", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}
