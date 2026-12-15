"use client"

import { useEffect, useMemo, useState } from "react"
import { Ban, FileDown, Loader2, Plus, RefreshCw, Save, Trash2 } from "lucide-react"
import { exportRegistreProductionPDF } from "@/lib/production-registre-pdf"

type Param = { id: string; name: string; code: string; unit: string; weightKg: number; dailyObjective: number; variantId?: string | null }
type Entry = {
  id: string; date: string; shift: string | null; productName: string; productCode: string; lotNumber: string;
  startTime: string | null; endTime: string | null; durationMinutes: number | null; machine: string | null;
  producedQty: number; rejectedQty: number; conformQty: number; rejectionRate: number; unit: string;
  operator: string | null; qualityStatus: string | null; observations: string | null; isCancelled: boolean; sortOrder: number;
  stockLotId?: string | null
}
type StockPosting = { stocked: boolean; lotNumber?: string; reason?: string }

function stockNote(lot: string, s?: StockPosting) {
  if (!s) return ""
  return s.stocked ? ` — entré en stock au Comptoir LCG (lot ${lot})` : ` — pas d’entrée en stock : ${s.reason}`
}

const SHIFTS = ["Matin", "Après-midi", "Nuit"]
const MACHINES = ["Machine 1", "Machine 2", "Machine à blocs", "Ensacheuse"]
const QUALITY = ["Conforme", "Non conforme", "À contrôler"]

function todayISO() { return new Date().toISOString().slice(0, 10) }
function minutesBetween(s?: string|null, e?: string|null){ if(!s||!e) return null; const [sh,sm]=s.split(":").map(Number); const [eh,em]=e.split(":").map(Number); if([sh,sm,eh,em].some(Number.isNaN)) return null; let d=eh*60+em-(sh*60+sm); if(d<0) d+=1440; return d }
function fmtDur(m?: number|null){ if(m==null) return ""; const h=Math.floor(m/60), mm=m%60; return `${h}:${String(mm).padStart(2,"0")}` }
function monthLabel(iso:string){ const d=new Date(`${iso.slice(0,7)}-01T00:00:00Z`); const s=new Intl.DateTimeFormat("fr-FR",{month:"long",year:"numeric",timeZone:"UTC"}).format(d); return s.charAt(0).toUpperCase()+s.slice(1) }

export default function RegistreProductionPage() {
  const [date, setDate] = useState(todayISO())
  const [params, setParams] = useState<Param[]>([])
  const [entries, setEntries] = useState<Entry[]>([])
  const [loading, setLoading] = useState(true)
  const [savingId, setSavingId] = useState<string|null>(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string|null>(null)
  const [message, setMessage] = useState<string|null>(null)
  const [refresh, setRefresh] = useState(0)
  const [form, setForm] = useState({ productCode: "", shift: SHIFTS[0], machine: MACHINES[0], startTime: "", endTime: "", producedQty: 0, rejectedQty: 0, unit: "Kg", operator: "", qualityStatus: QUALITY[0], observations: "" })

  useEffect(() => {
    let active = true
    const run = async () => {
      setLoading(true); setError(null)
      try {
        const [pRes, rRes] = await Promise.all([
          fetch("/api/production-params", { cache: "no-store" }),
          fetch(`/api/production-registre?date=${date}`, { cache: "no-store" }),
        ])
        const p = await pRes.json(); const r = await rRes.json()
        if(!pRes.ok) throw new Error(p.error||"Erreur paramètres")
        if(!rRes.ok) throw new Error(r.error||"Erreur registre")
        if(!active) return
        const plist = Array.isArray(p.params)?p.params:[]
        setParams(plist); setEntries(Array.isArray(r.entries)?r.entries:[])
        setForm((f)=> f.productCode || !plist[0] ? f : ({ ...f, productCode: plist[0].code, unit: plist[0].unit }))
      } catch(e){ if(active) setError(e instanceof Error?e.message:"Erreur de chargement") }
      finally { if(active) setLoading(false) }
    }
    void run()
    return () => { active = false }
  }, [date, refresh])

  const selectedParam = params.find(p=>p.code===form.productCode)
  const formUnit = selectedParam?.unit || form.unit

  const conformPreview = Math.max(0, (Number(form.producedQty)||0) - (Number(form.rejectedQty)||0))
  const durPreview = minutesBetween(form.startTime, form.endTime)

  const create = async () => {
    setCreating(true); setError(null); setMessage(null)
    try {
      const res = await fetch("/api/production-registre", { method:"POST", headers:{ "Content-Type":"application/json" }, body: JSON.stringify({ date, ...form, unit: formUnit }) })
      const data = await res.json().catch(()=>({}))
      if(!res.ok) throw new Error(data.error||"Erreur de création")
      setMessage(`Lot ${data.entry?.lotNumber || ""} ajouté au registre${stockNote(data.entry?.lotNumber || "", data.stock)}`)
      setForm((f)=>({ ...f, startTime:"", endTime:"", producedQty:0, rejectedQty:0, operator:"", observations:"", qualityStatus: QUALITY[0] }))
      setRefresh(n=>n+1)
    } catch(e){ setError(e instanceof Error?e.message:"Erreur de création") }
    finally { setCreating(false) }
  }

  const saveEntry = async (e: Entry) => {
    setSavingId(e.id); setError(null); setMessage(null)
    try {
      const res = await fetch(`/api/production-registre/${e.id}`, { method:"PUT", headers:{ "Content-Type":"application/json" }, body: JSON.stringify(e) })
      const data = await res.json().catch(()=>({}))
      if(!res.ok) throw new Error(data.error||"Erreur de sauvegarde")
      setEntries(prev=>prev.map(x=>x.id===e.id?data.entry:x))
      setMessage(`Lot ${e.lotNumber} mis à jour${!e.stockLotId && data.entry?.stockLotId ? stockNote(e.lotNumber, data.stock) : ""}`)
    } catch(err){ setError(err instanceof Error?err.message:"Erreur de sauvegarde") }
    finally { setSavingId(null) }
  }

  const cancelEntry = async (e: Entry) => {
    const obs = (e.observations||"").toUpperCase().includes("ANNUL") ? e.observations : `ANNULÉ${e.observations?` - ${e.observations}`:""}`
    await saveEntry({ ...e, producedQty:0, rejectedQty:0, conformQty:0, isCancelled:true, observations: obs, qualityStatus: "Non conforme" })
  }

  const deleteEntry = async (e: Entry) => {
    const stockLine = e.stockLotId ? `\n\nCe lot est entré en stock : ${e.conformQty} ${e.unit} seront retirés du stock du Comptoir LCG.` : ""
    if (!window.confirm(`Supprimer définitivement le lot ${e.lotNumber} (${e.productName}) du registre ?${stockLine}\n\nCette action ne peut pas être annulée.`)) return
    setSavingId(e.id); setError(null); setMessage(null)
    try {
      const res = await fetch(`/api/production-registre/${e.id}`, { method: "DELETE" })
      const data = await res.json().catch(()=>({}))
      if(!res.ok) throw new Error(data.error||"Erreur de suppression")
      setEntries(prev=>prev.filter(x=>x.id!==e.id))
      setMessage(`Lot ${e.lotNumber} supprimé${data.unstocked ? ` — ${data.unstocked} ${e.unit} retirés du stock` : ""}`)
    } catch(err){ setError(err instanceof Error?err.message:"Erreur de suppression") }
    finally { setSavingId(null) }
  }

  const updateLocal = (id:string, patch: Partial<Entry>) => setEntries(prev=>prev.map(e=>e.id===id?{...e,...patch, conformQty: Math.max(0,(Number(patch.producedQty ?? e.producedQty)||0)-(Number(patch.rejectedQty ?? e.rejectedQty)||0))}:e))
  const totals = useMemo(()=>entries.reduce((a,e)=>({lots:a.lots+1,produced:a.produced+e.producedQty,rejected:a.rejected+e.rejectedQty,conform:a.conform+e.conformQty}),{lots:0,produced:0,rejected:0,conform:0}),[entries])
  const rejectionRate = totals.produced ? `${Math.round((totals.rejected/totals.produced)*1000)/10} %` : "–"
  const linesToCheck = entries.filter((e)=>!e.isCancelled && (e.qualityStatus==="À contrôler" || e.qualityStatus==="Non conforme" || e.rejectedQty>0)).length
  const exportPdf = () => exportRegistreProductionPDF({ date, entries: entries.map((e)=>({ date, shift:e.shift, productName:e.productName, productCode:e.productCode, lotNumber:e.lotNumber, startTime:e.startTime, endTime:e.endTime, durationMinutes: minutesBetween(e.startTime,e.endTime) ?? e.durationMinutes, machine:e.machine, producedQty:e.producedQty, rejectedQty:e.rejectedQty, conformQty:Math.max(0,e.producedQty-e.rejectedQty), rejectionRate:e.producedQty?Math.round((e.rejectedQty/e.producedQty)*1000)/10:0, unit:e.unit, operator:e.operator, qualityStatus:e.qualityStatus, observations:e.observations, isCancelled:e.isCancelled })) })

  const frDate = new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`))

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-blue-900">LA CONGOLAISE DES GLAÇONS – LCG</p>
          <h1 className="text-2xl font-bold text-adm-ink">REGISTRE DES LOTS DE PRODUCTION</h1>
          <p className="text-sm text-adm-muted">Une ligne par lot fabriqué — le numéro de lot se crée tout seul</p>
        </div>
        <div className="flex items-center gap-2">
          <input type="date" value={date} onChange={(e)=>setDate(e.target.value)} className="rounded-lg border border-adm-line px-3 py-2 text-sm" />
          <button onClick={()=>setRefresh(n=>n+1)} className="inline-flex items-center gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-sm hover:bg-adm-head"><RefreshCw className="h-4 w-4" />Actualiser</button>
          <button onClick={exportPdf} disabled={loading} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"><FileDown className="h-4 w-4" />Exporter PDF</button>
        </div>
      </div>
      {message && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{message}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

      <section className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <div><span className="text-adm-muted">Mois : </span><span className="font-medium">{monthLabel(date)}</span></div>
          <div><span className="text-adm-muted">Date sélectionnée : </span><span className="font-medium">{frDate}</span></div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-lg border border-adm-line bg-adm-head p-3"><div className="text-xs text-adm-muted">Lots enregistrés</div><div className="text-lg font-semibold">{totals.lots || "0"}</div></div>
          <div className="rounded-lg border border-adm-line bg-adm-head p-3"><div className="text-xs text-adm-muted">Quantité produite</div><div className="text-lg font-semibold">{totals.produced || "–"}</div></div>
          <div className="rounded-lg border border-adm-line bg-adm-head p-3"><div className="text-xs text-adm-muted">Quantité rejetée</div><div className="text-lg font-semibold text-red-700">{totals.rejected || "–"}</div></div>
          <div className="rounded-lg border border-adm-line bg-adm-head p-3"><div className="text-xs text-adm-muted">Taux de rejet</div><div className="text-lg font-semibold">{rejectionRate}</div></div>
          <div className="rounded-lg border border-adm-line bg-adm-head p-3"><div className="text-xs text-adm-muted">Lignes à vérifier</div><div className="text-lg font-semibold text-amber-700">{linesToCheck}</div></div>
        </div>
        <p className="text-xs text-adm-muted">Saisir la date, le poste, le produit, les heures, la machine, les quantités, l’opérateur et le contrôle qualité. Le N° de lot (D), la durée (G), la quantité conforme (K), le taux de rejet (L) et l’unité (M) se calculent seuls. Une heure de fin plus petite que l’heure de début est comptée sur le lendemain (poste de nuit).</p>
      </section>

      <section className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-5 space-y-4">
        <h2 className="text-sm font-semibold text-blue-900">Nouveau lot (registre)</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm"><span className="text-adm-muted">Produit</span>
            <select className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={form.productCode} onChange={(e)=>{ const c=e.target.value; const p=params.find(x=>x.code===c); setForm({...form, productCode:c, unit:p?.unit||form.unit}) }}>
              <option value="">-- Choisir --</option>
              {params.map(p=><option key={p.code} value={p.code}>{p.name} ({p.code})</option>)}
            </select>
          </label>
          <label className="text-sm"><span className="text-adm-muted">Poste</span><select className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={form.shift} onChange={(e)=>setForm({...form, shift:e.target.value})}>{SHIFTS.map(s=><option key={s}>{s}</option>)}</select></label>
          <label className="text-sm"><span className="text-adm-muted">Ligne / machine</span><select className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={form.machine} onChange={(e)=>setForm({...form, machine:e.target.value})}>{MACHINES.map(m=><option key={m}>{m}</option>)}</select></label>
          <label className="text-sm"><span className="text-adm-muted">Contrôle qualité</span><select className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={form.qualityStatus} onChange={(e)=>setForm({...form, qualityStatus:e.target.value})}>{QUALITY.map(q=><option key={q}>{q}</option>)}</select></label>
          <label className="text-sm"><span className="text-adm-muted">Heure début</span><input type="time" className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={form.startTime} onChange={(e)=>setForm({...form, startTime:e.target.value})} /></label>
          <label className="text-sm"><span className="text-adm-muted">Heure fin</span><input type="time" className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={form.endTime} onChange={(e)=>setForm({...form, endTime:e.target.value})} /></label>
          <label className="text-sm"><span className="text-adm-muted">Qté produite</span><input type="number" className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={form.producedQty} onChange={(e)=>setForm({...form, producedQty:Number(e.target.value)})} /></label>
          <label className="text-sm"><span className="text-adm-muted">Qté rejetée</span><input type="number" className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={form.rejectedQty} onChange={(e)=>setForm({...form, rejectedQty:Number(e.target.value)})} /></label>
          <label className="text-sm"><span className="text-adm-muted">Opérateur</span><input className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={form.operator} onChange={(e)=>setForm({...form, operator:e.target.value})} /></label>
          <label className="text-sm"><span className="text-adm-muted">Unité</span><input className="mt-1 w-full rounded border border-adm-line bg-adm-head px-2 py-2 text-adm-muted" value={formUnit} readOnly /></label>
          <label className="text-sm lg:col-span-2"><span className="text-adm-muted">Observations</span><input className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={form.observations} onChange={(e)=>setForm({...form, observations:e.target.value})} /></label>
        </div>
        {selectedParam && !selectedParam.variantId && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">« {selectedParam.name} » n’est relié à aucun format vendu : le lot sera inscrit au registre mais n’entrera pas en stock. Reliez-le dans Paramètres production.</p>
        )}
        {selectedParam?.variantId && (
          <p className="text-xs text-adm-muted">Si le contrôle qualité est « Conforme », la quantité conforme entre automatiquement en stock au Comptoir LCG, sous le même numéro de lot.</p>
        )}
        <div className="flex flex-wrap items-center gap-4 text-sm text-adm-muted">
          <span>N° de lot (auto): <strong>L-AAMMJJ-CODE-NN</strong></span>
          <span>Durée: <strong>{fmtDur(durPreview) || "–"}</strong></span>
          <span>Qté conforme: <strong className="text-green-700">{conformPreview}</strong></span>
          <span>Taux de rejet: <strong className={form.producedQty>0 && form.rejectedQty/form.producedQty>0.05?"text-red-700":""}>{form.producedQty>0?`${Math.round((form.rejectedQty/form.producedQty)*1000)/10} %`:"0 %"}</strong></span>
        </div>
        <button onClick={create} disabled={creating || !form.productCode} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60">
          {creating?<Loader2 className="h-4 w-4 animate-spin"/>:<Plus className="h-4 w-4" />}Ajouter au registre
        </button>
      </section>

      <section className="rounded-tile border border-adm-line bg-adm-tile overflow-hidden">
        <div className="flex items-center justify-between border-b border-adm-line px-4 py-3">
          <h2 className="text-sm font-semibold text-blue-900">Lots du {frDate} ({entries.length})</h2>
          <div className="text-xs text-adm-muted">Produit: {totals.produced} · Rejeté: {totals.rejected} · Conforme: {totals.conform}</div>
        </div>
        {loading ? <div className="p-8 text-center text-sm text-adm-muted">Chargement...</div> : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1250px] text-xs sm:text-sm">
              <thead className="bg-blue-50 text-left uppercase text-adm-ink/85"><tr><th className="px-2 py-2">Date</th><th className="px-2 py-2">Poste</th><th className="px-2 py-2">Produit</th><th className="px-2 py-2">N° de lot (auto)</th><th className="px-2 py-2">Heure début</th><th className="px-2 py-2">Heure fin</th><th className="px-2 py-2">Durée</th><th className="px-2 py-2">Ligne / machine</th><th className="px-2 py-2 text-right">Qté produite</th><th className="px-2 py-2 text-right">Qté rejetée</th><th className="px-2 py-2 text-right">Qté conforme</th><th className="px-2 py-2 text-right">Taux de rejet</th><th className="px-2 py-2">Unité</th><th className="px-2 py-2">Opérateur</th><th className="px-2 py-2">Contrôle qualité</th><th className="px-2 py-2">Observations</th><th className="px-2 py-2">Actions</th></tr></thead>
              <tbody className="divide-y divide-adm-line">
                {entries.map((e)=> {
                  const dur = minutesBetween(e.startTime, e.endTime) ?? e.durationMinutes
                  const conform = Math.max(0, e.producedQty - e.rejectedQty)
                  const rate = e.producedQty ? `${Math.round((e.rejectedQty / e.producedQty) * 1000) / 10} %` : ""
                  // Lot entré en stock : quantités, qualité et annulation figées (correction par ajustement de stock)
                  const locked = !!e.stockLotId
                  return (
                  <tr key={e.id} className={e.isCancelled?"bg-red-50/40":""}>
                    <td className="px-2 py-2 whitespace-nowrap">{frDate}</td>
                    <td className="px-2 py-2"><select className="rounded border border-adm-line px-1 py-1" value={e.shift||""} onChange={(ev)=>updateLocal(e.id,{shift:ev.target.value})}>{SHIFTS.map(s=><option key={s}>{s}</option>)}</select></td>
                    <td className="px-2 py-2 whitespace-nowrap">{e.productName} <span className="text-adm-muted/70">({e.productCode})</span></td>
                    <td className="px-2 py-2 font-mono text-xs font-semibold whitespace-nowrap">{e.lotNumber}{e.isCancelled && <span className="ml-1 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700">ANNULÉ</span>}{locked && <span title="Quantité conforme entrée en stock au Comptoir LCG" className="ml-1 rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-bold text-green-700">EN STOCK</span>}</td>
                    <td className="px-2 py-2"><input type="time" className="w-24 rounded border border-adm-line px-1 py-1" value={e.startTime||""} onChange={(ev)=>updateLocal(e.id,{startTime:ev.target.value})} /></td>
                    <td className="px-2 py-2"><input type="time" className="w-24 rounded border border-adm-line px-1 py-1" value={e.endTime||""} onChange={(ev)=>updateLocal(e.id,{endTime:ev.target.value})} /></td>
                    <td className="px-2 py-2">{fmtDur(dur) || ""}</td>
                    <td className="px-2 py-2"><select className="rounded border border-adm-line px-1 py-1" value={e.machine||""} onChange={(ev)=>updateLocal(e.id,{machine:ev.target.value})}>{MACHINES.map(m=><option key={m}>{m}</option>)}</select></td>
                    <td className="px-2 py-2 text-right"><input type="number" disabled={locked} className="w-20 rounded border border-adm-line px-1 py-1 text-right disabled:bg-adm-head" value={e.producedQty} onChange={(ev)=>updateLocal(e.id,{producedQty:Number(ev.target.value)})} /></td>
                    <td className="px-2 py-2 text-right"><input type="number" disabled={locked} className="w-20 rounded border border-adm-line px-1 py-1 text-right disabled:bg-adm-head" value={e.rejectedQty} onChange={(ev)=>updateLocal(e.id,{rejectedQty:Number(ev.target.value)})} /></td>
                    <td className="px-2 py-2 text-right font-semibold text-green-700">{conform}</td>
                    <td className="px-2 py-2 text-right">{rate}</td>
                    <td className="px-2 py-2">{e.unit}</td>
                    <td className="px-2 py-2"><input className="w-28 rounded border border-adm-line px-1 py-1" value={e.operator||""} onChange={(ev)=>updateLocal(e.id,{operator:ev.target.value})} /></td>
                    <td className="px-2 py-2"><select disabled={locked} className="rounded border border-adm-line px-1 py-1 disabled:bg-adm-head" value={e.qualityStatus||""} onChange={(ev)=>updateLocal(e.id,{qualityStatus:ev.target.value})}>{QUALITY.map(q=><option key={q}>{q}</option>)}</select></td>
                    <td className="px-2 py-2"><input className="w-44 rounded border border-adm-line px-1 py-1" value={e.observations||""} onChange={(ev)=>updateLocal(e.id,{observations:ev.target.value})} /></td>
                    <td className="px-2 py-2 whitespace-nowrap"><div className="flex items-center gap-1"><button onClick={()=>saveEntry(e)} disabled={savingId===e.id} title="Enregistrer" className="rounded p-1.5 text-blue-700 hover:bg-blue-50 disabled:opacity-50">{savingId===e.id?<Loader2 className="h-4 w-4 animate-spin"/>:<Save className="h-4 w-4" />}</button><button onClick={()=>cancelEntry(e)} disabled={savingId===e.id || e.isCancelled || locked} title={locked ? "Lot déjà en stock : faire un ajustement sur la page Stock" : "Annuler le lot (qtés 0 + ANNULÉ)"} className="rounded p-1.5 text-red-700 hover:bg-red-50 disabled:opacity-40"><Ban className="h-4 w-4" /></button><button onClick={()=>deleteEntry(e)} disabled={savingId===e.id} title="Supprimer le lot" aria-label={`Supprimer le lot ${e.lotNumber}`} className="rounded p-1.5 text-red-700 hover:bg-red-50 disabled:opacity-40"><Trash2 className="h-4 w-4" /></button></div></td>
                  </tr>
                )})}
                {!entries.length && <tr><td colSpan={17} className="px-4 py-8 text-center text-adm-muted">Aucun lot enregistré pour cette date. Ajoutez une ligne au registre.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}