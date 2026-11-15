# Fusion clients B2B / Partenaires → `Client` (LCG) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fusionner complètement `B2BClient` et `Partner`/`PartnerPrice` dans `Client` (flag partenaire, remise/prix, `Order.clientId` unique), migrer les données de prod Neon selon la règle 1b/stratégie c, et adapter APIs/UI (dont `/admin/partenaires`) puis supprimer les anciens modèles/miroir.

**Architecture:** Migration en phases sûres sur base Neon **prod** : (1) étendre le schéma (additif) + `ClientPrice` + `Order.clientId`, (2) script de migration données idempotent produisant un rapport de conflits/comptages, (3) basculer le code (libs, APIs, UI) sur `Client`/`clientId`, (4) supprimer miroir/endpoints/modèles legacy et nettoyer. Correspondance forte 1b (email norm. → tél chiffres → nom norm. ; 0→créer, >1→actif récent + conflit journalisé) ; commande avec `b2bClientId`+`partnerId` résolue par stratégie c.

**Tech Stack:** Next.js 16 (App Router), React 19, TypeScript, Prisma 7 (`@prisma/client`, `@prisma/adapter-pg`, Neon Postgres), ESLint. Vérification: `npx tsc --noEmit` + `npx eslint src` (pas de framework de tests unitaire en place). Données: scripts Node/tsx jetables dans `scripts/` (gitignorés `scripts/tmp-*`).

**Spec:** `docs/superpowers/specs/2026-11-13-fusion-clients-b2b-partenaires-design.md`

## Global Constraints

- Base Neon = **production** (`lcg.cg` / dev local pointent sur prod). Toute migration de données doit être **sauvegardée/traçable** (rapport + comptages avant/après) et validée sur comptages avant application définitive.
- Ne pas lancer `npm run build`/`npm run deploy` pendant qu’un dev tourne (purger `.next`/`.open-next` si build requis). Ne pas `git add -A` ; stager des chemins **explicites** seulement (worktree dirty, agent parallèle possible).
- Ne pas committer PII/bruit : `scripts/tmp-*`, `*.log`, backups JSON. Conserver les migrations SQL historiques `prisma/partner*`, `prisma/b2b-geo*` en archive (ne pas les supprimer).
- Préserver les champs/comportements existants de `Client` (B2B/B2C, geo, `commercialId`, `creditLimit`, `category`, relations `b2bDocuments`/`b2bContracts`) et la FK `Order.clientId` en `onDelete: SetNull`.
- Règle 1b : normalisation `email` lower/trim, `téléphone` chiffres uniquement, `nom` lower/trim espaces réduits (société/nom complet) ; priorité 1) email 2) téléphone 3) nom ; 0→créer, >1→candidat **actif le plus récent** + conflit journalisé.
- Stratégie c (commande avec `b2bClientId` et `partnerId`) : résoudre via 1b vers une seule fiche `Client` cible ; ambigu/différent → actif le plus récent + conflit journalisé.
- LCG uniquement. Pas de `grep/head` PowerShell cassés ; utiliser `rg`/`Select-Object`/outils natifs.

## Review Focus

- **Correspondance 1b ambiguë (>1)** : doit choisir le candidat actif le plus récent ET journaliser le conflit (jamais fusion silencieuse arbitraire).
- **Commande avec `b2bClientId` et `partnerId`** : stratégie c appliquée ; la commande finit avec un unique `clientId` cohérent (partenaire B2B/B2C conservant `isPartner`/remise/prix).
- **Miroirs B2BClient (même id que `Client`) vs legacy** : miroir repointé sans créer de doublon ; legacy rattaché/créé avec `externalB2bId`/`b2bStatus`/geo migrés.
- **Prix/remises** : `PartnerPrice` → `ClientPrice` dédoublonné `(clientId,variantId)` ; `partner-cart` arrondi 25 FCFA préservé ; vente partenaire applique remise/prix sur `Client`.
- **Scoping B2B/comptable** : remplace `b2bClientId not null` par lien `Client.type === "B2B"` via `clientId` sans élargir/réduire indûment l’accès (créances, commandes, docs, rapports).
- **`/admin/partenaires`** : doit lister les clients partenaires fusionnés (B2B et B2C `isPartner`) — pas seulement l’ancienne table `Partner`.

## File Structure

- **Schéma/migration :** `prisma/schema.prisma` (cible) ; `prisma/migrations/<timestamp>_fusion_clients_b2b_partenaires/migration.sql` (DDL additif + backfill FKs via script, drops finaux) ou SQL manuel tracé + `prisma db execute`/script — conserver `prisma/partner*`, `prisma/b2b-geo*`.
- **Migration données :** `scripts/migrate-fusion-clients.ts` (ou `.mjs` tsx) — fonctions pures de normalisation/match 1b, résolution B2BClient/Partner/stratégie c, `--dry-run` (défaut) produisant `scripts/tmp-fusion-clients-report.json` + résumé, `--apply` appliquant en transaction(s) avec comptages avant/après.
- **Libs :** `src/lib/client-matching.ts` (normalisation + `findStrongMatch`) ; `src/lib/partner-cart.ts` (types `Client`/prix `ClientPrice`, API inchangée de calcul) ; `src/lib/client-mirror.ts` **supprimé** ; `src/lib/api-auth.ts` (scope B2B/comptable, `isRestrictedOrder`) ; `src/lib/commercial.ts` (`b2bClientScope`→filtre `Client`, types créances/clients) ; `src/lib/permissions.ts` + labels/nav (`src/components/shared/admin-top-nav.tsx`, labels B2B/partenaires).
- **APIs :** `src/app/api/clients/**`, `src/app/api/clients-b2b/route.ts` (adapter → `Client` B2B ou retirer si fusionné), `src/app/api/partenaires/**` (+ `[id]/prix` → `ClientPrice`), `src/app/api/sales/route.ts`, `src/app/api/orders/route.ts` & `[id]/**`, `src/app/api/notifications/route.ts`, `src/app/api/b2b-documents/**`, `src/app/api/b2b-contracts/**`, `src/app/api/commercial/**`, `src/app/api/encaissements/route.ts`, `src/app/api/reports/global/route.ts`, `src/app/api/clients/zone/route.ts`, `src/data/store.ts`.
- **UI :** `src/app/(admin)/admin/partenaires/page.tsx` (liste/fiches clients `isPartner`, remise/prix), `src/app/(admin)/admin/ventes/page.tsx` (sélecteurs client/partenaire unifiés), `src/app/(admin)/admin/commandes/page.tsx`, `src/app/(admin)/admin/clients-b2b/**` & `admin/nouveau-client`, créances/zone selon usages, `admin-top-nav`.

---

### Task 1: Pré-vol (comptages & sauvegarde de référence)

**Files:**
- Create: `scripts/tmp-fusion-clients-counts.mjs` (jetable, gitignoré)
- Output: `scripts/tmp-fusion-clients-counts.before.json`

**Interfaces:**
- Produces: comptages de référence avant migration (B2BClient, Partner, PartnerPrice, Order avec `b2bClientId`/`partnerId`/les deux, Client, B2bDocument, B2bContract, CA/somme orders liées) pour comparaison après.

- [ ] **Step 1: Écrire le script de comptage (Prisma direct sur Neon)**

```js
// scripts/tmp-fusion-clients-counts.mjs
import "dotenv/config"
import pg from "pg"
import { PrismaPg } from "@prisma/adapter-pg"
import { PrismaClient } from "@prisma/client"

const url = (process.env.DATABASE_URL || "").replace("-pooler.", ".")
const pool = new pg.Pool({ connectionString: url, ssl: { rejectUnauthorized: false } })
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) })
const tag = process.argv[2] || "before"

const main = async () => {
  const [clients, b2bClients, partners, partnerPrices, orders, ordersB2b, ordersPartner, ordersBoth, docs, contracts] = await Promise.all([
    prisma.client.count(),
    prisma.b2BClient.count(),
    prisma.partner.count(),
    prisma.partnerPrice.count(),
    prisma.order.count(),
    prisma.order.count({ where: { b2bClientId: { not: null } } }),
    prisma.order.count({ where: { partnerId: { not: null } } }),
    prisma.order.count({ where: { b2bClientId: { not: null }, partnerId: { not: null } } }),
    prisma.b2bDocument.count(),
    prisma.b2bContract.count(),
  ])
  const rev = await prisma.order.aggregate({ _sum: { total: true }, where: { OR: [{ b2bClientId: { not: null } }, { partnerId: { not: null } }] } })
  const out = { tag, at: new Date().toISOString(), clients, b2bClients, partners, partnerPrices, orders, ordersB2b, ordersPartner, ordersBoth, docs, contracts, linkedRevenue: rev._sum.total || 0 }
  console.log(JSON.stringify(out, null, 2))
  await import("fs").then(fs => fs.writeFileSync(`scripts/tmp-fusion-clients-counts.${tag}.json`, JSON.stringify(out, null, 2)))
}
main().catch(e => { console.error(e); process.exitCode = 1 }).finally(() => prisma.$disconnect().then(() => pool.end()))
```

- [ ] **Step 2: Exécuter et archiver le snapshot avant**

Run: `cd C:\Users\HP\Desktop\Designlabs\lcg-website; npx tsx scripts/tmp-fusion-clients-counts.mjs before` (ou `node` si mjs pur)  
Expected: JSON affiché + fichier `scripts/tmp-fusion-clients-counts.before.json` avec totaux réels (noter `ordersBoth`).

- [ ] **Step 3: Commit (aucun fichier applicatif; ne pas committer tmp)**

Ne rien stager (scripts tmp gitignorés).

---

### Task 2: Schéma additif (cible partielle, sans drop)

**Files:**
- Modify: `prisma/schema.prisma`
- Create: migration SQL additif `prisma/migrations/<timestamp>_fusion_clients_add/migration.sql` (ou `prisma/fusion-clients-add.sql` si migration manuelle)

**Interfaces:**
- Consumes: modèles actuels `Client`, `Order`, `B2BClient`, `Partner`, `PartnerPrice`, `ProductVariant`.
- Produces: `Client.isPartner/default false`, `Client.discountPercent/default 0`, `Client.externalB2bId Int? @unique`, `Client.b2bStatus String?`, modèle `ClientPrice` (+ relation `Client.prices`, `ProductVariant.clientPrices`), `Order.clientId String?` + index + FK vers `Client` (SetNull) — **sans supprimer** `b2bClientId`/`partnerId`/anciens modèles tant que le backfill/code n’est pas basculé.

- [ ] **Step 1: Éditer `prisma/schema.prisma`**

Dans `model Client` ajouter (avant relations/fin de bloc, conserver existants) :
```prisma
  isPartner     Boolean  @default(false)
  discountPercent Int    @default(0)
  externalB2bId Int?     @unique
  b2bStatus     String?
  prices        ClientPrice[]
  orders        Order[]  @relation("ClientOrders")
```
Ajouter le modèle :
```prisma
model ClientPrice {
  id        String   @id @default(cuid())
  clientId  String
  variantId String
  price     Float
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  client  Client         @relation(fields: [clientId], references: [id], onDelete: Cascade)
  variant ProductVariant @relation(fields: [variantId], references: [id], onDelete: Cascade)

  @@unique([clientId, variantId])
  @@index([clientId])
  @@index([variantId])
}
```
Dans `ProductVariant` ajouter `clientPrices ClientPrice[]` (conserver `partnerPrices PartnerPrice[]` temporairement). Dans `Order` ajouter :
```prisma
  clientId        String?
  client          Client?       @relation("ClientOrders", fields: [clientId], references: [id], onDelete: SetNull)
```
et `@@index([clientId])` (conserver `b2bClientId`/`partnerId`/relations existantes temporairement pour ne pas casser).

- [ ] **Step 2: Générer le SQL additif (sans appliquer en aveugle sur prod)**

Run: `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script > prisma/fusion-clients-add.sql`  
Expected: SQL contenant uniquement `ALTER TABLE "Client" ADD COLUMN ...`, `CREATE TABLE "ClientPrice"`, `ALTER TABLE "Order" ADD COLUMN "clientId"`, index/FK additifs, **aucun DROP** des anciennes colonnes/tables.

- [ ] **Step 3: Revue du SQL puis application contrôlée**

Relire `prisma/fusion-clients-add.sql` (vérifier pas de DROP). Appliquer sur Neon prod de façon tracée : `npx prisma db execute --file prisma/fusion-clients-add.sql --schema prisma/schema.prisma` (ou psql) **uniquement après** validation visuelle.  
Expected: colonnes/tables créées, données existantes intactes.

- [ ] **Step 4: Régénérer le client Prisma**

Run: `npx prisma generate`  
Expected: client généré avec `ClientPrice`, champs Client, `Order.clientId`.

- [ ] **Step 5: Vérification types de base**

Run: `npx tsc --noEmit`  
Expected: PASS ou erreurs uniquement liées aux nouveaux champs requis nulle part encore (corriger si typage strict impose).

- [ ] **Step 6: Commit (chemins explicites)**

```bash
git add prisma/schema.prisma prisma/fusion-clients-add.sql
git commit -m "feat(db): schema additif fusion clients b2b/partenaires"
```
(Ne pas stager fichiers non liés.)

---

### Task 3: Lib de correspondance 1b (`client-matching.ts`)

**Files:**
- Create: `src/lib/client-matching.ts`
- Test (manuel, via script rapide node/tsx inline ou `scripts/tmp-match-check.mjs` jetable) : pas de runner de tests unitaire — valider par exécution.

**Interfaces:**
- Produces:
  - `normalizeEmail(v?: string|null): string`
  - `normalizePhone(v?: string|null): string` (chiffres uniquement)
  - `normalizeName(v?: string|null): string` (lower/trim, collapse spaces)
  - `clientNameKeys(client): string[]` (société/nom complet selon champs B2B/B2C)
  - `strongMatchKey(source, candidates, priority email>phone>name)` retournant `{ match: Client|null, matches: Client[], rule: "email"|"phone"|"name"|"none"|"ambiguous" }`
  - sélection >1 : candidat `isActive` le plus récent (`updatedAt`/`createdAt`) + flag conflit.

- [ ] **Step 1: Écrire le cas “ambigu → actif récent” et le valider (script jetable)**

Créer `scripts/tmp-match-check.mjs` :
```js
import assert from "node:assert/strict"
import { normalizeEmail, normalizePhone, normalizeName, pickActiveMostRecent } from "../src/lib/client-matching.js"
// (ou importer après build tsx; si import TS difficile, tester via tsx)
```
Adapter pour exécution `npx tsx -e` si nécessaire : définir des cas (2 candidats même téléphone dont 1 actif plus récent → choisi + ambiguous) et exécuter → FAIL avant implémentation.

- [ ] **Step 2: Implémenter `src/lib/client-matching.ts`**

```ts
export type MatchRule = "email" | "phone" | "name" | "none"
export interface MatchableClient { id: string; isActive: boolean; updatedAt?: Date|null; createdAt?: Date|null; email?: string|null; phone?: string|null; companyName?: string|null; tradeName?: string|null; contactName?: string|null; firstName?: string|null; lastName?: string|null }
export function normalizeEmail(v?: string | null) { return (v ?? "").trim().toLowerCase() }
export function normalizePhone(v?: string | null) { return (v ?? "").replace(/\D/g, "") }
export function normalizeName(v?: string | null) { return (v ?? "").trim().toLowerCase().replace(/\s+/g, " ") }
export function clientNameKeys(c: MatchableClient) {
  const full = normalizeName([c.firstName, c.lastName].filter(Boolean).join(" "))
  return [c.companyName, c.tradeName, c.contactName, full].map(normalizeName).filter(Boolean)
}
export function pickActiveMostRecent<T extends { isActive: boolean; updatedAt?: Date|string|null; createdAt?: Date|string|null }>(items: T[]) {
  const t = (d: Date|string|null|undefined) => (d ? new Date(d).getTime() : 0)
  return [...items].sort((a,b) => (Number(b.isActive)-Number(a.isActive)) || (t(b.updatedAt)-t(a.updatedAt)) || (t(b.createdAt)-t(a.createdAt)))[0] || null
}
export function findStrongMatch(source: { email?: string|null; phone?: string|null; names: string[] }, candidates: MatchableClient[]) {
  const rules: Array<["email"|"phone"|"name", (c: MatchableClient)=>boolean]> = [
    ["email", c => !!normalizeEmail(source.email) && normalizeEmail(c.email) === normalizeEmail(source.email)],
    ["phone", c => !!normalizePhone(source.phone) && normalizePhone(c.phone) === normalizePhone(source.phone)],
    ["name", c => source.names.filter(Boolean).some(n => clientNameKeys(c).includes(n))],
  ]
  for (const [rule, pred] of rules) {
    const matches = candidates.filter(pred)
    if (matches.length === 1) return { match: matches[0], matches, rule, conflict: false }
    if (matches.length > 1) return { match: pickActiveMostRecent(matches), matches, rule, conflict: true }
  }
  return { match: null, matches: [] as MatchableClient[], rule: "none" as const, conflict: false }
}
```
(Ajuster types/exports si besoin pour réutilisation par le script de migration.)

- [ ] **Step 3: Vérifier le comportement 1b (script jetable)**

Run: `npx tsx scripts/tmp-match-check.mjs` (adapter pour importer le module)  
Expected: priorité email>phone>nom, 0→none, >1→actif récent + `conflict:true`.

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/lib/client-matching.ts
git commit -m "feat: helper correspondance clients 1b"
```

---

### Task 4: Script de migration données (dry-run + rapport)

**Files:**
- Create: `scripts/migrate-fusion-clients.ts`
- Output (dry-run): `scripts/tmp-fusion-clients-report.json`

**Interfaces:**
- Consumes: DB prod via Prisma/pg (`DATABASE_URL` sans `-pooler`), modèles additifs Task 2 (`Client` champs/`ClientPrice`/`Order.clientId`) + anciens (`B2BClient`,`Partner`,`PartnerPrice`,`Order.b2bClientId/partnerId`).
- Produces: rapport `{ before, actions, conflicts[], after?, summary }` avec pour chaque entité source (B2BClient/Partner/OrderBoth) : candidats, règle, cible, raison, action (repoint/reuse/create), et comptages.

- [ ] **Step 1: Implémenter le squelette + collecte + dry-run (aucune écriture DB)**

Structure (fonctions exportées testables par import) :
- `loadState(prisma)` : lire `clients`, `b2bClients`, `partners` (avec `prices`), `orders` concernés.
- `planB2b(b2bClients, clients)` : si `clients` contient `b2b.id` → action `repoint-mirror-same-id` (reporter `externalB2bId/b2bStatus/category/geo` si manquants) ; sinon appliquer 1b → `attach-legacy` ou `create-client-b2b` (données externalId/status/geo/catégorie/nom/tel/adresse).
- `planPartners(partners, clientsMerged)` : 1b → `attach-partner` (set isPartner, discountPercent, compléter manquants, garder type existant) ou `create-client-partner` ; plan `ClientPrice` depuis `PartnerPrice` (dédup `(clientId,variantId)`).
- `planOrderBoth(ordersBoth, partnerTargetById, b2bTargetById, clientsMerged)` : stratégie c via 1b entre cibles résolues ; ambigu → actif récent + conflit.
- `main({apply:false})` : calculer cibles finales `order.clientId` pour (both via c) puis (seulement b2b) puis (seulement partner), produire rapport + résumé, écrire JSON. **Ne rien écrire en DB.**

- [ ] **Step 2: Exécuter le dry-run et inspecter le rapport**

Run: `cd C:\Users\HP\Desktop\Designlabs\lcg-website; npx tsx scripts/migrate-fusion-clients.ts --dry-run`  
Expected: `scripts/tmp-fusion-clients-report.json` généré ; `conflicts` listés explicitement ; aucun `clientId` écrit en base (vérifier un `select` ponctuel si doute).

- [ ] **Step 3: Implémenter `--apply` (idempotent, transactionnel par lots)**

- Sauvegarder snapshot `before` (réutiliser logique Task 1) dans le rapport.
- Dans une transaction (ou lots ordonnés) : créer/mettre à jour `Client` cibles (miroirs same-id, legacy B2B, partners 1b), upsert `ClientPrice`, poser `Order.clientId` (ne pas écraser si déjà égal = idempotence), marquer `Client.isPartner/discountPercent/externalB2bId/b2bStatus` selon plan.
- Ne pas dropper les anciennes tables/colonnes. Ne pas modifier `b2bClientId/partnerId`.
- Relever `after` + contrôles : `count(order where (b2bClientId not null or partnerId not null) and clientId is null) == 0` (sauf cas explicitement loggés), `count(clientPrice)` cohérent.

Run (quand rapport dry-run revu): `npx tsx scripts/migrate-fusion-clients.ts --apply`  
Expected: rapport mis à jour avec `after`, 0 anomalie bloquante non journalisée.

- [ ] **Step 4: Comparer comptages avant/après**

Run: `npx tsx scripts/tmp-fusion-clients-counts.mjs after`  
Expected: `orders` inchangé ; commandes liées conservées (`ordersB2b+ordersPartner-ordersBoth` ≈ commandes ayant reçu `clientId` selon cas) ; `docs`/`contracts` inchangés ; revue des conflits du rapport.

- [ ] **Step 5: Commit**

```bash
git add scripts/migrate-fusion-clients.ts src/lib/client-matching.ts
git commit -m "feat: script migration fusion clients b2b/partenaires"
```

---

### Task 5: Adapter la logique métier (libs & types)

**Files:**
- Modify: `src/lib/partner-cart.ts`, `src/lib/api-auth.ts`, `src/lib/commercial.ts`, `src/lib/permissions.ts` (et labels associés), `src/data/store.ts`

**Interfaces:**
- Produces: pricing partenaire basé sur `Client { isPartner, discountPercent }` + prix `ClientPrice` ; scopes B2B/comptable sur `Client.type=='B2B'` via `Order.clientId` (et `client` relation) ; `b2bClientScope` retourne filtre `Client`.

- [ ] **Step 1: `partner-cart.ts` — supporter remise client + map de prix**

Remplacer `PartnerLike` par un type client-partenaire minimal :
```ts
export interface PartnerClientLike { isPartner?: boolean | null; discountPercent?: number | null }
export function partnerPriceFor(client: PartnerClientLike | null | undefined, variantId: string, publicPrice: number, prices?: Record<string, number> | Map<string, number> | null): number {
  if (!client?.isPartner) return publicPrice
  const preferred = preferredPriceOf(prices, variantId)
  return preferred ?? applyPartnerDiscount(publicPrice, client.discountPercent)
}
```
Conserver `applyPartnerDiscount` (arrondi 25) et `repriceCart` en l’adaptant (accepter `client` + `prices`). Mettre à jour les imports/usages.

- [ ] **Step 2: `api-auth.ts` — scope B2B via `clientId`**

- `b2bOrderScope` → comptable : `{ client: { is: { type: "B2B" } } }` (ou `{ clientId: { not: null }, client: { type: "B2B" } }` selon besoin) au lieu de `{ b2bClientId: { not: null } }`.
- `isRestrictedOrder` : paramètre étendu `{ notes, userId, clientId?, client?: { type?: string }|null, cashierId? }`, règle comptable = `!order.client || order.client.type !== "B2B"`.

- [ ] **Step 3: `commercial.ts` — `b2bClientScope`/créances sur `Client`**

- `b2bClientScope` : filtre `Prisma.ClientWhereInput` existant mais consommé via `client: { is: b2bClientScope(user) }` (déjà le cas pour docs) et pour commandes via `order.client.type`.
- Créances commandes (lignes ~153-230) : sélectionner `clientId`, `client { id,type,isPartner,companyName,tradeName,contactName,firstName,lastName,phone,email,isActive }` au lieu de `b2bClientId/partnerId/partner/b2bClient` ; `clientType` = partenaire si `client.isPartner` sinon `ORDINAIRE`/`B2B` selon `client.type` ; `clientId/clientName` dérivés de `client`.
- `clientDisplayName` inchangé pour `Client`.

- [ ] **Step 4: `data/store.ts` — création commande**

- `CreateOrderInput`: `b2bClientId`/`partnerId` → `clientId?: string | null`.
- Résolution partenaire: charger `client` (`isPartner`, `discountPercent`, `prices {variantId,price}`) quand `clientId` fourni et contexte partenaire ; appliquer prix/remise via `partner-cart` ; refuser si partenaire requis et `!client?.isPartner`.
- `prisma.order.create` : `clientId: client?.id ?? input.clientId ?? null` (retirer `b2bClientId/partnerId`).

- [ ] **Step 5: Permissions/labels/nav**

- `src/lib/permissions.ts` : décider conservation ou fusion des modules `clients-b2b`/`partenaires` (ex. garder permissions mappées vers `clients`/`partenaires` unifié, alias si nécessaire pour compat). Mettre à jour `MODULE_LABELS`/`COMMERCIAL_MODULES`.
- `src/components/shared/admin-top-nav.tsx` : entrée Partenaires/Clients B2B vers la/les pages fusionnées (ex. `/admin/partenaires` liste tous partenaires B2B+B2C, `/admin/clients-b2b` redirigé ou conservé comme vue B2B).

- [ ] **Step 6: Typecheck ciblé libs**

Run: `npx tsc --noEmit` (corriger erreurs dans les fichiers modifiés et importeurs cassés)  
Expected: erreurs restantes limitées aux routes/UI non migrées (à traiter tâches suivantes).

- [ ] **Step 7: Commit**

```bash
git add src/lib/partner-cart.ts src/lib/api-auth.ts src/lib/commercial.ts src/lib/permissions.ts src/data/store.ts src/components/shared/admin-top-nav.tsx
git commit -m "refactor: logique métier clients/partenaires unifiés"
```

---

### Task 6: APIs (orders, sales, clients, partenaires/prix, B2B, zone, rapports)

**Files:**
- Modify: `src/app/api/sales/route.ts`, `src/app/api/orders/route.ts`, `src/app/api/orders/[id]/route.ts`, `src/app/api/notifications/route.ts`, `src/app/api/clients/route.ts`, `src/app/api/clients/[id]/route.ts`, `src/app/api/clients/zone/route.ts`, `src/app/api/clients-b2b/route.ts`, `src/app/api/partenaires/route.ts`, `src/app/api/partenaires/[id]/route.ts`, `src/app/api/partenaires/[id]/prix/route.ts` (→ prix `ClientPrice`), `src/app/api/b2b-documents/**`, `src/app/api/b2b-contracts/**`, `src/app/api/commercial/**`, `src/app/api/encaissements/route.ts`, `src/app/api/reports/global/route.ts`
- Delete: `src/lib/client-mirror.ts` et retirer ses imports/appels (`api/clients/route.ts`, `api/clients/[id]/route.ts`)

**Interfaces:**
- Produces: toutes les lectures/écritures utilisent `Order.clientId` et `Client` (`isPartner`, `discountPercent`, `prices`/`ClientPrice`, `type` B2B) ; `/api/clients-b2b` sert les clients B2B depuis `Client` (compat UI ventes) ; `/api/partenaires` sert les clients `isPartner` (tous types) avec remise/prix.

- [ ] **Step 1: Retirer le miroir**

Supprimer `src/lib/client-mirror.ts`. Dans `api/clients/route.ts` et `api/clients/[id]/route.ts` enlever imports `createClientMirror/updateClientMirror/updateClientMirrorGeo/deactivateClientMirror` et leurs appels/transactions associées (le `Client` est la source unique).

- [ ] **Step 2: `/api/clients-b2b` → `Client` type B2B**

```ts
const clients = await getPrisma().client.findMany({
  where: { type: "B2B", isActive: true, ...(q ? { OR: [{ companyName: { contains: q, mode: "insensitive" } }, { tradeName: { contains: q, mode: "insensitive" } }, { contactName: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }, { email: { contains: q, mode: "insensitive" } }] } : {}), ...(category ? { category } : {}) },
  orderBy: [{ companyName: "asc" }, { tradeName: "asc" }],
})
```
Retourner la forme attendue par les consommateurs existants (mapper `name` = `companyName||tradeName||contactName||...`, inclure `id`, `phone`, `category`, `status`=`b2bStatus`, `isActive`).

- [ ] **Step 3: `/api/partenaires` (+ `[id]`, `[id]/prix`) → `Client`/`ClientPrice`**

- GET liste: `where: { isPartner: true, ...(active==="1"?{isActive:true}:{}), ...(q? OR sur companyName/tradeName/contactName/firstName/lastName/phone/email : {}) }`, select `id,name/companyName/tradeName/contactName/firstName/lastName,phone,email,address,notes,isActive,discountPercent,type`.
- POST/PATCH: créer/mettre à jour `Client` avec `isPartner:true`, clamp `discountPercent` 0–100. DELETE: si ventes rattachées (FK SetNull) désactiver (`isActive:false`, `isPartner:false` ou désactivation douce) plutôt que supprimer — cohérent avec ancien comportement/risque FK.
- `[id]/prix`: lire/écrire `ClientPrice` (`clientId` = id) au lieu de `PartnerPrice` ; payload `{variantId, price}` inchangé.

- [ ] **Step 4: Sales/orders/notifications**

- `api/sales/route.ts`: body `clientId` (et compat lecture `partnerId`/`b2bClientId` → `clientId` le temps de la bascule si utile) ; chargement partenaire `prisma.client.findFirst({ where:{id:clientId,isActive:true,isPartner:true}, include:{prices:true} })` ; `order.create` avec `clientId`.
- `api/orders/route.ts` & `[id]`: filtrer/sélectionner `clientId`/`client` (plus `b2bClientId`/`partnerId`) ; scopes via `api-auth`/`b2bOrderScope` mis à jour.
- `api/notifications`: remplacements `b2bClientId`/`partnerId` par conditions `client`.

- [ ] **Step 5: B2B/commercial/encaissements/rapports/zone**

- `b2b-documents`, `b2b-contracts`, `commercial/*`, `encaissements`, `reports/global` : `b2bClientScope`/`client: { is: ... }` déjà alignés sur `Client` (vérifier requêtes qui filtrent encore `b2bClientId`) ; tout scope “B2B” = `client.type === 'B2B'` via relation.
- `api/clients/zone`: opérer sur `Client` (plus de miroir B2BClient).

- [ ] **Step 6: Typecheck & lint ciblé**

Run: `npx tsc --noEmit` ; `npx eslint src/app/api src/lib src/data --max-warnings=0` (ou `src` complet)  
Expected: PASS sur le périmètre migré (corriger erreurs).

- [ ] **Step 7: Commit**

```bash
git add src/app/api src/lib/client-mirror.ts src/data/store.ts
git commit -m "refactor(api): unifier clients b2b et partenaires sur Client"
```
(ajouter uniquement les fichiers réellement modifiés/supprimés du périmètre.)

---

### Task 7: UI (partenaires fusionnés, ventes, commandes, B2B)

**Files:**
- Modify: `src/app/(admin)/admin/partenaires/page.tsx`, `src/app/(admin)/admin/ventes/page.tsx`, `src/app/(admin)/admin/commandes/page.tsx`, `src/app/(admin)/admin/nouveau-client/page.tsx`, `src/app/(admin)/admin/clients-b2b/**` (ou redirection vers clients/partenaires), écrans créances/zone si consommateurs directs
- Modify: `src/lib/partner-cart.ts` usages UI (import/types)

**Interfaces:**
- Produces: `/admin/partenaires` affiche **tous** les clients `isPartner` (B2B et B2C) avec remise/prix ; ventes/commandes sélectionnent un client partenaire unifié (`clientId`) et appliquent remise/prix `ClientPrice` ; plus de dépendance `B2BClient`/`Partner` côté UI.

- [ ] **Step 1: Page `admin/partenaires`**

- Lister via `/api/partenaires` (clients `isPartner`) ; afficher type (B2B/B2C), nom complet/société, contact, remise, actif.
- Création/édition : marquer `isPartner=true`, éditer `discountPercent`, gérer prix préférentiels via `/api/partenaires/[id]/prix` (ClientPrice).
- (Option de fusion UX) permettre d’associer/rendre partenaire un client existant si l’API le supporte, sinon champ de recherche client + toggle partenaire — garder le flux simple et fonctionnel.

- [ ] **Step 2: `admin/ventes` & `admin/commandes`**

- Remplacer états `b2bClients`/`partners`/`partnerId`/`b2bClientId` par sélection client unifiée (`clientId`) ; charger clients B2B depuis `/api/clients-b2b` (désormais `Client`) et partenaires depuis `/api/partenaires` (clients `isPartner`) selon le besoin métier (ou une liste clients unifiée).
- Pricing: `repriceCart`/`applyPartnerDiscount` avec `client.isPartner + discountPercent` et prix `ClientPrice` du client sélectionné.
- Payloads vente/commande: `clientId` (supprimer `partnerId`/`b2bClientId`).

- [ ] **Step 3: Clients B2B / nouveau client / créances / zone**

- `admin/clients-b2b` : afficher `Client` type B2B (ou rediriger vers la vue clients filtrée B2B) cohérent avec l’API.
- Mettre à jour libellés/nav pour refléter la fusion (sans casser les permissions existantes).

- [ ] **Step 4: Typecheck & lint UI**

Run: `npx tsc --noEmit` ; `npx eslint "src/app/(admin)" src/components --max-warnings=0`  
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add "src/app/(admin)" src/components/shared/admin-top-nav.tsx src/lib/permissions.ts
git commit -m "feat(ui): partenaires/clients B2B fusionnés sur Client"
```

---

### Task 8: Suppression legacy, schéma final & régénération

**Files:**
- Modify: `prisma/schema.prisma` (drops), `ProductVariant` (retirer `partnerPrices`), `Order` (retirer `b2bClientId`/`partnerId`)
- Create: `prisma/fusion-clients-drop.sql` (ou migration finale)
- Delete: endpoints/fichiers devenus morts (ex. routes partenaires incompatibles, miroirs résiduels)

**Interfaces:**
- Produces: schéma final = spec (pas de `B2BClient`/`Partner`/`PartnerPrice`/`Order.b2bClientId|partnerId`), client Prisma régénéré, code compilable.

- [ ] **Step 1: Vérifier absence d’usages legacy**

Run: `rg -n "b2bClientId|partnerId\b|B2BClient|PartnerPrice|client-mirror|prisma\.partner\b|prisma\.b2BClient" src prisma/schema.prisma`  
Expected: 0 occurrence (hors migrations SQL historiques conservées).

- [ ] **Step 2: Mettre à jour `schema.prisma` (drops)**

- Retirer `Order.b2bClientId`, `Order.partnerId`, relations `b2bClient`, `partner`, indexes associés.
- Retirer modèles `B2BClient`, `Partner`, `PartnerPrice`.
- `ProductVariant`: garder uniquement `clientPrices ClientPrice[]`.
- S’assurer que `Client.orders` relationne `Order.clientId`.

- [ ] **Step 3: Générer/appliquer le SQL de drop (après backfill validé)**

Run: `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script > prisma/fusion-clients-drop.sql` ; relire (DROP FK/INDEX/COLUMN/TABLE legacy uniquement) ; appliquer de façon contrôlée sur Neon.  
Expected: anciens objets supprimés, `Order.clientId`/`ClientPrice` conservés.

- [ ] **Step 4: `prisma generate` + vérifs statiques**

Run: `npx prisma generate && npx tsc --noEmit && npx eslint src`  
Expected: PASS (hors erreurs baseline préexistantes documentées, le cas échéant).

- [ ] **Step 5: Commit**

```bash
git add prisma/schema.prisma prisma/fusion-clients-drop.sql src
git commit -m "chore: supprimer modèles clients B2B/partenaires legacy"
```
(stager seulement les suppressions/modifs de cette tâche.)

---

### Task 9: Vérification finale & rapport de migration

**Files:**
- Use: `scripts/tmp-fusion-clients-counts.mjs`, `scripts/migrate-fusion-clients.ts` (rapport)

**Interfaces:**
- Produces: preuve de cohérence (comptages/CA/docs/prix/0 orphelin indu, conflits revus) et validation statique.

- [ ] **Step 1: Comptages après = cohérents**

Run: `npx tsx scripts/tmp-fusion-clients-counts.mjs after-final` et comparer à `before` + `tmp-fusion-clients-report.json`.  
Expected: commandes conservées et liées via `clientId` selon migration ; `docs`/`contracts` inchangés ; CA lié cohérent ; conflits documentés.

- [ ] **Step 2: Requêtes de garde (Prisma/SQL ponctuel)**

Vérifier: `orders` avec ancien contexte lié mais `clientId` null (hors cas loggés) = 0 ; `ClientPrice` uniques par `(clientId,variantId)` ; partenaires = `Client.isPartner=true`.

- [ ] **Step 3: Statique & lint**

Run: `npx tsc --noEmit` ; `npx eslint src`  
Expected: PASS sur `src`.

- [ ] **Step 4: Sanity parcours (manuel, dev local sur Neon prod — prudence)**

Parcourir: `/admin/partenaires` (liste fusionnée B2B+B2C partenaires), sélection partenaire en vente/commande (remise/prix), commandes/clients B2B, créances, zone/carte, rapports. Ne pas créer de données de test non nettoyées en prod.

- [ ] **Step 5: Commit final (si ajustements)**

Chemins explicites uniquement, message `chore: vérifications fusion clients`.

---

## Execution Handoff

Plan complete and saved to `docs/superpowers/plans/2026-11-13-fusion-clients-b2b-partenaires.md`. Spec: `docs/superpowers/specs/2026-11-13-fusion-clients-b2b-partenaires-design.md`.

**Note importante (déploiement/prod) :** la migration données (Tasks 2/4/8) touche la base Neon de **production** et doit être exécutée de façon contrôlée avec rapport/comptages ; `/admin/partenaires` en ligne (lcg.cg) ne reflétera la fusion qu’après bascule code + migration + déploiement.

Après revue, choisir l’approche d’exécution :
- **Subagent-driven** — sous-agent par tâche + revues (plus sûr sur un refactor large multi-fichiers).
- **Native (executing-plans)** — exécution séquentielle dans la session avec checkpoints.

Recommandation : **Subagent-driven**, car la fusion touche schéma, migration de données prod, logique métier, nombreuses APIs/UI interdépendantes et comporte des cas à risque (correspondance ambiguë, stratégie c, scoping comptable/B2B).
