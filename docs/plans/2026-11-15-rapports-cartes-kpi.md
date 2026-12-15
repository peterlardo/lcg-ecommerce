# Plan — Cartes KPI pertinentes dans tous les onglets des rapports

**Date** : 2026-11-15 · **Projet** : lcg-website (`C:\Users\HP\Desktop\Designlabs\lcg-website`, branche `feat/report-lcgapp3`)

## Objectif

Dans `/admin/rapports`, chaque onglet affiche des **cartes** avec les informations pertinentes, dont explicitement :
- **Ventes** : cartes « ventes par format » (quantité vendue + montant par format : 1kg, 2kg, 5kg…) et quantités vendues ;
- **Stocks** : cartes pertinentes (valeur du stock, catégories…) ;
- **Tous les autres onglets** : compléter avec les données déjà présentes dans le payload mais jamais rendues ;
- **Exports PDF/Excel** : inclure les nouveaux indicateurs (choix utilisateur).

## Décisions validées (user)

1. Périmètre = **tous les onglets** (global, journee, ventes, stocks, appro, commandes, reservations, production, lots, caisse).
2. Ventes regroupées **par format** (pas produit×format) ; le tableau « Top produits » existe déjà.
3. **Oui**, les nouveaux indicateurs passent aussi dans les exports PDF/Excel.

## Constatations clés (exploration)

- Page : `src/app/(admin)/admin/rapports/page.tsx` (911 l.) ; onglets au `:32-43`, style carte maison `rounded-xl border border-gray-200 bg-white p-4` (grille `grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`).
- Cartes existantes par onglet (inchangées, on AJOUTE) : ventes 4 (`:607-612`), stocks 4 (`:703-708`), appro dynamiques (`:728-730`), réservations 4 (`:756-761`), production 6+4 (`:783-790`, `:838-843`), lots 4 (`:858-863`), caisse 4 (`:891-896`), journee 4 (`:466-471`), commandes 8 (`orders-report-view.tsx:117-126`, composant local `Card :31-39`), global 6 (`global-report-view.tsx:49-56`).
- **Aucune agrégation « par format » dans `/api/reports`** : seule source = `salesDetails[]` (plafond **1000** lignes, `route.ts:648`) → il faut une agrégation **côté serveur** sur tous les ordres de la période.
- `salesDetails` ligne = `{productName, format, quantity, amount, …}` (`route.ts:649-664`).
- Champs du payload déjà calculés mais jamais affichés : `summary.totalProduced/totalLoss/todayReservations(+Pending)/cashExpected/cashGap`… ; `cashSessionsSummary.totalClosing` ; `dayData.summary.cancelled/paidOrders` + `dayData.cashSummary` ; `OrdersSummary.discounts` ; `productionSummary.totalAdjustOut` ; `stockByCategory[].variants` ; `allStockVariants[].price` (→ valeur du stock) ; `lots[]` a `expiryDate` (`report-types.ts:272`) mais **pas de price**.
- Pattern de cartes « ventes avec format » **déjà existant** à recopier : `src/app/(admin)/admin/etat-stock/page.tsx:695-710` (carte : produit, format, qty géante, montant).
- Exports : `src/lib/report-export.ts` — `exportVentesPDF :179`, `exportStocksPDF :241`, `exportApproPDF :301`, `exportCommandesPDF :357`, `exportReservationsPDF :508`, `exportProductionPDF :554`, `exportCaissePDF :711`, `exportLotsPDF :760`, `exportJourneePDF :1199` (+ équivalents Excel).

## Implémentation

### 1. API — `src/app/api/reports/route.ts`

- **`salesByFormat`** (nouveau) : dans la boucle qui construit `salesDetails` (`:648-664`), accumuler un `Map<format, {format, quantity, revenue, orders}>` (Set d'orderNumber pour le nb de commandes) sur **tous** les items (pas de plafond), tri `revenue` desc. Ajouter `salesByFormat` à la réponse (près de `salesDetails`, `:723`).
- **`lots`** (`:708`) : ajouter `price: l.variant.price` + `expiryDate` si absent → permet valeur du stock par lots et carte « expirent < 30 j ».
- Aucun autre champ serveur manquant : le reste vient du payload existant.

### 2. Types — `src/lib/report-types.ts`

- Nouveau `export interface SalesFormatRow { format: string; quantity: number; revenue: number; orders: number }`.
- `ReportPayload` (`:448`) += `salesByFormat: SalesFormatRow[]` (optionnel `?` si prudent) ; type du détail lot (`:272` zone) += `price?: number`.
- ⚠️ Fichier **sale par l'agent parallèle** (WIP production) → append uniquement, ne toucher à aucune ligne existante.

### 3. UI — `src/app/(admin)/admin/rapports/page.tsx`

Petit helper local en haut du fichier (le n'a pas de Card partagé) :

```tsx
function KpiCard({ label, value, hint, tone }: { label: string; value: string | number; hint?: string; tone?: "warn" | "danger" })
// même style que les cartes existantes + variante warn (border-yellow-200 bg-yellow-50/50) / danger (red)
```

Nouvelles cartes par onglet (les cartes existantes restent telles quelles) :

| Onglet | Ajouts | Source |
|---|---|---|
| **ventes** | 1 carte « Articles vendus (période) » (Σ qté) + **une carte par format** : qté géante + montant en hint, grille `grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7`, style repris de `etat-stock/page.tsx:695-710` (mais palette gray/white de la page) | `salesByFormat` |
| **stocks** | « Valeur du stock » (formatPrice Σ `stock×price`), « Catégories » (nb), « Top catégorie » (nom + qté) | `allStockVariants`, `stockByCategory` |
| **appro** | « Total entrées période », « Production », « Pertes & ajustements » (`totalLoss` + `totalAdjustOut`) | `supplyByType`, `summary`, `productionSummary` |
| **reservations** | « Aujourd'hui » (`todayReservations`, hint `dont N en attente`) | `summary` |
| **production** | « Taux de conformité » (%), « Ajustements sortants » | `prodFichesData.summary`, `productionSummary.totalAdjustOut` |
| **lots** | « Valeur du stock restant » (Σ remaining×price), « Expirent < 30 j » (warn) | `lots[]` (+price) |
| **caisse** | « Clôture totale », « Attendu », « Écart » (warn si ≠ 0) | `cashSessionsSummary.totalClosing`, `summary.cashExpected/cashGap` |
| **commandes** (`orders-report-view.tsx`) | carte « Remises » (hint : nb) via son `Card` local | `summary.discounts` |
| **journee** | « Annulées » (danger), « Payées », « Écart caisse » | `dayData.summary.cancelled/paidOrders`, `dayData.cashSummary.totalGap` |
| **global** (`global-report-view.tsx`) | à l'implémentation : vérifier champs dispo dans `GlobalReport` ; si `byPointOfSale`/stock le permettent, +2 cartes (ex. « Valeur du stock », « Remises »), sinon laisser les 6 existantes | `GlobalReport` |

Le reste de la page (charts, tables, exports boutons) est inchangé.

### 4. Exports — `src/lib/report-export.ts`

- `VentesData` (`:24`) += `salesByFormat` ; nouveau bloc **« Ventes par format »** (table format / qté / montant) dans `exportVentesPDF` + onglet Excel « Formats » dans l'équivalent Excel.
- Chaque export concerné reçoit les nouveaux indicateurs en ligne `kv()`/section (même mécanique que l'existant) :
  - stocks : valeur du stock + répartition par catégorie ;
  - appro : total entrées / production / pertes ;
  - réservations : aujourd'hui ;
  - production : taux conformité + ajustements ;
  - lots : valeur restante + expirations < 30 j ;
  - caisse : clôture / attendu / écart ;
  - commandes : remises ;
  - journée : annulées / payées / écart.
- Types `Pick<>` des exports (`VentesData`, `StocksData`…) étendus en conséquence (champs optionnels pour ne pas casser les autres appelants).

### 5. Vérifications

1. `npx tsc --noEmit` → 0 ; `npx eslint` sur les fichiers touchés → 0 erreur.
2. Script jetable `scripts/tmp-kpi-cards-check.mjs` (gitignoré, bootstrap JWT habituel : .env BOM strip, sans `-pooler.`, salt `__Secure-authjs.session-token`) :
   - GET `/api/reports?period=month` → `salesByFormat` présent, Σ quantity > 0, formats uniques triés ;
   - Σ `salesByFormat.quantity` ≥ Σ `salesDetails` (plafond 1000) — incohérence = bug ;
   - GET pour `period=day` → champ présent aussi.
3. Vérif exports : test Node du style `tmp-global-export-check.mjs` existant (jspdf shim) → PDF/Excel ventes contiennent la section « Ventes par format ».
4. Pages : dev :3000, `/admin/rapports` = 200 ; les cartes sont client-side → vérifier le chunk (pattern `tmp-verify-tabs-prod.mjs`) ou aperçu manuel.
5. **Rien committé/poussé sans demande explicite.**

## Risques / pièges

- **Agent parallèle actif** : `report-types.ts`, `api/reports/route.ts` (staged), `fiches-production`, `admin-top-nav` sont modifiés par lui → ne **jamais** `git add -A` ; stage de chemins explicites ; append-only sur `report-types.ts`.
- `salesDetails` plafond 1000 : d'où l'agrégation serveur `salesByFormat` ( sur tous les ordres).
- Base = **Neon production** partagée (dev :3000 + lcg.cg) : le script de vérif est en lecture seule.
- Style : rester sur la famille **gray/white** de la page rapports (pas les tokens shadcn du dashboard).
- Le déploiement (si demandé) suit la procédure habituelle : tuer dev :3000, `.cmd` dans `%TEMP%\opencode` avec redirection dans le .cmd, poll « deploy: OK ».

## Fichiers touchés (résumé)

| Fichier | Changement |
|---|---|
| `src/app/api/reports/route.ts` | + `salesByFormat`, + price/expiryDate sur `lots` |
| `src/lib/report-types.ts` | + `SalesFormatRow`, champs payload/lots (append) |
| `src/app/(admin)/admin/rapports/page.tsx` | helper `KpiCard` + cartes des 8 onglets inline |
| `src/components/admin/orders-report-view.tsx` | + carte Remises |
| `src/components/admin/global/global-report-view.tsx` | +1-2 cartes si données dispo |
| `src/lib/report-export.ts` | + sections/onglets PDF & Excel par onglet |
| `scripts/tmp-kpi-cards-check.mjs` | nouveau, jetable, gitignoré |
