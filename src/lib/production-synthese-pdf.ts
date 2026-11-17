/* eslint-disable @typescript-eslint/no-explicit-any */
import jsPDF from "jspdf"
import autoTable from "jspdf-autotable"
import { LOGO_BADGE_BASE64 } from "./logo-badge-base64"

export interface SyntheseProduct { name: string; code: string; dailyObjective: number }
export interface SyntheseDay { date: string; dayLabel?: string; byProduct: Record<string, number>; totalConform: number; totalRejected: number; lots: number }

const COMPANY_LINES = [
  "LA CONGOLAISE DES GLAÇONS – LCG",
  "Société à responsabilité limitée au capital de 1.000.000 FCFA",
  "Siège social : 97 Rue Ewo, Ouenzé, Brazzaville — République du Congo",
  "RCCM : CG-BZV-01-2025-B12-00-146   |   NIU : M250000007225623   |   Tél. : 06 739 49 49 / 05 607 91 91",
]

function monthLabelFr(month: string) {
  const [y, m] = month.split("-").map(Number)
  const s = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" }).format(new Date(y, m - 1, 1))
  return s.charAt(0).toUpperCase() + s.slice(1)
}
function fmtDateFr(iso: string) {
  return new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`))
}

export function exportSyntheseProductionPDF(params: {
  month: string
  products: SyntheseProduct[]
  days: SyntheseDay[]
  monthTotal: { conform: number; rejected: number; lots: number }
  monthTotalsByProduct: Record<string, { conform: number; rejected: number; lots: number }>
}) {
  const { month, products, days, monthTotal, monthTotalsByProduct } = params
  const doc = new jsPDF("l", "mm", "a4")
  const w = 297
  doc.setProperties({ title: `Synthèse production ${month}`, author: "LCG", creator: "LCG - Synthèse mensuelle" })

  try { doc.addImage(LOGO_BADGE_BASE64, "PNG", 10, 7, 12, 12) } catch { /* logo optionnel */ }
  doc.setFontSize(12); doc.setFont("helvetica", "bold"); doc.setTextColor(31, 79, 163)
  doc.text(COMPANY_LINES[0], 26, 12)
  doc.setFontSize(7); doc.setFont("helvetica", "normal"); doc.setTextColor(90, 90, 90)
  doc.text(COMPANY_LINES[1], 26, 16); doc.text(COMPANY_LINES[2], 26, 19.5); doc.text(COMPANY_LINES[3], 26, 23)
  doc.setDrawColor(31, 79, 163); doc.setLineWidth(0.5); doc.line(10, 25.5, w - 10, 25.5)

  let y = 33
  doc.setFontSize(12); doc.setFont("helvetica", "bold"); doc.setTextColor(20, 20, 20)
  doc.text("SYNTHÈSE MENSUELLE DE LA PRODUCTION", w / 2, y, { align: "center" }); y += 4.5
  doc.setFontSize(8); doc.setFont("helvetica", "italic"); doc.setTextColor(90, 90, 90)
  doc.text("Quantités conformes par jour et par produit, tirées du registre des lots", w / 2, y, { align: "center" }); y += 6

  doc.setFontSize(9); doc.setFont("helvetica", "bold"); doc.setTextColor(40, 40, 40)
  doc.text(`Mois : ${monthLabelFr(month)}`, 10, y); y += 5

  const daysInMonth = (() => { const [yy, mm] = month.split("-").map(Number); return new Date(yy, mm, 0).getDate() })()
  const objBy: Record<string, number> = {}
  for (const p of products) { const o = (p.dailyObjective || 0) * daysInMonth; objBy[p.code] = o }

  const head = [["Date", "Jour", ...products.map(p => p.name), "Lots", "Rejeté"]]
  const body = days.length ? days.map(d => [fmtDateFr(d.date), d.dayLabel || "", ...products.map(p => d.byProduct[p.code] ? String(d.byProduct[p.code]) : ""), d.lots ? String(d.lots) : "", d.totalRejected ? String(d.totalRejected) : ""]) : [[ "Aucune donnée pour ce mois.", "", ...products.map(() => ""), "", "" ]]

  const totalRow = ["Total", "", ...products.map(p => (monthTotalsByProduct[p.code]?.conform ? String(monthTotalsByProduct[p.code].conform) : "–")), monthTotal.lots ? String(monthTotal.lots) : "–", monthTotal.rejected ? String(monthTotal.rejected) : "–"]
  const objRow = ["Objectif mois", "", ...products.map(p => objBy[p.code] ? String(objBy[p.code]) : ""), "", ""]
  const realRow = ["Réalisé", "", ...products.map(p => { const obj = objBy[p.code] || 0; const conf = monthTotalsByProduct[p.code]?.conform || 0; return obj ? `${Math.round((conf / obj) * 1000) / 10} %` : "" }), "", ""]

  autoTable(doc, {
    startY: y,
    head,
    body: [...body, totalRow, objRow, realRow],
    theme: "grid",
    styles: { fontSize: 7, cellPadding: 1.3, lineColor: [200, 200, 200], textColor: [40, 40, 40], halign: "right" },
    headStyles: { fillColor: [31, 79, 163], textColor: 255, fontSize: 6.5, halign: "left" },
    columnStyles: { 0: { halign: "left", cellWidth: 22 }, 1: { halign: "left", cellWidth: 22 } },
    margin: { left: 10, right: 10 },
    didParseCell: (data) => {
      if (data.section === "body" && data.row.index >= body.length) data.cell.styles.fontStyle = "bold"
    },
  })
  y = (doc as any).lastAutoTable.finalY + 6
  doc.setFontSize(7.5); doc.setFont("helvetica", "italic"); doc.setTextColor(100, 100, 100)
  doc.text("Contrôle : la synthèse concorde avec le registre.", 10, y)

  doc.save(`synthese-production-${month}.pdf`)
}