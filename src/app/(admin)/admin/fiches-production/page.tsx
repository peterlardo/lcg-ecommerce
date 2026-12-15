"use client"

/**
 * Fiche de production journalière : un rapport tiré du registre des lots (comme l'onglet « Fiche du jour »
 * du classeur Excel LCG). Les lots se saisissent uniquement dans le registre ; ici on complète seulement
 * les cases blanches (responsable, contrôle qualité, consommations, incidents), puis on imprime et on signe.
 */
import Link from "next/link"
import { useEffect, useMemo, useState } from "react"
import { ClipboardList, FileDown, Loader2, RefreshCw, Save } from "lucide-react"
import { exportProductionSheetPDF } from "@/lib/production-sheet-pdf"
import { SHIFTS_DEFAULT } from "@/lib/production-excel"

type Param = { name: string; code: string; unit: string; weightKg: number; dailyObjective: number }
type Entry = { id: string; productName: string; productCode: string; lotNumber: string; shift: string|null; machine: string|null; startTime: string|null; endTime: string|null; durationMinutes?: number|null; producedQty: number; rejectedQty: number; conformQty: number; rejectionRate?: number; unit: string; operator: string|null; qualityStatus: string|null; observations: string|null; isCancelled: boolean; stockLotId?: string|null }
type ByProduct = { code: string; name: string; unit: string; weightKg: number; objective: number; lots: number; produced: number; rejected: number; conform: number; rejectionRate: number; achievement?: number|null }

function todayISO(){ return new Date().toISOString().slice(0,10) }

export default function FichesProductionPage(){
  const [date,setDate]=useState(todayISO())
  const [loading,setLoading]=useState(true)
  const [saving,setSaving]=useState(false)
  const [error,setError]=useState<string|null>(null)
  const [message,setMessage]=useState<string|null>(null)
  const [sheetNumber,setSheetNumber]=useState("")
  const [dayLabel,setDayLabel]=useState("")
  const [manager,setManager]=useState("")
  const [qualityControl,setQualityControl]=useState("")
  const [emptyPackaging,setEmptyPackaging]=useState("")
  const [waterM3,setWaterM3]=useState("")
  const [electricityKwh,setElectricityKwh]=useState("")
  const [generatorLiters,setGeneratorLiters]=useState("")
  const [outageMinutes,setOutageMinutes]=useState("")
  const [machineDowntimeMinutes,setMachineDowntimeMinutes]=useState("")
  const [incidents,setIncidents]=useState("")
  const [entries,setEntries]=useState<Entry[]>([])
  const [byProduct,setByProduct]=useState<ByProduct[]>([])
  const [params,setParams]=useState<Param[]>([])
  const [totals,setTotals]=useState({lots:0,produced:0,rejected:0,conform:0})
  const [refresh,setRefresh]=useState(0)
  // Section 1 : "made" = produits fabriqués ce jour, "all" = tous, sinon le code d'un produit
  const [productFilter,setProductFilter]=useState("made")

  useEffect(() => {
    let active = true
    const run = async () => {
      setLoading(true); setError(null)
      try {
        const res = await fetch(`/api/production-fiche/${date}`, { cache: "no-store" })
        const data = await res.json()
        if(!res.ok) throw new Error(data.error||"Erreur de chargement")
        if(!active) return
        setSheetNumber(data.sheetNumber||""); setDayLabel(data.dayLabel||"")
        const s = data.sheet
        setManager(s?.manager||""); setQualityControl(s?.qualityControl||"")
        setEmptyPackaging(s?.emptyPackaging!=null?String(s.emptyPackaging):"")
        setWaterM3(s?.waterM3!=null?String(s.waterM3):"")
        setElectricityKwh(s?.electricityKwh!=null?String(s.electricityKwh):"")
        setGeneratorLiters(s?.generatorLiters!=null?String(s.generatorLiters):"")
        setOutageMinutes(s?.outageMinutes!=null?String(s.outageMinutes):"")
        setMachineDowntimeMinutes(s?.machineDowntimeMinutes!=null?String(s.machineDowntimeMinutes):"")
        setIncidents(s?.incidents||"")
        setEntries(Array.isArray(data.entries)?data.entries:[])
        setByProduct(Array.isArray(data.byProduct)?data.byProduct:[])
        setParams(Array.isArray(data.params)?data.params:[])
        setTotals(data.totals||{lots:0,produced:0,rejected:0,conform:0})
      } catch(e){ if(active) setError(e instanceof Error?e.message:"Erreur de chargement") }
      finally{ if(active) setLoading(false) }
    }
    void run()
    return () => { active = false }
  }, [date, refresh])

  // Postes travaillés : déduits des lots du registre (comme la formule de l'Excel), dans l'ordre Matin → Nuit.
  const shifts = useMemo(() => SHIFTS_DEFAULT.filter((s) => entries.some((e) => e.shift === s)).join("  "), [entries])

  const num = (v: string) => v === "" ? null : Number(v)
  const headerBody = () => ({ manager, qualityControl, shifts, emptyPackaging: num(emptyPackaging), waterM3: num(waterM3), electricityKwh: num(electricityKwh), generatorLiters: num(generatorLiters), outageMinutes: num(outageMinutes), machineDowntimeMinutes: num(machineDowntimeMinutes), incidents })

  const save = async () => {
    setSaving(true); setError(null); setMessage(null)
    try {
      const res = await fetch(`/api/production-fiche/${date}`, { method:"PUT", headers:{ "Content-Type":"application/json" }, body: JSON.stringify(headerBody()) })
      const data = await res.json().catch(()=>({}))
      if(!res.ok) throw new Error(data.error||"Erreur de sauvegarde")
      setMessage("Fiche enregistrée")
    } catch(e){ setError(e instanceof Error?e.message:"Erreur de sauvegarde") }
    finally{ setSaving(false) }
  }

  const exportPdf = () => {
    exportProductionSheetPDF({ date, sheetNumber, ...headerBody(), entries, byProduct }, params, dayLabel)
  }

  const pct = (part:number,total:number)=> total ? `${Math.round((part/total)*1000)/10} %` : ""
  const shownProducts = productFilter === "all" ? byProduct
    : productFilter === "made" ? byProduct.filter((r)=>r.lots>0)
    : byProduct.filter((r)=>r.code===productFilter)
  const totalWeight = byProduct.reduce((a,r)=>a + (r.conform * (r.weightKg||0)), 0)
  const notInStock = entries.filter((e)=>!e.isCancelled && e.conformQty>0 && e.qualityStatus==="Conforme" && !e.stockLotId)
  const frDate = new Intl.DateTimeFormat("fr-FR", { day:"2-digit", month:"2-digit", year:"numeric", timeZone:"UTC" }).format(new Date(`${date}T00:00:00Z`))
  const signers: [string, string][] = [["Le chef de production", manager], ["Le contrôleur qualité", qualityControl], ["Le magasinier (entrée en chambre froide)", ""], ["Visa du Directeur Général", ""]]

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-blue-900">LA CONGOLAISE DES GLAÇONS – LCG</p>
          <h1 className="text-2xl font-bold text-adm-ink">FICHE DE PRODUCTION JOURNALIÈRE</h1>
          <p className="text-sm text-adm-muted">Tirée du registre des lots — choisir la date, compléter les cases blanches, imprimer et faire signer.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={date} onChange={(e)=>setDate(e.target.value)} className="rounded-lg border border-adm-line px-3 py-2 text-sm" />
          <button onClick={()=>setRefresh(n=>n+1)} className="inline-flex items-center gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-sm hover:bg-adm-head"><RefreshCw className="h-4 w-4" />Actualiser</button>
          <button onClick={save} disabled={saving||loading} className="inline-flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-100 disabled:opacity-60">{saving?<Loader2 className="h-4 w-4 animate-spin"/>:<Save className="h-4 w-4" />}Enregistrer</button>
          <button onClick={exportPdf} disabled={loading} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"><FileDown className="h-4 w-4" />Exporter PDF</button>
        </div>
      </div>
      {message && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{message}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {loading ? <div className="rounded-tile border border-adm-line bg-adm-tile p-8 text-center text-sm text-adm-muted">Chargement...</div> : (
        <>
          <section className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-5 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="text-sm"><span className="text-adm-muted">Date de production</span><div className="mt-1 font-medium">{frDate}</div></div>
              <div className="text-sm"><span className="text-adm-muted">N° de fiche</span><div className="mt-1 font-semibold">{sheetNumber || "-"}</div></div>
              <div className="text-sm"><span className="text-adm-muted">Jour</span><div className="mt-1 font-medium">{dayLabel || "-"}</div></div>
              <label className="text-sm"><span className="text-adm-muted">Responsable</span><input className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={manager} onChange={(e)=>setManager(e.target.value)} /></label>
              <label className="text-sm"><span className="text-adm-muted">Contrôle qualité</span><input className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={qualityControl} onChange={(e)=>setQualityControl(e.target.value)} /></label>
              <div className="text-sm"><span className="text-adm-muted">Postes (d’après le registre)</span><div className="mt-1 font-medium">{shifts || "—"}</div></div>
            </div>
            {!entries.length && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                <span>Aucun lot enregistré à cette date dans le registre.</span>
                <Link href="/admin/registre-production" className="inline-flex items-center gap-1 font-medium text-blue-700 hover:underline"><ClipboardList className="h-4 w-4" />Saisir les lots dans le registre</Link>
              </div>
            )}
            {notInStock.length > 0 && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                {notInStock.length} lot(s) conforme(s) ne sont pas entrés en stock ({notInStock.map((e)=>e.lotNumber).join(", ")}) : leur produit n’est relié à aucun format vendu dans Paramètres production.
              </p>
            )}
          </section>

          <section className="rounded-tile border border-adm-line bg-adm-tile overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-adm-line">
              <h2 className="text-sm font-semibold text-blue-900">1. Production par produit</h2>
              <label className="flex items-center gap-2 text-sm">
                <span className="text-adm-muted">Afficher</span>
                <select value={productFilter} onChange={(e)=>setProductFilter(e.target.value)} className="rounded-lg border border-adm-line bg-white px-3 py-1.5 text-sm">
                  <option value="made">Produits fabriqués ce jour ({byProduct.filter((r)=>r.lots>0).length})</option>
                  <option value="all">Tous les produits ({byProduct.length})</option>
                  {byProduct.map((r)=>(<option key={r.code} value={r.code}>{r.name}{r.lots ? ` — ${r.lots} lot${r.lots>1?"s":""}` : ""}</option>))}
                </select>
              </label>
            </div>
            <div className="overflow-x-auto"><table className="w-full min-w-[860px] text-sm"><thead className="bg-blue-50 text-left text-xs uppercase text-adm-ink/85"><tr><th className="px-3 py-2">N°</th><th className="px-3 py-2">Produit</th><th className="px-3 py-2 text-right">Nb de lots</th><th className="px-3 py-2 text-right">Qté produite</th><th className="px-3 py-2 text-right">Rejeté</th><th className="px-3 py-2 text-right">Conforme</th><th className="px-3 py-2 text-right">Taux de rejet</th><th className="px-3 py-2 text-right">Objectif</th><th className="px-3 py-2 text-right">Réalisé</th><th className="px-3 py-2 text-right">Poids conforme (kg)</th></tr></thead>
              <tbody className="divide-y divide-adm-line">
                {!shownProducts.length && <tr><td colSpan={10} className="px-4 py-4 text-center text-adm-muted">{productFilter==="made" ? "Aucun produit fabriqué à cette date." : "Aucun produit."}</td></tr>}
                {shownProducts.map((r,i)=>{ const w=r.conform*(r.weightKg||0); return (<tr key={r.code}><td className="px-3 py-2">{i+1}</td><td className="px-3 py-2 font-medium">{r.name}</td><td className="px-3 py-2 text-right">{r.lots||""}</td><td className="px-3 py-2 text-right">{r.lots?r.produced:""}</td><td className="px-3 py-2 text-right text-red-700">{r.lots?r.rejected:""}</td><td className="px-3 py-2 text-right font-semibold text-green-700">{r.lots?r.conform:""}</td><td className="px-3 py-2 text-right">{pct(r.rejected,r.produced)}</td><td className="px-3 py-2 text-right">{r.objective||""}</td><td className="px-3 py-2 text-right">{r.objective && r.lots ? pct(r.conform, r.objective) : ""}</td><td className="px-3 py-2 text-right">{r.lots && w ? w.toLocaleString("fr-FR") : ""}</td></tr>) })}
                <tr className="bg-adm-head font-semibold"><td className="px-3 py-2"></td><td className="px-3 py-2">Total de la journée</td><td className="px-3 py-2 text-right">{totals.lots||"–"}</td><td className="px-3 py-2 text-right">{totals.produced||"–"}</td><td className="px-3 py-2 text-right text-red-700">{totals.rejected||"–"}</td><td className="px-3 py-2 text-right text-green-700">{totals.conform||"–"}</td><td className="px-3 py-2 text-right">{pct(totals.rejected,totals.produced)}</td><td className="px-3 py-2"></td><td className="px-3 py-2"></td><td className="px-3 py-2 text-right">{totalWeight?totalWeight.toLocaleString("fr-FR"):"–"}</td></tr>
              </tbody></table></div>
          </section>

          <section className="rounded-tile border border-adm-line bg-adm-tile overflow-hidden">
            <div className="px-4 py-3 border-b border-adm-line"><h2 className="text-sm font-semibold text-blue-900">2. Détail des lots de la journée</h2></div>
            <div className="overflow-x-auto"><table className="w-full min-w-[1040px] text-xs sm:text-sm"><thead className="bg-blue-50 text-left uppercase text-adm-ink/85"><tr><th className="px-2 py-2">N°</th><th className="px-2 py-2">N° de lot</th><th className="px-2 py-2">Produit</th><th className="px-2 py-2">Poste</th><th className="px-2 py-2">Début</th><th className="px-2 py-2">Fin</th><th className="px-2 py-2">Ligne</th><th className="px-2 py-2 text-right">Qté produite</th><th className="px-2 py-2 text-right">Rejeté</th><th className="px-2 py-2 text-right">Conforme</th><th className="px-2 py-2">Contrôle qualité</th><th className="px-2 py-2">Stock</th></tr></thead>
              <tbody className="divide-y divide-adm-line">
                {entries.map((e,i)=>(<tr key={e.id} className={e.isCancelled?"bg-red-50/40":""}><td className="px-2 py-2">{i+1}</td><td className="px-2 py-2 font-mono text-xs font-semibold whitespace-nowrap">{e.lotNumber}{e.isCancelled && <span className="ml-1 rounded bg-red-100 px-1 text-[10px] font-bold text-red-700">ANNULÉ</span>}</td><td className="px-2 py-2">{e.productName}</td><td className="px-2 py-2">{e.shift||""}</td><td className="px-2 py-2">{e.startTime||""}</td><td className="px-2 py-2">{e.endTime||""}</td><td className="px-2 py-2">{e.machine||""}</td><td className="px-2 py-2 text-right">{e.producedQty}</td><td className="px-2 py-2 text-right">{e.rejectedQty}</td><td className="px-2 py-2 text-right font-semibold text-green-700">{e.conformQty}</td><td className="px-2 py-2">{e.qualityStatus||""}</td><td className="px-2 py-2">{e.stockLotId ? <span className="rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-bold text-green-700">EN STOCK</span> : ""}</td></tr>))}
                {!entries.length && <tr><td colSpan={12} className="px-4 py-6 text-center text-adm-muted">Aucun lot enregistré pour cette date.</td></tr>}
              </tbody></table></div>
          </section>

          <section className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-5 space-y-4">
            <h2 className="text-sm font-semibold text-blue-900">3. Consommations et arrêts de la journée</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm"><span className="text-adm-muted">Sachets / sacs vides utilisés</span><input type="number" min="0" className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={emptyPackaging} onChange={(e)=>setEmptyPackaging(e.target.value)} /></label>
              <label className="text-sm"><span className="text-adm-muted">Eau consommée (m³)</span><input type="number" min="0" step="0.01" className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={waterM3} onChange={(e)=>setWaterM3(e.target.value)} /></label>
              <label className="text-sm"><span className="text-adm-muted">Électricité (kWh, compteur)</span><input type="number" min="0" step="0.01" className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={electricityKwh} onChange={(e)=>setElectricityKwh(e.target.value)} /></label>
              <label className="text-sm"><span className="text-adm-muted">Gasoil groupe électrogène (litres)</span><input type="number" min="0" step="0.01" className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={generatorLiters} onChange={(e)=>setGeneratorLiters(e.target.value)} /></label>
              <label className="text-sm"><span className="text-adm-muted">Durée des coupures de courant (minutes)</span><input type="number" min="0" className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={outageMinutes} onChange={(e)=>setOutageMinutes(e.target.value)} /></label>
              <label className="text-sm"><span className="text-adm-muted">Durée des pannes machines (minutes)</span><input type="number" min="0" className="mt-1 w-full rounded border border-adm-line px-2 py-2" value={machineDowntimeMinutes} onChange={(e)=>setMachineDowntimeMinutes(e.target.value)} /></label>
            </div>
          </section>

          <section className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-5 space-y-3">
            <h2 className="text-sm font-semibold text-blue-900">4. Incidents, lots non conformes et mesures prises</h2>
            <textarea className="w-full min-h-[120px] rounded border border-adm-line px-3 py-2 text-sm" value={incidents} onChange={(e)=>setIncidents(e.target.value)} placeholder="Décrivez les incidents, lots non conformes et mesures prises..." />
          </section>

          <section className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-5 space-y-3">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {signers.map(([role, name])=>(<div key={role} className="rounded border border-adm-line p-3 text-sm text-adm-ink/85"><p className="font-medium">{role}</p><p className="mt-3 text-xs text-adm-muted">Nom : {name}</p><p className="mt-4 text-xs text-adm-muted">Signature :</p></div>))}
            </div>
            <p className="text-xs italic text-adm-muted">Remplir et signer la fiche à la fin de chaque journée, puis la classer avec les bons d’entrée en chambre froide. Les quantités conformes doivent correspondre aux entrées notées sur la fiche de stock de la chambre froide.</p>
          </section>
        </>
      )}
    </div>
  )
}
