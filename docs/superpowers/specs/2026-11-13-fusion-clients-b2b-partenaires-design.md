# Fusion clients B2B / Partenaires → `Client` (LCG)

**Date:** 2026-11-13  
**Portée:** LCG uniquement (`lcg-website`, Next.js/Prisma, base Neon prod). Hors périmètre : sujets antérieurs (genial-appart, site-aco2).  
**Statut:** Spec validée par l’utilisateur (cadrage + points ouverts tranchés).

## 1. Objectif

Fusionner complètement les bases clients B2B et partenaires dans le modèle unifié `Client`, avec migration des données et des commandes, puis suppression des anciens modèles/APIs/UI/miroir.

- `Client` absorbe B2B, B2C et partenaires (remise/prix).
- Partenaire = **flag `isPartner`** (tout client B2B ou B2C peut être partenaire).
- Unifier les liens commande vers un seul `clientId` → `Client`.

## 2. Schéma cible (Prisma)

### 2.1 `Client` (évolution)
Conserver les champs existants (`type` ClientType B2B|B2C, champs B2B/B2C/communs, geo, `isActive`, `commercialId`, `creditLimit`, `category`, `b2bDocuments`, `b2bContracts`) et ajouter :

- `isPartner Boolean @default(false)`
- `discountPercent Int @default(0)` (remise globale partenaire, bornée 0–100 dans la logique applicative)
- `externalB2bId Int? @unique` (reprise de `B2BClient.externalId`) — **point 1 validé : a**
- `b2bStatus String?` (reprise de `B2BClient.status`, ex. « Validé ») — **point 2 validé : a**
- relation `prices ClientPrice[]` (prix préférentiels)
- relation inverse des commandes unifiées : `orders Order[]` via `clientId`

### 2.2 `ClientPrice` (remplace `PartnerPrice`)
Nouveau modèle :

- `id String @id @default(cuid())`
- `clientId String`
- `variantId String`
- `price Float`
- `createdAt DateTime @default(now())`
- `updatedAt DateTime @updatedAt`
- `client Client @relation(fields: [clientId], references: [id], onDelete: Cascade)`
- `variant ProductVariant @relation(fields: [variantId], references: [id], onDelete: Cascade)`
- `@@unique([clientId, variantId])`
- `@@index([clientId])`
- `@@index([variantId])`

`ProductVariant` : `partnerPrices PartnerPrice[]` → `clientPrices ClientPrice[]` (ou équivalent).

### 2.3 `Order` (unification FKs)
Remplacer :
- `b2bClientId String?` + relation `b2bClient B2BClient?` + `@@index([b2bClientId])`
- `partnerId String?` + relation `partner Partner?` + `@@index([partnerId])`

Par :
- `clientId String?`
- `client Client? @relation(fields: [clientId], references: [id], onDelete: SetNull)`
- `@@index([clientId])`

### 2.4 Suppressions de modèles
Supprimer : `B2BClient`, `Partner`, `PartnerPrice` (et leurs relations/index). Supprimer le miroir `src/lib/client-mirror.ts`.

## 3. Migration des données

Migration scriptée/transactionnelle avec **rapport de conflits/revue** (JSON/CSV) : entité source, candidats, règle appliquée, cible retenue, raison, action (création/rattachement), + comptages avant/après (B2BClient, Partner, PartnerPrice, Orders liées).

### 3.1 Normalisation et correspondance forte (règle 1b, validée)
- **Normalisation :** `email` lower/trim ; `téléphone` chiffres uniquement ; `nom` lower/trim, espaces multiples réduits (comparer société/nom complet selon les champs disponibles).
- **Priorité :** 1) email identique (normalisé), 2) téléphone identique (chiffres), 3) nom normalisé identique (société/nom complet).
- **Résolution :** 0 match → **créer** ; >1 match → **rattacher au candidat actif le plus récent** et **journaliser le conflit** pour revue.

### 3.2 `B2BClient` → `Client`
- **Miroirs** (id `B2BClient` = id `Client` existant, créés par `client-mirror.ts`) :
  - Repointer `Order.b2bClientId = B.id` → `Order.clientId = B.id` (pas de doublon de fiche).
  - Reporter sur ce `Client` les données manquantes/issues de la fiche B2B : `externalB2bId` ← `externalId`, `b2bStatus` ← `status`, `category`, geo/adresse (`address/city/latitude/longitude/geoSource/geoConfidence/geoVerified`) **sans écraser des données `Client` plus complètes** (règle : ne remplir que si vide/null côté `Client`, sauf champs dédiés `externalB2bId`/`b2bStatus`/geo B2B explicitement migrés).
- **Legacy** (pas de `Client` correspondant) :
  - Appliquer la règle 1b contre `Client` (contexte B2B) → rattacher ou créer un `Client` B2B.
  - Données migrées vers la cible : `type=B2B`, `isActive`, `b2bStatus=status`, `externalB2bId=externalId`, `category`, `phone`, `address/city/latitude/longitude/geoSource/geoConfidence/geoVerified`, `companyName/name` mappé au mieux.
  - Repointer leurs `Order.b2bClientId` → `clientId`.

### 3.3 `Partner` → `Client` (stratégie 1b, validée)
- Pour chaque `Partner`, chercher un `Client` existant par la règle 1b (priorité email → téléphone → nom normalisé société/nom).
  - **Match** → rattacher à ce `Client` : poser `isPartner=true`, recopier `discountPercent` (et compléter `email/phone/address/notes` manquants sans écraser des valeurs plus complètes) ; conserver le `type` du `Client` existant (B2B ou B2C).
  - **0 match** → créer un `Client` (`isPartner=true`, `discountPercent` copié, `isActive/notes/address/phone/email` repris, nom mappé sur `companyName/contactName` ou `firstName/lastName` selon la forme, `type` déduit de `companyName` si pertinent sinon B2B par défaut).
- Repointer `Order.partnerId` → `clientId` (fiche cible).
- Migrer `PartnerPrice` → `ClientPrice(clientId, variantId, price)` sur la fiche cible (dédoublonnage sur `(clientId, variantId)`).

### 3.4 Commande avec `b2bClientId` ET `partnerId` (stratégie c, validée)
Résoudre `partnerId` ↔ `B2BClient` via la règle 1b pour aboutir à **une seule fiche `Client` cible**, puis poser `Order.clientId = cible`.

- Même entité/fusionnée → un seul lien, sans perte.
- Différents/ambigu (>1 ou aucun lien clair) → rattacher au **candidat actif le plus récent** **et** **journaliser le conflit** pour revue (fallback déterministe).

Ensuite, remplir `clientId` pour les commandes ne portant qu’un seul des deux champs.

## 4. Impacts applicatifs

- **Ventes/commandes** (`src/app/api/sales`, `src/data/store.ts`, `src/app/api/orders*`, `src/app/api/notifications`) : `b2bClientId`/`partnerId` → `clientId` ; résolution partenaire = `client.isPartner` (remise `client.discountPercent`, prix `ClientPrice`) ; adapter `src/lib/partner-cart.ts` vers `Client`/`ClientPrice`.
- **B2B/commercial** (`src/lib/commercial.ts` `b2bClientScope`, `src/lib/api-auth.ts` `isRestrictedOrder`/scope comptable/b2bOrderScope, `src/app/api/b2b-documents*`, `b2b-contracts`, `commercial`, `encaissements`, `reports/global`) : scope B2B = commandes/docs liés à `Client.type === "B2B"` via `clientId` (remplace `b2bClientId not null`) ; `b2bClientScope` devient filtre sur `Client`.
- **Zone/clients/carte** (`src/app/api/clients/zone`, `src/app/api/clients-b2b`) : supprimer la dépendance `B2BClient`/miroir, lire/écrire `Client` directement ; retirer poses/updates miroir.
- **UI** : `admin/clients-b2b` (fusionner dans clients ou adapter), `admin/partenaires` et sélecteurs partenaire (ventes/commandes) → flag/prix sur `Client` (`isPartner`, `discountPercent`, `ClientPrice`) ; `admin-top-nav`/`permissions`/labels (modules `clients-b2b`, `partenaires` à revoir/simplifier) ; `admin/ventes` (états `B2BClient`/`Partner`/`partnerPrices`), écrans créances/zone.
- **Scripts/migrations SQL historiques** `prisma/partner*`, `prisma/b2b-geo*` : conservés en archive ; nouvelle migration de fusion ajoutée.

## 5. Suppression / nettoyage

- Retirer `src/lib/client-mirror.ts` et tous ses appels.
- Retirer endpoints/UI dédiés `Partner`/`PartnerPrice`/`B2BClient` devenus obsolètes.
- Supprimer modèles/champs Prisma (`B2BClient`, `Partner`, `PartnerPrice`, `Order.b2bClientId/partnerId`) ; régénérer le client Prisma.
- Mettre à jour types/labels/permissions.

## 6. Vérification (avant/après)

- Comptages égaux : commandes liées, montants/CA, documents/contrats B2B, prix préférentiels ; 0 commande orpheline indue (FK `clientId` `SetNull` conservée).
- Revue du journal de conflits (>1 match / ambiguïtés).
- `tsc --noEmit` + `eslint`.
- Parcours clés : vente comptoir, vente partenaire B2B/B2C, commandes B2B, créances, zone/carte, rapports.

## 7. Contraintes

- Base Neon = **production** ; ne pas lancer `npm run build`/`deploy` pendant qu’un dev tourne ; ne pas `git add -A` (worktree dirty, agent parallèle possible).
- Toute migration de données sur prod doit être sauvegardée/traçable (rapport) et validée sur comptages avant application définitive.

## 8. Décisions actées

- Fusion complète dans `Client`, partenaire = flag `isPartner` (B2B ou B2C).
- Schéma cible : `Client.isPartner`, `Client.discountPercent`, `ClientPrice(clientId,variantId)`, `Client.externalB2bId Int? @unique` (1a), `Client.b2bStatus String?` (2a), `Order.clientId` unique.
- Migration partenaires : 1b. Correspondance forte : 1) email normalisé 2) téléphone chiffres 3) nom normalisé ; 0 → créer, >1 → actif le plus récent + conflit journalisé.
- Migration B2BClient : miroirs (même id) repointés sans doublon ; legacy via 1b.
- Commande avec `b2bClientId` et `partnerId` : stratégie **c** (résolution 1b → une fiche cible ; ambigu → actif le plus récent + conflit journalisé).
