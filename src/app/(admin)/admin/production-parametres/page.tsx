"use client"

import React, { useEffect, useMemo, useState } from "react"
import { Download, Loader2, Plus, Save, Trash2 } from "lucide-react"

interface Param {
  id?: string
  name: string
  code: string
  unit: string
  weightKg: number
  dailyObjective: number
  sortOrder?: number
  variantId?: string | null
}

interface CatalogueVariant { id: string; label: string; unit: string | null; suggestedCode: string; suggestedWeightKg: number }

export default function ProductionParametresPage() {
  const [params, setParams] = useState<Param[]>([])
  const [variants, setVariants] = useState<CatalogueVariant[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    const run = async () => {
      try {
        const res = await fetch("/api/production-params", { cache: "no-store" })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || "Erreur de chargement")
        if (active) {
          setParams(Array.isArray(data.params) ? data.params : [])
          setVariants(Array.isArray(data.variants) ? data.variants : [])
        }
      } catch {
        if (active) setError("Impossible de charger les paramètres")
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()
    return () => { active = false }
  }, [])

  const update = (idx: number, patch: Partial<Param>) => {
    setParams((prev) => prev.map((p, i) => (i === idx ? { ...p, ...patch } : p)))
  }
  const add = () => setParams((prev) => [...prev, { name: "", code: "", unit: "Kg", weightKg: 0, dailyObjective: 0, sortOrder: prev.length }])
  const remove = (idx: number) => setParams((prev) => prev.filter((_, i) => i !== idx))

  // Formats vendus pas encore reliés à un produit de production
  const unlinked = useMemo(() => variants.filter((v) => !params.some((p) => p.variantId === v.id)), [variants, params])
  const importCatalogue = () => {
    const used = new Set(params.map((p) => p.code.toUpperCase()))
    setParams((prev) => [
      ...prev,
      ...unlinked.map((v, i) => {
        let code = v.suggestedCode
        for (let n = 2; used.has(code); n++) code = `${v.suggestedCode.slice(0, 3)}${n}`
        used.add(code)
        return { name: v.label, code, unit: v.unit || "Unité", weightKg: v.suggestedWeightKg, dailyObjective: 0, sortOrder: prev.length + i, variantId: v.id }
      }),
    ])
    setMessage(`${unlinked.length} format(s) ajouté(s). Vérifiez les objectifs puis enregistrez.`)
  }

  const save = async () => {
    setSaving(true); setError(null); setMessage(null)
    try {
      const res = await fetch("/api/production-params", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ params: params.map((p, i) => ({ ...p, sortOrder: i })) }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Erreur de sauvegarde")
      setParams(Array.isArray(data.params) ? data.params : params)
      if (Array.isArray(data.variants)) setVariants(data.variants)
      setMessage("Paramètres enregistrés")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur de sauvegarde")
    } finally { setSaving(false) }
  }

  // Les unités ne s'additionnent pas entre elles (sachets, sacs, kg…) : un total par unité, plus le poids total.
  const objectiveByUnit = useMemo(() => {
    const m = new Map<string, number>()
    for (const p of params) m.set(p.unit || "—", (m.get(p.unit || "—") || 0) + (Number(p.dailyObjective) || 0))
    return [...m.entries()].filter(([, q]) => q > 0)
  }, [params])
  const objectiveKg = useMemo(() => params.reduce((s, p) => s + (Number(p.dailyObjective) || 0) * (Number(p.weightKg) || 0), 0), [params])
  const unlinkedParams = params.filter((p) => !p.variantId).length

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-adm-ink">Paramètres production</h1>
          <p className="text-sm text-adm-muted">Produits fabriqués, reliés aux formats vendus : la quantité conforme saisie au registre entre en stock sur ce format.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {unlinked.length > 0 && (
            <button onClick={importCatalogue} className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100"><Download className="h-4 w-4" />Ajouter les formats du catalogue ({unlinked.length})</button>
          )}
          <button onClick={add} className="inline-flex items-center gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-sm font-medium hover:bg-adm-head"><Plus className="h-4 w-4" />Ajouter</button>
          <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Enregistrer
          </button>
        </div>
      </div>
      {message && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{message}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {!loading && unlinkedParams > 0 && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {unlinkedParams} produit(s) ne sont reliés à aucun format vendu : leurs lots seront enregistrés au registre mais <strong>n’entreront pas en stock</strong>. Choisissez un « Format vendu » ou supprimez la ligne.
        </div>
      )}
      <div className="rounded-tile border border-adm-line bg-adm-tile overflow-hidden">
        {loading ? <div className="p-8 text-center text-sm text-adm-muted">Chargement...</div> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-adm-head text-left text-xs uppercase text-adm-muted"><tr><th className="px-3 py-2">Produit</th><th className="px-3 py-2">Format vendu (stock)</th><th className="px-3 py-2">Code lot</th><th className="px-3 py-2">Unité</th><th className="px-3 py-2">Poids (kg)</th><th className="px-3 py-2">Objectif / jour</th><th className="px-3 py-2"></th></tr></thead>
              <tbody className="divide-y divide-adm-line">
                {params.map((p, i) => (
                  <tr key={p.id || i}>
                    <td className="px-3 py-2"><input className="w-full rounded border border-adm-line px-2 py-1" value={p.name} onChange={(e) => update(i, { name: e.target.value })} /></td>
                    <td className="px-3 py-2">
                      <select className={`w-56 rounded border px-2 py-1 ${p.variantId ? "border-adm-line" : "border-amber-300 bg-amber-50"}`} value={p.variantId || ""} onChange={(e) => update(i, { variantId: e.target.value || null })}>
                        <option value="">— Aucun (pas d’entrée en stock) —</option>
                        {variants.map((v) => {
                          const usedElsewhere = params.some((o, j) => j !== i && o.variantId === v.id)
                          return <option key={v.id} value={v.id} disabled={usedElsewhere}>{v.label}{usedElsewhere ? " (déjà relié)" : ""}</option>
                        })}
                      </select>
                    </td>
                    <td className="px-3 py-2"><input maxLength={4} className="w-24 rounded border border-adm-line px-2 py-1 uppercase" value={p.code} onChange={(e) => update(i, { code: e.target.value.toUpperCase() })} /></td>
                    <td className="px-3 py-2"><input className="w-24 rounded border border-adm-line px-2 py-1" value={p.unit} onChange={(e) => update(i, { unit: e.target.value })} /></td>
                    <td className="px-3 py-2"><input type="number" step="0.01" className="w-28 rounded border border-adm-line px-2 py-1" value={p.weightKg} onChange={(e) => update(i, { weightKg: Number(e.target.value) })} /></td>
                    <td className="px-3 py-2"><input type="number" className="w-28 rounded border border-adm-line px-2 py-1" value={p.dailyObjective} onChange={(e) => update(i, { dailyObjective: Number(e.target.value) })} /></td>
                    <td className="px-3 py-2"><button onClick={() => remove(i)} className="rounded p-1 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button></td>
                  </tr>
                ))}
                {!params.length && <tr><td colSpan={7} className="px-4 py-6 text-center text-adm-muted">Aucun paramètre. Cliquez sur Ajouter.</td></tr>}
              </tbody>
              {params.length > 0 && (
                <tfoot className="bg-adm-head font-semibold">
                  <tr>
                    <td className="px-3 py-2" colSpan={5}>Objectif journalier</td>
                    <td className="px-3 py-2" colSpan={2}>
                      {objectiveByUnit.map(([unit, q]) => `${q.toLocaleString("fr-FR")} ${unit}`).join(" · ") || "—"}
                      {objectiveKg > 0 && <span className="ml-2 font-normal text-adm-muted">≈ {objectiveKg.toLocaleString("fr-FR")} kg</span>}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        )}
      </div>
    </div>
  )
}