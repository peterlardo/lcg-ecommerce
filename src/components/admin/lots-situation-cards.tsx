"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Pill, StatTile, TileGrid } from "@/components/admin/ui"

// Situation des lots pour le tableau de bord : lecture seule de /api/lots (totaux calculés côté serveur sur tous les lots,
// liste des lots non archivés pour l'expiration proche). Masqué si le compte n'a pas accès aux lots (403).
interface LotRow { id: string; lotNumber: string; status: string; remainingQuantity: number; expiryDate: string | null; variant?: { product?: { name: string }; format: string } }
interface Totals { lots: number; produced: number; activeLots: number; activeRemaining: number; expiredLots: number; expiredRemaining: number }

const SOON_DAYS = 3
const fmt = (n: number) => n.toLocaleString("fr-FR")

export function LotsSituationCards() {
  const [totals, setTotals] = useState<Totals | null>(null)
  const [lots, setLots] = useState<LotRow[]>([])
  const [hidden, setHidden] = useState(false)
  const [readAt, setReadAt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      try {
        const res = await fetch("/api/lots", { signal: controller.signal })
        if (!res.ok) { setHidden(true); return }
        const data = await res.json()
        setTotals(data.totals ?? null)
        setLots(Array.isArray(data.lots) ? data.lots : [])
        setReadAt(Date.now())
      } catch {
        if (!controller.signal.aborted) setHidden(true)
      }
    }
    void load()
    // relecture toutes les 2 minutes, onglet visible seulement
    const timer = setInterval(() => { if (document.visibilityState === "visible") void load() }, 120_000)
    return () => { controller.abort(); clearInterval(timer) }
  }, [])

  if (hidden) return null

  const limit = readAt + SOON_DAYS * 24 * 60 * 60 * 1000
  const soon = lots
    .filter((l) => l.status === "ACTIVE" && l.remainingQuantity > 0 && l.expiryDate && new Date(l.expiryDate).getTime() <= limit)
    .sort((a, b) => new Date(a.expiryDate!).getTime() - new Date(b.expiryDate!).getTime())
  const soonQty = soon.reduce((s, l) => s + l.remainingQuantity, 0)
  const disabled = lots.filter((l) => l.status === "DISABLED" && l.remainingQuantity > 0)
  const disabledQty = disabled.reduce((s, l) => s + l.remainingQuantity, 0)
  const lotLabel = (l: LotRow) => `${l.lotNumber}${l.variant?.product?.name ? ` · ${l.variant.product.name} ${l.variant.format}` : ""}`

  return (
    <section aria-labelledby="situation-lots" className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 id="situation-lots" className="font-display text-lg font-extrabold text-adm-ink">Situation des lots</h2>
          <p className="text-xs text-adm-muted">Stock vendable, lots à écouler en priorité et lots à retirer de la vente.</p>
        </div>
        <Link href="/admin/lots" className="text-sm font-semibold text-adm-accent hover:underline">Voir les lots →</Link>
      </div>

      {!totals ? (
        <div className="rounded-tile border border-adm-line bg-adm-tile p-5 text-sm text-adm-muted">Chargement des lots…</div>
      ) : (
        <TileGrid cols={4}>
          <StatTile label="Lots actifs" value={fmt(totals.activeLots)}>
            <p className="mt-2 text-xs text-adm-muted">sur {fmt(totals.lots)} lots produits</p>
          </StatTile>

          <StatTile label="Stock dans les lots actifs" value={`${fmt(totals.activeRemaining)} sacs`}>
            <p className="mt-2 text-xs text-adm-muted">{fmt(totals.produced)} sacs produits au total</p>
          </StatTile>

          <StatTile
            label={`Expirent sous ${SOON_DAYS} jours`}
            value={fmt(soon.length)}
            badge={soon.length > 0 ? { text: `${fmt(soonQty)} sacs à écouler en priorité`, tone: "warn" } : { text: "aucun lot", tone: "ok" }}
          >
            {soon.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs text-adm-muted">
                {soon.slice(0, 3).map((l) => (
                  <li key={l.id} className="flex justify-between gap-2">
                    <span className="truncate" title={lotLabel(l)}>{lotLabel(l)}</span>
                    <span className="shrink-0 font-semibold text-adm-ink">{new Date(l.expiryDate!).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })}</span>
                  </li>
                ))}
                {soon.length > 3 && <li>et {soon.length - 3} autre(s)</li>}
              </ul>
            )}
          </StatTile>

          <StatTile
            label="À retirer de la vente"
            value={fmt(totals.expiredLots + disabled.length)}
            badge={totals.expiredLots + disabled.length > 0 ? { text: `${fmt(totals.expiredRemaining + disabledQty)} sacs`, tone: "bad" } : { text: "rien à retirer", tone: "ok" }}
          >
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Pill tone={totals.expiredLots > 0 ? "bad" : "neutral"}>{fmt(totals.expiredLots)} périmé(s)</Pill>
              <Pill tone={disabled.length > 0 ? "warn" : "neutral"}>{fmt(disabled.length)} désactivé(s)</Pill>
            </div>
          </StatTile>
        </TileGrid>
      )}
    </section>
  )
}
