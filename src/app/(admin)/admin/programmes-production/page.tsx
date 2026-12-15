"use client"

import { useEffect, useState } from "react"
import { CalendarRange, Loader2, Pencil, Plus, RefreshCw, Save, Trash2 } from "lucide-react"
import { SHIFTS_DEFAULT } from "@/lib/production-excel"

type Param = { name: string; code: string; unit: string; weightKg: number; dailyObjective: number }
type ProgramLine = { id: string; productName: string; productCode: string; unit: string; plannedQty: number; shift: string | null; observations: string | null; sortOrder: number }
type Program = { id: string; date: string; title: string | null; notes: string | null; status: string; createdAt: string; updatedAt: string; lines: ProgramLine[] }
type Realised = Record<string, Record<string, { conform: number; lots: number }>>
type DraftLine = { key: string; productCode: string; productName: string; unit: string; plannedQty: string; shift: string; observations: string }

function todayISO(){ return new Date().toISOString().slice(0,10) }

let programLineSeq = 0
function blankLine(param?: Param): DraftLine {
  programLineSeq += 1
  return {
    key: `program-line-${Date.now()}-${programLineSeq}`,
    productCode: param?.code || "",
    productName: param?.name || "",
    unit: param?.unit || "Kg",
    plannedQty: "",
    shift: "",
    observations: "",
  }
}

function programDate(program: Program){ return new Date(program.date).toISOString().slice(0,10) }
function dateFr(value: string){ return new Date(value).toLocaleDateString("fr-FR", { timeZone: "UTC", weekday: "long", day: "2-digit", month: "long", year: "numeric" }) }

export default function ProgrammesProductionPage(){
  const [date,setDate]=useState(todayISO())
  const [title,setTitle]=useState("")
  const [notes,setNotes]=useState("")
  const [lines,setLines]=useState<DraftLine[]>(()=>[blankLine()])
  const [params,setParams]=useState<Param[]>([])
  const [programs,setPrograms]=useState<Program[]>([])
  const [realised,setRealised]=useState<Realised>({})
  const [loading,setLoading]=useState(true)
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState<string|null>(null)
  const [message,setMessage]=useState<string|null>(null)
  const [refresh,setRefresh]=useState(0)
  const [editingDate,setEditingDate]=useState<string|null>(null)

  useEffect(() => {
    let active = true
    const run = async () => {
      setLoading(true); setError(null)
      try {
        const res = await fetch("/api/production-programmes", { cache: "no-store" })
        const data = await res.json()
        if(!res.ok) throw new Error(data.error||"Erreur de chargement")
        if(!active) return
        const loadedParams: Param[] = Array.isArray(data.params) ? data.params : []
        setParams(loadedParams)
        setPrograms(Array.isArray(data.programs) ? data.programs : [])
        setRealised(data.realised && typeof data.realised === "object" ? data.realised : {})
        setLines((prev) => prev.length === 1 && !prev[0].productCode ? [blankLine(loadedParams[0])] : prev)
      } catch(e){ if(active) setError(e instanceof Error ? e.message : "Erreur de chargement") }
      finally{ if(active) setLoading(false) }
    }
    void run()
    return () => { active = false }
  }, [refresh])

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setLines((prev) => prev.map((line) => line.key === key ? { ...line, ...patch } : line))
  }

  const chooseProduct = (key: string, code: string) => {
    const param = params.find((p) => p.code === code)
    updateLine(key, { productCode: code, productName: param?.name || "", unit: param?.unit || "Kg" })
  }

  const addLine = () => setLines((prev) => [...prev, blankLine(params[0])])
  const removeLine = (key: string) => setLines((prev) => prev.length === 1 ? prev : prev.filter((line) => line.key !== key))

  const resetForm = () => {
    setDate(todayISO()); setTitle(""); setNotes(""); setLines([blankLine(params[0])]); setEditingDate(null)
  }

  const loadProgram = (program: Program) => {
    const iso = programDate(program)
    setDate(iso); setEditingDate(iso); setTitle(program.title || ""); setNotes(program.notes || "")
    setLines(program.lines.length ? program.lines.map((line) => {
      programLineSeq += 1
      return { key: `program-line-${Date.now()}-${programLineSeq}`, productCode: line.productCode, productName: line.productName, unit: line.unit, plannedQty: String(line.plannedQty ?? ""), shift: line.shift || "", observations: line.observations || "" }
    }) : [blankLine(params[0])])
    setMessage(null); setError(null)
  }

  const save = async () => {
    const payloadLines = lines.filter((line) => line.productCode.trim()).map((line) => ({
      productCode: line.productCode,
      productName: line.productName,
      unit: line.unit,
      plannedQty: line.plannedQty === "" ? 0 : Number(line.plannedQty),
      shift: line.shift,
      observations: line.observations,
    }))
    if(payloadLines.length === 0){ setError("Ajoutez au moins une ligne au programme"); return }
    setSaving(true); setError(null); setMessage(null)
    try {
      const res = await fetch("/api/production-programmes", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, title, notes, lines: payloadLines }) })
      const data = await res.json().catch(() => ({}))
      if(!res.ok) throw new Error(data.error || "Erreur de sauvegarde")
      setMessage(`Programme du ${dateFr(date)} enregistré`)
      setEditingDate(date)
      setRefresh((n) => n + 1)
    } catch(e){ setError(e instanceof Error ? e.message : "Erreur de sauvegarde") }
    finally{ setSaving(false) }
  }

  const remove = async (program: Program) => {
    const iso = programDate(program)
    if(!window.confirm(`Supprimer le programme du ${dateFr(iso)} ?`)) return
    setError(null); setMessage(null)
    try {
      const res = await fetch(`/api/production-programmes/${iso}`, { method: "DELETE" })
      const data = await res.json().catch(() => ({}))
      if(!res.ok) throw new Error(data.error || "Erreur de suppression")
      setMessage("Programme supprimé")
      if(editingDate === iso) resetForm()
      setRefresh((n) => n + 1)
    } catch(e){ setError(e instanceof Error ? e.message : "Erreur de suppression") }
  }

  const doneQty = (program: Program, code: string) => realised[programDate(program)]?.[code]?.conform || 0
  // Taux de réalisation : moyenne des lignes plafonnées à 100 % (les unités diffèrent d'un produit à l'autre)
  const achievement = (program: Program) => {
    const planned = program.lines.filter((l) => l.plannedQty > 0)
    if (!planned.length) return null
    return Math.round(planned.reduce((s, l) => s + Math.min(1, doneQty(program, l.productCode) / l.plannedQty), 0) / planned.length * 100)
  }
  const isPast = (program: Program) => programDate(program) <= todayISO()

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-adm-ink"><CalendarRange className="h-6 w-6 text-blue-700" />Programmes de production</h1>
          <p className="text-sm text-adm-muted">Planifier la production d’une journée : une date, des produits et les quantités prévues.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setRefresh((n) => n + 1)} className="inline-flex items-center gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-sm hover:bg-adm-head"><RefreshCw className="h-4 w-4" />Actualiser</button>
          <button onClick={resetForm} className="inline-flex items-center gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-sm hover:bg-adm-head">Nouveau programme</button>
        </div>
      </div>

      {message && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{message}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <section className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-adm-line pb-3">
          <h2 className="text-sm font-semibold text-blue-900">{editingDate ? "Modifier le programme" : "Créer un programme"}</h2>
          <div className="flex items-center gap-2">
            <label className="text-xs font-medium text-adm-muted">Date</label>
            <input type="date" value={date} onChange={(e) => { setDate(e.target.value); setEditingDate(null) }} className="rounded-lg border border-adm-line px-3 py-2 text-sm" />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm"><span className="text-adm-muted">Titre du programme (optionnel)</span><input className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Production du matin" /></label>
          <label className="text-sm"><span className="text-adm-muted">Notes (optionnel)</span><input className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Consignes, priorités..." /></label>
        </div>

        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-adm-muted">Produits planifiés</h3>
            <button type="button" onClick={addLine} className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100"><Plus className="h-4 w-4" />Ajouter un produit</button>
          </div>
          {lines.map((line, index) => (
            <div key={line.key} className="rounded-lg border border-adm-line bg-adm-head p-3">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-xs font-semibold uppercase text-adm-muted">Ligne {index + 1}</p>
                <button type="button" onClick={() => removeLine(line.key)} disabled={lines.length === 1} className="inline-flex items-center gap-1 rounded border border-red-200 bg-white px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" />Retirer</button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-sm lg:col-span-2"><span className="text-adm-muted">Produit</span><select className="mt-1 w-full rounded border border-adm-line bg-white px-2 py-2" value={line.productCode} onChange={(e) => chooseProduct(line.key, e.target.value)}><option value="">— Choisir —</option>{params.map((p) => <option key={p.code} value={p.code}>{p.name} ({p.code})</option>)}</select></label>
                <label className="text-sm"><span className="text-adm-muted">Quantité prévue</span><input type="number" min="0" className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={line.plannedQty} onChange={(e) => updateLine(line.key, { plannedQty: e.target.value })} /></label>
                <label className="text-sm"><span className="text-adm-muted">Poste (optionnel)</span><select className="mt-1 w-full rounded border border-adm-line bg-white px-2 py-2" value={line.shift} onChange={(e) => updateLine(line.key, { shift: e.target.value })}><option value="">— Tous postes —</option>{SHIFTS_DEFAULT.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
                <label className="text-sm lg:col-span-4"><span className="text-adm-muted">Observations (optionnel)</span><input className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={line.observations} onChange={(e) => updateLine(line.key, { observations: e.target.value })} /></label>
              </div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-adm-line pt-3">
          <p className="text-xs text-adm-muted">Un seul programme par date : enregistrer à nouveau remplace les lignes du programme existant.</p>
          <button type="button" onClick={save} disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}Enregistrer le programme</button>
        </div>
      </section>

      <section className="rounded-tile border border-adm-line bg-adm-tile overflow-hidden">
        <div className="flex items-center justify-between border-b border-adm-line px-4 py-3">
          <h2 className="text-sm font-semibold text-blue-900">Programmes enregistrés</h2>
          <span className="text-xs text-adm-muted">{programs.length} programme{programs.length > 1 ? "s" : ""}</span>
        </div>
        {loading ? <div className="p-8 text-center text-sm text-adm-muted">Chargement...</div> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-blue-50 text-left text-xs uppercase text-adm-ink/85"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Titre</th><th className="px-3 py-2 text-right">Produits</th><th className="px-3 py-2">Prévu → réalisé (registre)</th><th className="px-3 py-2 text-right">Réalisation</th><th className="px-3 py-2 text-right">Actions</th></tr></thead>
              <tbody className="divide-y divide-adm-line">
                {programs.map((program) => (
                  <tr key={program.id}>
                    <td className="px-3 py-3 font-medium capitalize">{dateFr(program.date)}</td>
                    <td className="px-3 py-3">{program.title || "—"}</td>
                    <td className="px-3 py-3 text-right">{program.lines.length}</td>
                    <td className="px-3 py-3 text-xs text-adm-muted">{program.lines.map((line) => <div key={line.id}>{line.productName} : {line.plannedQty.toLocaleString("fr-FR")} {line.unit}{isPast(program) && <> → <span className={doneQty(program, line.productCode) >= line.plannedQty ? "font-semibold text-green-700" : "font-semibold text-amber-700"}>{doneQty(program, line.productCode).toLocaleString("fr-FR")}</span></>}{line.shift ? <span className="text-adm-muted/70"> · {line.shift}</span> : null}</div>)}{!program.lines.length && "—"}</td>
                    <td className="px-3 py-3 text-right font-semibold">{(() => { const a = achievement(program); return isPast(program) && a !== null ? <span className={a >= 100 ? "text-green-700" : a >= 80 ? "text-amber-700" : "text-red-700"}>{a} %</span> : <span className="font-normal text-adm-muted/70">à venir</span> })()}</td>
                    <td className="px-3 py-3">
                      <div className="flex justify-end gap-2">
                        <button onClick={() => loadProgram(program)} className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100"><Pencil className="h-3.5 w-3.5" />Modifier</button>
                        <button onClick={() => remove(program)} className="inline-flex items-center gap-1 rounded border border-red-200 bg-white px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50"><Trash2 className="h-3.5 w-3.5" />Supprimer</button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!programs.length && <tr><td colSpan={6} className="px-4 py-8 text-center text-adm-muted">Aucun programme enregistré.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
