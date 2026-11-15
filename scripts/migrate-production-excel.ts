import "dotenv/config"
import fs from "node:fs/promises"
import pg from "pg"

function dateKeyUTC(d: Date) {
  return d.toISOString().slice(0, 10)
}
function lotNumberFor(date: Date, code: string, n: number) {
  const y = String(date.getUTCFullYear()).slice(2)
  const m = String(date.getUTCMonth() + 1).padStart(2, "0")
  const dd = String(date.getUTCDate()).padStart(2, "0")
  const c = (code || "XX").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || "XX"
  return `L-${y}${m}${dd}-${c}-${String(n).padStart(2, "0")}`
}
function parseMinutes(t?: string | null) {
  if (!t || !/^\d{2}:\d{2}$/.test(t)) return null
  const [h, m] = t.split(":").map(Number)
  return h * 60 + m
}
function durationMinutes(start?: string | null, end?: string | null) {
  const a = parseMinutes(start), b = parseMinutes(end)
  if (a == null || b == null) return null
  let d = b - a
  if (d < 0) d += 24 * 60
  return d
}

async function main() {
  const url = process.env.DATABASE_URL
  if (!url) throw new Error("DATABASE_URL missing")
  const pool = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false } })
  try {
    const migrationSql = await fs.readFile("prisma/production-excel-rewrite-migration.sql", "utf8")
    await pool.query(migrationSql)
    console.log("migration-sql-applied")

    const oldSheetsRes = await pool.query(`SELECT to_regclass('public."ProductionSheet"') as t`).catch(() => ({ rows: [{ t: null }] }))
    if (!oldSheetsRes.rows[0]?.t) {
      console.log("no-old-production-sheet-table", { skipped: true })
      return
    }
    const sheets = (await pool.query(`SELECT * FROM "ProductionSheet" ORDER BY date ASC`)).rows
    console.log("old sheets:", sheets.length)
    const counters = new Map<string, number>()
    let migratedLines = 0

    for (const s of sheets) {
      const date = new Date(s.date)
      const dayKey = dateKeyUTC(date)
      const sheetNumber = s.sheetNumber || `FP-${dayKey.slice(2,4)}${dayKey.slice(5,7)}${dayKey.slice(8,10)}`
      const dayRes = await pool.query(
        `INSERT INTO "ProductionDaySheet" ("id","date","sheetNumber","manager","qualityControl","shifts","emptyPackaging","waterM3","electricityKwh","generatorLiters","outageMinutes","machineDowntimeMinutes","incidents","status","createdById","createdAt","updatedAt")
         VALUES (gen_random_uuid()::text,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,COALESCE($15,NOW()),COALESCE($16,NOW()))
         ON CONFLICT ("date") DO UPDATE SET "sheetNumber"=EXCLUDED."sheetNumber","manager"=EXCLUDED."manager","qualityControl"=EXCLUDED."qualityControl","shifts"=EXCLUDED."shifts","emptyPackaging"=EXCLUDED."emptyPackaging","waterM3"=EXCLUDED."waterM3","electricityKwh"=EXCLUDED."electricityKwh","generatorLiters"=EXCLUDED."generatorLiters","outageMinutes"=EXCLUDED."outageMinutes","machineDowntimeMinutes"=EXCLUDED."machineDowntimeMinutes","incidents"=EXCLUDED."incidents","status"=EXCLUDED."status","createdById"=EXCLUDED."createdById","updatedAt"=NOW()
         RETURNING id`,
        [date, sheetNumber, s.manager ?? null, s.qualityControl ?? null, s.shifts ?? null, s.emptyPackaging ?? null, s.waterM3 ?? null, s.electricityKwh ?? null, s.generatorLiters ?? null, s.outageMinutes ?? null, s.machineDowntimeMinutes ?? null, s.incidents ?? null, s.status || "SUBMITTED", s.createdById ?? null, s.createdAt ?? null, s.updatedAt ?? null]
      )
      const dayId = dayRes.rows[0].id
      const lines = (await pool.query(`SELECT * FROM "ProductionSheetLine" WHERE "sheetId"=$1 ORDER BY id ASC`, [s.id])).rows
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i]
        const code = String(l.productCode || "XX").trim() || "XX"
        const key = `${dayKey}|${code.toUpperCase()}`
        const n = (counters.get(key) || 0) + 1
        counters.set(key, n)
        const lotNumber = lotNumberFor(date, code, n)
        const produced = Number(l.producedQty || 0)
        const rejected = Math.min(Number(l.rejectedQty || 0), produced)
        const conform = produced - rejected
        const rate = produced > 0 ? Math.round((rejected / produced) * 1000) / 10 : 0
        const cancelled = produced === 0 && rejected === 0 && /annul/i.test(String(l.notes || ""))
        const dur = durationMinutes(l.startTime, l.endTime)
        await pool.query(
          `INSERT INTO "ProductionRegisterEntry" ("id","date","daySheetId","shift","productName","productCode","lotNumber","startTime","endTime","durationMinutes","machine","producedQty","rejectedQty","conformQty","rejectionRate","unit","operator","qualityStatus","observations","isCancelled","sortOrder","createdAt","updatedAt")
           VALUES (gen_random_uuid()::text,$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,NOW(),NOW())
           ON CONFLICT ("lotNumber") DO UPDATE SET "date"=EXCLUDED."date","daySheetId"=EXCLUDED."daySheetId","shift"=EXCLUDED."shift","productName"=EXCLUDED."productName","productCode"=EXCLUDED."productCode","startTime"=EXCLUDED."startTime","endTime"=EXCLUDED."endTime","durationMinutes"=EXCLUDED."durationMinutes","machine"=EXCLUDED."machine","producedQty"=EXCLUDED."producedQty","rejectedQty"=EXCLUDED."rejectedQty","conformQty"=EXCLUDED."conformQty","rejectionRate"=EXCLUDED."rejectionRate","unit"=EXCLUDED."unit","operator"=EXCLUDED."operator","qualityStatus"=EXCLUDED."qualityStatus","observations"=EXCLUDED."observations","isCancelled"=EXCLUDED."isCancelled","sortOrder"=EXCLUDED."sortOrder","updatedAt"=NOW()`,
          [date, dayId, l.shift ?? null, l.productName || "Produit", code, lotNumber, l.startTime ?? null, l.endTime ?? null, dur, l.machine ?? null, produced, rejected, conform, rate, l.unit || "Kg", l.operator ?? null, l.qualityStatus ?? null, l.notes ?? null, cancelled, i + 1]
        )
        migratedLines++
      }
    }
    const dayCount = (await pool.query(`SELECT count(*)::int as c FROM "ProductionDaySheet"`)).rows[0].c
    const entryCount = (await pool.query(`SELECT count(*)::int as c FROM "ProductionRegisterEntry"`)).rows[0].c
    console.log(JSON.stringify({ migratedSheets: sheets.length, migratedLines, daySheets: dayCount, entries: entryCount }))
  } finally {
    await pool.end()
  }
}

main().catch((e) => { console.error(e); process.exit(1) })