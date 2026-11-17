/* eslint-disable @typescript-eslint/no-explicit-any */
import jsPDF from "jspdf"
import autoTable from "jspdf-autotable"
import { LOGO_BADGE_BASE64 } from "./logo-badge-base64"

export interface RegistreEntryView {
  date: string
  shift: string | null
  productName: string
  productCode: string
  lotNumber: string
  startTime: string | null
  endTime: string | null
  durationMinutes: number | null
  machine: string | null
  producedQty: number
  rejectedQty: number
  conformQty: number
  rejectionRate: number
  unit: string
  operator: string | null
  qualityStatus: string | null
  observations: string | null
  isCancelled: boolean
}

const COMPANY_LINES = [
  "LA CONGOLAISE DES GLAÇONS – LCG",
  "Société à responsabilité limitée au capital de 1.000.000 FCFA",
  "Siège social : 97 Rue Ewo, Ouenzé, Brazzaville — République du Congo",
  "RCCM : CG-BZV-01-2025-B12-00-146   |   NIU : M250000007225623   |   Tél. : 06 739 49 49 / 05 607 91 91",
]

function fmtDate(iso: string): string {
  return new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`))
}
function monthLabel(iso: string) {
  const d = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`)
  const s = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric", timeZone: "UTC" }).format(d)
  return s.charAt(0).toUpperCase() + s.slice(1)
}
function fmtDur(m?: number | null) {
  if (m == null) return ""
  const h = Math.floor(m / 60), mm = m % 60
  return `${h}:${String(mm).padStart(2, "0")}`
}
function pct(part: number, total: number) {
  if (!total) return ""
  return `${Math.round((part / total) * 1000) / 10} %`
}

export function exportRegistreProductionPDF(params: {
  date: string
  entries: RegistreEntryView[]
}) {
  const { date, entries } = params
  const doc = new jsPDF("l", "mm", "a4")
  const w = 297
  doc.setProperties({ title: `Registre des lots ${date}`, author: "LCG", creator: "LCG - Registre des lots" })

  try { doc.addImage(LOGO_BADGE_BASE64, "PNG", 10, 7, 12, 12) } catch { /* logo optionnel */ }
  doc.setFontSize(12); doc.setFont("helvetica", "bold"); doc.setTextColor(31, 79, 163)
  doc.text(COMPANY_LINES[0], 26, 12)
  doc.setFontSize(7); doc.setFont("helvetica", "normal"); doc.setTextColor(90, 90, 90)
  doc.text(COMPANY_LINES[1], 26, 16); doc.text(COMPANY_LINES[2], 26, 19.5); doc.text(COMPANY_LINES[3], 26, 23)
  doc.setDrawColor(31, 79, 163); doc.setLineWidth(0.5); doc.line(10, 25.5, w - 10, 25.5)

  let y = 33
  doc.setFontSize(12); doc.setFont("helvetica", "bold"); doc.setTextColor(20, 20, 20)
  doc.text("REGISTRE DES LOTS DE PRODUCTION", w / 2, y, { align: "center" }); y += 4.5
  doc.setFontSize(8); doc.setFont("helvetica", "italic"); doc.setTextColor(90, 90, 90)
  doc.text("Une ligne par lot fabriqué — le numéro de lot se crée tout seul", w / 2, y, { align: "center" }); y += 6

  const totals = entries.reduce((a, e) => ({ lots: a.lots + 1, produced: a.produced + e.producedQty, rejected: a.rejected + e.rejectedQty, conform: a.conform + e.conformQty }), { lots: 0, produced: 0, rejected: 0, conform: 0 })
  const toVerify = entries.filter(e => !e.isCancelled && (e.producedQty === 0 || !e.qualityStatus || e.qualityStatus === "À contrôler")).length

  autoTable(doc, {
    startY: y,
    body: [
      ["Mois :", monthLabel(date), "Date :", fmtDate(date), "", ""],
      ["Lots enregistrés", String(totals.lots), "Quantité produite", totals.produced ? String(totals.produced) : "–", "Quantité rejetée", totals.rejected ? String(totals.rejected) : "–"],
      ["Taux de rejet", pct(totals.rejected, totals.produced) || "–", "Lignes à vérifier", String(toVerify), "Quantité conforme", totals.conform ? String(totals.conform) : "–"],
    ],
    theme: "grid",
    styles: { fontSize: 8, cellPadding: 1.6, lineColor: [200, 200, 200], textColor: [30, 30, 30] },
    columnStyles: { 0: { fontStyle: "bold", fillColor: [245, 247, 250] }, 2: { fontStyle: "bold", fillColor: [245, 247, 250] }, 4: { fontStyle: "bold", fillColor: [245, 247, 250] } },
    margin: { left: 10, right: 10 },
  })
  y = (doc as any).lastAutoTable.finalY + 4
  doc.setFontSize(7.2); doc.setFont("helvetica", "normal"); doc.setTextColor(70, 70, 70)
  doc.text("Saisir la date, le poste, le produit, les heures, la machine, les quantités, l’opérateur et le contrôle qualité. Le N° de lot, la durée, la quantité conforme, le taux de rejet et l’unité se calculent seuls. Une heure de fin plus petite que l’heure de début est comptée sur le lendemain (poste de nuit).", 10, y, { maxWidth: w - 20 })
  y += 6

  const rows = entries.length ? entries.map((e) => {
    const dur = e.durationMinutes ?? null
    const conform = Math.max(0, e.producedQty - e.rejectedQty)
    const rate = e.producedQty ? `${Math.round((e.rejectedQty / e.producedQty) * 1000) / 10} %` : ""
    return [fmtDate(date), e.shift || "", e.productName, e.lotNumber, e.startTime || "", e.endTime || "", fmtDur(dur), e.machine || "", String(e.producedQty), String(e.rejectedQty), String(conform), rate, e.unit || "", e.operator || "", e.isCancelled ? "ANNULÉ" : (e.qualityStatus || ""), e.observations || ""]
  }) : [["", "", "Aucun lot enregistré pour cette date.", "", "", "", "", "", "", "", "", "", "", "", "", ""]]

  autoTable(doc, {
    startY: y,
    head: [["Date","Poste","Produit","N° de lot (auto)","Heure début","Heure fin","Durée","Ligne / machine","Qté produite","Qté rejetée","Qté conforme","Taux de rejet","Unité","Opérateur","Contrôle qualité","Observations"]],
    body: rows,
    theme: "grid",
    styles: { fontSize: 6.5, cellPadding: 1.2, lineColor: [200, 200, 200], textColor: [40, 40, 40], overflow: "linebreak" },
    headStyles: { fillColor: [31, 79, 163], textColor: 255, fontSize: 6 },
    columnStyles: { 8: { halign: "right" }, 9: { halign: "right" }, 10: { halign: "right" }, 11: { halign: "right" } },
    margin: { left: 10, right: 10 },
  })

  const pageCount = doc.getNumberOfPages()
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i)
    doc.setFontSize(7); doc.setFont("helvetica", "italic"); doc.setTextColor(120, 120, 120)
    doc.text("Ne jamais supprimer ni insérer de ligne dans le registre : les numéros suivants changeraient. Pour annuler un lot, mettre 0 en quantité et « ANNULÉ » en observation.", w / 2, 203, { align: "center", maxWidth: w - 20 })
  }

  doc.save(`registre-lots-${date}.pdf`)
}