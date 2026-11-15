export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/
export const SHIFTS_DEFAULT = ["Matin", "Après-midi", "Nuit"]
export const MACHINES_DEFAULT = ["Machine 1", "Machine 2", "Machine à blocs", "Ensacheuse"]
export const QUALITY_DEFAULT = ["Conforme", "Non conforme", "À contrôler"]

export type ProductionParamSeed = { name: string; code: string; unit: string; weightKg: number; dailyObjective: number }

export const DEFAULT_PRODUCTION_PARAMS: ProductionParamSeed[] = [
  { name: "Sachet de glaçons 1 kg", code: "S1", unit: "Sachet", weightKg: 1, dailyObjective: 600 },
  { name: "Sachet de glaçons 2 kg", code: "S2", unit: "Sachet", weightKg: 2, dailyObjective: 400 },
  { name: "Sachet de glaçons 5 kg", code: "S5", unit: "Sachet", weightKg: 5, dailyObjective: 200 },
  { name: "Sac de glaçons 10 kg", code: "S10", unit: "Sac", weightKg: 10, dailyObjective: 80 },
  { name: "Bloc de glace", code: "BL", unit: "Bloc", weightKg: 10, dailyObjective: 50 },
  { name: "Barre de glace", code: "BR", unit: "Barre", weightKg: 25, dailyObjective: 20 },
  { name: "Glaçons en vrac", code: "VR", unit: "Kg", weightKg: 1, dailyObjective: 100 },
]

export function parseISODate(value: string): Date | null {
  if (!ISO_DATE_RE.test(value)) return null
  const d = new Date(`${value}T00:00:00.000Z`)
  return Number.isNaN(d.getTime()) ? null : d
}
export function dateToISO(d: Date) { return d.toISOString().slice(0, 10) }
export function daySheetNumberFor(date: Date) {
  const y = String(date.getUTCFullYear()).slice(2)
  const m = String(date.getUTCMonth() + 1).padStart(2, "0")
  const d = String(date.getUTCDate()).padStart(2, "0")
  return `FP-${y}${m}${d}`
}
export function lotNumberFor(date: Date, code: string, seq: number) {
  const y = String(date.getUTCFullYear()).slice(2)
  const m = String(date.getUTCMonth() + 1).padStart(2, "0")
  const d = String(date.getUTCDate()).padStart(2, "0")
  const c = (code || "XX").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || "XX"
  return `L-${y}${m}${d}-${c}-${String(seq).padStart(2, "0")}`
}
export function normalizeCode(code: string) {
  return (code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4)
}
export function parseMinutes(t?: string | null): number | null {
  if (!t || !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) return null
  const [h, m] = t.split(":").map(Number)
  return h * 60 + m
}
export function durationMinutes(start?: string | null, end?: string | null): number | null {
  const a = parseMinutes(start), b = parseMinutes(end)
  if (a == null || b == null) return null
  let d = b - a
  if (d < 0) d += 24 * 60 // poste de nuit
  return d
}
export function formatDuration(min: number | null | undefined) {
  if (min == null || !Number.isFinite(min)) return ""
  const h = Math.floor(min / 60), m = min % 60
  return `${h}:${String(m).padStart(2, "0")}`
}
export function intField(value: unknown, fallback = 0) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return fallback
  return Math.trunc(n)
}
export function floatField(value: unknown): number | null {
  if (value == null || value === "") return null
  const n = Number(value)
  return Number.isFinite(n) && n >= 0 ? n : null
}
export function strField(value: unknown, max = 300): string | null {
  if (value == null) return null
  const s = String(value).trim()
  if (!s) return null
  return s.slice(0, max)
}
export function timeField(value: unknown): string | null {
  const s = strField(value, 5)
  if (!s) return null
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : null
}
export function dayLabelFr(date: Date) {
  const s = new Intl.DateTimeFormat("fr-FR", { weekday: "long", timeZone: "UTC" }).format(date)
  return s.charAt(0).toUpperCase() + s.slice(1)
}
export function computeLineQty(producedIn: unknown, rejectedIn: unknown) {
  const produced = intField(producedIn)
  const rejected = Math.min(intField(rejectedIn), produced)
  const conform = produced - rejected
  const rejectionRate = produced > 0 ? Math.round((rejected / produced) * 1000) / 10 : 0
  return { produced, rejected, conform, rejectionRate }
}