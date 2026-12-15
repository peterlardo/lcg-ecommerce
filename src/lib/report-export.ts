import jsPDF from "jspdf"
import autoTable from "jspdf-autotable"
import * as XLSX from "xlsx"
import { LOGO_BADGE_BASE64 } from "./logo-badge-base64"
import { drawCoverPage } from "./pdf-cover"
import type { ReportPayload, JourneeReport, GlobalReport, GlobalDetails, OrdersReport, OrdersReportLine, FicheProductionReport, ColdRoomReport } from "./report-types"
import { orderItemsText, type OrdersBreakdownRow, type OrdersDayRow, type OrdersSummary } from "./orders-report"
import {
  B2B_DOC_LBL,
  B2B_STATUS_LBL,
  CASH_STATUS_LBL,
  DELIVERY_MODE_LBL,
  DELIVERY_STATUS_LBL,
  LOT_STATUS_LBL,
  MOVEMENT_LBL,
  ORDER_STATUS_LBL,
  PAYMENT_METHOD_LBL,
  PAYMENT_STATUS_LBL,
  RESERVATION_STATUS_LBL,
  SOURCE_LBL,
  signedMovementQuantity,
} from "./report-labels"

type VentesData = Pick<ReportPayload, "summary" | "topProducts" | "paymentBreakdown30" | "daily7" | "salesDetails" | "salesDetailsTotal" | "salesByFormat" | "periodLabel">
type StocksData = Pick<ReportPayload, "summary" | "stockByCategory" | "allStockVariants" | "stockAlerts">
type ApproData = Pick<ReportPayload, "supplyByType" | "supplyMovements" | "summary" | "productionSummary">
/** Ce que l'écran affiche : les exports suivent les filtres appliqués. */
interface CommandesData {
  report: OrdersReport
  lines: OrdersReportLine[]
  summary: OrdersSummary
  days: OrdersDayRow[]
  filtered: boolean
}
type ReservationsData = Pick<ReportPayload, "reservationsByStatus" | "reservations" | "reservationsByDay" | "summary">
type ProductionData = Pick<ReportPayload, "productionSummary" | "productionByDay" | "productionMovements">
type CaisseData = Pick<ReportPayload, "cashSessionsSummary" | "cashSessionsByDay" | "summary">
type LotsData = Pick<ReportPayload, "lotSummary" | "lots">

const STATUS_LBL: Record<string, string> = { PENDING: "En attente", SENT_TO_CASHIER: "Caisse", CONFIRMED: "Confirmee", PROCESSING: "En cours", READY: "Prete", OUT_FOR_DELIVERY: "En livraison", DELIVERED: "Livre", CANCELLED: "Annulee" }
const SUPPLY_LBL: Record<string, string> = { IN: "Entree", PRODUCTION: "Production", TRANSFER_IN: "Transfert", RETURN: "Retour" }

const COMPANY = {
  name: "LCG - La Congolaise des Glacons",
  address: "97 Rue EWO, Ouenzé — Brazzaville, République du Congo",
  phone: "+242 06 739 49 49 · +242 05 607 91 91",
  email: "contact@lcg.cg",
  website: "https://lcg.cg",
}

const REPORT_VERSION = "1.0"
const CURRENT_YEAR = new Date().getFullYear()

function fmt(n: number) {
  const negative = n < 0
  const [intPart, decPart] = Math.abs(n).toString().split(".")
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".")
  const body = decPart ? `${grouped},${decPart}` : grouped
  return `${negative ? "-" : ""}${body} FCFA`
}

function today() {
  return new Date().toLocaleDateString("fr-FR")
}

function todayShort() {
  return new Date().toISOString().slice(0, 10).replace(/-/g, "")
}

/** Horodatage ISO → "jj/mm/aaaa hh:mm" (heure locale du poste). */
function dt(iso: string | null | undefined): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** "jj/mm/aaaa" (heure locale du poste). */
function dOnly(iso: string | null | undefined): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  const p = (n: number) => String(n).padStart(2, "0")
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`
}

// ─── PDF UTILITIES ────────────────────────────────────────────

interface AutoTableDoc extends jsPDF {
  lastAutoTable: { finalY: number }
}

function createDoc(): jsPDF {
  const doc = new jsPDF("p", "mm", "a4")
  doc.setProperties({
    title: COMPANY.name,
    author: COMPANY.name,
    creator: COMPANY.name + " - Systeme de rapports",
  })
  return doc
}

function addCoverPage(doc: jsPDF, reportTitle: string, reportVersion: string, meta?: string) {
  drawCoverPage(doc, {
    title: reportTitle,
    meta: meta ?? "Version " + reportVersion + "  |  " + today(),
    company: COMPANY,
  })
}

function addPageHeader(doc: jsPDF, reportTitle: string) {
  const w = 210

  // Logo (small) top left
  try {
    doc.addImage(LOGO_BADGE_BASE64, "PNG", 10, 5, 11, 11)
  } catch { /* skip */ }

  // Company name
  doc.setFontSize(8)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text(COMPANY.name.toUpperCase(), 32, 11)

  // Report title right
  doc.setFontSize(8)
  doc.setFont("helvetica", "normal")
  doc.setTextColor(120, 120, 120)
  doc.text(reportTitle, w - 10, 11, { align: "right" })

  // Separator line
  doc.setDrawColor(31, 79, 163)
  doc.setLineWidth(0.4)
  doc.line(10, 21, w - 10, 21)
}

function addPageFooter(doc: jsPDF, reportTitle: string, pageNum: number, totalPages: number) {
  const w = 210
  const h = 297
  const footerY = h - 12

  // Separator line
  doc.setDrawColor(200, 200, 200)
  doc.setLineWidth(0.3)
  doc.line(10, footerY - 4, w - 10, footerY - 4)

  doc.setFontSize(7)
  doc.setFont("helvetica", "normal")
  doc.setTextColor(140, 140, 140)

  // Left: company name
  doc.text(COMPANY.name, 10, footerY)

  // Center: report title + year + version
  doc.text(
    reportTitle + "  |  Annee " + CURRENT_YEAR + "  |  Version " + REPORT_VERSION,
    w / 2,
    footerY,
    { align: "center" }
  )

  // Right: page number
  doc.text("Page " + pageNum + " / " + totalPages, w - 10, footerY, { align: "right" })
}

function finalizePDF(doc: jsPDF, reportTitle: string, filename: string, hasCover = true) {
  const totalPages = doc.getNumberOfPages()
  const start = hasCover ? 2 : 1
  for (let i = start; i <= totalPages; i++) {
    doc.setPage(i)
    addPageFooter(doc, reportTitle, hasCover ? i - 1 : i, hasCover ? totalPages - 1 : totalPages)
  }
  doc.save(filename)
}

// ─── VENTES ────────────────────────────────────────────────────

export function exportVentesPDF(data: VentesData) {
  const doc = createDoc()
  addCoverPage(doc, "Rapport Ventes", REPORT_VERSION)
  doc.addPage()
  addPageHeader(doc, "Rapport Ventes")
  let y = 30

  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Resume", 14, y); y += 8
  doc.setFontSize(10)
  doc.setFont("helvetica", "normal")
  doc.setTextColor(60, 60, 60)
  doc.text("CA 7j: " + fmt(data.summary.revenue7), 14, y); y += 6
  doc.text("CA 30j: " + fmt(data.summary.revenue30), 14, y); y += 6
  doc.text("Commandes 30j: " + data.summary.orders30, 14, y); y += 6
  doc.text("Panier moyen: " + fmt(data.summary.avgOrder), 14, y); y += 12

  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Top produits", 14, y); y += 2
  autoTable(doc, {
    startY: y,
    head: [["Produit", "Qte", "Revenu"]],
    body: data.topProducts.map((p) => [p.name, String(p.quantity), fmt(p.revenue)]),
    styles: { fontSize: 9, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 10

  if ((data.salesByFormat?.length ?? 0) > 0) {
    doc.setFontSize(13)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(31, 79, 163)
    doc.text("Quantites vendues par format" + (data.periodLabel ? ` (${data.periodLabel})` : ""), 14, y); y += 2
    autoTable(doc, {
      startY: y,
      head: [["Format", "Quantite", "Commandes", "Montant"]],
      body: data.salesByFormat!.map((f) => [f.format, String(f.quantity), String(f.orders), fmt(f.revenue)]),
      styles: { fontSize: 9, textColor: [40, 40, 40] },
      headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
    })
    y = (doc as AutoTableDoc).lastAutoTable.finalY + 10
  }

  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Paiements (30j)", 14, y); y += 2
  autoTable(doc, {
    startY: y,
    head: [["Methode", "Transactions", "Total"]],
    body: data.paymentBreakdown30.map((p) => [PAYMENT_METHOD_LBL[p.method] ?? p.method, String(p.count), fmt(p.total)]),
    styles: { fontSize: 9, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 10

  if ((data.salesDetails?.length ?? 0) > 0) {
    if (y > 240) { doc.addPage(); addPageHeader(doc, "Rapport Ventes"); y = 30 }
    doc.setFontSize(13)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(31, 79, 163)
    doc.text("Detail des ventes", 14, y); y += 2
    autoTable(doc, {
      startY: y,
      head: [["Date", "Produit", "Format", "Qte", "Montant", "Client", "Telephone", "Caissiere"]],
      body: data.salesDetails.map((line) => [
        dt(line.createdAt),
        line.productName,
        line.format,
        String(line.quantity),
        fmt(line.amount),
        line.customerName ?? "-",
        line.customerPhone ?? "-",
        line.cashier ?? "-",
      ]),
      styles: { fontSize: 7.5, textColor: [40, 40, 40] },
      headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
      margin: { top: 26, bottom: 20 },
      didDrawPage: (hook: { pageNumber: number }) => { if (hook.pageNumber > 1) addPageHeader(doc, "Rapport Ventes") },
    })
  }

  finalizePDF(doc, "Rapport Ventes", "rapport-ventes-" + todayShort() + ".pdf")
}

export function exportVentesExcel(data: VentesData) {
  const wb = XLSX.utils.book_new()
  const summary = [["Indicateur", "Valeur"], ["CA 7j", data.summary.revenue7], ["CA 30j", data.summary.revenue30], ["Commandes 30j", data.summary.orders30], ["Panier moyen", data.summary.avgOrder]]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), "Resume")
  const top: (string | number)[][] = [["Produit", "Qte", "Revenu"], ...data.topProducts.map((p) => [p.name, p.quantity, p.revenue])]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(top), "Top Produits")
  if ((data.salesByFormat?.length ?? 0) > 0) {
    const byFormat: (string | number)[][] = [["Format", "Quantite", "Commandes", "Montant"], ...data.salesByFormat!.map((f) => [f.format, f.quantity, f.orders, f.revenue])]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(byFormat), "Ventes par format")
  }
  const pay: (string | number)[][] = [["Methode", "Transactions", "Total"], ...data.paymentBreakdown30.map((p) => [PAYMENT_METHOD_LBL[p.method] ?? p.method, p.count, p.total])]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(pay), "Paiements")
  const daily: (string | number)[][] = [["Jour", "Revenu", "Commandes"], ...data.daily7.map((d) => [d.name, d.revenu, d.commandes])]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(daily), "CA 7j")
  if ((data.salesDetails?.length ?? 0) > 0) {
    const detail: (string | number)[][] = [
      ["Date", "N° commande", "Produit", "Format", "Quantite", "Montant", "Client", "Telephone", "Caissiere"],
      ...data.salesDetails.map((line) => [
        dt(line.createdAt),
        line.orderNumber,
        line.productName,
        line.format,
        line.quantity,
        line.amount,
        line.customerName ?? "",
        line.customerPhone ?? "",
        line.cashier ?? "",
      ]),
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detail), "Detail ventes")
  }
  XLSX.writeFile(wb, "rapport-ventes-" + todayShort() + ".xlsx")
}

// ─── STOCKS ────────────────────────────────────────────────────

export function exportStocksPDF(data: StocksData) {
  const doc = createDoc()
  addCoverPage(doc, "Rapport Stocks", REPORT_VERSION)
  doc.addPage()
  addPageHeader(doc, "Rapport Stocks")
  let y = 30

  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Resume", 14, y); y += 8
  doc.setFontSize(10)
  doc.setFont("helvetica", "normal")
  doc.setTextColor(60, 60, 60)
  doc.text("Unites stock: " + data.summary.stockUnits, 14, y); y += 6
  doc.text("Variantes: " + data.summary.totalVariants, 14, y); y += 6
  doc.text("Stock faible: " + data.summary.lowStock, 14, y); y += 6
  doc.text("Rupture: " + data.summary.outOfStock, 14, y); y += 6
  doc.text("Valeur du stock: " + fmt(data.allStockVariants.reduce((a, v) => a + v.stock * v.price, 0)), 14, y); y += 6
  doc.text("Categories: " + data.stockByCategory.length, 14, y); y += 12

  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Stock par categorie", 14, y); y += 2
  autoTable(doc, {
    startY: y,
    head: [["Categorie", "Stock total", "Variantes"]],
    body: data.stockByCategory.map((c) => [c.name, String(c.totalStock), String(c.variants)]),
    styles: { fontSize: 9, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 10

  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Variantes", 14, y); y += 2
  autoTable(doc, {
    startY: y,
    head: [["Produit", "Format", "Categorie", "Stock"]],
    body: data.allStockVariants.map((v) => [v.productName, v.format, v.categoryName, String(v.stock)]),
    styles: { fontSize: 8, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })

  finalizePDF(doc, "Rapport Stocks", "rapport-stocks-" + todayShort() + ".pdf")
}

export function exportStocksExcel(data: StocksData) {
  const wb = XLSX.utils.book_new()
  const resume: (string | number)[][] = [
    ["Indicateur", "Valeur"],
    ["Unites stock", data.summary.stockUnits],
    ["Variantes", data.summary.totalVariants],
    ["Stock faible", data.summary.lowStock],
    ["Rupture", data.summary.outOfStock],
    ["Valeur du stock", data.allStockVariants.reduce((a, v) => a + v.stock * v.price, 0)],
    ["Categories", data.stockByCategory.length],
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resume), "Resume")
  const cats: (string | number)[][] = [["Categorie", "Stock total", "Variantes"], ...data.stockByCategory.map((c) => [c.name, c.totalStock, c.variants])]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cats), "Par categorie")
  const vars: (string | number)[][] = [["Produit", "Format", "Categorie", "Stock"], ...data.allStockVariants.map((v) => [v.productName, v.format, v.categoryName, v.stock])]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(vars), "Variantes")
  const alerts: (string | number)[][] = [["Produit", "Format", "Stock"], ...data.stockAlerts.map((a) => [a.productName, a.format, a.stock])]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(alerts), "Alertes")
  XLSX.writeFile(wb, "rapport-stocks-" + todayShort() + ".xlsx")
}

// ─── APPROVISIONNEMENTS ───────────────────────────────────────

export function exportApproPDF(data: ApproData) {
  const doc = createDoc()
  addCoverPage(doc, "Rapport Approvisionnements", REPORT_VERSION)
  doc.addPage()
  addPageHeader(doc, "Rapport Approvisionnements")
  let y = 30

  const types = data.supplyByType.filter((t) => t.quantity > 0)
  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Resume par type", 14, y); y += 2
  autoTable(doc, {
    startY: y,
    head: [["Type", "Quantite", "Mouvements"]],
    body: types.map((t) => [SUPPLY_LBL[t.type] ?? t.type, String(t.quantity), String(t.count)]),
    styles: { fontSize: 9, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 10

  doc.setFontSize(10)
  doc.setFont("helvetica", "normal")
  doc.setTextColor(60, 60, 60)
  doc.text("Total entrees (periode): " + types.reduce((a, t) => a + t.quantity, 0) + " u.", 14, y); y += 6
  doc.text("Pertes & ajustements: " + ((data.summary?.totalLoss ?? 0) + (data.productionSummary?.totalAdjustOut ?? 0)), 14, y); y += 12

  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Mouvements (30j)", 14, y); y += 2
  autoTable(doc, {
    startY: y,
    head: [["Date", "Produit", "Format", "Type", "Qte", "Raison"]],
    body: data.supplyMovements.map((m) => [
      new Date(m.createdAt).toLocaleDateString("fr-FR"),
      m.productName, m.format, SUPPLY_LBL[m.type] ?? m.type, "+" + m.quantity, m.reason || "-",
    ]),
    styles: { fontSize: 8, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })

  finalizePDF(doc, "Rapport Approvisionnements", "rapport-approvisionnements-" + todayShort() + ".pdf")
}

export function exportApproExcel(data: ApproData) {
  const wb = XLSX.utils.book_new()
  const resume: (string | number)[][] = [
    ["Indicateur", "Valeur"],
    ["Total entrees (periode)", data.supplyByType.reduce((a, t) => a + t.quantity, 0)],
    ["Pertes & ajustements", (data.summary?.totalLoss ?? 0) + (data.productionSummary?.totalAdjustOut ?? 0)],
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resume), "Indicateurs")
  const types: (string | number)[][] = [["Type", "Quantite", "Mouvements"], ...data.supplyByType.filter((t) => t.quantity > 0).map((t) => [SUPPLY_LBL[t.type] ?? t.type, t.quantity, t.count])]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(types), "Resume")
  const mvts: (string | number)[][] = [["Date", "Produit", "Format", "Type", "Qte", "Raison"], ...data.supplyMovements.map((m) => [new Date(m.createdAt).toLocaleDateString("fr-FR"), m.productName, m.format, SUPPLY_LBL[m.type] ?? m.type, m.quantity, m.reason || ""])]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mvts), "Mouvements")
  XLSX.writeFile(wb, "rapport-approvisionnements-" + todayShort() + ".xlsx")
}

// ─── COMMANDES ────────────────────────────────────────────────

const PAYMENT_LBL_ALL: Record<string, string> = { ...PAYMENT_METHOD_LBL, NONE: "Non renseigné" }
const breakdownRows = (rows: OrdersBreakdownRow[], labels?: Record<string, string>) =>
  rows.map((row) => [labels?.[row.key] ?? row.key, row.count, row.total] as const)
const commandesFile = (report: OrdersReport, ext: string) =>
  "rapport-commandes-" + report.from.replace(/-/g, "") + "-" + report.to.replace(/-/g, "") + "." + ext

export function exportCommandesPDF(data: CommandesData) {
  const { report, lines, summary, days, filtered } = data
  const title = "Rapport complet des commandes"
  const doc = createDoc()
  addCoverPage(doc, title, REPORT_VERSION, report.label)
  doc.addPage()
  addPageHeader(doc, title)
  let y = 30
  const tableStyle = {
    styles: { fontSize: 9, textColor: [40, 40, 40] as [number, number, number] },
    headStyles: { fillColor: [31, 79, 163] as [number, number, number], textColor: [255, 255, 255] as [number, number, number], fontStyle: "bold" as const },
    margin: { top: 26, bottom: 20 },
    didDrawPage: (hook: { pageNumber: number }) => { if (hook.pageNumber > 1) addPageHeader(doc, title) },
  }
  const newPageIfNeeded = (needed: number) => {
    if (y + needed > doc.internal.pageSize.height - 22) {
      doc.addPage()
      addPageHeader(doc, title)
      y = 30
    }
  }

  y = sectionTitle(doc, y, "Synthèse")
  y = kv(doc, y, "Période", report.label)
  y = kv(doc, y, "Point de vente", report.selectedPos?.name ?? "Tous")
  if (filtered) y = kv(doc, y, "Sélection", "Liste filtrée à l'écran")
  y = kv(doc, y, "Commandes émises", String(summary.orders))
  y = kv(doc, y, "Commandes annulées", summary.cancelled + " (" + fmt(summary.cancelledAmount) + ")")
  y = kv(doc, y, "Montant commandé", fmt(summary.amount) + " (hors annulées)")
  y = kv(doc, y, "Chiffre d'affaires", fmt(summary.revenue))
  y = kv(doc, y, "Non payé", fmt(summary.unpaid))
  y = kv(doc, y, "Articles commandés", String(summary.items))
  y = kv(doc, y, "Panier moyen", fmt(summary.avgOrder))
  y = kv(doc, y, "Frais de livraison", fmt(summary.deliveryFees))
  y = kv(doc, y, "Remises", fmt(summary.discounts)) + 6

  const sections: [string, OrdersBreakdownRow[], Record<string, string>?][] = [
    ["Par statut", summary.byStatus, ORDER_STATUS_LBL],
    ["Par mode de paiement (hors annulées)", summary.byPayment, PAYMENT_LBL_ALL],
    ["Par origine (hors annulées)", summary.bySource, SOURCE_LBL],
    ["Par point de vente (hors annulées)", summary.byPointOfSale],
  ]
  for (const [heading, rows, labels] of sections) {
    newPageIfNeeded(30)
    y = sectionTitle(doc, y, heading)
    autoTable(doc, {
      ...tableStyle,
      startY: y,
      head: [["", "Commandes", "Montant"]],
      body: breakdownRows(rows, labels).map(([label, count, total]) => [label, String(count), fmt(total)]),
    })
    y = (doc as AutoTableDoc).lastAutoTable.finalY + 8
  }

  const activeDays = days.filter((d) => d.count > 0)
  if (activeDays.length > 0) {
    newPageIfNeeded(30)
    y = sectionTitle(doc, y, "Par jour (hors annulées)")
    autoTable(doc, {
      ...tableStyle,
      startY: y,
      head: [["Jour", "Commandes", "Montant"]],
      body: activeDays.map((d) => [d.day.split("-").reverse().join("/"), String(d.count), fmt(d.total)]),
    })
  }

  doc.addPage()
  addPageHeader(doc, title)
  y = sectionTitle(doc, 30, "Toutes les commandes (" + lines.length + ")")
  autoTable(doc, {
    ...tableStyle,
    startY: y,
    styles: { fontSize: 7, textColor: [40, 40, 40], cellPadding: 1.2 },
    head: [["Date", "N° commande", "Client", "Origine", "Articles", "Paiement", "Statut", "Montant"]],
    body: lines.map((o) => [
      dt(o.createdAt),
      o.orderNumber,
      [o.customerName, o.customerPhone].filter(Boolean).join("\n"),
      [SOURCE_LBL[o.source] ?? o.source, o.pointOfSale, o.cashier].filter(Boolean).join("\n"),
      orderItemsText(o).replace(/×/g, "x"),
      [PAYMENT_METHOD_LBL[o.paymentMethod ?? ""], PAYMENT_STATUS_LBL[o.paymentStatus] ?? o.paymentStatus].filter(Boolean).join("\n"),
      ORDER_STATUS_LBL[o.status] ?? o.status,
      fmt(o.total),
    ]),
    columnStyles: {
      0: { cellWidth: 16 }, 1: { cellWidth: 25 }, 2: { cellWidth: 25 }, 3: { cellWidth: 20 },
      5: { cellWidth: 18 }, 6: { cellWidth: 15 }, 7: { cellWidth: 19, halign: "right" },
    },
  })

  finalizePDF(doc, title, commandesFile(report, "pdf"))
}

export function exportCommandesExcel(data: CommandesData) {
  const { report, lines, summary, days, filtered } = data
  const wb = XLSX.utils.book_new()
  const sheet = (name: string, rows: (string | number)[][], widths: number[]) => {
    const ws = XLSX.utils.aoa_to_sheet(rows)
    ws["!cols"] = widths.map((wch) => ({ wch }))
    XLSX.utils.book_append_sheet(wb, ws, name)
  }

  sheet("Resume", [
    ["Indicateur", "Valeur"],
    ["Période", report.label],
    ["Point de vente", report.selectedPos?.name ?? "Tous"],
    ...(filtered ? [["Sélection", "Liste filtrée à l'écran"]] : []),
    ["Commandes émises", summary.orders],
    ["Commandes annulées", summary.cancelled],
    ["Montant annulé", summary.cancelledAmount],
    ["Montant commandé (hors annulées)", summary.amount],
    ["Chiffre d'affaires", summary.revenue],
    ["Non payé", summary.unpaid],
    ["Articles commandés", summary.items],
    ["Panier moyen", summary.avgOrder],
    ["Frais de livraison", summary.deliveryFees],
    ["Remises", summary.discounts],
  ], [34, 28])

  sheet("Commandes", [
    ["Date", "Numéro", "Client", "Téléphone", "Origine", "Point de vente", "Saisie par", "Caissière", "Statut", "Paiement", "État paiement", "Articles", "Sous-total", "Frais livraison", "Remise", "Total", "Mode remise", "État livraison", "Livreur", "Date prévue"],
    ...lines.map((o) => [
      dt(o.createdAt), o.orderNumber, o.customerName ?? "", o.customerPhone ?? "",
      SOURCE_LBL[o.source] ?? o.source, o.pointOfSale ?? "", o.operator ?? "", o.cashier ?? "",
      ORDER_STATUS_LBL[o.status] ?? o.status, PAYMENT_METHOD_LBL[o.paymentMethod ?? ""] ?? "", PAYMENT_STATUS_LBL[o.paymentStatus] ?? o.paymentStatus,
      orderItemsText(o), o.subtotal, o.deliveryFee, o.discountAmount, o.total,
      DELIVERY_MODE_LBL[o.deliveryMode ?? ""] ?? "", DELIVERY_STATUS_LBL[o.deliveryStatus ?? ""] ?? "", o.deliveryAgent ?? "", dt(o.scheduledDate),
    ]),
  ], [16, 22, 24, 15, 12, 16, 18, 18, 16, 14, 12, 44, 11, 11, 9, 11, 18, 14, 16, 16])

  sheet("Articles", [
    ["Date", "Numéro", "Client", "Statut commande", "Produit", "Format", "Quantité", "Prix unitaire", "Montant"],
    ...lines.flatMap((o) => o.items.map((i) => [
      dt(o.createdAt), o.orderNumber, o.customerName ?? "", ORDER_STATUS_LBL[o.status] ?? o.status,
      i.productName, i.format, i.quantity, i.unitPrice, i.amount,
    ])),
  ], [16, 22, 24, 16, 24, 10, 9, 11, 11])

  const breakdownSheet = (name: string, rows: OrdersBreakdownRow[], labels?: Record<string, string>) =>
    sheet(name, [["", "Commandes", "Montant"], ...breakdownRows(rows, labels).map(([label, count, total]) => [label, count, total])], [24, 11, 13])
  breakdownSheet("Par statut", summary.byStatus, ORDER_STATUS_LBL)
  breakdownSheet("Par paiement", summary.byPayment, PAYMENT_LBL_ALL)
  breakdownSheet("Par origine", summary.bySource, SOURCE_LBL)
  breakdownSheet("Par PDV", summary.byPointOfSale)
  sheet("Par jour", [["Jour", "Commandes", "Montant"], ...days.map((d) => [d.day.split("-").reverse().join("/"), d.count, d.total])], [12, 11, 13])

  XLSX.writeFile(wb, commandesFile(report, "xlsx"))
}

// ─── RESERVATIONS ─────────────────────────────────────────────

export function exportReservationsPDF(data: ReservationsData) {
  const doc = createDoc()
  addCoverPage(doc, "Rapport Reservations", REPORT_VERSION)
  doc.addPage()
  addPageHeader(doc, "Rapport Reservations")
  let y = 30

  const rs = data.reservationsByStatus
  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Resume", 14, y); y += 8
  doc.setFontSize(10)
  doc.setFont("helvetica", "normal")
  doc.setTextColor(60, 60, 60)
  doc.text("Total: " + rs.total, 14, y); y += 6
  doc.text("En attente: " + rs.pending, 14, y); y += 6
  doc.text("Confirmees: " + rs.confirmed, 14, y); y += 6
  doc.text("Annulees: " + rs.cancelled, 14, y); y += 6
  doc.text("Aujourd'hui: " + (data.summary?.todayReservations ?? 0) + " (dont " + (data.summary?.todayReservationsPending ?? 0) + " en attente)", 14, y); y += 12

  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Dernieres reservations", 14, y); y += 2
  autoTable(doc, {
    startY: y,
    head: [["Client", "Type", "Date", "Heure", "Statut"]],
    body: data.reservations.map((r) => [r.client, r.type, r.date, r.heure, STATUS_LBL[r.status] ?? r.status]),
    styles: { fontSize: 8, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })

  finalizePDF(doc, "Rapport Reservations", "rapport-reservations-" + todayShort() + ".pdf")
}

export function exportReservationsExcel(data: ReservationsData) {
  const wb = XLSX.utils.book_new()
  const resume: (string | number)[][] = [
    ["Indicateur", "Valeur"],
    ["Total", data.reservationsByStatus.total],
    ["En attente", data.reservationsByStatus.pending],
    ["Confirmees", data.reservationsByStatus.confirmed],
    ["Annulees", data.reservationsByStatus.cancelled],
    ["Aujourd'hui", data.summary?.todayReservations ?? 0],
    ["Aujourd'hui en attente", data.summary?.todayReservationsPending ?? 0],
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resume), "Resume")
  const res: (string | number)[][] = [["Client", "Type", "Date", "Heure", "Statut"], ...data.reservations.map((r) => [r.client, r.type, r.date, r.heure, STATUS_LBL[r.status] ?? r.status])]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(res), "Reservations")
  const daily: (string | number)[][] = [["Jour", "Reservations"], ...data.reservationsByDay.map((d) => [d.name, d.reservations])]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(daily), "Par jour")
  XLSX.writeFile(wb, "rapport-reservations-" + todayShort() + ".xlsx")
}

// ─── PRODUCTION ───────────────────────────────────────────────

export function exportProductionPDF(data: ProductionData | null | undefined, fiches?: FicheProductionReport | null) {
  const doc = createDoc()
  addCoverPage(doc, fiches ? `Rapport Production — ${fiches.periodLabel}` : "Rapport Production", REPORT_VERSION)
  doc.addPage()
  addPageHeader(doc, "Rapport Production")
  let y = 30

  if (fiches) {
    const fs = fiches.summary
    doc.setFontSize(13)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(31, 79, 163)
    doc.text("Fiches de production", 14, y); y += 8
    doc.setFontSize(10)
    doc.setFont("helvetica", "normal")
    doc.setTextColor(60, 60, 60)
    doc.text(`Periode: ${fiches.periodLabel}`, 14, y); y += 6
    doc.text(`Fiches/jours: ${fs.fiches} / ${fs.daysWithFiche} (sur ${fs.daysInPeriod} j)`, 14, y); y += 6
    doc.text(`Conforme: ${fs.conform}  |  Rejete: ${fs.rejected}  |  Produit: ${fs.produced}`, 14, y); y += 6
    doc.text(`Taux de conformite: ${fs.produced > 0 ? Math.round((fs.conform / fs.produced) * 1000) / 10 : 0} %`, 14, y); y += 6
    doc.text(`Produits/lots: ${fs.lots}`, 14, y); y += 10

    if (fiches.byProduct.length > 0) {
      doc.setFont("helvetica", "bold"); doc.setTextColor(31, 79, 163)
      doc.text("Par produit", 14, y); y += 2
      autoTable(doc, {
        startY: y,
        head: [["Produit", "Lots", "Produit", "Rejete", "Conforme"]],
        body: fiches.byProduct.map((p) => [p.product, String(p.lots), String(p.produced), String(p.rejected), String(p.conform)]),
        styles: { fontSize: 8, textColor: [40, 40, 40] },
        headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
      })
      y = (doc as AutoTableDoc).lastAutoTable.finalY + 8
    }

    doc.setFont("helvetica", "bold"); doc.setTextColor(31, 79, 163)
    doc.text("Par jour", 14, y); y += 2
    autoTable(doc, {
      startY: y,
      head: [["Jour", "Fiche", "Produit", "Rejete", "Conforme"]],
      body: fiches.byDay.map((d) => [d.date, d.hasFiche ? (d.sheetNumber || "Oui") : "Aucune", String(d.produced), String(d.rejected), String(d.conform)]),
      styles: { fontSize: 8, textColor: [40, 40, 40] },
      headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
    })
    y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

    for (const p of fiches.programs) {
      if (y > 250) { doc.addPage(); addPageHeader(doc, "Rapport Production"); y = 30 }
      doc.setFontSize(11); doc.setFont("helvetica", "bold"); doc.setTextColor(31, 79, 163)
      doc.text(`Programme ${p.date} ${p.sheetNumber ? `(${p.sheetNumber})` : ""}`, 14, y); y += 6
      doc.setFontSize(9); doc.setFont("helvetica", "normal"); doc.setTextColor(60, 60, 60)
      doc.text(`Responsable: ${p.manager || "-"}  |  Controle qualite: ${p.qualityControl || "-"}  |  Statut: ${p.status}`, 14, y); y += 5
      doc.text(`Equipe/quart: ${p.shifts || "-"}${p.team.length ? `  |  Equipe: ${p.team.join(", ")}` : ""}`, 14, y); y += 5
      doc.text(`Consommables: emballages ${p.consommables.emptyPackaging ?? "-"}, eau ${p.consommables.waterM3 ?? "-"} m3, elec. ${p.consommables.electricityKwh ?? "-"} kWh, groupe ${p.consommables.generatorLiters ?? "-"} L`, 14, y); y += 5
      if (p.incidents) { doc.text(`Incidents: ${p.incidents}`, 14, y); y += 5 }
      if (p.lines.length > 0) {
        autoTable(doc, {
          startY: y,
          head: [["N° lot", "Produit", "Equipe/Machine/Quart", "Produit", "Rejete", "Conforme", "Operateur"]],
          body: p.lines.map((l) => [l.lotNumber || "-", l.productName, [l.machine, l.shift].filter(Boolean).join(" / ") || "-", String(l.producedQty), String(l.rejectedQty), String(l.conformQty), l.operator || "-"]),
          styles: { fontSize: 7.5, textColor: [40, 40, 40] },
          headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
        })
        y = (doc as AutoTableDoc).lastAutoTable.finalY + 6
      } else {
        doc.text("Aucune fiche/lot renseigne pour ce jour.", 14, y); y += 6
      }
    }
  }

  if (data) {
    if (y > 240) { doc.addPage(); addPageHeader(doc, "Rapport Production"); y = 30 }
    const ps = data.productionSummary
    doc.setFontSize(13)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(31, 79, 163)
    doc.text("Mouvements de stock (production)", 14, y); y += 8
    doc.setFontSize(10)
    doc.setFont("helvetica", "normal")
    doc.setTextColor(60, 60, 60)
    doc.text("Total produit: " + ps.totalProduced, 14, y); y += 6
    doc.text("Ordres: " + ps.productionCount, 14, y); y += 6
    doc.text("Entrees stock: " + ps.totalIn, 14, y); y += 6
    doc.text("Pertes: " + ps.totalLoss, 14, y); y += 6
    doc.text("Ajustements sortants: " + (ps.totalAdjustOut ?? 0), 14, y); y += 10

    if ((data.productionByDay ?? []).some((d) => d.quantity > 0)) {
      doc.setFont("helvetica", "bold"); doc.setTextColor(31, 79, 163)
      doc.text("Production stock / jour", 14, y); y += 2
      autoTable(doc, {
        startY: y,
        head: [["Jour", "Quantite produite"]],
        body: data.productionByDay.filter((d) => d.quantity > 0).map((d) => [d.name, String(d.quantity)]),
        styles: { fontSize: 9, textColor: [40, 40, 40] },
        headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
      })
      y = (doc as AutoTableDoc).lastAutoTable.finalY + 8
    }

    if ((data.productionMovements ?? []).length > 0) {
      doc.setFont("helvetica", "bold"); doc.setTextColor(31, 79, 163)
      doc.text("Derniers mouvements production", 14, y); y += 2
      autoTable(doc, {
        startY: y,
        head: [["Date", "Produit", "Format", "Qte", "Raison"]],
        body: data.productionMovements.map((m) => [
          new Date(m.createdAt).toLocaleDateString("fr-FR"), m.productName, m.format, "+" + m.quantity, m.reason || "-",
        ]),
        styles: { fontSize: 8, textColor: [40, 40, 40] },
        headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
      })
    }
  }

  finalizePDF(doc, "Rapport Production", "rapport-production-" + todayShort() + ".pdf")
}

export function exportProductionExcel(data: ProductionData | null | undefined, fiches?: FicheProductionReport | null) {
  const wb = XLSX.utils.book_new()

  if (fiches) {
    const fs = fiches.summary
    const resume: (string | number)[][] = [
      ["Indicateur", "Valeur"],
      ["Periode", fiches.periodLabel],
      ["Fiches", fs.fiches],
      ["Jours avec fiche", fs.daysWithFiche],
      ["Jours de la periode", fs.daysInPeriod],
      ["Produit (fiches)", fs.produced],
      ["Rejete", fs.rejected],
      ["Conforme", fs.conform],
      ["Produits/lots", fs.lots],
      ["Taux de conformite (%)", fs.produced > 0 ? Math.round((fs.conform / fs.produced) * 1000) / 10 : 0],
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resume), "Fiches resume")
    const parJour: (string | number)[][] = [["Jour", "Date", "Fiche", "Produit", "Rejete", "Conforme"], ...fiches.byDay.map((d) => [d.name, d.date, d.hasFiche ? (d.sheetNumber || "Oui") : "Aucune", d.produced, d.rejected, d.conform])]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(parJour), "Fiches par jour")
    const parProduit: (string | number)[][] = [["Produit", "Lots", "Produit", "Rejete", "Conforme"], ...fiches.byProduct.map((p) => [p.product, p.lots, p.produced, p.rejected, p.conform])]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(parProduit), "Fiches produits")
    const prog: (string | number)[][] = [["Date", "Fiche", "Responsable", "Controle qualite", "Equipe/quart", "Equipe derivee", "Emballages vides", "Eau m3", "Elec. kWh", "Groupe L", "Arret min", "Panne min", "Conforme", "Rejete", "Produit", "Incidents"],
      ...fiches.programs.map((p) => [p.date, p.sheetNumber || "", p.manager || "", p.qualityControl || "", p.shifts || "", p.team.join(", "), p.consommables.emptyPackaging ?? "", p.consommables.waterM3 ?? "", p.consommables.electricityKwh ?? "", p.consommables.generatorLiters ?? "", p.consommables.outageMinutes ?? "", p.consommables.machineDowntimeMinutes ?? "", p.totals.conform, p.totals.rejected, p.totals.produced, p.incidents || ""])]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(prog), "Programmes")
    const lignes: (string | number)[][] = [["Date", "Fiche", "N° lot", "Produit", "Code", "Quart", "Machine", "Heure debut", "Heure fin", "Produit", "Rejete", "Conforme", "Unite", "Operateur", "Qualite", "Notes"],
      ...fiches.programs.flatMap((p) => p.lines.map((l) => [p.date, p.sheetNumber || "", l.lotNumber || "", l.productName, l.productCode || "", l.shift || "", l.machine || "", l.startTime || "", l.endTime || "", l.producedQty, l.rejectedQty, l.conformQty, l.unit || "", l.operator || "", l.qualityStatus || "", l.notes || ""]))]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lignes), "Lots et equipes")
  }

  if (data) {
    const ps = data.productionSummary
    const summary: (string | number)[][] = [["Indicateur", "Valeur"], ["Total produit (mouvements)", ps.totalProduced], ["Ordres", ps.productionCount], ["Entrees stock", ps.totalIn], ["Pertes", ps.totalLoss], ["Ajustements sortants", ps.totalAdjustOut ?? 0]]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), fiches ? "Stock resume" : "Resume")
    const daily: (string | number)[][] = [["Jour", "Quantite"], ...data.productionByDay.map((d) => [d.name, d.quantity])]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(daily), fiches ? "Stock par jour" : "Par jour")
    const mvts: (string | number)[][] = [["Date", "Produit", "Format", "Qte", "Raison"], ...data.productionMovements.map((m) => [new Date(m.createdAt).toLocaleDateString("fr-FR"), m.productName, m.format, m.quantity, m.reason || ""])]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mvts), fiches ? "Stock mouvements" : "Mouvements")
  }

  XLSX.writeFile(wb, "rapport-production-" + todayShort() + ".xlsx")
}

export function exportCaissePDF(data: CaisseData) {
  const doc = createDoc()
  addCoverPage(doc, "Rapport Caisse", REPORT_VERSION)
  doc.addPage()
  addPageHeader(doc, "Rapport Caisse")
  let y = 30

  const cs = data.cashSessionsSummary
  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Resume", 14, y); y += 8
  doc.setFontSize(10)
  doc.setFont("helvetica", "normal")
  doc.setTextColor(60, 60, 60)
  doc.text("Sessions: " + cs.totalSessions, 14, y); y += 6
  doc.text("Ouvertes: " + cs.openSessions, 14, y); y += 6
  doc.text("Fermees: " + cs.closedSessions, 14, y); y += 6
  doc.text("Solde total ouverture: " + fmt(cs.totalOpening), 14, y); y += 6
  doc.text("Solde total cloture: " + fmt(cs.totalClosing), 14, y); y += 6
  doc.text("Attendu (jour): " + fmt(data.summary?.cashExpected ?? 0), 14, y); y += 6
  doc.text("Ecart cumule: " + fmt(data.cashSessionsByDay.reduce((a, d) => a + (d.gap ?? 0), 0)), 14, y); y += 12

  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Recapitulatif / jour", 14, y); y += 2
  autoTable(doc, {
    startY: y,
    head: [["Date", "Sessions", "Ouverture", "Cloture", "Ecart"]],
    body: data.cashSessionsByDay.map((d) => [
      d.name, String(d.sessions), fmt(d.openingTotal),
      d.closingTotal !== null ? fmt(d.closingTotal) : "-",
      d.gap !== null ? (d.gap > 0 ? "+" : "") + fmt(d.gap) : "-",
    ]),
    styles: { fontSize: 8, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })

  finalizePDF(doc, "Rapport Caisse", "rapport-caisse-" + todayShort() + ".pdf")
}

export function exportCaisseExcel(data: CaisseData) {
  const wb = XLSX.utils.book_new()
  const resume: (string | number)[][] = [
    ["Indicateur", "Valeur"],
    ["Sessions", data.cashSessionsSummary.totalSessions],
    ["Ouvertes", data.cashSessionsSummary.openSessions],
    ["Fermees", data.cashSessionsSummary.closedSessions],
    ["Solde ouverture", data.cashSessionsSummary.totalOpening],
    ["Solde cloture", data.cashSessionsSummary.totalClosing],
    ["Attendu (jour)", data.summary?.cashExpected ?? 0],
    ["Ecart cumule", data.cashSessionsByDay.reduce((a, d) => a + (d.gap ?? 0), 0)],
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resume), "Resume")
  const daily: (string | number | null)[][] = [["Date", "Sessions", "Ouverture", "Cloture", "Ecart"], ...data.cashSessionsByDay.map((d) => [d.name, d.sessions, d.openingTotal, d.closingTotal, d.gap])]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(daily), "Recapitulatif")
  XLSX.writeFile(wb, "rapport-caisse-" + todayShort() + ".xlsx")
}

// ─── LOTS ─────────────────────────────────────────────────────

export function exportLotsPDF(data: LotsData) {
  const doc = createDoc()
  addCoverPage(doc, "Rapport Lots", REPORT_VERSION)
  doc.addPage()
  addPageHeader(doc, "Rapport Lots")
  let y = 30

  const ls = data.lotSummary
  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Resume", 14, y); y += 8
  doc.setFontSize(10)
  doc.setFont("helvetica", "normal")
  doc.setTextColor(60, 60, 60)
  doc.text("Total lots: " + ls.totalLots, 14, y); y += 6
  doc.text("Lots actifs: " + ls.activeLots, 14, y); y += 6
  doc.text("Total produit: " + ls.totalProduced, 14, y); y += 6
  doc.text("Stock restant: " + ls.totalRemaining, 14, y); y += 6
  doc.text("Valeur du stock restant: " + fmt(data.lots.reduce((a, l) => a + l.remainingQuantity * (l.price ?? 0), 0)), 14, y); y += 6
  doc.text("Expirent < 30 j: " + data.lots.filter((l) => l.status === "ACTIVE" && l.expiryDate && new Date(l.expiryDate).getTime() <= Date.now() + 30 * 86400000).length, 14, y); y += 12

  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text("Details des lots", 14, y); y += 2
  autoTable(doc, {
    startY: y,
    head: [["Numero", "Produit", "Format", "Produit (qte)", "Restant", "Statut", "Production", "Expiration"]],
    body: data.lots.map((l) => [
      l.lotNumber, l.productName, l.format, String(l.initialQuantity), String(l.remainingQuantity),
      LOT_STATUS_LBL[l.status] ?? l.status,
      new Date(l.productionDate).toLocaleDateString("fr-FR"),
      l.expiryDate ? new Date(l.expiryDate).toLocaleDateString("fr-FR") : "-",
    ]),
    styles: { fontSize: 7, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })

  finalizePDF(doc, "Rapport Lots", "rapport-lots-" + todayShort() + ".pdf")
}

export function exportLotsExcel(data: LotsData) {
  const wb = XLSX.utils.book_new()
  const ls = data.lotSummary
  const summary: (string | number)[][] = [["Indicateur", "Valeur"], ["Total lots", ls.totalLots], ["Lots actifs", ls.activeLots], ["Total produit", ls.totalProduced], ["Stock restant", ls.totalRemaining], ["Valeur du stock restant", data.lots.reduce((a, l) => a + l.remainingQuantity * (l.price ?? 0), 0)], ["Expirent < 30 j", data.lots.filter((l) => l.status === "ACTIVE" && l.expiryDate && new Date(l.expiryDate).getTime() <= Date.now() + 30 * 86400000).length]]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), "Resume")
  const lots: (string | number)[][] = [["Numero", "Produit", "Format", "Produit (qte)", "Restant", "Statut", "Allocations", "Production", "Expiration"], ...data.lots.map((l) => [l.lotNumber, l.productName, l.format, l.initialQuantity, l.remainingQuantity, LOT_STATUS_LBL[l.status] ?? l.status, l.allocationCount, new Date(l.productionDate).toLocaleDateString("fr-FR"), l.expiryDate ? new Date(l.expiryDate).toLocaleDateString("fr-FR") : ""])]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lots), "Lots")
  XLSX.writeFile(wb, "rapport-lots-" + todayShort() + ".xlsx")
}

// ─── CLOTURE DE CAISSE (une session) ──────────────────────────

export interface CashMovementRow {
  id: string
  type: string
  amount: number
  reason: string
  reference: string | null
  createdById: string
  author: string | null
  createdAt: string
}

export interface ClotureReport {
  session: {
    id: string
    status: string
    openedAt: string
    closedAt: string | null
    openingBalance: number
    closingBalance: number | null
    reportGeneratedAt: string | null
    reportReference: string | null
  }
  pointOfSale: { id: string; name: string; code: string; address: string | null; city: string | null } | null
  seller: { id: string; name: string | null; email: string; role: string } | null
  reconciliation: {
    openingBalance: number
    revenue: number
    cashIn?: number
    cashOut?: number
    expected: number
    closingBalance: number | null
    gap: number | null
  }
  totals: { orders: number; items: number; products: number; movements: number; cashMovements?: number }
  orders: {
    id: string
    orderNumber: string
    createdAt: string
    customerName: string | null
    paymentMethod: string | null
    paymentMethodLabel: string
    paymentStatus: string
    total: number
    items: number
  }[]
  soldByProduct: { variantId: string; productName: string; format: string | null; quantity: number; amount: number }[]
  paymentBreakdown: { method: string; count: number; amount: number }[]
  cashMovements?: CashMovementRow[]
  movements: {
    id: string
    createdAt: string
    type: string
    typeLabel: string
    productName: string
    format: string | null
    quantity: number
    reason: string | null
    reference: string | null
    lotId: string | null
  }[]
}

function sectionTitle(doc: jsPDF, y: number, title: string) {
  doc.setFontSize(13)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(31, 79, 163)
  doc.text(title, 14, y)
  doc.setDrawColor(31, 79, 163)
  doc.setLineWidth(0.3)
  doc.line(14, y + 1.5, 196, y + 1.5)
  return y + 7
}

function kv(doc: jsPDF, y: number, label: string, value: string) {
  doc.setFontSize(9)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(90, 90, 90)
  doc.text(label, 14, y)
  doc.setFont("helvetica", "normal")
  doc.setTextColor(40, 40, 40)
  doc.text(value, 62, y)
  return y + 5.5
}

export function exportClotureCaissePDF(data: ClotureReport) {
  const doc = createDoc()
  const title = "FICHE D'ARRÊTÉ DE CAISSE JOURNALIER"

  const header = (full: boolean) => {
    try {
      doc.addImage(LOGO_BADGE_BASE64, "PNG", 2, 4.5, 10, 10)
    } catch { /* skip */ }
    doc.setFontSize(13)
    doc.setFont("helvetica", "bold")
    doc.setTextColor(31, 79, 163)
    doc.text("LCG  –  La Congolaise des Glaçons", 14, 13)
    doc.setFontSize(8)
    doc.setFont("helvetica", "normal")
    doc.setTextColor(60, 60, 60)
    doc.text("Service commercial – Tél. 06 739 49 49 / 05 607 91 91", 14, 17.5)
    doc.text("97, rue Ewo, Ouenzé – Brazzaville, République du Congo  |  site web : www.lcg.cg  |  email : contact@lcg.cg", 14, 21.5)
    doc.setFontSize(7.5)
    doc.setTextColor(90, 90, 90)
    doc.text("SARL au capital de 1 000 000 FCFA  –  RCCM : CG-BZV-01-2025-B12-00-146  –  NIU : M250000007225623", 14, 25.5)
    doc.setDrawColor(31, 79, 163)
    doc.setLineWidth(0.5)
    doc.line(14, 27.5, 196, 27.5)
    if (full) {
      doc.setFontSize(15)
      doc.setFont("helvetica", "bold")
      doc.setTextColor(40, 40, 40)
      doc.text(title, 105, 34.5, { align: "center" })
      doc.setFontSize(8.5)
      doc.setFont("helvetica", "normal")
      doc.setTextColor(120, 120, 120)
      doc.text("À remplir par le caissier ou la caissière à la fin de chaque service", 105, 39.5, { align: "center" })
    }
  }

  addCoverPage(
    doc,
    title,
    REPORT_VERSION,
    [data.session.reportReference, new Date(data.session.openedAt).toLocaleDateString("fr-FR")].filter(Boolean).join("  |  "),
  )
  doc.addPage()
  header(true)
  let y = 46

  const spaceFor = (needed: number) => {
    const pageHeight = doc.internal.pageSize.height
    if (y + needed > pageHeight - 18) {
      doc.addPage()
      header(false)
      y = 46
    }
  }

  // ── Identification ──
  const opened = new Date(data.session.openedAt)
  const closed = data.session.closedAt ? new Date(data.session.closedAt) : null
  y = sectionTitle(doc, y, "Identification de la fiche")
  y = kv(doc, y, "Date", opened.toLocaleDateString("fr-FR"))
  y = kv(doc, y, "N° de caisse", data.session.reportReference ?? data.session.id)
  y = kv(doc, y, "Caissier(ère)", data.seller?.name ?? data.seller?.email ?? "-")
  y = kv(doc, y, "Point de vente", data.pointOfSale ? `${data.pointOfSale.name} (${data.pointOfSale.code})` : "-")
  y = kv(doc, y, "Heure d'ouverture", opened.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }))
  y = kv(doc, y, "Heure de clôture", closed ? closed.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) : "Session encore ouverte")
  y += 6

  // ── 1. Ventes du jour ──
  spaceFor(40)
  y = sectionTitle(doc, y, "1. VENTES DU JOUR")
  if (data.soldByProduct.length === 0) {
    doc.setFontSize(9)
    doc.setTextColor(120, 120, 120)
    doc.text("Aucune vente enregistrée sur cette session.", 14, y)
    y += 8
  } else {
    autoTable(doc, {
      startY: y,
      pageBreak: "avoid",
      head: [["Produit", "Format", "Quantité", "Prix unitaire (FCFA)", "Montant (FCFA)"]],
      body: data.soldByProduct.map((row) => [
        row.productName,
        row.format ?? "-",
        String(row.quantity),
        fmt(row.quantity ? row.amount / row.quantity : 0),
        fmt(row.amount),
      ]),
      foot: [["Total", "", String(data.totals.items), "", fmt(data.soldByProduct.reduce((sum, row) => sum + row.amount, 0))]],
      styles: { fontSize: 8.5, textColor: [40, 40, 40] },
      headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
      footStyles: { fillColor: [235, 240, 250], fontStyle: "bold", textColor: [31, 79, 163] },
    })
    y = (doc as AutoTableDoc).lastAutoTable.finalY + 8
  }

  // ── 2. Encaissements par mode de paiement ──
  spaceFor(30)
  y = sectionTitle(doc, y, "2. ENCAISSEMENTS PAR MODE DE PAIEMENT")
  autoTable(doc, {
startY: y,
      pageBreak: "avoid",
      head: [["Mode de paiement", "Montant (FCFA)", "Références / observations"]],
    body: data.paymentBreakdown.length > 0
      ? data.paymentBreakdown.map((row) => [PAYMENT_METHOD_LBL[row.method] ?? row.method, fmt(row.amount), ""])
      : [["-", "", ""]],
    foot: [["TOTAL ENCAISSÉ", fmt(data.paymentBreakdown.reduce((sum, row) => sum + row.amount, 0)), ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
    footStyles: { fillColor: [235, 240, 250], fontStyle: "bold", textColor: [31, 79, 163] },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

    // -- 3. Mouvements manuels de caisse --
  const cashInRows = (data.cashMovements ?? []).filter((m) => m.type === "IN")
  const cashOutRows = (data.cashMovements ?? []).filter((m) => m.type === "OUT")
  const cashInTotal = data.reconciliation.cashIn ?? cashInRows.reduce((s, m) => s + m.amount, 0)
  const cashOutTotal = data.reconciliation.cashOut ?? cashOutRows.reduce((s, m) => s + m.amount, 0)
  spaceFor(34)
  y = sectionTitle(doc, y, "3. MOUVEMENTS MANUELS DE CAISSE")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Type", "Motif", "Référence", "Auteur", "Montant (FCFA)"]],
    body: (data.cashMovements ?? []).length > 0
      ? (data.cashMovements ?? []).map((m) => [
          m.type === "IN" ? "Encaissement" : "Décaissement",
          m.reason,
          m.reference ?? "-",
          m.author ?? "-",
          fmt(m.amount),
        ])
      : [["-", "Aucun mouvement manuel", "-", "-", "0"]],
    foot: [["", "", "", "Encaissements / Décaissements", `${fmt(cashInTotal)} / ${fmt(cashOutTotal)}`]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
    footStyles: { fillColor: [235, 240, 250], fontStyle: "bold", textColor: [31, 79, 163] },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // ── 4. Billetage ──
  spaceFor(56)
  y = sectionTitle(doc, y, "4. BILLETAGE (comptage des espèces)")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    margin: { left: 14 },
    tableWidth: 90,
    head: [["Billets", "Nombre", "Montant (FCFA)"]],
    body: [["10 000", "", ""], ["5 000", "", ""], ["2 000", "", ""], ["1 000", "", ""], ["500", "", ""]],
    foot: [["Sous-total billets", "", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40], cellPadding: 1.4 },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
    footStyles: { fillColor: [235, 240, 250], fontStyle: "bold", textColor: [31, 79, 163] },
  })
  const billetsFinalY = (doc as AutoTableDoc).lastAutoTable.finalY
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    margin: { left: 112 },
    tableWidth: 84,
    head: [["Pièces", "Nombre", "Montant (FCFA)"]],
    body: [["500", "", ""], ["100", "", ""], ["50", "", ""], ["25", "", ""], ["10 et moins", "", ""]],
    foot: [["Sous-total pièces", "", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40], cellPadding: 1.4 },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
    footStyles: { fillColor: [235, 240, 250], fontStyle: "bold", textColor: [31, 79, 163] },
  })
  y = Math.max(billetsFinalY, (doc as AutoTableDoc).lastAutoTable.finalY) + 5
  doc.setFontSize(9)
  doc.setFont("helvetica", "bold")
  doc.setTextColor(40, 40, 40)
  doc.text("Total des espèces comptées : ........................................ FCFA", 14, y + 3)
  y += 10

    // -- 5. Rapprochement de caisse --
  const cashAmount = data.paymentBreakdown.find((row) => row.method === "CASH_ON_DELIVERY")?.amount ?? 0
  const mIn = data.reconciliation.cashIn ?? (data.cashMovements ?? []).filter((m) => m.type === "IN").reduce((s, m) => s + m.amount, 0)
  const mOut = data.reconciliation.cashOut ?? (data.cashMovements ?? []).filter((m) => m.type === "OUT").reduce((s, m) => s + m.amount, 0)
  spaceFor(52)
  y = sectionTitle(doc, y, "5. RAPPROCHEMENT DE CAISSE")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Calcul", "Montant (FCFA)"]],
    body: [
      ["A. Fonds de caisse à l'ouverture", fmt(data.reconciliation.openingBalance)],
      ["B. Encaissements ventes (tous modes, payés)", fmt(data.reconciliation.revenue)],
      ["B'. Encaissements manuels (tableau 3)", fmt(mIn)],
      ["C. Décaissements manuels (tableau 3)", fmt(mOut)],
      ["D. Solde théorique (A + B + B' - C)", fmt(data.reconciliation.expected)],
      ["E. Espèces réellement comptées (billetage)", data.reconciliation.closingBalance === null ? "" : fmt(data.reconciliation.closingBalance)],
      ["F. Écart (E - D)", data.reconciliation.gap === null ? "" : fmt(data.reconciliation.gap)],
      ["Espèces ventes (info)", fmt(cashAmount)],
    ],
    styles: { fontSize: 8.5, textColor: [40, 40, 40], cellPadding: 1.4 },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 5

  // ── Observations ──
  spaceFor(30)
  y = sectionTitle(doc, y, "OBSERVATIONS")
  doc.setDrawColor(160, 160, 160)
  doc.setLineWidth(0.2)
  doc.rect(14, y, 182, 18)
  y += 26

  // ── Signatures ──
  spaceFor(30)
  const sig = (x: number, label: string) => {
    doc.setFontSize(9)
    doc.setFont("helvetica", "normal")
    doc.setTextColor(90, 90, 90)
    doc.text(label, x, y)
    doc.setDrawColor(160, 160, 160)
    doc.setLineWidth(0.2)
    doc.line(x, y + 13, x + 54, y + 13)
    doc.setFontSize(8)
    doc.setTextColor(120, 120, 120)
    doc.text("Nom :", x, y + 21)
    doc.line(x + 12, y + 21, x + 54, y + 21)
  }
  sig(14, "Le caissier / la caissière")
  sig(74, "Le superviseur commercial")
  sig(134, "La Direction")
  y += 26

  finalizePDF(doc, title, `cloture-caisse-${(data.session.reportReference ?? todayShort()).replace(/[^\w-]/g, "")}.pdf`)
}
export function exportClotureCaisseExcel(data: ClotureReport) {
  const wb = XLSX.utils.book_new()

  const resume: (string | number | null)[][] = [
    ["Indicateur", "Valeur"],
    ["Reference rapport", data.session.reportReference ?? ""],
    ["Point de vente", data.pointOfSale?.name ?? ""],
    ["Code point de vente", data.pointOfSale?.code ?? ""],
    ["Vendeur", data.seller?.name ?? ""],
    ["Ouverture", data.session.openedAt],
    ["Cloture", data.session.closedAt ?? "Session ouverte"],
    ["Statut", data.session.status],
    ["Transactions", data.totals.orders],
    ["Articles vendus", data.totals.items],
    ["References produits", data.totals.products],
    ["Mouvements de stock", data.totals.movements],
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resume), "Resume")

  const arrears: (string | number | null)[][] = [
    ["Fond de caisse", "Chiffre d'affaires", "Encaissements manuels", "Décaissements manuels", "Attendu", "Compté réel", "Écart"],
    [
      data.reconciliation.openingBalance,
      data.reconciliation.revenue,
      data.reconciliation.cashIn ?? 0,
      data.reconciliation.cashOut ?? 0,
      data.reconciliation.expected,
      data.reconciliation.closingBalance,
      data.reconciliation.gap,
    ],
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(arrears), "Arras")

  const cashMvs: (string | number)[][] = [
    ["Date", "Type", "Motif", "Référence", "Auteur", "Montant"],
    ...(data.cashMovements ?? []).map((m) => [
      m.createdAt, m.type === "IN" ? "Encaissement" : "Décaissement", m.reason, m.reference ?? "", m.author ?? "", m.amount,
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(cashMvs), "Mouvements caisse")

  const ventes: (string | number)[][] = [
    ["Quantite vendue", "Montant", "Produit", "Format", "Variante"],
    ...data.soldByProduct.map((row) => [row.quantity, row.amount, row.productName, row.format ?? "", row.variantId]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ventes), "Quantites vendues")

  const transactions: (string | number)[][] = [
    ["Heure", "Piece", "Client", "Articles", "Paiement", "Statut", "Montant"],
    ...data.orders.map((order) => [
      order.createdAt, order.orderNumber, order.customerName ?? "", order.items,
      order.paymentMethodLabel, order.paymentStatus, order.total,
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(transactions), "Transactions")

  const mouvements: (string | number)[][] = [
    ["Heure", "Type", "Produit", "Format", "Quantite", "Reference", "Lot", "Motif"],
    ...data.movements.map((m) => [
      m.createdAt, m.typeLabel, m.productName, m.format ?? "", m.quantity, m.reference ?? "", m.lotId ?? "", m.reason ?? "",
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mouvements), "Mouvements")

  const paiements: (string | number)[][] = [
    ["Mode", "Transactions", "Montant"],
    ...data.paymentBreakdown.map((row) => [PAYMENT_METHOD_LBL[row.method] ?? row.method, row.count, row.amount]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(paiements), "Paiements")

  XLSX.writeFile(wb, `cloture-caisse-${(data.session.reportReference ?? todayShort()).replace(/[^\w-]/g, "")}.xlsx`)
}

// ─── RAPPORT D'UNE JOURNÉE ─────────────────────────────────────

export function exportJourneePDF(data: JourneeReport) {
  const title = "Rapport Journalier — Synthèse d'une journée"
  const doc = createDoc()
  addCoverPage(doc, title, REPORT_VERSION, data.label)
  doc.addPage()
  addPageHeader(doc, "Rapport Journalier")
  let y = 30

  const pageHeight = doc.internal.pageSize.height
  const spaceFor = (needed: number) => {
    if (y + needed > pageHeight - 18) {
      doc.addPage()
      addPageHeader(doc, "Rapport Journalier")
      y = 30
    }
  }

  // ── Synthèse ──
  y = sectionTitle(doc, y, "Synthèse de la journée")
  y = kv(doc, y, "Journée", data.label)
  if (data.selectedPos) y = kv(doc, y, "Point de vente", data.selectedPos.name)
  y = kv(doc, y, "Chiffre d'affaires", fmt(data.summary.revenue))
  y = kv(doc, y, "Commandes", String(data.summary.orders))
  y = kv(doc, y, "Articles vendus", String(data.summary.items))
  y = kv(doc, y, "Panier moyen", fmt(data.summary.avgOrder))
  y = kv(doc, y, "Commandes payées", String(data.summary.paidOrders))
  y = kv(doc, y, "Annulées", String(data.summary.cancelled))
  y = kv(doc, y, "Écart caisse", fmt(data.cashSummary.totalGap))
  y += 6

  // ── Encaissements ──
  spaceFor(30)
  y = sectionTitle(doc, y, "Encaissements par mode de paiement")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Mode de paiement", "Transactions", "Montant"]],
    body: data.paymentBreakdown.length > 0
      ? data.paymentBreakdown.map((row) => [PAYMENT_METHOD_LBL[row.method] ?? row.method, String(row.count), fmt(row.amount)])
      : [["-", "", ""]],
    foot: [["TOTAL", String(data.summary.paidOrders), fmt(data.summary.revenue)]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
    footStyles: { fillColor: [235, 240, 250], fontStyle: "bold", textColor: [31, 79, 163] },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // ── Commandes par statut ──
  spaceFor(30)
  y = sectionTitle(doc, y, "Commandes par statut")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Statut", "Commandes", "Montant"]],
    body: data.ordersByStatus.length > 0
      ? data.ordersByStatus.map((row) => [STATUS_LBL[row.status] ?? row.status, String(row.count), fmt(row.total)])
      : [["-", "", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // ── Répartition par point de vente ──
  spaceFor(30)
  y = sectionTitle(doc, y, "Répartition par point de vente")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Point de vente", "Commandes", "Chiffre d'affaires"]],
    body: data.byPointOfSale.length > 0
      ? data.byPointOfSale.map((row) => [row.name, String(row.orders), fmt(row.revenue)])
      : [["-", "", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // ── Répartition par caissier ──
  spaceFor(30)
  y = sectionTitle(doc, y, "Répartition par caissier")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Caissier(ère)", "Commandes", "Chiffre d'affaires"]],
    body: data.byCashier.length > 0
      ? data.byCashier.map((row) => [row.name, String(row.orders), fmt(row.revenue)])
      : [["-", "", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // ── Top produits ──
  spaceFor(30)
  y = sectionTitle(doc, y, "Top produits du jour")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Produit", "Quantité", "Montant"]],
    body: data.topProducts.length > 0
      ? data.topProducts.map((row) => [row.name, String(row.quantity), fmt(row.amount)])
      : [["-", "", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // ── Sessions de caisse ──
  spaceFor(30)
  y = sectionTitle(doc, y, "Sessions de caisse")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Caissier(ère)", "PDV", "Statut", "Ouverture", "Fond", "Clôture", "Écart"]],
    body: data.cashSessions.length > 0
      ? data.cashSessions.map((c) => [
          c.cashier ?? "-",
          c.pointOfSale,
          c.status,
          new Date(c.openedAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
          fmt(c.openingBalance),
          c.closingBalance === null ? "—" : fmt(c.closingBalance),
          c.gap === null ? "—" : fmt(c.gap),
        ])
      : [["-", "", "", "", "", "", ""]],
    styles: { fontSize: 8, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // ── Détail des commandes ──
  spaceFor(30)
  y = sectionTitle(doc, y, "Détail des commandes")
  autoTable(doc, {
    startY: y,
    pageBreak: "auto",
    head: [["Heure", "N°", "Client", "Caissier", "PDV", "Articles", "Paiement", "Statut", "Montant"]],
    body: data.orders.length > 0
      ? data.orders.map((o) => [
          new Date(o.createdAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }),
          o.orderNumber,
          o.customerName ?? "-",
          o.cashier ?? "-",
          o.pointOfSale ?? "-",
          String(o.items),
          PAYMENT_METHOD_LBL[o.paymentMethod ?? ""] ?? o.paymentMethod ?? "-",
          STATUS_LBL[o.status] ?? o.status,
          fmt(o.total),
        ])
      : [["-", "", "", "", "", "", "", "", ""]],
    styles: { fontSize: 7.5, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
  })

  finalizePDF(doc, title, "rapport-journee-" + data.date.replace(/-/g, "") + ".pdf")
}

export function exportJourneeExcel(data: JourneeReport) {
  const wb = XLSX.utils.book_new()

  const resume: (string | number)[][] = [
    ["Indicateur", "Valeur"],
    ["Journée", data.label],
    ["Point de vente", data.selectedPos?.name ?? "Tous"],
    ["Chiffre d'affaires", data.summary.revenue],
    ["Commandes", data.summary.orders],
    ["Articles vendus", data.summary.items],
    ["Panier moyen", data.summary.avgOrder],
    ["Commandes payées", data.summary.paidOrders],
    ["Annulées", data.summary.cancelled],
    ["Écart caisse", data.cashSummary.totalGap],
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resume), "Resume")

  const paiements: (string | number)[][] = [
    ["Mode", "Transactions", "Montant"],
    ...data.paymentBreakdown.map((row) => [PAYMENT_METHOD_LBL[row.method] ?? row.method, row.count, row.amount]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(paiements), "Encaissements")

  const statuts: (string | number)[][] = [
    ["Statut", "Commandes", "Montant"],
    ...data.ordersByStatus.map((row) => [STATUS_LBL[row.status] ?? row.status, row.count, row.total]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(statuts), "Statuts")

  const top: (string | number)[][] = [
    ["Produit", "Quantite", "Montant"],
    ...data.topProducts.map((row) => [row.name, row.quantity, row.amount]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(top), "Top Produits")

  const parPdv: (string | number)[][] = [
    ["Point de vente", "Commandes", "Chiffre d'affaires"],
    ...data.byPointOfSale.map((row) => [row.name, row.orders, row.revenue]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(parPdv), "Par PDV")

  const parCaissier: (string | number)[][] = [
    ["Caissier", "Commandes", "Chiffre d'affaires"],
    ...data.byCashier.map((row) => [row.name, row.orders, row.revenue]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(parCaissier), "Par caissier")

  const sessions: (string | number | null)[][] = [
    ["Caissier", "PDV", "Statut", "Ouverture", "Fond", "Cloture", "Ecart", "Reference"],
    ...data.cashSessions.map((c) => [
      c.cashier ?? "", c.pointOfSale, c.status, c.openedAt, c.openingBalance, c.closingBalance, c.gap, c.reportReference ?? "",
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sessions), "Sessions caisse")

  const commandes: (string | number)[][] = [
    ["Heure", "Numero", "Client", "Caissier", "PDV", "Articles", "Paiement", "Statut", "Montant"],
    ...data.orders.map((o) => [
      o.createdAt, o.orderNumber, o.customerName ?? "", o.cashier ?? "", o.pointOfSale ?? "",
      o.items, PAYMENT_METHOD_LBL[o.paymentMethod ?? ""] ?? o.paymentMethod ?? "", STATUS_LBL[o.status] ?? o.status, o.total,
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(commandes), "Commandes")

  XLSX.writeFile(wb, "rapport-journee-" + data.date.replace(/-/g, "") + ".xlsx")
}

export function exportGlobalPDF(data: GlobalReport) {
  const title = "Rapport Global — Synthèse de tous les processus"
  const doc = createDoc()
  addCoverPage(doc, title, REPORT_VERSION, data.periodLabel + "  |  du " + new Date(data.from).toLocaleDateString("fr-FR") + " au " + new Date(data.to).toLocaleDateString("fr-FR"))
  doc.addPage()
  addPageHeader(doc, "Rapport Global")
  let y = 30
  const pageHeight = doc.internal.pageSize.height
  const spaceFor = (needed: number) => {
    if (y + needed > pageHeight - 18) {
      doc.addPage()
      addPageHeader(doc, "Rapport Global")
      y = 30
    }
  }

  const tableHeadStyles = { fillColor: [31, 79, 163] as [number, number, number], textColor: [255, 255, 255] as [number, number, number], fontStyle: "bold" as const }

  // Synthèse
  y = sectionTitle(doc, y, "1. Synthèse de la période")
  y = kv(doc, y, "Période", data.periodLabel)
  y = kv(doc, y, "Point de vente", data.selectedPos?.name ?? "Tous")
  y = kv(doc, y, "Chiffre d'affaires", fmt(data.kpi.revenue))
  y = kv(doc, y, "Commandes actives", String(data.kpi.orders))
  y = kv(doc, y, "Commandes encaissées", String(data.kpi.paidOrders))
  y = kv(doc, y, "Commandes annulées", String(data.kpi.cancelledOrders))
  y = kv(doc, y, "Articles vendus", String(data.kpi.items))
  y = kv(doc, y, "Panier moyen", fmt(data.kpi.avgOrder))
  y += 6

  // Encaissements
  spaceFor(30)
  y = sectionTitle(doc, y, "2. Encaissements par mode")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Mode", "Transactions", "Montant"]],
    body: data.paymentBreakdown.length > 0 ? data.paymentBreakdown.map((r) => [PAYMENT_METHOD_LBL[r.method] ?? r.method, String(r.count), fmt(r.total)]) : [["-", "", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: tableHeadStyles,
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // Commandes par statut
  spaceFor(30)
  y = sectionTitle(doc, y, "3. Commandes par statut")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Statut", "Commandes", "Montant"]],
    body: data.ordersByStatus.length > 0 ? data.ordersByStatus.map((r) => [STATUS_LBL[r.status] ?? r.status, String(r.count), fmt(r.total)]) : [["-", "", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: tableHeadStyles,
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // Top produits
  spaceFor(30)
  y = sectionTitle(doc, y, "4. Top produits")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Produit", "Quantite", "Montant"]],
    body: data.topProducts.length > 0 ? data.topProducts.map((r) => [r.name, String(r.quantity), fmt(r.revenue)]) : [["-", "", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: tableHeadStyles,
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // Par point de vente
  spaceFor(30)
  y = sectionTitle(doc, y, "5. Répartition par point de vente")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Point de vente", "Commandes", "Chiffre d'affaires", "Stock (u.)"]],
    body: data.byPointOfSale.length > 0 ? data.byPointOfSale.map((r) => [r.name, String(r.orders), fmt(r.revenue), String(r.stockUnits)]) : [["-", "", "", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: tableHeadStyles,
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // Stocks
  spaceFor(30)
  y = sectionTitle(doc, y, "6. Stocks")
  y = kv(doc, y, "Unités en stock", String(data.stock.units))
  y = kv(doc, y, "Variantes", String(data.stock.variants))
  y = kv(doc, y, "Stock faible", String(data.stock.lowStock))
  y = kv(doc, y, "Rupture", String(data.stock.outOfStock))
  y += 6
  spaceFor(30)
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Categorie", "Stock (u.)", "Variantes"]],
    body: data.stockByCategory.length > 0 ? data.stockByCategory.map((r) => [r.name, String(r.totalStock), String(r.variants)]) : [["-", "", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: tableHeadStyles,
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // Approvisionnements & production
  spaceFor(30)
  y = sectionTitle(doc, y, "7. Approvisionnements & production")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Operation", "Quantite"]],
    body: [
      ["Entrées (IN + Retour)", String(data.supply.inbound)],
      ["Production", String(data.production.totalProduced)],
      ["Pertes", String(data.supply.loss)],
      ["Ajustements sortants", String(data.supply.adjustOut)],
    ],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: tableHeadStyles,
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 4
  y = kv(doc, y, "Lots", String(data.lots.totalLots) + " (" + String(data.lots.activeLots) + " actifs) — " + String(data.lots.totalRemaining) + " u. restantes")
  y += 8

  // Réservations / livraisons
  spaceFor(30)
  y = sectionTitle(doc, y, "8. Pré-commandes & livraisons")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Flux", "Total", "En attente", "Confirmées / En cours", "Annulées / Livrées"]],
    body: [
      ["Pré-commandes", String(data.reservations.total), String(data.reservations.pending), String(data.reservations.confirmed), String(data.reservations.cancelled)],
      ["Livraisons", String(data.deliveries.total), String(data.deliveries.inProgress), String(data.deliveries.delivered), ""],
    ],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: tableHeadStyles,
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // Caisse
  spaceFor(30)
  y = sectionTitle(doc, y, "9. Caisse")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Sessions", "Ouvertes", "Fermées", "Fonds", "Clôtures", "Écart"]],
    body: [[String(data.cash.sessions), String(data.cash.open), String(data.cash.closed), fmt(data.cash.totalOpening), fmt(data.cash.totalClosing), fmt(data.cash.totalGap)]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: tableHeadStyles,
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 8

  // Commercial B2B
  spaceFor(30)
  y = sectionTitle(doc, y, "10. Commercial B2B")
  autoTable(doc, {
    startY: y,
    pageBreak: "avoid",
    head: [["Document", "Nombre", "Montant"]],
    body: data.b2b.documents.length > 0 ? data.b2b.documents.map((r) => [B2B_DOC_LBL[r.type] ?? r.type, String(r.count), fmt(r.total)]) : [["-", "", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: tableHeadStyles,
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 4
  y = kv(doc, y, "Créances", fmt(data.b2b.creanceTotal) + " dont " + fmt(data.b2b.creanceOverdue) + " échues")
  y = kv(doc, y, "Factures ouvertes", String(data.b2b.openInvoices) + " — " + String(data.b2b.debtorClients) + " client(s) débiteur(s)")

  // ─── DÉTAILS PAR SECTION (une section par page) ────────────────
  const details = data.details as GlobalDetails | undefined
  const periodNote = data.periodLabel + "  |  PDV : " + (data.selectedPos?.name ?? "Tous")
  const countNote = (shown: number, total: number) => periodNote + "  |  " + shown + " ligne(s) affichée(s) sur " + total

  const detailPage = (heading: string, note: string) => {
    doc.addPage()
    addPageHeader(doc, "Rapport Global — Détails")
    const yy = sectionTitle(doc, 30, heading)
    doc.setFontSize(7.5)
    doc.setFont("helvetica", "normal")
    doc.setTextColor(115, 115, 115)
    doc.text(note, 14, yy + 1.5)
    return yy + 7
  }

  const detailTable = (startY: number, head: string[], body: (string | number)[][]) => {
    autoTable(doc, {
      startY,
      head: [head],
      body: body.length > 0 ? body : [head.map(() => "-")],
      styles: { fontSize: 6.6, textColor: [40, 40, 40], cellPadding: 1.1, overflow: "linebreak" },
      headStyles: { ...tableHeadStyles, fontSize: 6.6, cellPadding: 1.1 },
      margin: { top: 30 },
      willDrawPage: (hook) => {
        if (hook.pageNumber > 1) addPageHeader(doc, "Rapport Global — Détails")
      },
    })
    return (doc as AutoTableDoc).lastAutoTable.finalY
  }

  const sales = details?.sales ?? []
  detailTable(
    detailPage("11. Détail des ventes", countNote(sales.length, details?.salesTotal ?? sales.length)),
    ["Heure", "N° commande", "Client", "Caissière", "Source", "Statut", "Paiement", "Art.", "Total", "PDV"],
    sales.map((s) => [
      dt(s.createdAt),
      s.orderNumber,
      s.customerName ?? "-",
      s.cashier ?? "-",
      SOURCE_LBL[s.source] ?? s.source,
      STATUS_LBL[s.status] ?? s.status,
      (s.paymentMethod ? (PAYMENT_METHOD_LBL[s.paymentMethod] ?? s.paymentMethod) : "-") +
        " (" + (PAYMENT_STATUS_LBL[s.paymentStatus] ?? s.paymentStatus) + ")",
      String(s.items),
      fmt(s.total),
      s.pointOfSale ?? "-",
    ]),
  )

  const saleLines = details?.saleLines ?? []
  detailTable(
    detailPage("12. Ventes par produit", countNote(saleLines.length, details?.saleLinesTotal ?? saleLines.length)),
    ["Date", "N° commande", "Produit", "Format", "Qté", "Montant", "Client", "Caissière", "PDV"],
    saleLines.map((l) => [
      dt(l.createdAt),
      l.orderNumber,
      l.productName,
      l.format,
      String(l.quantity),
      fmt(l.amount),
      l.customerName ?? "-",
      l.cashier ?? "-",
      l.pointOfSale ?? "-",
    ]),
  )

  const prodFormats = details?.productionFormats ?? []
  detailTable(
    detailPage("13. Production par format", periodNote + "  |  " + prodFormats.length + " format(s)"),
    ["Produit", "Format", "Quantité", "Mouvements", "Part", "Lots", "Restant"],
    prodFormats.map((p) => [
      p.productName,
      p.format,
      String(p.quantity),
      String(p.movements),
      p.share + " %",
      String(p.lots),
      String(p.remaining),
    ]),
  )

  const prodMovements = details?.productionMovements ?? []
  detailTable(
    detailPage("14. Mouvements de production", countNote(prodMovements.length, details?.productionMovementsTotal ?? prodMovements.length)),
    ["Heure", "Produit", "Format", "Qté", "Motif", "PDV", "Lot", "Auteur"],
    prodMovements.map((m) => [
      dt(m.createdAt),
      m.productName,
      m.format,
      String(m.quantity),
      m.reason ?? "-",
      m.pointOfSale ?? "-",
      m.lotNumber ?? "-",
      m.author ?? "-",
    ]),
  )

  const movements = details?.movements ?? []
  detailTable(
    detailPage("15. Mouvements de stock", countNote(movements.length, details?.movementsTotal ?? movements.length)),
    ["Heure", "Type", "Produit", "Format", "Qté", "Motif", "PDV", "Lot", "Référence", "Auteur"],
    movements.map((m) => [
      dt(m.createdAt),
      MOVEMENT_LBL[m.type] ?? m.type,
      m.productName,
      m.format,
      String(signedMovementQuantity(m.type, m.quantity)),
      m.reason ?? "-",
      m.pointOfSale ?? "-",
      m.lotNumber ?? "-",
      m.reference ?? "-",
      m.author ?? "-",
    ]),
  )

  const lots = details?.lots ?? []
  detailTable(
    detailPage("16. Lots de production", countNote(lots.length, details?.lotsTotal ?? lots.length)),
    ["N° lot", "Produit", "Format", "Initiale", "Restante", "Production", "Péremption", "Statut", "Auteur"],
    lots.map((l) => [
      l.lotNumber,
      l.productName,
      l.format,
      String(l.initialQuantity),
      String(l.remainingQuantity),
      dOnly(l.productionDate),
      l.expiryDate ? dOnly(l.expiryDate) : "-",
      LOT_STATUS_LBL[l.status] ?? l.status,
      l.createdBy ?? "-",
    ]),
  )

  const stock = details?.stock ?? []
  detailTable(
    detailPage("17. Stock par format", countNote(stock.length, details?.stockTotal ?? stock.length)),
    ["Produit", "Format", "Catégorie", "Stock total", "Par point de vente", "Seuil", "Alerte"],
    stock.map((s) => [
      s.productName,
      s.format,
      s.categoryName,
      String(s.total),
      s.byPointOfSale.map((p) => p.pointOfSale + " : " + String(p.quantity)).join("\n") || "-",
      String(s.threshold),
      s.alert ? "OUI" : "-",
    ]),
  )

  const cashSessions = details?.cashSessions ?? []
  detailTable(
    detailPage("18. Sessions de caisse", countNote(cashSessions.length, details?.cashSessionsTotal ?? cashSessions.length)),
    ["Ouverture", "Fermeture", "Caissier", "PDV", "Fonds", "Clôture", "Écart", "Statut", "Réf. rapport"],
    cashSessions.map((c) => [
      dt(c.openedAt),
      c.closedAt ? dt(c.closedAt) : "en cours",
      c.cashier ?? "-",
      c.pointOfSale ?? "-",
      fmt(c.openingBalance),
      c.closingBalance === null ? "-" : fmt(c.closingBalance),
      c.gap === null ? "-" : fmt(c.gap),
      CASH_STATUS_LBL[c.status] ?? c.status,
      c.reportReference ?? "-",
    ]),
  )

  const deliveries = details?.deliveries ?? []
  detailTable(
    detailPage("19. Livraisons", countNote(deliveries.length, details?.deliveriesTotal ?? deliveries.length)),
    ["Heure", "Client", "Commande", "Mode", "Zone", "Livreur", "Statut", "Frais", "Adresse"],
    deliveries.map((d) => [
      dt(d.createdAt),
      d.customerName ?? "-",
      d.orderNumber ?? "-",
      DELIVERY_MODE_LBL[d.mode] ?? d.mode,
      d.zone ?? "-",
      d.agent ?? "-",
      DELIVERY_STATUS_LBL[d.status] ?? d.status,
      fmt(d.fee),
      d.address ?? "-",
    ]),
  )

  const reservations = details?.reservations ?? []
  detailTable(
    detailPage("20. Pré-commandes", countNote(reservations.length, details?.reservationsTotal ?? reservations.length)),
    ["Créée le", "Client", "Téléphone", "Type", "Date", "Heure", "Statut", "PDV"],
    reservations.map((r) => [
      dt(r.createdAt),
      r.customerName ?? "-",
      r.telephone ?? "-",
      r.type,
      r.date,
      r.heure,
      RESERVATION_STATUS_LBL[r.status] ?? r.status,
      r.pointOfSale ?? "-",
    ]),
  )

  const b2bDocs = details?.b2bDocuments ?? []
  detailTable(
    detailPage("21. Documents commerciaux B2B", countNote(b2bDocs.length, details?.b2bDocumentsTotal ?? b2bDocs.length)),
    ["Heure", "Référence", "Client", "Type", "Montant", "Statut"],
    b2bDocs.map((b) => [
      dt(b.createdAt),
      b.reference,
      b.client ?? "-",
      B2B_DOC_LBL[b.type] ?? b.type,
      fmt(b.total),
      B2B_STATUS_LBL[b.status] ?? b.status,
    ]),
  )

  finalizePDF(doc, title, "rapport-global-" + todayShort() + ".pdf")
}

export function exportGlobalExcel(data: GlobalReport) {
  const wb = XLSX.utils.book_new()

  const resume: (string | number)[][] = [
    ["Indicateur", "Valeur"],
    ["Periode", data.periodLabel],
    ["Du", new Date(data.from).toLocaleDateString("fr-FR")],
    ["Au", new Date(data.to).toLocaleDateString("fr-FR")],
    ["Point de vente", data.selectedPos?.name ?? "Tous"],
    ["Chiffre d'affaires", data.kpi.revenue],
    ["Commandes actives", data.kpi.orders],
    ["Commandes encaissees", data.kpi.paidOrders],
    ["Commandes annulees", data.kpi.cancelledOrders],
    ["Articles vendus", data.kpi.items],
    ["Panier moyen", data.kpi.avgOrder],
    ["Stock (unites)", data.stock.units],
    ["Stock faible", data.stock.lowStock],
    ["Rupture", data.stock.outOfStock],
    ["Production (u.)", data.production.totalProduced],
    ["Pertes (u.)", data.supply.loss],
    ["Creances B2B", data.b2b.creanceTotal],
    ["Creances echues", data.b2b.creanceOverdue],
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resume), "Synthèse")

  const paiements: (string | number)[][] = [
    ["Mode", "Transactions", "Montant"],
    ...data.paymentBreakdown.map((r) => [PAYMENT_METHOD_LBL[r.method] ?? r.method, r.count, r.total]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(paiements), "Encaissements")

  const statuts: (string | number)[][] = [
    ["Statut", "Commandes", "Montant"],
    ...data.ordersByStatus.map((r) => [STATUS_LBL[r.status] ?? r.status, r.count, r.total]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(statuts), "Statuts")

  const top: (string | number)[][] = [
    ["Produit", "Quantite", "Montant"],
    ...data.topProducts.map((r) => [r.name, r.quantity, r.revenue]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(top), "Top Produits")

  const parPdv: (string | number)[][] = [
    ["Point de vente", "Commandes", "Chiffre d'affaires", "Stock (u.)"],
    ...data.byPointOfSale.map((r) => [r.name, r.orders, r.revenue, r.stockUnits]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(parPdv), "Par PDV")

  const stocks: (string | number)[][] = [
    ["Categorie", "Stock (u.)", "Variantes"],
    ...data.stockByCategory.map((r) => [r.name, r.totalStock, r.variants]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(stocks), "Stocks")

  const flux: (string | number)[][] = [
    ["Flux", "Total", "En attente", "Confirmées / En cours", "Annulées / Livrées"],
    ["Pre-commandes", data.reservations.total, data.reservations.pending, data.reservations.confirmed, data.reservations.cancelled],
    ["Livraisons", data.deliveries.total, data.deliveries.inProgress, data.deliveries.delivered, ""],
    ["Sessions de caisse", data.cash.sessions, data.cash.open, data.cash.closed, ""],
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(flux), "Flux")

  const b2b: (string | number)[][] = [
    ["Document", "Nombre", "Montant"],
    ...data.b2b.documents.map((r) => [B2B_DOC_LBL[r.type] ?? r.type, r.count, r.total]),
    ["", "", ""],
    ["Creances totales", "", data.b2b.creanceTotal],
    ["Creances echues", "", data.b2b.creanceOverdue],
    ["Factures ouvertes", data.b2b.openInvoices, ""],
    ["Clients debiteurs", data.b2b.debtorClients, ""],
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(b2b), "Commercial B2B")

  // ─── DÉTAILS PAR SECTION (un onglet par section) ───────────────
  const details = data.details as GlobalDetails | undefined

  const ventes: (string | number)[][] = [
    ["Heure", "N° commande", "Client", "Caissière", "Opérateur", "Source", "Statut", "Statut paiement", "Mode paiement", "Articles", "Total", "PDV"],
    ...(details?.sales ?? []).map((s) => [
      dt(s.createdAt), s.orderNumber, s.customerName ?? "", s.cashier ?? "", s.operator ?? "",
      SOURCE_LBL[s.source] ?? s.source, STATUS_LBL[s.status] ?? s.status,
      PAYMENT_STATUS_LBL[s.paymentStatus] ?? s.paymentStatus,
      s.paymentMethod ? (PAYMENT_METHOD_LBL[s.paymentMethod] ?? s.paymentMethod) : "",
      s.items, s.total, s.pointOfSale ?? "",
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ventes), "Ventes")

  const ventesLignes: (string | number)[][] = [
    ["Date", "N° commande", "Produit", "Format", "Quantité", "Montant", "Client", "Caissière", "PDV"],
    ...(details?.saleLines ?? []).map((l) => [
      dt(l.createdAt), l.orderNumber, l.productName, l.format, l.quantity, l.amount,
      l.customerName ?? "", l.cashier ?? "", l.pointOfSale ?? "",
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ventesLignes), "Ventes produits")

  const prodFormats: (string | number)[][] = [
    ["Produit", "Format", "Quantité", "Mouvements", "Part (%)", "Lots", "Restant"],
    ...(details?.productionFormats ?? []).map((p) => [
      p.productName, p.format, p.quantity, p.movements, p.share, p.lots, p.remaining,
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(prodFormats), "Production formats")

  const prodMov: (string | number)[][] = [
    ["Heure", "Produit", "Format", "Quantité", "Motif", "PDV", "Lot", "Auteur"],
    ...(details?.productionMovements ?? []).map((m) => [
      dt(m.createdAt), m.productName, m.format, m.quantity, m.reason ?? "", m.pointOfSale ?? "", m.lotNumber ?? "", m.author ?? "",
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(prodMov), "Mouvements prod")

  const mvtStock: (string | number)[][] = [
    ["Heure", "Type", "Produit", "Format", "Quantité signée", "Motif", "PDV", "Lot", "Référence", "Auteur"],
    ...(details?.movements ?? []).map((m) => [
      dt(m.createdAt), MOVEMENT_LBL[m.type] ?? m.type, m.productName, m.format,
      signedMovementQuantity(m.type, m.quantity), m.reason ?? "", m.pointOfSale ?? "", m.lotNumber ?? "", m.reference ?? "", m.author ?? "",
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mvtStock), "Mouvements stock")

  const lotsDet: (string | number)[][] = [
    ["N° lot", "Produit", "Format", "Quantité initiale", "Restante", "Production", "Péremption", "Statut", "Auteur"],
    ...(details?.lots ?? []).map((l) => [
      l.lotNumber, l.productName, l.format, l.initialQuantity, l.remainingQuantity,
      dOnly(l.productionDate), l.expiryDate ? dOnly(l.expiryDate) : "", LOT_STATUS_LBL[l.status] ?? l.status, l.createdBy ?? "",
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(lotsDet), "Lots")

  const stockDet: (string | number)[][] = [
    ["Produit", "Format", "Catégorie", "Stock total", "Par point de vente", "Seuil", "Alerte"],
    ...(details?.stock ?? []).map((s) => [
      s.productName, s.format, s.categoryName, s.total,
      s.byPointOfSale.map((p) => p.pointOfSale + " : " + String(p.quantity)).join(" | "),
      s.threshold, s.alert ? "OUI" : "",
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(stockDet), "Stock formats")

  const caisseDet: (string | number)[][] = [
    ["Ouverture", "Fermeture", "Caissier", "PDV", "Fonds", "Clôture", "Écart", "Statut", "Réf. rapport"],
    ...(details?.cashSessions ?? []).map((c) => [
      dt(c.openedAt), c.closedAt ? dt(c.closedAt) : "en cours", c.cashier ?? "", c.pointOfSale ?? "",
      c.openingBalance, c.closingBalance === null ? "" : c.closingBalance, c.gap === null ? "" : c.gap,
      CASH_STATUS_LBL[c.status] ?? c.status, c.reportReference ?? "",
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(caisseDet), "Caisse")

  const livDet: (string | number)[][] = [
    ["Heure", "Client", "Commande", "Mode", "Zone", "Livreur", "Statut", "Frais", "Adresse", "Livrée le"],
    ...(details?.deliveries ?? []).map((d) => [
      dt(d.createdAt), d.customerName ?? "", d.orderNumber ?? "", DELIVERY_MODE_LBL[d.mode] ?? d.mode,
      d.zone ?? "", d.agent ?? "", DELIVERY_STATUS_LBL[d.status] ?? d.status, d.fee, d.address ?? "",
      d.deliveredAt ? dt(d.deliveredAt) : "",
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(livDet), "Livraisons")

  const resDet: (string | number)[][] = [
    ["Créée le", "Client", "Téléphone", "Type", "Date", "Heure", "Statut", "PDV"],
    ...(details?.reservations ?? []).map((r) => [
      dt(r.createdAt), r.customerName ?? "", r.telephone ?? "", r.type, r.date, r.heure,
      RESERVATION_STATUS_LBL[r.status] ?? r.status, r.pointOfSale ?? "",
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resDet), "Pre-commandes")

  const b2bDet: (string | number)[][] = [
    ["Heure", "Référence", "Client", "Type", "Montant", "Statut"],
    ...(details?.b2bDocuments ?? []).map((b) => [
      dt(b.createdAt), b.reference, b.client ?? "", B2B_DOC_LBL[b.type] ?? b.type, b.total, B2B_STATUS_LBL[b.status] ?? b.status,
    ]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(b2bDet), "B2B documents")

  XLSX.writeFile(wb, "rapport-global-" + todayShort() + ".xlsx")
}

export function exportColdRoomPDF(report: ColdRoomReport) {
  const title = "Sorties chambres froides"
  const label = report.mode === "day" ? "Journée du " + report.data.date : "Mois " + report.data.month
  const doc = createDoc()
  addCoverPage(doc, title, REPORT_VERSION, label)
  doc.addPage()
  addPageHeader(doc, title)
  let y = 30

  const pageHeight = doc.internal.pageSize.height
  const spaceFor = (needed: number) => {
    if (y + needed > pageHeight - 18) {
      doc.addPage()
      addPageHeader(doc, title)
      y = 30
    }
  }

  if (report.mode === "day") {
    const data = report.data
    const totalQty = data.exits.reduce((sum, row) => sum + row.quantity, 0)
    y = sectionTitle(doc, y, "Synthèse")
    y = kv(doc, y, "Journée", data.date)
    y = kv(doc, y, "Chambres froides", String(data.rooms.length))
    y = kv(doc, y, "Bons de sortie", String(data.exits.length))
    y = kv(doc, y, "Quantité sortie", String(totalQty))
    y += 6

    spaceFor(30)
    y = sectionTitle(doc, y, "Sorties de la journée")
    autoTable(doc, {
      startY: y,
      head: [["Bon", "Heure", "Chambre", "Produit", "Format", "Lot", "Qté", "Motif", "Destination", "Magasinier"]],
      body: data.exits.length > 0
        ? data.exits.map((row) => [
          row.voucherNumber,
          row.time,
          row.coldRoom.code,
          row.product,
          row.format,
          row.lotNumber ?? "",
          String(row.quantity),
          row.reason,
          row.destination ?? "",
          row.storekeeper ?? "",
        ])
        : [["-", "", "", "", "", "", "", "", "", ""]],
      styles: { fontSize: 7, textColor: [40, 40, 40], overflow: "linebreak" },
      headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
      foot: [["TOTAL", "", "", "", "", "", String(totalQty), "", "", ""]],
      footStyles: { fillColor: [235, 240, 250], fontStyle: "bold", textColor: [31, 79, 163] },
    })
    y = (doc as AutoTableDoc).lastAutoTable.finalY + 10

    spaceFor(30)
    y = sectionTitle(doc, y, "Rapprochement avec le site")
    autoTable(doc, {
      startY: y,
      head: [["Produit", "Format", "Enregistré", "Ventes", "Transferts", "Autres", "Site", "Écart"]],
      body: data.comparison.length > 0
        ? data.comparison.map((row) => [
          row.product,
          row.format,
          String(row.registered),
          String(row.sold),
          String(row.transfers),
          String(row.other),
          String(row.siteTotal),
          String(row.gap),
        ])
        : [["-", "", "", "", "", "", "", ""]],
      styles: { fontSize: 8, textColor: [40, 40, 40] },
      headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
    })

    finalizePDF(doc, title, "sorties-chambres-froides-" + data.date + ".pdf")
    return
  }

  const data = report.data
  const totalQty = data.report.reduce((sum, day) => sum + day.rows.reduce((inner, row) => inner + row.total, 0), 0)
  const activeDays = data.report.filter((day) => day.rows.length > 0).length
  y = sectionTitle(doc, y, "Synthèse")
  y = kv(doc, y, "Mois", data.month)
  y = kv(doc, y, "Chambres froides", String(data.rooms.length))
  y = kv(doc, y, "Jours avec sorties", String(activeDays))
  y = kv(doc, y, "Quantité sortie", String(totalQty))
  y += 6

  spaceFor(30)
  y = sectionTitle(doc, y, "Sorties par jour et par chambre")
  const roomCodes = data.rooms.map((room) => room.code)
  autoTable(doc, {
    startY: y,
    head: [["Date", "Produit", "Format", "Unité", ...roomCodes, "Total", "Ventes site", "Transferts", "Autres"]],
    body: data.report.length > 0
      ? data.report.flatMap((day) => day.rows.length > 0
        ? day.rows.map((row) => [
          day.date,
          row.product,
          row.format,
          row.unit,
          ...roomCodes.map((code) => String(row.byRoom[code] ?? 0)),
          String(row.total),
          String(row.site.sold),
          String(row.site.transfers),
          String(row.site.other),
        ])
        : [[day.date, "-", "", "", ...roomCodes.map(() => ""), "", "", "", ""]])
      : [["-", "", "", "", ...roomCodes.map(() => ""), "", "", "", ""]],
    styles: { fontSize: 6.5, textColor: [40, 40, 40], overflow: "linebreak" },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
    foot: [["TOTAL", "", "", "", ...roomCodes.map(() => ""), String(totalQty), "", "", ""]],
    footStyles: { fillColor: [235, 240, 250], fontStyle: "bold", textColor: [31, 79, 163] },
  })
  y = (doc as AutoTableDoc).lastAutoTable.finalY + 10

  const byReason = new Map<string, number>()
  for (const day of data.report) {
    for (const row of day.rows) {
      for (const [reason, quantity] of Object.entries(row.byReason)) {
        byReason.set(reason, (byReason.get(reason) ?? 0) + quantity)
      }
    }
  }

  spaceFor(30)
  y = sectionTitle(doc, y, "Totaux par motif")
  autoTable(doc, {
    startY: y,
    head: [["Motif", "Quantité"]],
    body: byReason.size > 0
      ? Array.from(byReason.entries()).map(([reason, quantity]) => [reason, String(quantity)])
      : [["-", ""]],
    styles: { fontSize: 8.5, textColor: [40, 40, 40] },
    headStyles: { fillColor: [31, 79, 163], textColor: [255, 255, 255], fontStyle: "bold" },
    foot: [["TOTAL", String(totalQty)]],
    footStyles: { fillColor: [235, 240, 250], fontStyle: "bold", textColor: [31, 79, 163] },
  })

  finalizePDF(doc, title, "sorties-chambres-froides-" + data.month + ".pdf")
}

export function exportColdRoomExcel(report: ColdRoomReport) {
  const wb = XLSX.utils.book_new()

  if (report.mode === "day") {
    const data = report.data
    const totalQty = data.exits.reduce((sum, row) => sum + row.quantity, 0)
    const resume: (string | number)[][] = [
      ["Indicateur", "Valeur"],
      ["Journée", data.date],
      ["Chambres froides", data.rooms.length],
      ["Bons de sortie", data.exits.length],
      ["Quantité sortie", totalQty],
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resume), "Resume")

    const sorties: (string | number)[][] = [
      ["Date", "Bon", "Heure", "Chambre", "Produit", "Format", "Lot", "Quantité", "Unité", "Motif", "Destination", "Transporteur", "Magasinier", "Observations"],
      ...data.exits.map((row) => [
        row.date,
        row.voucherNumber,
        row.time,
        row.coldRoom.code,
        row.product,
        row.format,
        row.lotNumber ?? "",
        row.quantity,
        row.unit,
        row.reason,
        row.destination ?? "",
        row.carrier ?? "",
        row.storekeeper ?? "",
        row.observations ?? "",
      ]),
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sorties), "Sorties")

    const rapprochement: (string | number)[][] = [
      ["Produit", "Format", "Enregistré", "Ventes", "Transferts", "Autres", "Site", "Écart"],
      ...data.comparison.map((row) => [
        row.product,
        row.format,
        row.registered,
        row.sold,
        row.transfers,
        row.other,
        row.siteTotal,
        row.gap,
      ]),
    ]
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rapprochement), "Rapprochement")

    XLSX.writeFile(wb, "sorties-chambres-froides-" + data.date + ".xlsx")
    return
  }

  const data = report.data
  const totalQty = data.report.reduce((sum, day) => sum + day.rows.reduce((inner, row) => inner + row.total, 0), 0)
  const activeDays = data.report.filter((day) => day.rows.length > 0).length
  const resume: (string | number)[][] = [
    ["Indicateur", "Valeur"],
    ["Mois", data.month],
    ["Chambres froides", data.rooms.length],
    ["Jours avec sorties", activeDays],
    ["Quantité sortie", totalQty],
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resume), "Resume")

  const roomCodes = data.rooms.map((room) => room.code)
  const sorties: (string | number)[][] = [
    ["Date", "Produit", "Format", "Unité", ...roomCodes, "Total", "Ventes site", "Transferts", "Autres"],
    ...data.report.flatMap((day) => day.rows.map((row) => [
      day.date,
      row.product,
      row.format,
      row.unit,
      ...roomCodes.map((code) => row.byRoom[code] ?? 0),
      row.total,
      row.site.sold,
      row.site.transfers,
      row.site.other,
    ])),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sorties), "Sorties par jour")

  const byReason = new Map<string, number>()
  for (const day of data.report) {
    for (const row of day.rows) {
      for (const [reason, quantity] of Object.entries(row.byReason)) {
        byReason.set(reason, (byReason.get(reason) ?? 0) + quantity)
      }
    }
  }
  const motifs: (string | number)[][] = [
    ["Motif", "Quantité"],
    ...Array.from(byReason.entries()).map(([reason, quantity]) => [reason, quantity]),
  ]
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(motifs), "Par motif")

  XLSX.writeFile(wb, "sorties-chambres-froides-" + data.month + ".xlsx")
}
