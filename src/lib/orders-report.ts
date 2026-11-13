import { todayInBrazzaville } from "./delivery-slots"
import type { OrdersReportLine } from "./report-types"

export interface OrderLineFilters {
  status: string
  paymentStatus: string
  source: string
  query: string
}

export const NO_ORDER_FILTERS: OrderLineFilters = { status: "all", paymentStatus: "all", source: "all", query: "" }

export interface OrdersBreakdownRow {
  key: string
  count: number
  total: number
}

export interface OrdersDayRow {
  day: string
  count: number
  total: number
}

export interface OrdersSummary {
  /** Toutes les commandes émises, annulées comprises. */
  orders: number
  cancelled: number
  cancelledAmount: number
  /** Montant des commandes non annulées. */
  amount: number
  /** Même règle que les autres rapports : payée, en livraison ou livrée. */
  revenue: number
  /** Commandes non annulées dont le paiement n'est pas enregistré. */
  unpaid: number
  items: number
  avgOrder: number
  deliveryFees: number
  discounts: number
  byStatus: OrdersBreakdownRow[]
  byPayment: OrdersBreakdownRow[]
  bySource: OrdersBreakdownRow[]
  byPointOfSale: OrdersBreakdownRow[]
}

const REVENUE_STATUSES = ["OUT_FOR_DELIVERY", "DELIVERED"]
const STATUS_ORDER = ["PENDING", "SENT_TO_CASHIER", "CONFIRMED", "PROCESSING", "READY", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]

function breakdown(lines: OrdersReportLine[], keyOf: (line: OrdersReportLine) => string): OrdersBreakdownRow[] {
  const rows = new Map<string, OrdersBreakdownRow>()
  for (const line of lines) {
    const key = keyOf(line)
    const row = rows.get(key) ?? { key, count: 0, total: 0 }
    row.count += 1
    row.total += line.total
    rows.set(key, row)
  }
  return Array.from(rows.values()).sort((a, b) => b.total - a.total)
}

export function filterOrderLines(lines: OrdersReportLine[], filters: OrderLineFilters): OrdersReportLine[] {
  const query = filters.query.trim().toLowerCase()
  return lines.filter((line) => {
    if (filters.status !== "all" && line.status !== filters.status) return false
    if (filters.paymentStatus !== "all" && line.paymentStatus !== filters.paymentStatus) return false
    if (filters.source !== "all" && line.source !== filters.source) return false
    if (!query) return true
    return [line.orderNumber, line.customerName, line.customerPhone, line.operator, line.cashier, line.deliveryAgent, ...line.items.map((i) => i.productName)]
      .some((value) => (value ?? "").toLowerCase().includes(query))
  })
}

export function summarizeOrderLines(lines: OrdersReportLine[]): OrdersSummary {
  const active = lines.filter((line) => line.status !== "CANCELLED")
  const sum = (list: OrdersReportLine[], pick: (line: OrdersReportLine) => number) =>
    list.reduce((total, line) => total + pick(line), 0)
  const amount = sum(active, (line) => line.total)
  return {
    orders: lines.length,
    cancelled: lines.length - active.length,
    cancelledAmount: sum(lines, (line) => line.total) - amount,
    amount,
    revenue: sum(active.filter((line) => line.paymentStatus === "PAID" || REVENUE_STATUSES.includes(line.status)), (line) => line.total),
    unpaid: sum(active.filter((line) => line.paymentStatus !== "PAID"), (line) => line.total),
    items: sum(active, (line) => line.items.reduce((total, item) => total + item.quantity, 0)),
    avgOrder: active.length ? Math.round(amount / active.length) : 0,
    deliveryFees: sum(active, (line) => line.deliveryFee),
    discounts: sum(active, (line) => line.discountAmount),
    byStatus: breakdown(lines, (line) => line.status).sort((a, b) => STATUS_ORDER.indexOf(a.key) - STATUS_ORDER.indexOf(b.key)),
    byPayment: breakdown(active, (line) => line.paymentMethod ?? "NONE"),
    bySource: breakdown(active, (line) => line.source),
    byPointOfSale: breakdown(active, (line) => line.pointOfSale ?? "Sans point de vente"),
  }
}

/** Commandes non annulées par jour de Brazzaville ; les jours sans commande restent affichés. */
export function ordersPerDay(lines: OrdersReportLine[], from: string, to: string): OrdersDayRow[] {
  const days: OrdersDayRow[] = []
  for (let time = Date.parse(`${from}T00:00:00Z`); time <= Date.parse(`${to}T00:00:00Z`); time += 86400000) {
    days.push({ day: new Date(time).toISOString().slice(0, 10), count: 0, total: 0 })
  }
  const byDay = new Map(days.map((row) => [row.day, row]))
  for (const line of lines) {
    const row = byDay.get(todayInBrazzaville(new Date(line.createdAt)))
    if (!row || line.status === "CANCELLED") continue
    row.count += 1
    row.total += line.total
  }
  return days
}

export const orderItemsText = (line: OrdersReportLine) =>
  line.items.map((item) => `${item.quantity} × ${item.productName} ${item.format}`).join(", ")
