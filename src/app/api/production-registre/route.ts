/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse } from "next/server"
import { getPrisma } from "@/lib/prisma"
import { requireManagementAccess } from "@/lib/api-auth"
import { auth } from "@/lib/auth"
import { daySheetNumberFor, normalizeCode, parseISODate, intField } from "@/lib/production-excel"
import { createRegisterEntryTx, parseRegisterLine } from "@/lib/production-register"
import { getOrCreateComptoir } from "@/lib/comptoir"

export async function GET(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "view"])
  if (forbidden) return forbidden
  const prisma = await getPrisma() as any
  const { searchParams } = new URL(request.url)
  const date = searchParams.get("date")
  const from = searchParams.get("from")
  const to = searchParams.get("to")
  const where: any = {}
  if (date) { const d = parseISODate(date); if (!d) return NextResponse.json({ error: "Date invalide" }, { status: 400 }); where.date = d }
  if (from) { const d = parseISODate(from); if (d) where.date = { ...(where.date || {}), gte: d } }
  if (to) { const d = parseISODate(to); if (d) { const e = new Date(d); e.setUTCHours(23,59,59,999); where.date = { ...(where.date || {}), lte: e } } }

  const entries = await prisma.productionRegisterEntry.findMany({ where, orderBy: [{ date: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }] })
  return NextResponse.json({ entries })
}

export async function POST(request: Request) {
  const forbidden = await requireManagementAccess(undefined, [["production"], "create"])
  if (forbidden) return forbidden
  const session = await auth()
  const prisma = await getPrisma() as any
  try {
    const body = await request.json()
    const date = parseISODate(String(body?.date || ""))
    if (!date) return NextResponse.json({ error: "Date invalide" }, { status: 400 })
    // La page du registre n'envoie que le code produit : le nom vient des paramètres de production.
    // (Sans cela, chaque ajout était refusé avec « Produit/code requis ».)
    if (!body?.productName && body?.productCode) {
      const param = await prisma.productionParam.findUnique({ where: { code: normalizeCode(String(body.productCode)) }, select: { name: true } })
      if (param) body.productName = param.name
    }
    const line = parseRegisterLine(body)
    if (!line) return NextResponse.json({ error: "Produit inconnu : choisissez un produit des paramètres de production." }, { status: 400 })

    const sheet = await prisma.productionDaySheet.upsert({
      where: { date },
      update: {},
      create: { date, sheetNumber: daySheetNumberFor(date), status: "SUBMITTED", createdById: session?.user?.id ?? null },
    })
    const comptoir = await getOrCreateComptoir()

    const { entry, stock } = await prisma.$transaction((tx: any) => createRegisterEntryTx(tx, {
      date, daySheetId: sheet.id, line, sortOrder: intField(body?.sortOrder),
      pointOfSaleId: comptoir.id, userId: session?.user?.id ?? null,
    }), { timeout: 30000 })

    return NextResponse.json({ entry, stock }, { status: 201 })
  } catch (error) {
    console.error("production-registre POST", error)
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 })
  }
}