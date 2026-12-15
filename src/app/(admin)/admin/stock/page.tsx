"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Clock, Minus, Package, Plus, RefreshCw, ShoppingCart, TrendingDown, TrendingUp } from "lucide-react"
import { isLowStock } from "@/lib/stock-threshold"

interface StockVariant {
  variantId: string
  productName: string
  productImage: string | null
  categoryName: string
  categorySlug: string
  format: string
  price: number
  stock: number
  unit: string | null
  lowThreshold: number
  storageStocks?: {
    pointOfSaleId: string
    pointOfSaleName: string
    pointOfSaleCode: string
    quantity: number
  }[]
}

interface StockMovement {
  id: string
  variantId: string
  type: string
  quantity: number
  reason: string
  reference: string
  createdAt: string
  productName: string
  format: string
  pointOfSaleId?: string | null
  pointOfSaleName?: string | null
  pointOfSaleCode?: string | null
  userName?: string | null
}

interface StockLocation {
  id: string
  name: string
  code: string
  type: string
  totalUnits: number
  stockValue: number
  stocks: {
    variantId: string
    productName: string
    format: string
    quantity: number
    price: number
    unit: string | null
  }[]
}

interface StockPayload {
  summary: { totalVariants: number; totalUnits: number; lowStock: number; outOfStock: number }
  locations?: StockLocation[]
  variants: StockVariant[]
  movements: StockMovement[]
}

const movementOptions: Record<string, { label: string; icon: typeof Plus; color: string; sign: "in" | "out" }> = {
  IN: { label: "Entrée", icon: Plus, color: "text-green-700 bg-green-100", sign: "in" },
  OUT: { label: "Sortie", icon: Minus, color: "text-red-700 bg-red-100", sign: "out" },
  PRODUCTION: { label: "Production", icon: Plus, color: "text-blue-700 bg-blue-100", sign: "in" },
  SALE: { label: "Vente", icon: ShoppingCart, color: "text-purple-700 bg-purple-100", sign: "out" },
  LOSS: { label: "Perte / fonte", icon: Minus, color: "text-orange-700 bg-orange-100", sign: "out" },
  ADJUSTMENT_IN: { label: "Ajustement +", icon: Plus, color: "text-emerald-700 bg-emerald-100", sign: "in" },
  ADJUSTMENT_OUT: { label: "Ajustement -", icon: Minus, color: "text-rose-700 bg-rose-100", sign: "out" },
  TRANSFER_IN: { label: "Transfert entrant", icon: TrendingUp, color: "text-cyan-700 bg-cyan-100", sign: "in" },
  TRANSFER_OUT: { label: "Transfert sortant", icon: TrendingDown, color: "text-amber-700 bg-amber-100", sign: "out" },
  RETURN: { label: "Retour", icon: TrendingUp, color: "text-teal-700 bg-teal-100", sign: "in" },
  CANCEL_RESTOCK: { label: "Annulation", icon: TrendingUp, color: "text-indigo-700 bg-indigo-100", sign: "in" },
  RESERVATION: { label: "Réservation", icon: ShoppingCart, color: "text-violet-700 bg-violet-100", sign: "out" },
}

function formatDate(value: string) {
  return new Date(value).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })
}

export default function StockPage() {
  const [payload, setPayload] = useState<StockPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [selectedLocationId, setSelectedLocationId] = useState("")

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/stock")
      if (!res.ok) throw new Error("Impossible de charger le stock")
      const body = await res.json()
      setPayload(body)
      setSelectedLocationId((current) => current || body.locations?.[0]?.id || "")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur de chargement")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      try {
        const res = await fetch("/api/stock", { signal: controller.signal })
        if (!res.ok) throw new Error("Impossible de charger le stock")
        const body = await res.json()
        if (controller.signal.aborted) return
        setPayload(body)
        setSelectedLocationId((current) => current || body.locations?.[0]?.id || "")
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Erreur de chargement")
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void init()
    return () => controller.abort()
  }, [])

  const selectedLocation = useMemo(
    () => (payload?.locations ?? []).find((location) => location.id === selectedLocationId) ?? null,
    [payload, selectedLocationId]
  )

  const summary = useMemo(() => {
    const variants = payload?.variants ?? []
    return {
      totalVariants: variants.length,
      totalUnits: variants.reduce((sum, item) => sum + item.stock, 0),
      lowStock: variants.filter((item) => isLowStock(item.stock)).length,
      outOfStock: variants.filter((item) => item.stock <= 0).length,
    }
  }, [payload])

  const locationDashboard = useMemo(() => {
    if (!selectedLocationId || !payload) return null
    const movements = (payload.movements ?? []).filter((m) => m.pointOfSaleId === selectedLocationId)

    const now = new Date()
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
    const weekStart = new Date(now)
    weekStart.setDate(weekStart.getDate() - weekStart.getDay())
    weekStart.setHours(0, 0, 0, 0)
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)

    const todayMovements = movements.filter((m) => new Date(m.createdAt) >= todayStart)
    const weekMovements = movements.filter((m) => new Date(m.createdAt) >= weekStart)
    const monthMovements = movements.filter((m) => new Date(m.createdAt) >= monthStart)

    const calcStats = (movs: StockMovement[]) => {
      let entries = 0
      let exits = 0
      let salesQty = 0
      let salesRevenue = 0
      for (const m of movs) {
        const opt = movementOptions[m.type]
        if (opt?.sign === "in") entries += m.quantity
        else exits += m.quantity
        if (m.type === "SALE" || m.type === "RESERVATION") {
          salesQty += m.quantity
          const variant = payload.variants.find((v) => v.variantId === m.variantId)
          if (variant) salesRevenue += m.quantity * variant.price
        }
      }
      return { entries, exits, salesQty, salesRevenue }
    }

    const today = calcStats(todayMovements)
    const week = calcStats(weekMovements)
    const month = calcStats(monthMovements)

    const recentByProduct = movements.slice(0, 20).reduce<Record<string, { productName: string; format: string; totalIn: number; totalOut: number }>>((acc, m) => {
      const key = m.variantId
      if (!acc[key]) acc[key] = { productName: m.productName, format: m.format, totalIn: 0, totalOut: 0 }
      const opt = movementOptions[m.type]
      if (opt?.sign === "in") acc[key].totalIn += m.quantity
      else acc[key].totalOut += m.quantity
      return acc
    }, {})

    return { today, week, month, recentByProduct, totalMovements: movements.length }
  }, [selectedLocationId, payload])

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-adm-ink">Gestion des stocks</h1>
          <p className="mt-1 text-sm text-adm-muted">{selectedLocation ? `${selectedLocation.name} — ${selectedLocation.code}` : "Tous les emplacements"}</p>
        </div>
        <button onClick={load} className="inline-flex items-center gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-sm font-medium text-adm-ink/85 hover:bg-adm-head">
          <RefreshCw className="h-4 w-4" /> Actualiser
        </button>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {loading && <p className="text-sm text-adm-muted">Chargement des stocks...</p>}

      {/* Emplacement choisi dans un sélecteur ; le détail ne montre que celui-ci */}
      {(payload?.locations ?? []).length > 0 && (
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <label className="text-xs font-medium text-adm-muted">Emplacement
              <select value={selectedLocationId} onChange={(e) => setSelectedLocationId(e.target.value)} className="mt-1 block w-full min-w-[16rem] rounded-lg border border-adm-line px-3 py-2 text-sm font-medium text-adm-ink">
                {(payload?.locations ?? []).map((location) => (
                  <option key={location.id} value={location.id}>
                    {location.name} — {location.type === "VEHICLE" ? "Stock Mobile" : "Comptoir"} ({location.totalUnits} unités)
                  </option>
                ))}
              </select>
            </label>
            {selectedLocation && (
              <div className="flex gap-6 text-sm">
                <div><span className="text-xs text-adm-muted">Code</span><p className="font-medium text-adm-ink">{selectedLocation.code}</p></div>
                <div><span className="text-xs text-adm-muted">Unités</span><p className="font-bold text-adm-ink">{selectedLocation.totalUnits}</p></div>
                <div><span className="text-xs text-adm-muted">Valeur</span><p className="font-bold text-adm-ink">{selectedLocation.stockValue.toLocaleString("fr-FR")} FCFA</p></div>
              </div>
            )}
          </div>
          {selectedLocation && selectedLocation.stocks.length > 0 && (
            <details className="mt-3 border-t border-adm-line pt-3">
              <summary className="cursor-pointer text-xs font-medium text-adm-accent">Stock par format ({selectedLocation.stocks.length})</summary>
              <div className="mt-2 grid grid-cols-1 gap-x-8 gap-y-1.5 sm:grid-cols-2">
                {selectedLocation.stocks.map((s) => (
                  <div key={s.variantId} className="flex items-center justify-between text-xs">
                    <span className="truncate text-adm-muted">{s.productName} ({s.format})</span>
                    <span className={`ml-2 shrink-0 font-semibold ${s.quantity <= 0 ? "text-red-600" : s.quantity < 10 ? "text-yellow-700" : "text-adm-ink"}`}>{s.quantity} {s.unit ?? ""}</span>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}

      {locationDashboard && (
        <div className="space-y-4">
          <div className="rounded-tile border border-adm-line bg-adm-tile p-4">
            <h3 className="mb-3 text-sm font-semibold text-adm-ink">Tableau de bord — {selectedLocation?.name}</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-lg bg-adm-head p-3">
                <p className="text-xs font-medium text-adm-muted uppercase">Aujourd&apos;hui</p>
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                  <div><span className="text-green-600">Entrées</span><p className="font-bold text-adm-ink">{locationDashboard.today.entries}</p></div>
                  <div><span className="text-red-600">Sorties</span><p className="font-bold text-adm-ink">{locationDashboard.today.exits}</p></div>
                  <div><span className="text-purple-600">Ventes</span><p className="font-bold text-adm-ink">{locationDashboard.today.salesQty}</p></div>
                  <div><span className="text-adm-muted">CA</span><p className="font-bold text-adm-ink">{locationDashboard.today.salesRevenue.toLocaleString("fr-FR")} F</p></div>
                </div>
              </div>
              <div className="rounded-lg bg-adm-head p-3">
                <p className="text-xs font-medium text-adm-muted uppercase">Cette semaine</p>
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                  <div><span className="text-green-600">Entrées</span><p className="font-bold text-adm-ink">{locationDashboard.week.entries}</p></div>
                  <div><span className="text-red-600">Sorties</span><p className="font-bold text-adm-ink">{locationDashboard.week.exits}</p></div>
                  <div><span className="text-purple-600">Ventes</span><p className="font-bold text-adm-ink">{locationDashboard.week.salesQty}</p></div>
                  <div><span className="text-adm-muted">CA</span><p className="font-bold text-adm-ink">{locationDashboard.week.salesRevenue.toLocaleString("fr-FR")} F</p></div>
                </div>
              </div>
              <div className="rounded-lg bg-adm-head p-3">
                <p className="text-xs font-medium text-adm-muted uppercase">Ce mois</p>
                <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                  <div><span className="text-green-600">Entrées</span><p className="font-bold text-adm-ink">{locationDashboard.month.entries}</p></div>
                  <div><span className="text-red-600">Sorties</span><p className="font-bold text-adm-ink">{locationDashboard.month.exits}</p></div>
                  <div><span className="text-purple-600">Ventes</span><p className="font-bold text-adm-ink">{locationDashboard.month.salesQty}</p></div>
                  <div><span className="text-adm-muted">CA</span><p className="font-bold text-adm-ink">{locationDashboard.month.salesRevenue.toLocaleString("fr-FR")} F</p></div>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-tile border border-adm-line bg-adm-tile p-4">
            <h3 className="mb-3 text-sm font-semibold text-adm-ink">Écoulement par produit (20 derniers mouvements)</h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[420px] text-xs sm:min-w-[520px]">
                <thead>
                  <tr className="border-b border-adm-line text-left text-xs font-semibold uppercase text-adm-muted">
                    <th className="pb-2 pr-4">Produit</th>
                    <th className="pb-2 pr-4">Format</th>
                    <th className="pb-2 pr-4 text-right">Entrées</th>
                    <th className="pb-2 pr-4 text-right">Sorties</th>
                    <th className="pb-2 text-right">Solde</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {Object.values(locationDashboard.recentByProduct).map((row) => {
                    const net = row.totalIn - row.totalOut
                    return (
                      <tr key={`${row.productName}-${row.format}`}>
                        <td className="py-1.5 pr-4 font-medium text-adm-ink">{row.productName}</td>
                        <td className="py-1.5 pr-4 text-adm-muted">{row.format}</td>
                        <td className="py-1.5 pr-4 text-right text-green-600 font-semibold">{row.totalIn > 0 ? `+${row.totalIn}` : "—"}</td>
                        <td className="py-1.5 pr-4 text-right text-red-600 font-semibold">{row.totalOut > 0 ? `-${row.totalOut}` : "—"}</td>
                        <td className={`py-1.5 text-right font-bold ${net > 0 ? "text-green-700" : net < 0 ? "text-red-700" : "text-adm-muted"}`}>{net > 0 ? `+${net}` : net}</td>
                      </tr>
                    )
                  })}
                  {Object.keys(locationDashboard.recentByProduct).length === 0 && (
                    <tr><td colSpan={5} className="py-4 text-center text-adm-muted/70">Aucun mouvement enregistré pour cet emplacement</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-4"><p className="text-xs font-medium text-adm-muted">Variantes suivies</p><p className="mt-1 text-lg sm:text-xl font-bold text-adm-ink">{summary.totalVariants}</p></div>
        <div className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-4"><p className="text-xs font-medium text-adm-muted">Unités totales</p><p className="mt-1 text-lg sm:text-xl font-bold text-adm-ink">{summary.totalUnits}</p></div>
        <div className="rounded-tile border border-yellow-200 bg-yellow-50/50 p-3 sm:p-4"><p className="text-xs font-medium text-yellow-700">Stock faible</p><p className="mt-1 text-lg sm:text-xl font-bold text-yellow-800">{summary.lowStock}</p></div>
        <div className="rounded-tile border border-red-200 bg-red-50/50 p-3 sm:p-4"><p className="text-xs font-medium text-red-700">Rupture</p><p className="mt-1 text-lg sm:text-xl font-bold text-red-800">{summary.outOfStock}</p></div>
      </div>

      <div className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
        <h3 className="mb-3 text-sm font-semibold text-adm-ink">Derniers mouvements{selectedLocation ? ` — ${selectedLocation.name}` : ""}</h3>
        <div className="space-y-2">
          {(payload?.movements ?? [])
            .filter((m) => !selectedLocationId || m.pointOfSaleId === selectedLocationId)
            .slice(0, 30)
            .map((movement) => {
              const opt = movementOptions[movement.type]
              const Icon = opt?.icon ?? Package
              return (
                <div key={movement.id} className="flex items-center justify-between gap-3 rounded-lg bg-adm-head p-2.5 text-sm">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${opt?.color ?? "bg-adm-head text-adm-ink/85"}`}>
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-adm-ink/85">{movement.productName} ({movement.format})</span>
                      <span className="block truncate text-xs text-adm-muted">{opt?.label ?? movement.type} · {movement.userName || "auteur non enregistré"}</span>
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-xs text-adm-muted sm:gap-3">
                    <span className="hidden sm:inline">{opt?.label ?? movement.type}</span>
                    <span className="font-semibold">{movement.quantity}</span>
                    {movement.pointOfSaleName && <span className="hidden md:inline text-adm-muted/70">{movement.pointOfSaleName}</span>}
                    <span className="hidden sm:inline">{movement.reference || movement.reason}</span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" />{formatDate(movement.createdAt)}
                    </span>
                  </div>
                </div>
              )
            })}
          {!loading && (payload?.movements ?? []).length === 0 && <p className="text-sm text-adm-muted">Aucun mouvement enregistré.</p>}
        </div>
      </div>
    </div>
  )
}
