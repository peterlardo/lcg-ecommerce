"use client"

import { useEffect, useMemo, useState } from "react"
import { AlertCircle, CheckCircle2, Download, FileText, FileSpreadsheet, PackagePlus, PowerOff, RefreshCw, Search, Trash2, XCircle } from "lucide-react"
import { exportLotsPDF, exportLotsExcel } from "@/lib/report-export"
import { LotActions } from "@/components/admin/lot-actions"

interface StockVariant {
  variantId: string
  productName: string
  format: string
  stock: number
  unit: string | null
}

/** Point de vente et ses quantités par format (réponse de /api/stock). */
interface StockLocation {
  id: string
  name: string
  stocks: { variantId: string; quantity: number }[]
}

interface LotAllocation {
  id: string
  quantity: number
  type: string
  reference: string | null
  createdAt: string
  pointOfSale: { name: string; code: string } | null
}

interface Lot {
  id: string
  lotNumber: string
  variantId: string
  initialQuantity: number
  remainingQuantity: number
  productionDate: string
  expiryDate: string | null
  status: string
  notes: string | null
  createdAt: string
  variant: { product: { name: string }; format: string }
  createdBy?: { name: string } | null
  allocations?: LotAllocation[]
}

interface LotSummary {
  _sum: { remainingQuantity: number | null }
  _count: number
}

interface LotsPayload {
  lots: Lot[]
  summary: LotSummary
  totals?: { expiredLots?: number; expiredRemaining?: number }
}

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: typeof CheckCircle2 }> = {
  ACTIVE: { label: "Actif", color: "text-green-700 bg-green-100", icon: CheckCircle2 },
  EXHAUSTED: { label: "Epuise", color: "text-adm-muted bg-adm-head", icon: XCircle },
  EXPIRED: { label: "Expire", color: "text-red-700 bg-red-100", icon: AlertCircle },
  ARCHIVED: { label: "Archivé", color: "text-adm-muted bg-adm-head", icon: XCircle },
  DISABLED: { label: "Désactivé", color: "text-amber-700 bg-amber-100", icon: PowerOff },
}

const ALLOC_LABEL: Record<string, string> = { SALE: "Vente", TRANSFER: "Transfert", LOSS: "Perte", ADJUSTMENT: "Ajustement", PRODUCTION: "Production" }

function fmtDate(v: string) { return new Date(v).toLocaleDateString("fr-FR") }
function fmtDateTime(v: string) { return new Date(v).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) }

export default function LotsPage() {
  const [data, setData] = useState<LotsPayload | null>(null)
  const [stockVariants, setStockVariants] = useState<StockVariant[]>([])
  const [locations, setLocations] = useState<StockLocation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")
  const [filterStatus, setFilterStatus] = useState("")
  const [search, setSearch] = useState("")

  const [variantId, setVariantId] = useState("")
  const [quantity, setQuantity] = useState(1)
  const [expiryDate, setExpiryDate] = useState("")
  const [note, setNote] = useState("")

  const [selectedLot, setSelectedLot] = useState<Lot | null>(null)
  const [editExpiry, setEditExpiry] = useState("")
  const [editNotes, setEditNotes] = useState("")
  const [detailLoading, setDetailLoading] = useState(false)
  // correction du stock du lot : quantité réellement restante, point de vente de l'écart, motif
  const [adjustQty, setAdjustQty] = useState("")
  const [adjustPos, setAdjustPos] = useState("")
  const [adjustReason, setAdjustReason] = useState("")
  const [adjusting, setAdjusting] = useState(false)
  const [adjustError, setAdjustError] = useState("")

  const load = async () => {
    try {
      const [lotsRes, stockRes] = await Promise.all([
        fetch("/api/lots" + (filterStatus ? `?status=${filterStatus}` : "")),
        fetch("/api/stock"),
      ])
      if (!lotsRes.ok || !stockRes.ok) throw new Error("Erreur de chargement")
      setData(await lotsRes.json())
      const sv = await stockRes.json()
      setStockVariants(sv.variants ?? [])
      setLocations(sv.locations ?? [])
      if (!variantId && sv.variants?.[0]) setVariantId(sv.variants[0].variantId)
    } catch {
      setError("Erreur de chargement")
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      try {
        const [lotsRes, stockRes] = await Promise.all([
          fetch("/api/lots" + (filterStatus ? `?status=${filterStatus}` : ""), { signal: controller.signal }),
          fetch("/api/stock", { signal: controller.signal }),
        ])
        if (!lotsRes.ok || !stockRes.ok) throw new Error("Erreur de chargement")
        const data = await lotsRes.json()
        if (controller.signal.aborted) return
        setData(data)
        const sv = await stockRes.json()
        setStockVariants(sv.variants ?? [])
        setLocations(sv.locations ?? [])
        setVariantId((current) => current || sv.variants?.[0]?.variantId || "")
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Erreur de chargement")
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void init()
    return () => controller.abort()
  }, [filterStatus])

  const filtered = useMemo(() => {
    const lots = data?.lots ?? []
    if (!search) return lots
    const q = search.toLowerCase()
    return lots.filter((l) =>
      l.lotNumber.toLowerCase().includes(q) ||
      l.variant.product.name.toLowerCase().includes(q) ||
      l.variant.format.toLowerCase().includes(q)
    )
  }, [data, search])

  const totalProduced = (data?.lots ?? []).reduce((s, l) => s + l.initialQuantity, 0)
  const totalRemaining = data?.summary?._sum?.remainingQuantity ?? 0
  const activeLots = data?.summary?._count ?? 0
  const selectedVariant = stockVariants.find((v) => v.variantId === variantId)

  const submitLot = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setSuccess("")
    const res = await fetch("/api/lots", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ variantId, quantity, expiryDate: expiryDate || null, notes: note || null }),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => null)
      setError(body?.error ?? "Erreur lors de la creation du lot")
      return
    }
    const body = await res.json()
    setSuccess("Lot " + body.lot.lotNumber + " cree avec succes")
    setQuantity(1)
    setExpiryDate("")
    setNote("")
    await load()
  }

  /** Quantité d'un format dans un point de vente. */
  const posQty = (loc: StockLocation, variant: string) => loc.stocks.find((st) => st.variantId === variant)?.quantity ?? 0

  const openDetail = async (lot: Lot) => {
    setDetailLoading(true)
    setSelectedLot(lot)
    // par défaut : le point de vente qui détient le plus de ce format
    const holders = [...locations].sort((a, b) => posQty(b, lot.variantId) - posQty(a, lot.variantId))
    setAdjustQty(String(lot.remainingQuantity))
    setAdjustPos(holders[0]?.id ?? "")
    setAdjustReason("")
    setAdjustError("")
    setEditExpiry(lot.expiryDate ? lot.expiryDate.slice(0, 10) : "")
    setEditNotes(lot.notes ?? "")
    try {
      const res = await fetch(`/api/lots/${lot.id}`)
      if (res.ok) {
        const d = await res.json()
        setSelectedLot(d.lot)
        setEditExpiry(d.lot.expiryDate ? d.lot.expiryDate.slice(0, 10) : "")
        setEditNotes(d.lot.notes ?? "")
      }
    } catch { /* keep basic lot data */ }
    setDetailLoading(false)
  }

  const updateLot = async () => {
    if (!selectedLot) return
    setError("")
    const res = await fetch(`/api/lots/${selectedLot.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ expiryDate: editExpiry || null, notes: editNotes }),
    })
    if (!res.ok) {
      const body = await res.json().catch(() => null)
      setError(body?.error ?? "Erreur de modification")
      return
    }
    const body = await res.json().catch(() => null)
    setSuccess(body?.reactivated ? `Lot ${selectedLot.lotNumber} de nouveau vendable en caisse` : "Lot modifie")
    setSelectedLot(null)
    await load()
  }

  const adjustLotStock = async () => {
    if (!selectedLot || adjusting) return
    const target = Number(adjustQty)
    if (!Number.isInteger(target) || target < 0) { setAdjustError("Saisissez une quantité entière, 0 ou plus"); return }
    if (target === selectedLot.remainingQuantity) { setAdjustError("C'est déjà la quantité du lot : rien à corriger"); return }
    if (!adjustPos) { setAdjustError("Choisissez le point de vente concerné"); return }
    if (!adjustReason.trim()) { setAdjustError("Indiquez le motif (inventaire, casse, erreur de saisie…)"); return }
    const diff = target - selectedLot.remainingQuantity
    const posName = locations.find((l) => l.id === adjustPos)?.name ?? "le point de vente"
    if (!window.confirm(`Lot ${selectedLot.lotNumber} : ${selectedLot.remainingQuantity} → ${target} (${diff > 0 ? "+" : ""}${diff}).\n\nLe stock de ${posName} et le stock global changent aussi de ${diff > 0 ? "+" : ""}${diff}. Confirmer ?`)) return
    setAdjusting(true)
    setAdjustError("")
    try {
      const res = await fetch(`/api/lots/${selectedLot.id}/stock`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity: target, pointOfSaleId: adjustPos, reason: adjustReason.trim() }),
      })
      const body = await res.json().catch(() => null)
      if (!res.ok) { setAdjustError(body?.error ?? "Correction impossible"); return }
      setSuccess(`Lot ${selectedLot.lotNumber} corrigé : ${target} restant(s) (${diff > 0 ? "+" : ""}${diff} sur ${posName})`)
      setSelectedLot(null)
      await load()
    } catch {
      setAdjustError("Connexion au serveur impossible : rien n'a été modifié")
    } finally {
      setAdjusting(false)
    }
  }

  const deleteLot = async (lotId: string, expired = false) => {
    const message = expired
      ? "Supprimer ce lot expiré ?\n\nLe stock des points de vente ne change pas : si des produits de ce lot ont été jetés, sortez-les aussi du stock par une perte. S'il a servi à des ventes ou des mouvements de stock, il est archivé pour garder la traçabilité."
      : "Supprimer ce lot epuise ?\n\nSon historique d'allocations sera efface. Les ventes et les mouvements de stock sont conserves."
    if (!confirm(message)) return
    setError("")
    const res = await fetch(`/api/lots/${lotId}`, { method: "DELETE" })
    if (!res.ok) {
      const body = await res.json().catch(() => null)
      setError(body?.error ?? "Suppression impossible")
      return
    }
    const body = await res.json().catch(() => null)
    setSuccess(body?.archived ? "Lot archivé (gardé pour la traçabilité)" : "Lot supprime")
    setSelectedLot(null)
    await load()
  }

  const exportPDF = () => {
    if (!data) return
    const lots = data.lots.map((l: Lot) => ({
      id: l.id, lotNumber: l.lotNumber, initialQuantity: l.initialQuantity, remainingQuantity: l.remainingQuantity,
      productionDate: l.productionDate, expiryDate: l.expiryDate, status: l.status, notes: l.notes,
      createdAt: l.createdAt, productName: l.variant.product.name, format: l.variant.format,
      categoryName: null, allocationCount: l.allocations?.length ?? 0,
    }))
    exportLotsPDF({ lots, lotSummary: { totalLots: data.lots.length, activeLots, totalProduced, totalRemaining } })
  }
  const exportExcel = () => {
    if (!data) return
    const lots = data.lots.map((l: Lot) => ({
      id: l.id, lotNumber: l.lotNumber, initialQuantity: l.initialQuantity, remainingQuantity: l.remainingQuantity,
      productionDate: l.productionDate, expiryDate: l.expiryDate, status: l.status, notes: l.notes,
      createdAt: l.createdAt, productName: l.variant.product.name, format: l.variant.format,
      categoryName: null, allocationCount: l.allocations?.length ?? 0,
    }))
    exportLotsExcel({ lots, lotSummary: { totalLots: data.lots.length, activeLots, totalProduced, totalRemaining } })
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-adm-ink">Lots</h1>
          <p className="mt-1 text-sm text-adm-muted">Creer, suivre et gerer les lots de production.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={load} className="inline-flex items-center gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-sm font-medium text-adm-ink/85 hover:bg-adm-head">
            <RefreshCw className="h-4 w-4" /> Actualiser
          </button>
          <button onClick={exportPDF} className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-100">
            <Download className="h-4 w-4" /> PDF
          </button>
          <button onClick={exportExcel} className="inline-flex items-center gap-2 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm font-medium text-green-700 hover:bg-green-100">
            <FileSpreadsheet className="h-4 w-4" /> Excel
          </button>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {success && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{success}</div>}
      {(data?.totals?.expiredRemaining ?? 0) > 0 && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800 sm:px-4 sm:py-3 sm:text-sm">
          <span><strong>{data?.totals?.expiredRemaining} unité(s) périmée(s)</strong> dans {data?.totals?.expiredLots} lot(s) sont toujours comptées dans le stock. Retirez-les par une perte si elles ont été jetées, ou prolongez le lot si le produit est encore bon.</span>
          <button type="button" onClick={() => setFilterStatus("EXPIRED")} className="shrink-0 rounded border border-red-300 bg-white px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-100">Voir les lots périmés</button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
        <div className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-4"><p className="text-xs font-medium text-adm-muted">Total lots</p><p className="mt-1 text-lg sm:text-xl font-bold text-adm-ink">{data?.lots.length ?? 0}</p></div>
        <div className="rounded-tile border border-green-200 bg-green-50/40 p-3 sm:p-4"><p className="text-xs font-medium text-green-700">Lots actifs</p><p className="mt-1 text-lg sm:text-xl font-bold text-green-800">{activeLots}</p></div>
        <div className="rounded-tile border border-blue-200 bg-blue-50/40 p-3 sm:p-4"><p className="text-xs font-medium text-blue-700">Total produit</p><p className="mt-1 text-lg sm:text-xl font-bold text-blue-800">{totalProduced}</p></div>
        <div className="rounded-tile border border-orange-200 bg-orange-50/40 p-3 sm:p-4"><p className="text-xs font-medium text-orange-700">Stock restant</p><p className="mt-1 text-lg sm:text-xl font-bold text-orange-800">{totalRemaining}</p></div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-3">
        <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
          <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-adm-ink"><PackagePlus className="h-4 w-4" /> Nouveau lot</h2>
          <form onSubmit={submitLot} className="space-y-4">
            <label className="block text-sm font-medium text-adm-ink/85">
              Produit / format
              <select value={variantId} onChange={(e) => setVariantId(e.target.value)} className="mt-1 w-full rounded-lg border border-adm-field bg-white px-3 py-2 text-sm focus:border-adm-accent focus:outline-none focus:ring-2 focus:ring-adm-accent/30">
                {stockVariants.map((v) => <option key={v.variantId} value={v.variantId}>{v.productName} - {v.format}</option>)}
              </select>
            </label>
            <label className="block text-sm font-medium text-adm-ink/85">
              Quantite a produire
              <input type="number" min={1} value={quantity} onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))} className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:border-adm-accent focus:outline-none focus:ring-2 focus:ring-adm-accent/30" />
            </label>
            <label className="block text-sm font-medium text-adm-ink/85">
              Date d&apos;expiration (optionnel)
              <input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:border-adm-accent focus:outline-none focus:ring-2 focus:ring-adm-accent/30" />
            </label>
            <label className="block text-sm font-medium text-adm-ink/85">
              Note
              <input value={note} onChange={(e) => setNote(e.target.value)} className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:border-adm-accent focus:outline-none focus:ring-2 focus:ring-adm-accent/30" placeholder="Production glacon..." />
            </label>
            {selectedVariant && (
              <div className="rounded-lg bg-adm-head p-3 text-sm text-adm-muted">
                Stock actuel : <span className="font-semibold text-adm-ink">{selectedVariant.stock} {selectedVariant.unit ?? ""}</span>
              </div>
            )}
            <button disabled={loading || !variantId} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50">
              <PackagePlus className="h-4 w-4" /> Creer le lot
            </button>
          </form>
        </section>

        <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5 lg:col-span-2">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-semibold text-adm-ink">Tous les lots ({filtered.length})</h2>
            <div className="flex flex-wrap gap-2">
              <div className="relative w-full sm:w-56">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adm-muted/70" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} className="w-full rounded-lg border border-adm-field pl-9 pr-3 py-2 text-sm focus:border-adm-accent focus:outline-none" placeholder="Rechercher..." />
              </div>
              <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value)} className="max-w-full rounded-lg border border-adm-field px-3 py-2 text-sm bg-white">
                <option value="">Tous les statuts</option>
                <option value="ACTIVE">Actif</option>
                <option value="EXHAUSTED">Epuise</option>
                <option value="EXPIRED">Expire</option>
                <option value="DISABLED">Désactivé</option>
                <option value="ARCHIVED">Archivé</option>
              </select>
            </div>
          </div>

          {loading ? (
            <p className="text-sm text-adm-muted">Chargement...</p>
          ) : (
            <div className="overflow-x-auto max-h-[500px]">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-adm-head">
                  <tr>
                    <th className="px-2 py-1.5 sm:px-3 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted">Numero</th>
                    <th className="px-2 py-1.5 sm:px-3 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted hidden sm:table-cell">Produit</th>
                    <th className="px-2 py-1.5 sm:px-3 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted hidden md:table-cell">Qte</th>
                    <th className="px-2 py-1.5 sm:px-3 sm:py-2 text-right text-xs font-semibold uppercase text-adm-muted">Restant</th>
                    <th className="px-2 py-1.5 sm:px-3 sm:py-2 text-center text-xs font-semibold uppercase text-adm-muted">Statut</th>
                    <th className="px-2 py-1.5 sm:px-3 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted hidden lg:table-cell">Production</th>
                    <th className="px-2 py-1.5 sm:px-3 sm:py-2 text-left text-xs font-semibold uppercase text-adm-muted hidden lg:table-cell">Expiration</th>
                    <th className="px-2 py-1.5 sm:px-3 sm:py-2 text-center text-xs font-semibold uppercase text-adm-muted">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-adm-line">
                  {filtered.map((lot) => {
                    const st = STATUS_CONFIG[lot.status] ?? STATUS_CONFIG.ACTIVE
                    const Icon = st.icon
                    return (
                      <tr key={lot.id} className="hover:bg-adm-head cursor-pointer" onClick={() => openDetail(lot)}>
                        <td className="px-2 py-2 sm:px-3 sm:py-2.5 font-mono text-xs font-semibold text-adm-accent">{lot.lotNumber}</td>
                        <td className="px-2 py-2 sm:px-3 sm:py-2.5 hidden sm:table-cell">{lot.variant.product.name} <span className="text-adm-muted/70">- {lot.variant.format}</span></td>
                        <td className="px-2 py-2 sm:px-3 sm:py-2.5 text-right font-semibold hidden md:table-cell">{lot.initialQuantity}</td>
                        <td className={`px-2 py-2 sm:px-3 sm:py-2.5 text-right font-bold ${lot.remainingQuantity === 0 ? "text-adm-muted/70" : "text-adm-ink"}`}>{lot.remainingQuantity}</td>
                        <td className="px-2 py-2 sm:px-3 sm:py-2.5 text-center">
                          <span className={`inline-flex items-center gap-1 rounded-full px-1.5 sm:px-2 py-0.5 text-xs font-semibold ${st.color}`}>
                            <Icon className="h-3 w-3" /> {st.label}
                          </span>
                        </td>
                        <td className="px-2 py-2 sm:px-3 sm:py-2.5 text-adm-muted hidden lg:table-cell">{fmtDate(lot.productionDate)}</td>
                        <td className="px-2 py-2 sm:px-3 sm:py-2.5 text-adm-muted hidden lg:table-cell">{lot.expiryDate ? fmtDate(lot.expiryDate) : "-"}</td>
                        <td className="whitespace-nowrap px-2 py-2 sm:px-3 sm:py-2.5 text-center">
                          <button onClick={(e) => { e.stopPropagation(); openDetail(lot) }} className="rounded p-1.5 text-adm-muted/70 hover:bg-adm-head hover:text-adm-muted" title="Details">
                            <FileText className="h-4 w-4" />
                          </button>
                          <LotActions
                            lot={lot}
                            onDone={async (message) => { setError(""); setSelectedLot(null); await load(); setSuccess(message) }}
                            onError={(message) => { setSuccess(""); setError(message) }}
                          />
                        </td>
                      </tr>
                    )
                  })}
                  {filtered.length === 0 && (
                    <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-adm-muted">Aucun lot trouve.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      {selectedLot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setSelectedLot(null)}>
          <div className="max-h-[85vh] w-full max-w-full mx-2 sm:mx-0 sm:max-w-2xl overflow-y-auto rounded-tile bg-white p-4 sm:p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h3 className="text-lg font-bold text-adm-ink">Lot {selectedLot.lotNumber}</h3>
                <p className="text-sm text-adm-muted">{selectedLot.variant?.product?.name} - {selectedLot.variant?.format}</p>
              </div>
              <button onClick={() => setSelectedLot(null)} className="rounded-lg p-1 text-adm-muted/70 hover:bg-adm-head"><XCircle className="h-5 w-5" /></button>
            </div>

            {detailLoading ? (
              <p className="text-sm text-adm-muted">Chargement...</p>
            ) : (
              <>
                <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-lg bg-adm-head p-3 text-center"><p className="text-xs text-adm-muted">Produit</p><p className="font-bold">{selectedLot.initialQuantity}</p></div>
                  <div className="rounded-lg bg-green-50 p-3 text-center"><p className="text-xs text-green-600">Restant</p><p className="font-bold text-green-700">{selectedLot.remainingQuantity}</p></div>
                  <div className="rounded-lg bg-red-50 p-3 text-center"><p className="text-xs text-red-600">Consomme</p><p className="font-bold text-red-700">{selectedLot.initialQuantity - selectedLot.remainingQuantity}</p></div>
                  <div className="rounded-lg bg-adm-head p-3 text-center"><p className="text-xs text-adm-muted">Statut</p><p className={`font-bold ${selectedLot.status === "ACTIVE" ? "text-green-700" : selectedLot.status === "EXPIRED" ? "text-red-700" : "text-adm-muted"}`}>{selectedLot.status}</p></div>
                </div>

                <div className="mb-4 space-y-3">
                  <label className="block text-sm font-medium text-adm-ink/85">
                    Date d&apos;expiration
                    <input type="date" value={editExpiry} onChange={(e) => setEditExpiry(e.target.value)} className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:border-adm-accent focus:outline-none" />
                  </label>
                  <label className="block text-sm font-medium text-adm-ink/85">
                    Note
                    <input value={editNotes} onChange={(e) => setEditNotes(e.target.value)} className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:border-adm-accent focus:outline-none" />
                  </label>
                  {selectedLot.createdBy && <p className="text-xs text-adm-muted">Cree par : {selectedLot.createdBy.name}</p>}
                </div>

                {selectedLot.status !== "ARCHIVED" && (
                  <div className="mb-4 rounded-lg border border-adm-accent/30 bg-adm-soft/40 p-3">
                    <p className="text-sm font-semibold text-adm-ink">Corriger le stock du lot</p>
                    <p className="mt-0.5 text-xs text-adm-muted">
                      Saisissez la quantité réellement restante. L&apos;écart est appliqué au lot, au point de vente choisi et au stock global
                      {selectedLot.status === "EXPIRED" ? " (lot expiré : seulement à la baisse)" : ""}.
                    </p>
                    <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <label className="block text-sm font-medium text-adm-ink/85">
                        Quantité restante
                        <input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={selectedLot.status === "EXPIRED" ? selectedLot.remainingQuantity : selectedLot.initialQuantity}
                          value={adjustQty}
                          onChange={(e) => setAdjustQty(e.target.value)}
                          className="mt-1 min-h-11 w-full rounded-lg border border-adm-field px-3 py-2 text-base focus:border-adm-accent focus:outline-none"
                        />
                        {adjustQty !== "" && Number(adjustQty) !== selectedLot.remainingQuantity && Number.isInteger(Number(adjustQty)) && (
                          <span className={`mt-1 block text-xs font-semibold ${Number(adjustQty) > selectedLot.remainingQuantity ? "text-green-700" : "text-red-700"}`}>
                            Écart : {Number(adjustQty) > selectedLot.remainingQuantity ? "+" : ""}{Number(adjustQty) - selectedLot.remainingQuantity}
                          </span>
                        )}
                      </label>
                      <label className="block text-sm font-medium text-adm-ink/85">
                        Point de vente concerné
                        <select
                          value={adjustPos}
                          onChange={(e) => setAdjustPos(e.target.value)}
                          className="mt-1 min-h-11 w-full rounded-lg border border-adm-field bg-white px-3 py-2 text-base focus:border-adm-accent focus:outline-none"
                        >
                          <option value="">Choisir…</option>
                          {locations.map((loc) => (
                            <option key={loc.id} value={loc.id}>
                              {loc.name} ({posQty(loc, selectedLot.variantId)} en stock)
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-sm font-medium text-adm-ink/85 sm:col-span-2">
                        Motif
                        <input
                          value={adjustReason}
                          onChange={(e) => setAdjustReason(e.target.value)}
                          placeholder="Inventaire, casse, erreur de saisie…"
                          className="mt-1 min-h-11 w-full rounded-lg border border-adm-field px-3 py-2 text-base focus:border-adm-accent focus:outline-none"
                        />
                      </label>
                    </div>
                    {adjustError && <p role="alert" className="mt-2 text-sm text-red-700">{adjustError}</p>}
                    <button
                      type="button"
                      onClick={adjustLotStock}
                      disabled={adjusting}
                      className="mt-3 inline-flex min-h-11 items-center justify-center rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-4 py-2 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-60"
                    >
                      {adjusting ? "Correction…" : "Corriger le stock"}
                    </button>
                  </div>
                )}

                <div className="mb-4 flex items-center justify-between">
                  <h4 className="text-sm font-semibold text-adm-ink">Allocations ({(selectedLot.allocations ?? []).length})</h4>
                  <div className="flex gap-2">
                    <button onClick={updateLot} className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100">
                      Enregistrer
                    </button>
                    {(selectedLot.status === "EXHAUSTED" || selectedLot.status === "EXPIRED") && (
                      <button onClick={() => deleteLot(selectedLot.id, selectedLot.status === "EXPIRED")} className="inline-flex items-center gap-1 rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50">
                        <Trash2 className="h-3 w-3" /> Supprimer
                      </button>
                    )}
                  </div>
                </div>

                {(() => {
                  const transfers = (selectedLot.allocations ?? []).filter((a: LotAllocation) => a.type === "TRANSFER" && a.pointOfSale)
                  if (transfers.length === 0) return null
                  const byPos = new Map<string, { name: string; code: string; qty: number }>()
                  for (const t of transfers) {
                    const key = t.pointOfSale!.code
                    const existing = byPos.get(key)
                    if (existing) existing.qty += t.quantity
                    else byPos.set(key, { name: t.pointOfSale!.name, code: t.pointOfSale!.code, qty: t.quantity })
                  }
                  return (
                    <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                      <p className="text-xs font-bold uppercase tracking-wider text-amber-700 mb-2">PDV ayant reçu ce lot</p>
                      <div className="space-y-1.5">
                        {Array.from(byPos.values()).map((p) => (
                          <div key={p.code} className="flex items-center justify-between text-sm">
                            <span className="text-adm-ink/85">{p.name} <span className="text-xs text-adm-muted/70">({p.code})</span></span>
                            <span className="font-semibold text-amber-700">{p.qty} unités</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )
                })()}

                <div className="max-h-60 overflow-auto">
                  {(selectedLot.allocations ?? []).length === 0 ? (
                    <p className="text-sm text-adm-muted">Aucune allocation (lot non encore utilise).</p>
                  ) : (
                    <table className="w-full text-sm">
                      <thead className="sticky top-0 bg-adm-head">
                        <tr>
                          <th className="px-2 py-1 sm:px-3 sm:py-1.5 text-left text-xs font-semibold uppercase text-adm-muted">Type</th>
                          <th className="px-2 py-1 sm:px-3 sm:py-1.5 text-right text-xs font-semibold uppercase text-adm-muted">Qte</th>
                          <th className="px-2 py-1 sm:px-3 sm:py-1.5 text-left text-xs font-semibold uppercase text-adm-muted hidden sm:table-cell">Reference</th>
                          <th className="px-2 py-1 sm:px-3 sm:py-1.5 text-left text-xs font-semibold uppercase text-adm-muted hidden sm:table-cell">PDV</th>
                          <th className="px-2 py-1 sm:px-3 sm:py-1.5 text-left text-xs font-semibold uppercase text-adm-muted">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-adm-line">
                        {(selectedLot.allocations ?? []).map((a: LotAllocation) => (
                          <tr key={a.id}>
                            <td className="px-2 py-1 sm:px-3 sm:py-1.5">
                              <span className={`inline-flex items-center rounded-full px-1.5 sm:px-2 py-0.5 text-xs font-semibold ${a.type === "SALE" ? "bg-blue-100 text-blue-700" : a.type === "LOSS" ? "bg-red-100 text-red-700" : "bg-adm-head text-adm-ink/85"}`}>
                                {ALLOC_LABEL[a.type] ?? a.type}
                              </span>
                            </td>
                            <td className="px-2 py-1 sm:px-3 sm:py-1.5 text-right font-semibold">{a.quantity}</td>
                            <td className="px-2 py-1 sm:px-3 sm:py-1.5 font-mono text-xs hidden sm:table-cell">{a.reference || "-"}</td>
                            <td className="px-2 py-1 sm:px-3 sm:py-1.5 hidden sm:table-cell">
                              {a.pointOfSale ? (
                                <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">{a.pointOfSale.name}</span>
                              ) : (
                                <span className="text-adm-muted/70 text-xs">—</span>
                              )}
                            </td>
                            <td className="px-2 py-1 sm:px-3 sm:py-1.5 text-adm-muted text-xs">{fmtDateTime(a.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
