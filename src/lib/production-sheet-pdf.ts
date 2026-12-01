/* eslint-disable @typescript-eslint/no-explicit-any */
import jsPDF from "jspdf"
import autoTable from "jspdf-autotable"
import { LOGO_BADGE_BASE64 } from "./logo-badge-base64"
import { drawCoverPage } from "./pdf-cover"

export interface ProductionSheetLineView {
  lotNumber?: string | null
  productName: string
  productCode: string
  shift: string | null
  machine: string | null
  startTime: string | null
  endTime: string | null
  durationMinutes?: number | null
  producedQty: number
  rejectedQty: number
  conformQty: number
  rejectionRate?: number | null
  unit: string
  operator: string | null
  qualityStatus: string | null
  notes?: string | null
  observations?: string | null
  isCancelled?: boolean
}

export interface ProductionSheetView {
  date: string
  sheetNumber: string
  manager: string | null
  qualityControl: string | null
  shifts: string | null
  emptyPackaging: number | null
  waterM3: number | null
  electricityKwh: number | null
  generatorLiters: number | null
  outageMinutes: number | null
  machineDowntimeMinutes: number | null
  incidents: string | null
  entries?: ProductionSheetLineView[]
  lines?: ProductionSheetLineView[]
  byProduct?: { code: string; name: string; unit: string; weightKg: number; objective: number; lots: number; produced: number; rejected: number; conform: number; conformWeight?: number; rejectionRate: number; achievement?: number | null }[]
}

export interface ProductionParamView {
  name: string
  code: string
  unit: string
  weightKg: number
  dailyObjective: number
}

const COMPANY_LINES = [
  "LA CONGOLAISE DES GLAÇONS – LCG",
  "Société à responsabilité limitée au capital de 1.000.000 FCFA",
  "Siège social : 97 Rue Ewo, Ouenzé, Brazzaville — République du Congo",
  "RCCM : CG-BZV-01-2025-B12-00-146   |   NIU : M250000007225623   |   Tél. : 06 739 49 49 / 05 607 91 91",
]

const COVER_COMPANY = {
  name: "LCG - La Congolaise des Glacons",
  address: "97 Rue EWO, Ouenzé — Brazzaville, République du Congo",
  phone: "+242 06 739 49 49 · +242 05 607 91 91",
  email: "contact@lcg.cg",
  website: "https://lcg.cg",
}

function fmtDate(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(iso))
}
function dayLabel(iso: string): string {
  const s = new Intl.DateTimeFormat("fr-FR", { weekday: "long", timeZone: "UTC" }).format(new Date(iso))
  return s.charAt(0).toUpperCase() + s.slice(1)
}
function pct(part: number, total: number): string {
  if (!total) return ""
  return `${Math.round((part / total) * 1000) / 10} %`
}
function asText(v: number | null | undefined): string {
  return v == null ? "" : String(Number(v))
}
function asWeight(kg: number): string {
  return kg ? `${Number(kg.toLocaleString("fr-FR"))} kg` : ""
}
function sectionTitle(doc: jsPDF, y: number, title: string): number {
  doc.setFontSize(10)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text(title, 14, y)
  return y + 4
}

export function exportProductionSheetPDF(sheet: ProductionSheetView, params: ProductionParamView[], dayLabelText: string) {
  const lines = (sheet.entries ?? sheet.lines ?? []) as ProductionSheetLineView[]
  const doc = new jsPDF("p", "mm", "a4")
  const w = 210
  doc.setProperties({ title: sheet.sheetNumber, author: "LCG", creator: "LCG - Fiche de production journalière" })

  drawCoverPage(doc, {
    title: "Fiche de production du jour",
    subtitle: sheet.sheetNumber,
    meta: `${fmtDate(sheet.date)} · ${dayLabelText || dayLabel(sheet.date)}`,
    company: COVER_COMPANY,
  })
  doc.addPage()

  try { doc.addImage(LOGO_BADGE_BASE64, "PNG", 12, 8, 13, 13) } catch { /* logo optionnel */ }
  doc.setFontSize(13); doc.setFont("helvetica", "bold"); doc.setTextColor(31, 79, 163)
  doc.text(COMPANY_LINES[0], 30, 14)
  doc.setFontSize(7.5); doc.setFont("helvetica", "normal"); doc.setTextColor(90, 90, 90)
  doc.text(COMPANY_LINES[1], 30, 18); doc.text(COMPANY_LINES[2], 30, 21.5); doc.text(COMPANY_LINES[3], 30, 25)
  doc.setDrawColor(31, 79, 163); doc.setLineWidth(0.5); doc.line(12, 27, w - 12, 27)

  let y = 35
  doc.setFontSize(12); doc.setFont("helvetica", "bold"); doc.setTextColor(20, 20, 20)
  doc.text("FICHE DE PRODUCTION JOURNALIÈRE", w / 2, y, { align: "center" }); y += 5
  doc.setFontSize(8); doc.setFont("helvetica", "italic"); doc.setTextColor(90, 90, 90)
  doc.text("Tirée du registre des lots — choisir la date, compléter les cases blanches, imprimer et faire signer", w / 2, y, { align: "center" }); y += 7

  const dLabel = dayLabelText || dayLabel(sheet.date)
  const infoBody = [
    ["Date de production :", fmtDate(sheet.date), "N° de fiche :", sheet.sheetNumber || "-", "Jour :", dLabel || "-"],
    ["Responsable :", sheet.manager || "-", "Contrôle qualité :", sheet.qualityControl || "-", "Postes :", sheet.shifts || "Matin / Après-midi / Nuit"],
  ]
  autoTable(doc, {
    startY: y,
    body: infoBody,
    theme: "grid",
    styles: { fontSize: 8, cellPadding: 1.8, lineColor: [200, 200, 200], textColor: [30, 30, 30] },
    columnStyles: {
      0: { fontStyle: "bold", cellWidth: 31, fillColor: [245, 247, 250] },
      2: { fontStyle: "bold", cellWidth: 28, fillColor: [245, 247, 250] },
      4: { fontStyle: "bold", cellWidth: 15, fillColor: [245, 247, 250] },
    },
    margin: { left: 14, right: 14 },
  })
  y = (doc as any).lastAutoTable.finalY + 7

  y = sectionTitle(doc, y, "1. Production par produit"); y += 2
  const byProduct = sheet.byProduct && sheet.byProduct.length
    ? sheet.byProduct
    : (() => {
        const m = new Map<string, any>()
        for (const p of params) m.set(p.code, { code: p.code, name: p.name, unit: p.unit, weightKg: p.weightKg, objective: p.dailyObjective, lots: 0, produced: 0, rejected: 0, conform: 0, conformWeight: 0 })
        for (const l of lines) {
          const k = l.productCode || "?"
          const e = m.get(k) || { code: k, name: l.productName, unit: l.unit, weightKg: 0, objective: 0, lots: 0, produced: 0, rejected: 0, conform: 0, conformWeight: 0 }
          e.lots++; e.produced += l.producedQty; e.rejected += l.rejectedQty; e.conform += l.conformQty
          e.conformWeight = (e.conformWeight || 0) + l.conformQty * (e.weightKg || 0)
          m.set(k, e)
        }
        return Array.from(m.values()).map((e) => ({ ...e, rejectionRate: e.produced ? Math.round((e.rejected/e.produced)*1000)/10 : 0, achievement: e.objective ? Math.round((e.conform/e.objective)*1000)/10 : null }))
      })()
  const rows1 = byProduct.map((e, i) => [
    String(i + 1),
    e.name,
    e.lots ? String(e.lots) : "",
    e.produced ? String(e.produced) : "",
    e.rejected ? String(e.rejected) : "",
    e.conform ? String(e.conform) : "",
    pct(e.rejected, e.produced),
    String(e.objective || ""),
    e.objective && e.lots ? (e.achievement != null ? `${e.achievement} %` : pct(e.conform, e.objective)) : "",
    asWeight((e.conformWeight != null ? e.conformWeight : e.conform * (e.weightKg || 0)) as number),
  ])
  const t1 = byProduct.reduce((a,e)=>({lots:a.lots+e.lots,produced:a.produced+e.produced,rejected:a.rejected+e.rejected,conform:a.conform+e.conform,conformWeight:a.conformWeight + ((e.conformWeight != null ? e.conformWeight : e.conform * (e.weightKg || 0)) as number)}),{lots:0,produced:0,rejected:0,conform:0,conformWeight:0})
  rows1.push(["", "Total de la journée", t1.lots ? String(t1.lots) : "–", t1.produced ? String(t1.produced) : "–", t1.rejected ? String(t1.rejected) : "–", t1.conform ? String(t1.conform) : "–", pct(t1.rejected,t1.produced), "", "", t1.conformWeight ? asWeight(t1.conformWeight) : "–"])
  autoTable(doc, {
    startY: y,
    head: [["N°","Produit","Nb de lots","Qté produite","Rejeté","Conforme","Taux de rejet","Objectif","Réalisé","Poids conforme (kg)"]],
    body: rows1,
    theme:"grid",
    styles:{fontSize:7.5,cellPadding:1.4,lineColor:[200,200,200],textColor:[40,40,40]},
    headStyles:{fillColor:[31,79,163],textColor:255,fontSize:7},
    columnStyles:{0:{cellWidth:8,halign:"center"},2:{halign:"center"},3:{halign:"center"},4:{halign:"center"},5:{halign:"center"},6:{halign:"center"},7:{halign:"center"},8:{halign:"center"},9:{halign:"right"}},
    margin:{left:14,right:14},
    didParseCell:(data)=>{ if(data.section==="body" && data.row.index===rows1.length-1) data.cell.styles.fontStyle="bold" },
  })
  y = (doc as any).lastAutoTable.finalY + 7

  if (y > 245) { doc.addPage(); y = 20 }
  y = sectionTitle(doc, y, "2. Détail des lots de la journée"); y += 2
  const rows2 = lines.length
    ? lines.map((l, i) => [String(i+1), l.lotNumber || "", l.productName, l.shift ?? "", l.startTime ?? "", l.endTime ?? "", l.machine ?? "", String(l.producedQty), String(l.rejectedQty), String(l.conformQty), l.isCancelled ? "ANNULÉ" : (l.qualityStatus ?? "")])
    : [["", "", "Aucun lot enregistré pour cette date.", "", "", "", "", "", "", "", ""]]
  autoTable(doc, {
    startY: y,
    head: [["N°","N° de lot","Produit","Poste","Début","Fin","Ligne","Qté produite","Rejeté","Conforme","Contrôle qualité"]],
    body: rows2,
    theme:"grid",
    styles:{fontSize:7,cellPadding:1.3,lineColor:[200,200,200],textColor:[40,40,40]},
    headStyles:{fillColor:[31,79,163],textColor:255,fontSize:6.5},
    columnStyles:{0:{cellWidth:7,halign:"center"},7:{halign:"center"},8:{halign:"center"},9:{halign:"center"}},
    margin:{left:14,right:14},
  })
  y = (doc as any).lastAutoTable.finalY + 7

  if (y > 230) { doc.addPage(); y = 20 }
  y = sectionTitle(doc, y, "3. Consommations et arrêts de la journée"); y += 2
  const consRows = [
    ["Sachets / sacs vides utilisés", asText(sheet.emptyPackaging), "Eau consommée (m³)", asText(sheet.waterM3)],
    ["Électricité (kWh, compteur)", asText(sheet.electricityKwh), "Gasoil groupe électrogène (litres)", asText(sheet.generatorLiters)],
    ["Durée des coupures de courant", asText(sheet.outageMinutes), "Durée des pannes machines", asText(sheet.machineDowntimeMinutes)],
  ]
  autoTable(doc, {
    startY: y,
    body: consRows,
    theme: "grid",
    styles: { fontSize: 8, cellPadding: 1.8, lineColor: [200,200,200], textColor: [40,40,40] },
    columnStyles: { 0: { fontStyle: "bold", fillColor: [245,247,250] }, 2: { fontStyle: "bold", fillColor: [245,247,250] } },
    margin: { left: 14, right: 14 },
  })
  y = (doc as any).lastAutoTable.finalY + 7

  if (y > 220) { doc.addPage(); y = 20 }
  y = sectionTitle(doc, y, "4. Incidents, lots non conformes et mesures prises"); y += 2
  doc.setFontSize(8.5); doc.setFont("helvetica","normal"); doc.setTextColor(40,40,40)
  const incidents = sheet.incidents || ""
  const txt = incidents ? doc.splitTextToSize(incidents, w - 28) : [""]
  const boxH = Math.max(22, txt.length * 4.5 + 6)
  doc.setDrawColor(200,200,200); doc.rect(14, y - 4, w - 28, boxH)
  if (incidents) doc.text(txt, 17, y)
  y += boxH + 8

  if (y > 230) { doc.addPage(); y = 20 }
  const signers = ["Le chef de production", "Le contrôleur qualité", "Le magasinier (entrée en chambre froide)", "Visa du Directeur Général"]
  const signerNames = [sheet.manager || "", sheet.qualityControl || "", "", ""]
  const colW = (w - 28) / 4
  doc.setDrawColor(120,120,120); doc.setLineWidth(0.3)
  signers.forEach((label,i)=>{
    const x = 14 + i * colW
    doc.setFontSize(7.2); doc.setFont("helvetica","bold"); doc.setTextColor(50,50,50)
    const labelLines = doc.splitTextToSize(label, colW - 4)
    doc.text(labelLines, x + 1.5, y)
    const boxY = y + labelLines.length * 3.2 + 1
    doc.setFontSize(7); doc.setFont("helvetica","normal"); doc.setTextColor(70,70,70)
    doc.text(`Nom : ${signerNames[i]}`, x + 1.5, boxY + 4, { maxWidth: colW - 5 })
    doc.text("Signature :", x + 1.5, boxY + 10)
    doc.rect(x, boxY, colW - 2, 20)
  })
  y += 34
  doc.setFontSize(7); doc.setFont("helvetica","italic"); doc.setTextColor(120,120,120)
  doc.text("Remplir et signer la fiche à la fin de chaque journée, puis la classer avec les bons d’entrée en chambre froide. Les quantités conformes doivent correspondre aux entrées notées sur la fiche de stock de la chambre froide.", w/2, y, { align: "center", maxWidth: w - 28 })

  doc.save(`fiche-production-${sheet.sheetNumber}.pdf`)
}