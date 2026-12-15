"use client"

/**
 * Registre des sorties des chambres froides : saisie par le magasinier (bon de sortie), rapprochée des
 * sorties que le site enregistre au dépôt (ventes, transferts, ajustements). Sans effet sur le stock.
 */
import { useEffect, useMemo, useState } from "react"
import { AlertTriangle, CheckCircle2, FileDown, Loader2, Pencil, Plus, RefreshCw, Snowflake, Trash2, X } from "lucide-react"

const REASONS = ["Vente comptoir", "Livraison client", "Chargement véhicule", "Transfert point de vente", "Perte / casse", "Autre"]

type Room = { id: string; code: string; name: string; isActive: boolean }
type Variant = { id: string; product: string; format: string; unit: string; stock: number; produced: boolean }
type Lot = { lotNumber: string; variantId: string; remaining: number; expiryDate: string | null }
type Exit = {
  id: string; date: string; time: string | null; voucherNumber: string; coldRoomId: string; variantId: string; lotNumber: string | null
  quantity: number; unit: string | null; reason: string; destination: string | null; carrier: string | null; storekeeper: string | null; observations: string | null
  coldRoom: { code: string; name: string }; product: string; format: string
}
type Comparison = { variantId: string; product: string; format: string; unit: string; registered: number; sold: number; transfers: number; other: number; siteTotal: number; gap: number }
type DayData = { date: string; rooms: Room[]; exits: Exit[]; variants: Variant[]; lots: Lot[]; comparison: Comparison[] }
type ReportRow = { variantId: string; product: string; format: string; unit: string; byRoom: Record<string, number>; byReason: Record<string, number>; total: number; site: { sold: number; transfers: number; other: number } }
type MonthData = { month: string; rooms: Room[]; report: { date: string; rows: ReportRow[] }[] }

const nf = new Intl.NumberFormat("fr-FR", { maximumFractionDigits: 0 })
const n = (v: number) => nf.format(v)
const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Brazzaville" }).format(new Date())
const longDayFr = (iso: string) => new Intl.DateTimeFormat("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`))
const emptyForm = { coldRoomId: "", time: "", variantId: "", lotNumber: "", quantity: "", reason: REASONS[0], destination: "", carrier: "", storekeeper: "", observations: "" }

function downloadCsv(name: string, rows: (string | number)[][]) {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(";")).join("\r\n")
  const url = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }))
  const a = document.createElement("a"); a.href = url; a.download = name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Écart registre / site : icône + libellé, jamais la couleur seule. */
function Gap({ gap }: { gap: number }) {
  if (gap === 0) return <span className="inline-flex items-center gap-1 text-xs font-semibold text-green-700"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />Concorde</span>
  return <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-700"><AlertTriangle className="h-3.5 w-3.5" aria-hidden />{gap > 0 ? "+" : ""}{n(gap)}</span>
}

export default function SortiesChambresFroidesPage() {
  const [tab, setTab] = useState<"day" | "month">("day")
  const [date, setDate] = useState(todayISO())
  const [month, setMonth] = useState(todayISO().slice(0, 7))
  const [day, setDay] = useState<DayData | null>(null)
  const [report, setReport] = useState<MonthData | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [refresh, setRefresh] = useState(0)
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [roomNames, setRoomNames] = useState<Record<string, string>>({})

  useEffect(() => {
    let active = true
    const run = async () => {
      setLoading(true); setError(null)
      try {
        const res = await fetch(tab === "day" ? `/api/chambres-froides/sorties?date=${date}` : `/api/chambres-froides/sorties?month=${month}`, { cache: "no-store" })
        const json = await res.json()
        if (!res.ok) throw new Error(json.error || "Erreur de chargement")
        if (!active) return
        if (tab === "day") {
          setDay(json)
          setRoomNames(Object.fromEntries((json.rooms as Room[]).map((r) => [r.id, r.name])))
          setForm((f) => (f.coldRoomId ? f : { ...f, coldRoomId: (json.rooms as Room[]).find((r) => r.isActive)?.id ?? "" }))
        } else setReport(json)
      } catch (e) { if (active) setError(e instanceof Error ? e.message : "Erreur de chargement") }
      finally { if (active) setLoading(false) }
    }
    void run()
    return () => { active = false }
  }, [tab, date, month, refresh])

  const rooms = (tab === "day" ? day?.rooms : report?.rooms) ?? []
  const activeRooms = rooms.filter((r) => r.isActive)
  const lotsForVariant = useMemo(() => (day?.lots ?? []).filter((l) => l.variantId === form.variantId), [day, form.variantId])
  const selectedVariant = day?.variants.find((v) => v.id === form.variantId)

  const roomTotals = useMemo(() => {
    const t: Record<string, number> = {}
    for (const e of day?.exits ?? []) t[e.coldRoom.code] = (t[e.coldRoom.code] ?? 0) + e.quantity
    return t
  }, [day])

  const submit = async () => {
    setBusy(true); setError(null); setMessage(null)
    try {
      const body = { ...form, date, quantity: Number(form.quantity), unit: selectedVariant?.unit || null }
      const res = await fetch(editingId ? `/api/chambres-froides/sorties/${editingId}` : "/api/chambres-froides/sorties", { method: editingId ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || "Erreur d’enregistrement")
      setMessage(editingId ? `Bon ${json.exit?.voucherNumber ?? ""} corrigé` : `Bon de sortie ${json.exit?.voucherNumber ?? ""} enregistré`)
      setForm((f) => ({ ...emptyForm, coldRoomId: f.coldRoomId, storekeeper: f.storekeeper, reason: f.reason }))
      setEditingId(null); setRefresh((x) => x + 1)
    } catch (e) { setError(e instanceof Error ? e.message : "Erreur d’enregistrement") }
    finally { setBusy(false) }
  }

  const edit = (e: Exit) => {
    setEditingId(e.id)
    setForm({ coldRoomId: e.coldRoomId, time: e.time ?? "", variantId: e.variantId, lotNumber: e.lotNumber ?? "", quantity: String(e.quantity), reason: e.reason, destination: e.destination ?? "", carrier: e.carrier ?? "", storekeeper: e.storekeeper ?? "", observations: e.observations ?? "" })
    window.scrollTo({ top: 0, behavior: "smooth" })
  }

  const remove = async (e: Exit) => {
    if (!window.confirm(`Supprimer le bon de sortie ${e.voucherNumber} (${e.quantity} × ${e.product} ${e.format}) ?\n\nCette action ne peut pas être annulée. Le stock du site n’est pas modifié.`)) return
    setBusy(true); setError(null); setMessage(null)
    try {
      const res = await fetch(`/api/chambres-froides/sorties/${e.id}`, { method: "DELETE" })
      const json = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(json.error || "Erreur de suppression")
      setMessage(`Bon ${e.voucherNumber} supprimé`); setRefresh((x) => x + 1)
    } catch (err) { setError(err instanceof Error ? err.message : "Erreur de suppression") }
    finally { setBusy(false) }
  }

  const saveRoom = async (room: Room, patch: { name?: string; isActive?: boolean }) => {
    setError(null); setMessage(null)
    const res = await fetch(`/api/chambres-froides/${room.id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { setError(json.error || "Erreur"); return }
    setMessage(`${json.room.code} mise à jour`); setRefresh((x) => x + 1)
  }
  const addRoom = async () => {
    setError(null); setMessage(null)
    const res = await fetch("/api/chambres-froides", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) { setError(json.error || "Erreur"); return }
    setMessage(`${json.room.code} ajoutée`); setRefresh((x) => x + 1)
  }

  const exportDay = () => {
    if (!day) return
    downloadCsv(`sorties-chambres-froides-${day.date}.csv`, [
      ["Date", "Heure", "N° bon", "Chambre", "Produit", "Format", "Lot", "Quantité", "Unité", "Motif", "Destination", "Transporteur", "Magasinier", "Observations"],
      ...day.exits.map((e) => [e.date, e.time ?? "", e.voucherNumber, e.coldRoom.code, e.product, e.format, e.lotNumber ?? "", e.quantity, e.unit ?? "", e.reason, e.destination ?? "", e.carrier ?? "", e.storekeeper ?? "", e.observations ?? ""]),
    ])
  }
  const exportMonth = () => {
    if (!report) return
    const codes = report.rooms.map((r) => r.code)
    downloadCsv(`rapport-sorties-chambres-froides-${report.month}.csv`, [
      ["Date", "Produit", "Format", "Unité", ...codes, "Total registre", "Ventes site", "Transferts site", "Autres sorties site", "Écart registre - site"],
      ...report.report.flatMap((d) => d.rows.map((r) => {
        const siteTotal = r.site.sold + r.site.transfers + r.site.other
        return [d.date, r.product, r.format, r.unit, ...codes.map((c) => r.byRoom[c] ?? 0), r.total, r.site.sold, r.site.transfers, r.site.other, r.total - siteTotal]
      })),
    ])
  }

  // Rapport du mois : totaux par format
  const monthTotals = useMemo(() => {
    const m = new Map<string, ReportRow & { days: number }>()
    for (const d of report?.report ?? []) for (const r of d.rows) {
      const t = m.get(r.variantId) ?? { ...r, byRoom: {}, byReason: {}, total: 0, site: { sold: 0, transfers: 0, other: 0 }, days: 0 }
      for (const [k, v] of Object.entries(r.byRoom)) t.byRoom[k] = (t.byRoom[k] ?? 0) + v
      t.total += r.total; t.site.sold += r.site.sold; t.site.transfers += r.site.transfers; t.site.other += r.site.other
      if (r.total) t.days += 1
      m.set(r.variantId, t)
    }
    return [...m.values()].sort((a, b) => b.total - a.total)
  }, [report])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-adm-ink"><Snowflake className="h-6 w-6 text-blue-700" />Sorties des chambres froides</h1>
          <p className="text-sm text-adm-muted">Registre de contrôle tenu par le magasinier. Il ne modifie pas le stock du site : il est rapproché des ventes et transferts enregistrés au dépôt.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-adm-line bg-white p-0.5 text-sm" role="tablist">
            <button role="tab" aria-selected={tab === "day"} onClick={() => setTab("day")} className={`rounded-md px-3 py-1.5 ${tab === "day" ? "bg-blue-600 font-semibold text-white" : "text-adm-ink/85"}`}>Registre du jour</button>
            <button role="tab" aria-selected={tab === "month"} onClick={() => setTab("month")} className={`rounded-md px-3 py-1.5 ${tab === "month" ? "bg-blue-600 font-semibold text-white" : "text-adm-ink/85"}`}>Rapport du mois</button>
          </div>
          {tab === "day"
            ? <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Jour" className="rounded-lg border border-adm-line px-3 py-2 text-sm" />
            : <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Mois" className="rounded-lg border border-adm-line px-3 py-2 text-sm" />}
          <button onClick={() => setRefresh((x) => x + 1)} className="inline-flex items-center gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-sm hover:bg-adm-head"><RefreshCw className="h-4 w-4" />Actualiser</button>
          <button onClick={tab === "day" ? exportDay : exportMonth} disabled={loading} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"><FileDown className="h-4 w-4" />Exporter (Excel CSV)</button>
        </div>
      </div>

      {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {message && <div role="status" className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">{message}</div>}
      {loading && <div className="rounded-tile border border-adm-line bg-adm-tile p-6 text-center text-sm text-adm-muted">Chargement…</div>}

      {tab === "day" && day && !loading && (
        <>
          {/* Saisie d'un bon de sortie */}
          <section className="rounded-tile border border-adm-line bg-adm-tile p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-blue-900">{editingId ? "Corriger le bon de sortie" : "Nouveau bon de sortie"} · {longDayFr(day.date)}</h2>
              {editingId && <button onClick={() => { setEditingId(null); setForm((f) => ({ ...emptyForm, coldRoomId: f.coldRoomId })) }} className="inline-flex items-center gap-1 text-xs text-adm-muted hover:underline"><X className="h-3.5 w-3.5" />Annuler la correction</button>}
            </div>
            {!activeRooms.length ? <p className="text-sm text-amber-700">Aucune chambre froide en service : activez-en une plus bas.</p> : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-xs font-medium text-adm-muted">Chambre froide
                  <select value={form.coldRoomId} onChange={(e) => setForm({ ...form, coldRoomId: e.target.value })} className="mt-1 w-full rounded-lg border border-adm-line px-2 py-2 text-sm">
                    {activeRooms.map((r) => <option key={r.id} value={r.id}>{r.code} — {r.name}</option>)}
                  </select>
                </label>
                <label className="text-xs font-medium text-adm-muted">Heure de sortie
                  <input type="time" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} className="mt-1 w-full rounded-lg border border-adm-line px-2 py-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-adm-muted sm:col-span-2">Produit · format
                  <select value={form.variantId} onChange={(e) => setForm({ ...form, variantId: e.target.value, lotNumber: "" })} className="mt-1 w-full rounded-lg border border-adm-line px-2 py-2 text-sm">
                    <option value="">— Choisir —</option>
                    {day.variants.map((v) => <option key={v.id} value={v.id}>{v.product} · {v.format} (stock {n(v.stock)})</option>)}
                  </select>
                </label>
                <label className="text-xs font-medium text-adm-muted">N° de lot
                  <select value={form.lotNumber} onChange={(e) => setForm({ ...form, lotNumber: e.target.value })} disabled={!form.variantId} className="mt-1 w-full rounded-lg border border-adm-line px-2 py-2 text-sm disabled:bg-adm-head">
                    <option value="">— Non précisé —</option>
                    {lotsForVariant.map((l) => <option key={l.lotNumber} value={l.lotNumber}>{l.lotNumber} (reste {n(l.remaining)}{l.expiryDate ? `, pér. ${l.expiryDate.slice(8, 10)}/${l.expiryDate.slice(5, 7)}` : ""})</option>)}
                    {form.lotNumber && !lotsForVariant.some((l) => l.lotNumber === form.lotNumber) && <option value={form.lotNumber}>{form.lotNumber}</option>}
                  </select>
                </label>
                <label className="text-xs font-medium text-adm-muted">Quantité sortie{selectedVariant?.unit ? ` (${selectedVariant.unit})` : ""}
                  <input type="number" min={1} value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className="mt-1 w-full rounded-lg border border-adm-line px-2 py-2 text-right text-sm" />
                </label>
                <label className="text-xs font-medium text-adm-muted">Motif
                  <select value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="mt-1 w-full rounded-lg border border-adm-line px-2 py-2 text-sm">
                    {REASONS.map((r) => <option key={r}>{r}</option>)}
                  </select>
                </label>
                <label className="text-xs font-medium text-adm-muted">Destination (client, véhicule, point de vente)
                  <input value={form.destination} onChange={(e) => setForm({ ...form, destination: e.target.value })} className="mt-1 w-full rounded-lg border border-adm-line px-2 py-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-adm-muted">Transporteur / livreur
                  <input value={form.carrier} onChange={(e) => setForm({ ...form, carrier: e.target.value })} className="mt-1 w-full rounded-lg border border-adm-line px-2 py-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-adm-muted">Magasinier
                  <input value={form.storekeeper} onChange={(e) => setForm({ ...form, storekeeper: e.target.value })} className="mt-1 w-full rounded-lg border border-adm-line px-2 py-2 text-sm" />
                </label>
                <label className="text-xs font-medium text-adm-muted sm:col-span-2">Observations
                  <input value={form.observations} onChange={(e) => setForm({ ...form, observations: e.target.value })} className="mt-1 w-full rounded-lg border border-adm-line px-2 py-2 text-sm" />
                </label>
                <div className="flex items-end">
                  <button onClick={submit} disabled={busy || !form.variantId || !(Number(form.quantity) > 0)} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}{editingId ? "Enregistrer la correction" : "Enregistrer la sortie"}
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Bons de sortie du jour */}
          <section className="rounded-tile border border-adm-line bg-adm-tile">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-adm-line px-4 py-3">
              <h2 className="text-sm font-semibold text-blue-900">Bons de sortie du jour ({day.exits.length})</h2>
              <p className="text-xs text-adm-muted">{rooms.map((r) => `${r.code} : ${n(roomTotals[r.code] ?? 0)}`).join(" · ")}</p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1000px] text-sm">
                <thead className="bg-blue-50 text-left text-xs uppercase text-adm-ink/85"><tr><th className="px-2 py-2">N° bon</th><th className="px-2 py-2">Heure</th><th className="px-2 py-2">Chambre</th><th className="px-2 py-2">Produit · format</th><th className="px-2 py-2">Lot</th><th className="px-2 py-2 text-right">Quantité</th><th className="px-2 py-2">Motif</th><th className="px-2 py-2">Destination</th><th className="px-2 py-2">Transporteur</th><th className="px-2 py-2">Magasinier</th><th className="px-2 py-2">Actions</th></tr></thead>
                <tbody className="divide-y divide-adm-line">
                  {day.exits.map((e) => (
                    <tr key={e.id} className={editingId === e.id ? "bg-blue-50/50" : ""}>
                      <td className="px-2 py-2 font-mono text-xs font-semibold">{e.voucherNumber}</td>
                      <td className="px-2 py-2">{e.time ?? "—"}</td>
                      <td className="px-2 py-2">{e.coldRoom.code}</td>
                      <td className="px-2 py-2"><span className="font-medium text-adm-ink">{e.product}</span> <span className="text-adm-muted">· {e.format}</span></td>
                      <td className="px-2 py-2 font-mono text-xs">{e.lotNumber ?? "—"}</td>
                      <td className="px-2 py-2 text-right font-semibold">{n(e.quantity)} <span className="font-normal text-adm-muted">{e.unit ?? ""}</span></td>
                      <td className="px-2 py-2">{e.reason}</td>
                      <td className="px-2 py-2">{e.destination ?? "—"}</td>
                      <td className="px-2 py-2">{e.carrier ?? "—"}</td>
                      <td className="px-2 py-2">{e.storekeeper ?? "—"}</td>
                      <td className="px-2 py-2"><div className="flex gap-1">
                        <button onClick={() => edit(e)} title="Corriger" aria-label={`Corriger le bon ${e.voucherNumber}`} className="rounded p-1.5 text-blue-700 hover:bg-blue-50"><Pencil className="h-4 w-4" /></button>
                        <button onClick={() => remove(e)} disabled={busy} title="Supprimer" aria-label={`Supprimer le bon ${e.voucherNumber}`} className="rounded p-1.5 text-red-700 hover:bg-red-50 disabled:opacity-40"><Trash2 className="h-4 w-4" /></button>
                      </div></td>
                    </tr>
                  ))}
                  {!day.exits.length && <tr><td colSpan={11} className="px-4 py-8 text-center text-adm-muted">Aucune sortie saisie pour ce jour.</td></tr>}
                </tbody>
              </table>
            </div>
          </section>

          {/* Rapprochement avec le site */}
          <section className="rounded-tile border border-adm-line bg-adm-tile p-4">
            <h2 className="text-sm font-semibold text-blue-900">Rapprochement : registre / sorties enregistrées par le site au dépôt</h2>
            <p className="mb-3 text-xs text-adm-muted">Site = ventes nettes, transferts et ajustements de sortie du Comptoir LCG ce jour-là. Un écart signale une sortie non saisie d’un côté ou de l’autre.</p>
            {!day.comparison.length ? <p className="py-3 text-sm text-adm-muted">Aucune sortie ni au registre ni sur le site ce jour-là.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="text-left text-xs uppercase text-adm-muted"><tr><th className="py-1.5">Produit · format</th><th className="py-1.5 text-right">Registre</th><th className="py-1.5 text-right">Ventes site</th><th className="py-1.5 text-right">Transferts</th><th className="py-1.5 text-right">Autres sorties</th><th className="py-1.5 text-right">Total site</th><th className="py-1.5 text-right">Écart</th></tr></thead>
                  <tbody className="divide-y divide-adm-line">
                    {day.comparison.map((c) => (
                      <tr key={c.variantId}>
                        <td className="py-1.5"><span className="font-medium text-adm-ink">{c.product}</span> <span className="text-adm-muted">· {c.format}</span></td>
                        <td className="py-1.5 text-right font-semibold">{n(c.registered)}</td>
                        <td className="py-1.5 text-right">{n(c.sold)}</td>
                        <td className="py-1.5 text-right">{n(c.transfers)}</td>
                        <td className="py-1.5 text-right">{n(c.other)}</td>
                        <td className="py-1.5 text-right">{n(c.siteTotal)}</td>
                        <td className="py-1.5 text-right"><Gap gap={c.gap} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Chambres froides */}
          <details className="rounded-tile border border-adm-line bg-adm-tile p-4">
            <summary className="cursor-pointer text-sm font-semibold text-blue-900">Chambres froides ({rooms.length} sur 4)</summary>
            <div className="mt-3 space-y-2">
              {rooms.map((r) => (
                <div key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="w-10 font-mono font-semibold">{r.code}</span>
                  <input value={roomNames[r.id] ?? r.name} onChange={(e) => setRoomNames({ ...roomNames, [r.id]: e.target.value })} aria-label={`Nom de ${r.code}`} className="w-56 rounded-lg border border-adm-line px-2 py-1.5" />
                  <button onClick={() => saveRoom(r, { name: roomNames[r.id] ?? r.name })} disabled={(roomNames[r.id] ?? r.name) === r.name} className="rounded-lg border border-adm-line px-2 py-1.5 text-xs hover:bg-adm-head disabled:opacity-40">Renommer</button>
                  <button onClick={() => saveRoom(r, { isActive: !r.isActive })} className="rounded-lg border border-adm-line px-2 py-1.5 text-xs hover:bg-adm-head">{r.isActive ? "Mettre hors service" : "Remettre en service"}</button>
                  {!r.isActive && <span className="text-xs font-semibold text-adm-muted">Hors service</span>}
                </div>
              ))}
              {rooms.length < 4 && <button onClick={addRoom} className="inline-flex items-center gap-1 rounded-lg border border-dashed border-adm-field px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50"><Plus className="h-3.5 w-3.5" />Ajouter une chambre froide</button>}
            </div>
          </details>
        </>
      )}

      {tab === "month" && report && !loading && (
        <>
          <section className="rounded-tile border border-adm-line bg-adm-tile p-4">
            <h2 className="mb-3 text-sm font-semibold text-blue-900">Total du mois par format</h2>
            {!monthTotals.length ? <p className="py-3 text-sm text-adm-muted">Aucune sortie ce mois-ci.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="text-left text-xs uppercase text-adm-muted"><tr><th className="py-1.5">Produit · format</th>{report.rooms.map((r) => <th key={r.id} className="py-1.5 text-right">{r.code}</th>)}<th className="py-1.5 text-right">Total registre</th><th className="py-1.5 text-right">Total site</th><th className="py-1.5 text-right">Écart</th><th className="py-1.5 text-right">Jours de sortie</th></tr></thead>
                  <tbody className="divide-y divide-adm-line">
                    {monthTotals.map((t) => {
                      const site = t.site.sold + t.site.transfers + t.site.other
                      return (
                        <tr key={t.variantId}>
                          <td className="py-1.5"><span className="font-medium text-adm-ink">{t.product}</span> <span className="text-adm-muted">· {t.format}</span></td>
                          {report.rooms.map((r) => <td key={r.id} className="py-1.5 text-right">{n(t.byRoom[r.code] ?? 0)}</td>)}
                          <td className="py-1.5 text-right font-semibold">{n(t.total)}</td>
                          <td className="py-1.5 text-right">{n(site)}</td>
                          <td className="py-1.5 text-right"><Gap gap={t.total - site} /></td>
                          <td className="py-1.5 text-right">{t.days}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="rounded-tile border border-adm-line bg-adm-tile p-4">
            <h2 className="mb-3 text-sm font-semibold text-blue-900">Sorties par jour</h2>
            {!report.report.length ? <p className="py-3 text-sm text-adm-muted">Aucune sortie ce mois-ci.</p> : (
              <div className="max-h-[36rem] overflow-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead className="sticky top-0 bg-white text-left text-xs uppercase text-adm-muted"><tr><th className="py-1.5">Jour</th><th className="py-1.5">Produit · format</th>{report.rooms.map((r) => <th key={r.id} className="py-1.5 text-right">{r.code}</th>)}<th className="py-1.5 text-right">Registre</th><th className="py-1.5 text-right">Site</th><th className="py-1.5 text-right">Écart</th></tr></thead>
                  <tbody>
                    {report.report.map((d) => d.rows.map((r, i) => {
                      const site = r.site.sold + r.site.transfers + r.site.other
                      return (
                        <tr key={`${d.date}-${r.variantId}`} className={i === 0 ? "border-t border-adm-line" : ""}>
                          <td className="py-1.5 capitalize">{i === 0 ? longDayFr(d.date) : ""}</td>
                          <td className="py-1.5"><span className="font-medium text-adm-ink">{r.product}</span> <span className="text-adm-muted">· {r.format}</span></td>
                          {report.rooms.map((room) => <td key={room.id} className="py-1.5 text-right">{n(r.byRoom[room.code] ?? 0)}</td>)}
                          <td className="py-1.5 text-right font-semibold">{n(r.total)}</td>
                          <td className="py-1.5 text-right">{n(site)}</td>
                          <td className="py-1.5 text-right"><Gap gap={r.total - site} /></td>
                        </tr>
                      )
                    }))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  )
}
