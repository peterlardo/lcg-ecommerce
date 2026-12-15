"use client"

import { formatPrice } from "@/lib/utils"
import { B2B_DOC_LBL, PAYMENT_METHOD_LBL } from "@/lib/report-labels"
import type { GlobalDetails, GlobalReport } from "@/lib/report-types"
import { SalesDetails } from "./global/sales-details"
import { SaleLinesDetails } from "./global/sale-lines-details"
import { ProductionFormatsDetails, ProductionMovementsDetails } from "./global/production-details"
import { StockMovementsDetails } from "./global/movements-details"
import { LotsDetails } from "./global/lots-details"
import { StockDetails } from "./global/stock-details"
import { CashDetails } from "./global/cash-details"
import { DeliveriesDetails } from "./global/deliveries-details"
import { ReservationsDetails } from "./global/reservations-details"
import { B2bDetails } from "./global/b2b-details"

export function GlobalReportView({ data }: { data: GlobalReport }) {
  // `details` peut être absent si la réponse provient d'un cache antérieur.
  const details = (data as { details?: GlobalDetails }).details
  const sales = details?.sales ?? []
  const salesTotal = details?.salesTotal ?? sales.length
  const saleLines = details?.saleLines ?? []
  const saleLinesTotal = details?.saleLinesTotal ?? saleLines.length
  const productionFormats = details?.productionFormats ?? []
  const productionMovements = details?.productionMovements ?? []
  const productionMovementsTotal = details?.productionMovementsTotal ?? productionMovements.length
  const movements = details?.movements ?? []
  const movementsTotal = details?.movementsTotal ?? movements.length
  const lots = details?.lots ?? []
  const lotsTotal = details?.lotsTotal ?? lots.length
  const stock = details?.stock ?? []
  const stockTotal = details?.stockTotal ?? stock.length
  const cashSessions = details?.cashSessions ?? []
  const cashSessionsTotal = details?.cashSessionsTotal ?? cashSessions.length
  const deliveries = details?.deliveries ?? []
  const deliveriesTotal = details?.deliveriesTotal ?? deliveries.length
  const reservations = details?.reservations ?? []
  const reservationsTotal = details?.reservationsTotal ?? reservations.length
  const b2bDocuments = details?.b2bDocuments ?? []
  const b2bDocumentsTotal = details?.b2bDocumentsTotal ?? b2bDocuments.length

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-4 text-xs sm:text-sm text-adm-muted">
        Synthèse consolidée de tous les processus — <span className="font-medium text-adm-ink/85">{data.periodLabel}</span> — du {new Date(data.from).toLocaleDateString("fr-FR")} au {new Date(data.to).toLocaleDateString("fr-FR")}
        {" · "}Point de vente : <span className="font-medium text-adm-ink/85">{data.selectedPos?.name ?? "Tous"}</span>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Chiffre d&apos;affaires</p><p className="mt-1 text-lg font-bold text-adm-ink">{formatPrice(data.kpi.revenue)}</p></div>
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Commandes actives</p><p className="mt-1 text-lg font-bold text-adm-ink">{data.kpi.orders}</p></div>
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Commandes encaissées</p><p className="mt-1 text-lg font-bold text-adm-ink">{data.kpi.paidOrders}</p></div>
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Articles vendus</p><p className="mt-1 text-lg font-bold text-adm-ink">{data.kpi.items}</p></div>
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Panier moyen</p><p className="mt-1 text-lg font-bold text-adm-ink">{formatPrice(data.kpi.avgOrder)}</p></div>
        <div className="rounded-tile border border-yellow-200 bg-yellow-50 p-4"><p className="text-xs font-medium text-yellow-700">Annulées</p><p className="mt-1 text-lg font-bold text-yellow-800">{data.kpi.cancelledOrders}</p></div>
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4"><p className="text-xs font-medium text-adm-muted">Créances B2B</p><p className="mt-1 text-lg font-bold text-adm-ink">{formatPrice(data.b2b.creanceTotal)}</p><p className="text-xs text-adm-muted">{data.b2b.openInvoices} facture(s) ouverte(s)</p></div>
        <div className={`rounded-tile border p-4 ${data.b2b.creanceOverdue > 0 ? "border-red-200 bg-red-50/50" : "border-adm-line bg-white"}`}><p className={`text-xs font-medium ${data.b2b.creanceOverdue > 0 ? "text-red-700" : "text-adm-muted"}`}>Créances échues</p><p className={`mt-1 text-lg font-bold ${data.b2b.creanceOverdue > 0 ? "text-red-800" : "text-adm-ink"}`}>{formatPrice(data.b2b.creanceOverdue)}</p><p className={`text-xs ${data.b2b.creanceOverdue > 0 ? "text-red-700" : "text-adm-muted"}`}>{data.b2b.debtorClients} client(s) débiteur(s)</p></div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
          <h2 className="mb-3 text-xs sm:text-sm font-semibold text-adm-ink">Stocks</h2>
          <div className="grid grid-cols-2 gap-3">
            <div><p className="text-xs text-adm-muted">Unités en stock</p><p className="text-base font-bold text-adm-ink">{data.stock.units}</p></div>
            <div><p className="text-xs text-adm-muted">Variantes</p><p className="text-base font-bold text-adm-ink">{data.stock.variants}</p></div>
            <div><p className="text-xs text-adm-muted">Stock faible</p><p className="text-base font-bold text-yellow-700">{data.stock.lowStock}</p></div>
            <div><p className="text-xs text-adm-muted">Rupture</p><p className="text-base font-bold text-red-700">{data.stock.outOfStock}</p></div>
          </div>
        </section>
        <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
          <h2 className="mb-3 text-xs sm:text-sm font-semibold text-adm-ink">Approvisionnements &amp; production</h2>
          <div className="grid grid-cols-2 gap-3">
            <div><p className="text-xs text-adm-muted">Entrées</p><p className="text-base font-bold text-adm-ink">{data.supply.inbound}</p></div>
            <div><p className="text-xs text-adm-muted">Production</p><p className="text-base font-bold text-adm-ink">{data.supply.produced}</p></div>
            <div><p className="text-xs text-adm-muted">Pertes</p><p className="text-base font-bold text-adm-ink">{data.supply.loss}</p></div>
            <div><p className="text-xs text-adm-muted">Ajustements sortants</p><p className="text-base font-bold text-adm-ink">{data.supply.adjustOut}</p></div>
            <div><p className="text-xs text-adm-muted">Lots</p><p className="text-base font-bold text-adm-ink">{data.lots.totalLots} <span className="text-xs font-normal text-adm-muted/70">({data.lots.activeLots} actifs)</span></p></div>
            <div><p className="text-xs text-adm-muted">Stock restant (lots)</p><p className="text-base font-bold text-adm-ink">{data.lots.totalRemaining}</p></div>
          </div>
        </section>
        <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
          <h2 className="mb-3 text-xs sm:text-sm font-semibold text-adm-ink">Pré-commandes, livraisons &amp; caisse</h2>
          <div className="grid grid-cols-2 gap-3">
            <div><p className="text-xs text-adm-muted">Pré-commandes</p><p className="text-base font-bold text-adm-ink">{data.reservations.total} <span className="text-xs font-normal text-adm-muted/70">({data.reservations.pending} en attente)</span></p></div>
            <div><p className="text-xs text-adm-muted">Livraisons</p><p className="text-base font-bold text-adm-ink">{data.deliveries.total} <span className="text-xs font-normal text-adm-muted/70">({data.deliveries.delivered} livrées)</span></p></div>
            <div><p className="text-xs text-adm-muted">Sessions de caisse</p><p className="text-base font-bold text-adm-ink">{data.cash.sessions} <span className="text-xs font-normal text-adm-muted/70">({data.cash.open} ouvertes)</span></p></div>
            <div><p className="text-xs text-adm-muted">Écart de caisse</p><p className={`text-base font-bold ${data.cash.totalGap === 0 ? "text-adm-ink" : data.cash.totalGap > 0 ? "text-green-700" : "text-red-700"}`}>{formatPrice(data.cash.totalGap)}</p></div>
          </div>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
          <h2 className="mb-3 text-xs sm:text-sm font-semibold text-adm-ink">Encaissements par mode</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-adm-muted"><th className="py-1">Mode</th><th className="py-1 text-right">Transactions</th><th className="py-1 text-right">Montant</th></tr></thead>
            <tbody>
              {data.paymentBreakdown.length === 0 ? <tr><td colSpan={3} className="py-3 text-center text-xs text-adm-muted/70">Aucune vente</td></tr> : data.paymentBreakdown.map((r) => (
                <tr key={r.method} className="border-t border-adm-line"><td className="py-1.5">{PAYMENT_METHOD_LBL[r.method] ?? r.method}</td><td className="py-1.5 text-right">{r.count}</td><td className="py-1.5 text-right font-medium">{formatPrice(r.total)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
          <h2 className="mb-3 text-xs sm:text-sm font-semibold text-adm-ink">Top produits</h2>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-adm-muted"><th className="py-1">Produit</th><th className="py-1 text-right">Qté</th><th className="py-1 text-right">Montant</th></tr></thead>
            <tbody>
              {data.topProducts.length === 0 ? <tr><td colSpan={3} className="py-3 text-center text-xs text-adm-muted/70">Aucune vente</td></tr> : data.topProducts.map((r) => (
                <tr key={r.name} className="border-t border-adm-line"><td className="py-1.5">{r.name}</td><td className="py-1.5 text-right">{r.quantity}</td><td className="py-1.5 text-right font-medium">{formatPrice(r.revenue)}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <section className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5">
        <h2 className="mb-3 text-xs sm:text-sm font-semibold text-adm-ink">Commercial B2B</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-adm-muted"><th className="py-1">Document</th><th className="py-1 text-right">Nombre</th><th className="py-1 text-right">Montant</th></tr></thead>
            <tbody>
              {data.b2b.documents.length === 0 ? <tr><td colSpan={3} className="py-3 text-center text-xs text-adm-muted/70">Aucun document</td></tr> : data.b2b.documents.map((r) => (
                <tr key={r.type} className="border-t border-adm-line"><td className="py-1.5">{B2B_DOC_LBL[r.type] ?? r.type}</td><td className="py-1.5 text-right">{r.count}</td><td className="py-1.5 text-right font-medium">{formatPrice(r.total)}</td></tr>
              ))}
            </tbody>
          </table>
          <div className="grid grid-cols-2 gap-3">
            <div><p className="text-xs text-adm-muted">Créances totales</p><p className="text-base font-bold text-adm-ink">{formatPrice(data.b2b.creanceTotal)}</p></div>
            <div><p className="text-xs text-adm-muted">Créances échues</p><p className="text-base font-bold text-red-700">{formatPrice(data.b2b.creanceOverdue)}</p></div>
            <div><p className="text-xs text-adm-muted">Factures ouvertes</p><p className="text-base font-bold text-adm-ink">{data.b2b.openInvoices}</p></div>
            <div><p className="text-xs text-adm-muted">Clients débiteurs</p><p className="text-base font-bold text-adm-ink">{data.b2b.debtorClients}</p></div>
          </div>
        </div>
      </section>

      <div className="pt-2">
        <h2 className="mb-1 text-sm font-semibold text-adm-ink">Détails par section</h2>
        <p className="mb-3 text-xs text-adm-muted">
          Listings exhaustifs de la période : chaque ligne est un élément réel (vente, mouvement, lot, session…
          ). Les totaux affichés à droite de chaque tableau indiquent le nombre total d&apos;éléments de la période.
        </p>

        <div className="space-y-3">
          <SalesDetails rows={sales} total={salesTotal} />
          <SaleLinesDetails rows={saleLines} total={saleLinesTotal} />
          <ProductionFormatsDetails rows={productionFormats} />
          <ProductionMovementsDetails rows={productionMovements} total={productionMovementsTotal} />
          <StockMovementsDetails rows={movements} total={movementsTotal} />
          <LotsDetails rows={lots} total={lotsTotal} />
          <StockDetails rows={stock} total={stockTotal} />
          <CashDetails rows={cashSessions} total={cashSessionsTotal} />
          <DeliveriesDetails rows={deliveries} total={deliveriesTotal} />
          <ReservationsDetails rows={reservations} total={reservationsTotal} />
          <B2bDetails rows={b2bDocuments} total={b2bDocumentsTotal} />
        </div>
      </div>
    </div>
  )
}
