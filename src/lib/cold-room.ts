/**
 * Registre des sorties des chambres froides : registre de contrôle tenu par le magasinier.
 * Il n'agit pas sur le stock du site (les ventes et transferts le font déjà) ; il sert aux rapports
 * de sorties par jour et au rapprochement avec les sorties enregistrées par le site.
 */
import { strField, timeField, intField } from "@/lib/production-excel"

export const MAX_COLD_ROOMS = 4

export const EXIT_REASONS = [
  "Vente comptoir",
  "Livraison client",
  "Chargement véhicule",
  "Transfert point de vente",
  "Perte / casse",
  "Autre",
] as const

/** Mouvements de stock du site comptés comme sorties du dépôt (pour le rapprochement). */
export const SITE_OUT_TYPES = ["SALE", "CANCEL_RESTOCK", "TRANSFER_OUT", "ADJUSTMENT_OUT"] as const

const HOUR = 3600_000
/** Bornes UTC d'une journée de Brazzaville (UTC+1) dont `day` est la date à minuit UTC. */
export function brazzavilleDayBounds(day: Date) {
  const start = new Date(day.getTime() - HOUR)
  return { start, end: new Date(start.getTime() + 24 * HOUR) }
}
/** Jour de Brazzaville (AAAA-MM-JJ) d'un horodatage UTC. */
export function brazzavilleDay(d: Date) {
  return new Date(d.getTime() + HOUR).toISOString().slice(0, 10)
}

/** Préfixe du n° de bon de sortie du jour : BS-AAMMJJ-. */
export function voucherPrefix(day: Date) {
  const iso = day.toISOString().slice(0, 10)
  return `BS-${iso.slice(2, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}-`
}

/** Prochain n° de bon du jour (BS-AAMMJJ-NN), d'après les numéros déjà pris. */
export function nextVoucherNumber(day: Date, taken: string[]) {
  const prefix = voucherPrefix(day)
  const max = taken.reduce((m, v) => {
    const n = Number(v.slice(prefix.length))
    return v.startsWith(prefix) && Number.isFinite(n) ? Math.max(m, n) : m
  }, 0)
  return `${prefix}${String(max + 1).padStart(2, "0")}`
}

export type ExitInput = {
  time: string | null; coldRoomId: string; variantId: string; lotNumber: string | null; quantity: number
  unit: string | null; reason: string; destination: string | null; carrier: string | null; storekeeper: string | null; observations: string | null
}

/** Valide une ligne saisie ; renvoie un message d'erreur en français ou la ligne nettoyée. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function parseExitInput(raw: any): ExitInput | string {
  const coldRoomId = strField(raw?.coldRoomId, 60)
  const variantId = strField(raw?.variantId, 60)
  const quantity = intField(raw?.quantity)
  const reason = strField(raw?.reason, 60)
  if (!coldRoomId) return "Choisissez la chambre froide"
  if (!variantId) return "Choisissez le format sorti"
  if (!(quantity > 0)) return "La quantité doit être supérieure à 0"
  if (!reason || !(EXIT_REASONS as readonly string[]).includes(reason)) return "Choisissez le motif de la sortie"
  return {
    time: timeField(raw?.time), coldRoomId, variantId, lotNumber: strField(raw?.lotNumber, 60), quantity,
    unit: strField(raw?.unit, 20), reason, destination: strField(raw?.destination, 150), carrier: strField(raw?.carrier, 150),
    storekeeper: strField(raw?.storekeeper, 150), observations: strField(raw?.observations, 1000),
  }
}
