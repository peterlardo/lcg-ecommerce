"use client"

import React, { useEffect, useMemo, useState } from "react"
import { Loader2, Plus, Save, Trash2 } from "lucide-react"

interface Param {
  id?: string
  name: string
  code: string
  unit: string
  weightKg: number
  dailyObjective: number
  sortOrder?: number
}

export default function ProductionParametresPage() {
  const [params, setParams] = useState<Param[]>([])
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
        if (active) setParams(Array.isArray(data.params) ? data.params : [])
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

  const save = async () => {
    setSaving(true); setError(null); setMessage(null)
    try {
      const res = await fetch("/api/production-params", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ params: params.map((p, i) => ({ ...p, sortOrder: i })) }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || "Erreur de sauvegarde")
      setParams(Array.isArray(data.params) ? data.params : params)
      setMessage("Paramètres enregistrés")
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erreur de sauvegarde")
    } finally { setSaving(false) }
  }

  const totalObjective = useMemo(() => params.reduce((s, p) => s + (Number(p.dailyObjective) || 0), 0), [params])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Paramètres production</h1>
          <p className="text-sm text-gray-500">Produits, unités, poids et objectifs journaliers (source Excel / registre des lots).</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={add} className="inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm font-medium hover:bg-gray-50"><Plus className="h-4 w-4" />Ajouter</button>
          <button onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Enregistrer
          </button>
        </div>
      </div>
      {message && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{message}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      <div className="rounded-xl border border-gray-200 bg-white overflow-hidden">
        {loading ? <div className="p-8 text-center text-sm text-gray-500">Chargement...</div> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-xs uppercase text-gray-500"><tr><th className="px-3 py-2">Produit</th><th className="px-3 py-2">Code lot</th><th className="px-3 py-2">Unité</th><th className="px-3 py-2">Poids (kg)</th><th className="px-3 py-2">Objectif / jour</th><th className="px-3 py-2"></th></tr></thead>
              <tbody className="divide-y divide-gray-100">
                {params.map((p, i) => (
                  <tr key={p.id || i}>
                    <td className="px-3 py-2"><input className="w-full rounded border border-gray-200 px-2 py-1" value={p.name} onChange={(e) => update(i, { name: e.target.value })} /></td>
                    <td className="px-3 py-2"><input className="w-24 rounded border border-gray-200 px-2 py-1 uppercase" value={p.code} onChange={(e) => update(i, { code: e.target.value.toUpperCase() })} /></td>
                    <td className="px-3 py-2"><input className="w-24 rounded border border-gray-200 px-2 py-1" value={p.unit} onChange={(e) => update(i, { unit: e.target.value })} /></td>
                    <td className="px-3 py-2"><input type="number" step="0.01" className="w-28 rounded border border-gray-200 px-2 py-1" value={p.weightKg} onChange={(e) => update(i, { weightKg: Number(e.target.value) })} /></td>
                    <td className="px-3 py-2"><input type="number" className="w-28 rounded border border-gray-200 px-2 py-1" value={p.dailyObjective} onChange={(e) => update(i, { dailyObjective: Number(e.target.value) })} /></td>
                    <td className="px-3 py-2"><button onClick={() => remove(i)} className="rounded p-1 text-red-600 hover:bg-red-50"><Trash2 className="h-4 w-4" /></button></td>
                  </tr>
                ))}
                {!params.length && <tr><td colSpan={6} className="px-4 py-6 text-center text-gray-500">Aucun paramètre. Cliquez sur Ajouter.</td></tr>}
              </tbody>
              {params.length > 0 && <tfoot className="bg-gray-50 font-semibold"><tr><td className="px-3 py-2" colSpan={4}>Total objectif journalier</td><td className="px-3 py-2">{totalObjective}</td><td></td></tr></tfoot>}
            </table>
          </div>
        )}
      </div>
    </div>
  )
}