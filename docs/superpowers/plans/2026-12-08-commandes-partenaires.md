# Commandes partenaires (rubrique + opérateurs partenaires) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Une rubrique `/admin/commandes-partenaires` qui reçoit toutes les commandes partenaires côté LCG, et des comptes `OPERATEUR_PARTENAIRE` rattachés à un partenaire qui s'y connectent pour consulter et saisir leurs commandes.

**Architecture:** Un partenaire reste un `Client.isPartner`. Nouveau rôle `OPERATEUR_PARTENAIRE` + `User.partnerId` (migration additif Neon). Une page partagée se branche sur le rôle (liste/traitement LCG vs saisie opérateur) ; toutes les garanties sont serveur (session signée NextAuth) — l'UI ne fait que masquer. Les commandes opérateur sont créées en `source: "PARTNER"` avec `clientId` forcé et prix recalculés côté serveur.

**Tech Stack:** Next.js 16 (App Router, lire `node_modules/next/dist/docs/` avant code), Prisma 7 + Neon Postgres PRODUCTION, next-auth v5 (JWT signé), Tailwind 4, bcryptjs. Pas de framework de test : vérification = `npx tsc --noEmit` + `npx eslint` + scripts e2e jetables `scripts/tmp-*.mjs` (tsx/node) contre le dev :3000 (base prod Neon).

**Spec:** `docs/superpowers/specs/2026-12-08-commandes-partenaires-design.md` — le plan argue du spec ; les deux voyagent ensemble.

## Global Constraints

- Base = Neon **PRODUCTION** (le dev :3000 y est branché) : tout e2e écrit en prod ; nettoyage complet obligatoire (règle `lcg_tests` : **jamais `process.exit()` dans le `try`** — il court-circuite le `finally` ; tout annuler dans le `finally`).
- `getPrisma()` partout (un client par requête sur Workers). Jamais de `npm run build` ni `npm run deploy` pendant que le dev :3000 tourne.
- Vérif de typage : `npx tsc --noEmit` (si erreur hors sujet du type `RouteContext`/`.next/dev/types` → tuer dev, purger `.next`, `npx next typegen`) + `npx eslint <fichiers touchés>` (0 erreur attendue sur nos fichiers).
- **Agent parallèle actif** : `prisma/schema.prisma`, `src/lib/permissions.ts`, `src/components/shared/admin-top-nav.tsx` sont déjà modifiés non commités. **JAMAIS `git add -A`** ; stage de chemins explicites uniquement. Avant de stager un fichier partagé : `git diff -- <fichier>` ; s'il contient des hunks que nous n'avons pas écrits → procédure : sauvegarder notre copie, `git checkout -- <fichier>`, réappliquer uniquement notre hunk, `git add <fichier>`, restaurer la copie complète sur disque.
- JWT de test : `encode({ token: { id, sub: id, role, partnerId?, authorAt: updatedAt.getTime() }, secret: NEXTAUTH_SECRET sans guillemets, salt: "authjs.session-token" })` — **`authorAt` = `updatedAt.getTime()` exact** empêche le refresh qui écrase le rôle depuis la base ; **`sessionId` omis** (skip de la vérification device). Cookie dev : `authjs.session-token` (http) ; prod https : `__Secure-authjs.session-token`.
- Commits : une ligne `feat:` / `fix:` en français, chemins explicites, un commit par tâche.
- Constants exactes : `PARTNER_OPERATOR_ROLE = "OPERATEUR_PARTENAIRE"`, module `"commandes-partenaires"`, `source = "PARTNER"`, libellé badge « Partenaire ».
- Session : `session.user.partnerId: string | null` (JWT signé = même niveau de confiance que `session.user.id`, déjà utilisé partout). Il doit être **synchronisé** dans le refresh du jwt quand `updatedAt` change.
- Déploiement (Task 7) : purge `.next` + `.open-next`, `.cmd` dans `%TEMP%\opencode` + `Start-Process cmd /c` caché, poll `deploy-current.log` jusqu'à « deploy: OK », redémarrer le dev ensuite.

## Review Focus

1. **Contournement par un opérateur** (POST `source=OPERATOR`, `clientId` d'un autre client, `GET /api/orders` sur d'autres commandes, prix bidonnés) → attendu : 403/400 et prix recalculés serveur. Test : e2e Task 3 (assertions 3-6 + prix).
2. **Opérateur sans partenaire** (`partnerId` null, ex. partenaire supprimé → `ON DELETE SET NULL`) → attendu : liste vide, création refusée, aucun 500. Test : e2e Task 3 (assertion 8).
3. **Portée des non-ADMIN dans la rubrique** (commercial = ses commandes seulement ; comptable = B2B seulement, y compris dans la rubrique) → attendu : intersection avec la portée existante. Test : e2e Task 3 (assertion `?partenaires=1` avec un compte COMMERCIAL ou COMPTABLE forgé).
4. **Fuite du canal chat/annuaire** (`GET /api/chat/users` renvoie tout le personnel) → attendu : 403 pour l'opérateur. Test : e2e Task 3 (assertion chat).
5. **Persistance des notifications** (`pushNotification` n'est qu'en mémoire ; `NOTIFIED_SOURCES` pilote l'historique de la cloche) → attendu : la commande PARTNER apparaît dans `GET /api/notifications` en ADMIN après création. Test : e2e Task 3 (assertion notifications).

---

### Task 1: Schéma Prisma, migration Neon, partnerId en session

**Files:**
- Modify: `prisma/schema.prisma` (⚠️ fichier partagé avec l'agent parallèle)
- Create: `prisma/partner-operators-migration.sql`
- Create: `scripts/tmp-apply-partner-ops-migration.mjs` (jetable, gitignoré)
- Modify: `src/types/next-auth.d.ts`
- Modify: `src/lib/auth.ts` (authorize + callbacks jwt/session)

**Interfaces:**
- Produces (utilisé par toutes les tâches suivantes) :
  - Prisma : `User.partnerId: string?` → `Client` (relation `PartnerOperators`, `onDelete: SetNull`, `@@index([partnerId])`) ; `Client.operators: User[]`
  - Session : `session.user.partnerId: string | null` ; `token.partnerId?: string | null` ; `User.partnerId?: string | null` (d.ts)

- [ ] **Step 1: Éditer `prisma/schema.prisma`**

Dans `model User`, après `sessionLimit` :
```prisma
  // Opérateur d'un partenaire (rôle OPERATEUR_PARTENAIRE) : null pour tous les autres comptes
  partnerId      String?
```
Relations User : `partner Client? @relation("PartnerOperators", fields: [partnerId], references: [id], onDelete: SetNull)` + index `@@index([partnerId])` dans le bloc d'index de User.
Dans `model Client`, après `orders` : `operators User[]`.
⚠️ Relire `git diff -- prisma/schema.prisma` AVANT et APRÈS : ne toucher qu'à ces blocs.

- [ ] **Step 2: Créer `prisma/partner-operators-migration.sql`** (additif uniquement)

```sql
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "partnerId" TEXT;
ALTER TABLE "User" ADD CONSTRAINT "User_partnerId_fkey"
  FOREIGN KEY ("partnerId") REFERENCES "Client"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "User_partnerId_idx" ON "User"("partnerId");
INSERT INTO "RoleProfile" ("id", "key", "label", "description", "color", "isActive", "isSystem", "createdAt", "updatedAt")
VALUES (md5(random()::text || clock_timestamp()::text)::text, 'OPERATEUR_PARTENAIRE', 'Opérateur partenaire', 'Saisit les commandes de son partenaire', '#f59e0b', true, true, now(), now())
ON CONFLICT ("key") DO NOTHING;
```
(insert `RoleProfile` pour que le rôle existe aussi dans l'écran Rôles & permissions — sans lui, la création via `/admin/utilisateurs` refuserait « Rôle inconnu ».)

- [ ] **Step 3: Créer `scripts/tmp-apply-partner-ops-migration.mjs` et l'exécuter**

Lit le SQL, split par `;`, exécute via `getPrisma()`-equivalent (`new PrismaClient` + `$executeRawUnsafe`), puis auto-vérifie : `information_schema.columns` contient `User.partnerId` et `RoleProfile` contient la clé. Sortie : `MIGRATION OK` ou échec détaillé.
Run: `npx tsx scripts/tmp-apply-partner-ops-migration.mjs` (ou `node` si ESM pur)
Expected: `MIGRATION OK`

- [ ] **Step 4: `npx prisma generate`**

Expected: sans erreur ; relancer le dev :3000 ensuite si tourne (redémarrage obligatoire après generate — règle du projet).

- [ ] **Step 5: Types session — `src/types/next-auth.d.ts`**

Ajouter `partnerId?: string | null` dans `interface User`, `interface JWT`, et `partnerId: string | null` dans le `user` de `interface Session`.

- [ ] **Step 6: `src/lib/auth.ts` — propager partnerId**

- `authorize` (retour l.152) : ajouter `partnerId: user.partnerId` (champ déjà sélectionné par `findFirst` sans select).
- `jwt` login (`if (user)`) : `token.partnerId = (user as { partnerId?: string | null }).partnerId ?? null`.
- `jwt` refresh : ajouter `partnerId: true` au `select` du `fresh.findUnique` et, dans la branche `authorAt` différent, `token.partnerId = fresh.partnerId` (avec role/permissions).
- `session` callback : `session.user.partnerId = (token.partnerId as string | null) ?? null`.

- [ ] **Step 7: Vérifier**

Run: `npx tsc --noEmit` puis `npx eslint src/lib/auth.ts src/types/next-auth.d.ts`
Expected: 0 erreur sur les deux.

- [ ] **Step 8: Commit**

```bash
git add prisma/schema.prisma prisma/partner-operators-migration.sql src/types/next-auth.d.ts src/lib/auth.ts
git commit -m "feat(partenaires): rôle opérateur partenaire, User.partnerId et partnerId en session"
```
(Step applique la procédure de revue de diff des fichiers partagés ; le script tmp n'est pas stagé — gitignoré.)

---

### Task 2: Rôle et droits (`permissions.ts`)

**Files:**
- Modify: `src/lib/permissions.ts` (⚠️ partagé)
- Create: `scripts/tmp-partner-perm-check.ts` (jetable)

**Interfaces:**
- Produits : `PARTNER_OPERATOR_ROLE: "OPERATEUR_PARTENAIRE"` ; `isPartnerOperator(role: string | null | undefined): boolean` ; module `"commandes-partenaires"` dans `PERMISSION_MODULES` + libellé `"Commandes partenaires"` dans `PERMISSION_MODULE_LABELS` ; branche `canSeeModule`.

- [ ] **Step 1: Écrire le test échouant `scripts/tmp-partner-perm-check.ts`**

Assertions (import depuis `@/lib/permissions` via tsx) :
```ts
// 1. isPartnerOperator vaut true pour OPERATEUR_PARTENAIRE, false pour ADMIN/undefined/CUSTOMER
// 2. canSeeModule({ role: "OPERATEUR_PARTENAIRE", permissions: [] }, "commandes-partenaires") === true
// 3. canSeeModule({ role: "OPERATEUR_PARTENAIRE", permissions: [] }, "commandes") === false
// 4. canSeeModule({ role: "OPERATEUR_PARTENAIRE", permissions: [] }, "utilisateurs") === false
// 5. PERMISSION_MODULES inclut "commandes-partenaires" et le libellé existe
// 6. canSeeModule({ role: "ADMIN" }, "commandes-partenaires") === true
```
Chaque échec : `console.error` + compteur ; fin `process.exitCode = fail === 0 ? 0 : 1` (jamais `process.exit`).

- [ ] **Step 2: Exécuter → échec attendu**

Run: `npx tsx scripts/tmp-partner-perm-check.ts`
Expected: FAIL (isPartnerOperator/module inconnus)

- [ ] **Step 3: Implémenter dans `src/lib/permissions.ts`**

- `export const PARTNER_OPERATOR_ROLE = "OPERATEUR_PARTENAIRE"` + `export function isPartnerOperator(role)` (retourne `role === PARTNER_OPERATOR_ROLE`).
- `PERMISSION_MODULES` : ajouter `"commandes-partenaires"` ; `PERMISSION_MODULE_LABELS` : `commandes-partenaires: "Commandes partenaires"`.
- `canSeeModule` : **avant** la branche `if (role === "ADMIN")`, ajouter `if (isPartnerOperator(role)) return module === "commandes-partenaires"` (l'opérateur ne voit QUE ce module, droits cochés ou non).

- [ ] **Step 4: Exécuter → passage**

Run: `npx tsx scripts/tmp-partner-perm-check.ts`
Expected: 6/6 OK

- [ ] **Step 5: Vérifier typage/lint**

Run: `npx tsc --noEmit` puis `npx eslint src/lib/permissions.ts`
Expected: 0 erreur (revoir la procédure partagée avant commit)

- [ ] **Step 6: Commit**

```bash
git add src/lib/permissions.ts
git commit -m "feat(partenaires): module et droits du rôle opérateur partenaire"
```

---

### Task 3: Guards API (commandes, prix, chat, notifications) + e2e sécurité

**Files:**
- Modify: `src/app/api/orders/route.ts` (GET + POST)
- Modify: `src/app/api/partenaires/[id]/prix/route.ts` (GET)
- Modify: `src/app/api/chat/users/route.ts`
- Modify: `src/app/api/notifications/route.ts` (l.34 `NOTIFIED_SOURCES`)
- Create: `scripts/tmp-partner-ops-e2e.mjs` (jetable, gitignoré)

**Interfaces:**
- Consomme : `session.user.partnerId` (Task 1), `isPartnerOperator` (Task 2).
- Produit (utilisé par Task 5) : `GET /api/orders` accepte `OPERATEUR_PARTENAIRE` (auto-cadré) et le param `?partenaires=1` (filtre `client.isPartner` intersecté à la portée du rôle) ; `POST /api/orders` accepte `source: "PARTNER"` pour l'opérateur (clientId forcé, prix recalculés) ; `GET /api/partenaires/[id]/prix` ouvert à l'opérateur pour SON partenaire.

- [ ] **Step 1: Écrire l'e2e `scripts/tmp-partner-ops-e2e.mjs` (structure + setup)**

Bootstrap (rappel Global Constraints) : charge `.env` (strip guillemets sur `NEXTAUTH_SECRET`), `encode` next-auth/jwt, cookies. Setup en base via Prisma :
- Client TMP partenaire (`isPartner: true`, companyName `TMP-PARTENAIRE-OPS`, `discountPercent: 25`)
- 2ᵉ client TMP non-partenaire pour le test de filtrage
- User TMP opérateur (`role: OPERATEUR_PARTENAIRE`, `partnerId` du partenaire, `emailVerified: new Date()`, password hashé bcrypt)
- Tokens : opérateur, ADMIN (id = 1er ADMIN en base, `authorAt = updatedAt.getTime()`), COMMERCIAL si présent en base (sinon skip assertion 13 avec message)
Assertions prévues (une par `check(nom, condition)`, compteur final, `process.exitCode`) :
1. login réel opérateur (POST `/api/auth/callback/credentials` form-urlencoded, csrfToken) → 302/200 (prouve `isStaffRole`)
2. `GET /api/orders` opérateur → 200, **tous** les `clientId` = partenaire TMP (créer d'abord 1 commande via token admin `source=OPERATOR` sur le partenaire + 1 commande sur le client non-partenaire)
3. opérateur POST `source=OPERATOR` → **403**
4. opérateur POST `source=PARTNER` avec `clientId` = l'autre client → **400**
5. opérateur POST `source=PARTNER` sans session → 401/403 (comportement « PARTNER exige la session »)
6. opérateur POST `source=PARTNER` bon partenaire, prix bidonné (`price: 99999`) → 201 et prix stocké = prix partenaire (ClientPrice sinon remise 25 % arrondie par `applyPartnerDiscount`), `source === "PARTNER"`
7. `GET /api/partenaires/<autre>/prix` → 403 ; le sien → 200 (contient `discountPercent: 25`)
8. opérateur `partnerId: null` (2ᵉ user TMP sans partenaire) → `GET /api/orders` = tableau vide (200), POST `PARTNER` → 400
9. `GET /api/chat/users` opérateur → 403
10. ADMIN `GET /api/notifications` contient le `orderNumber` de la commande PARTNER (persistée)
11. ADMIN `GET /api/orders?partenaires=1` → toutes les lignes ont `client.isPartner` vrai ; sans le param, la commande non-partenaire est présente
12. non connecté `GET /api/orders` → 401
13. (si COMMERCIAL en base) `GET /api/orders?partenaires=1` token commercial → uniquement ses propres commandes (intersection portée)

`finally` (obligatoire, aucun `process.exit` dans le try) : supprimer dans l'ordre — Orders TMP (par `customerName` prefix `TMP-` ou clientId TMP ; `OrderItem` cascade), `UserDeviceSession`/`LoginLog`/`ActivityLog` des users TMP, users TMP, clients TMP.

- [ ] **Step 2: Exécuter → échec attendu**

Run: `npx tsx scripts/tmp-partner-ops-e2e.mjs` (dev :3000 actif)
Expected: FAIL sur les assertions de guard (3,4,5,6,7,9,10,11… — les guards n'existent pas encore ; 403 « role non autorisé » actuel de GET orders y compris)

- [ ] **Step 3: Implémenter `GET /api/orders`**

Dans `src/app/api/orders/route.ts` :
- Ajouter `PARTNER_OPERATOR_ROLE` à la liste de rôles du `requireManagementAccess` du GET.
- **Première branche du `where`** : `isPartnerOperator(role)` → `where = session.user.partnerId ? { clientId: partnerId } : { clientId: { in: [] } }` (jamais `{ clientId: null }` qui matcherait les commandes sans client), et **skip** les branches de portée existantes.
- Param `partenaires=1` (non-opérateur seulement) : ANDer `{ client: { isPartner: true } }` avec le `where` déjà construit (`where.AND = [...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []), { client: { isPartner: true } }]`).

- [ ] **Step 4: Implémenter `POST /api/orders`**

- Détecter la session **avant** tout : `const sessionUser = (await auth())?.user ?? null`.
  - `body.source === "PARTNER"` et **pas** de session → **401** (la source PARTNER exige une session opérateur ; sinon création anonyme possible).
  - Si `isPartnerOperator(sessionUser?.role)` :
  - `body.source !== "PARTNER"` → **403** `{ error: "..." }`
  - `!sessionUser.partnerId` → **400** « Compte opérateur sans partenaire »
  - `body.clientId` fourni et ≠ `sessionUser.partnerId` → **400**
  - forcer `body.clientId = sessionUser.partnerId`, `body.source = "PARTNER"`
- Adapter la détection `operator` (aujourd'hui `body.source === "OPERATOR"`) : inclure `"PARTNER"` pour que `operatorId`/`userId` = l'opérateur connecté ; `source:` propager `"PARTNER"` (aujourd'hui ternaire OPERATOR/WEB).
- **Recalcul serveur des prix** quand `source === "PARTNER"` (le client ne fait pas foi) : charger `discountPercent` du partenaire + `ClientPrice` (`clientId, variantId, price`) + `productVariant` publics des `variantId` du body (avec `product.isActive`) ; pour chaque item : refuser si produit inactif (400), sinon `price = ClientPrice ?? applyPartnerDiscount(variantPrice, discountPercent)` (import `applyPartnerDiscount` depuis `@/lib/partner-cart` — fonction pure réutilisable côté serveur).
- **Garde prix partenaires existante (l.262-265)** : ne PAS appeler `requireManagementAccess` quand `isPartnerOperator` (le clientId est déjà forcé au sien) ; sinon comportement inchangé.

- [ ] **Step 5: Implémenter les 3 autres guards**

- `partenaires/[id]/prix` GET : **avant** `requireManagementAccess`, branche opérateur : session opérateur && `id === session.user.partnerId` → continuer (200) ; session opérateur && id différent → **403** ; sinon, garde existante.
- `chat/users` : **au début** du GET, `isPartnerOperator((await auth())?.user?.role)` → **403**.
- `notifications/route.ts` l.34 : `const NOTIFIED_SOURCES = ["WEB", "OPERATOR", "CAISSE", "PARTNER"]`.

- [ ] **Step 6: Exécuter l'e2e → passage**

Run: `npx tsx scripts/tmp-partner-ops-e2e.mjs`
Expected: 13/13 OK + message de nettoyage (vérifier aussi l'absence de résidu : 0 user/client TMP restant)

- [ ] **Step 7: Vérifier typage/lint**

Run: `npx tsc --noEmit` puis `npx eslint src/app/api/orders/route.ts "src/app/api/partenaires/[id]/prix/route.ts" src/app/api/chat/users/route.ts src/app/api/notifications/route.ts`
Expected: 0 erreur

- [ ] **Step 8: Commit**

```bash
git add src/app/api/orders/route.ts "src/app/api/partenaires/[id]/prix/route.ts" src/app/api/chat/users/route.ts src/app/api/notifications/route.ts
git commit -m "feat(partenaires): cadrage serveur des commandes opérateur (source PARTNER, prix recalculés, chat et notifications)"
```

---

### Task 4: API de gestion des comptes opérateurs

**Files:**
- Create: `src/app/api/partenaires/[id]/operateurs/route.ts`

**Interfaces:**
- Consomme : `PARTNER_OPERATOR_ROLE`, `PASSWORD_MIN_LENGTH` (permissions.ts), patterns `requireManagementAccess(["ADMIN"])`, bcryptjs hash 12, `logActivity`.
- Produit (consommé par Task 6) :
  - `GET /api/partenaires/[id]/operateurs` → `200 [{ id, name, email, phone, isActive, createdAt }]` (jamais `password`)
  - `POST` body `{ name?, email, password }` → `201 { id, email }` ; 400 email/mot de passe manquant ou `< PASSWORD_MIN_LENGTH` ; 409 email déjà utilisé ; rôle **forcé** `OPERATEUR_PARTENAIRE`, `partnerId` **forcé** `:id`, `emailVerified: new Date()`, `isActive: true`
  - `PATCH` body `{ userId, isActive?, password? }` → `200 { ok: true }` ; 404 si user inexistant **ou** `partnerId ≠ :id` ; password hashé si fourni
  - Tous : 401 sans session, 403 sans rôle ADMIN, 404 partenaire introuvable / n'est pas `isPartner: true`

- [ ] **Step 1: Écrire l'e2e (suite de `scripts/tmp-partner-ops-e2e.mjs` ou section dédiée `tmp-partner-ops-accounts-e2e.mjs`)**

Setup : partenaire TMP + token ADMIN. Assertions :
1. POST → 201, rôle/`partnerId` conformes en base
2. GET liste → 1 opérateur, sans champ `password`
3. POST email dupliqué → 409 ; mot de passe 5 car. → 400
4. PATCH `isActive: false` → en base `false` ; PATCH password → `bcrypt.compare` true
5. PATCH userId d'un user n'appartenant pas au partenaire → 404
6. token opérateur sur GET/POST → 403 ; sans session → 401
7. `?id` d'un client non-partenaire → 404
`finally` : supprimer users TMP + client TMP (et leurs logs).

- [ ] **Step 2: Exécuter → échec attendu** (404 route inexistante)
Run: `npx tsx scripts/tmp-partner-ops-accounts-e2e.mjs`
Expected: FAIL

- [ ] **Step 3: Implémenter la route**

Pattern exact de `src/app/api/utilisateurs/route.ts` (POST) pour validations/hash/logActivity, avec les garde-tiers ci-dessus. `export const dynamic = "force-dynamic"`. Type contexte Next 16 : `type Ctx = { params: Promise<{ id: string }> }` + `await params` (cf. `prix/route.ts`).

- [ ] **Step 4: Exécuter → passage** (7/7)
Run: `npx tsx scripts/tmp-partner-ops-accounts-e2e.mjs`

- [ ] **Step 5: `npx tsc --noEmit` + `npx eslint` sur la route** → 0 erreur

- [ ] **Step 6: Commit**

```bash
git add "src/app/api/partenaires/[id]/operateurs/route.ts"
git commit -m "feat(partenaires): API des comptes opérateurs (création, liste, désactivation)"
```

---

### Task 5: Écran rubrique + nav + coquille (isolation UI)

**Files:**
- Create: `src/app/(admin)/admin/commandes-partenaires/page.tsx`
- Modify: `src/components/shared/admin-top-nav.tsx` (⚠️ partagé)
- Modify: `src/components/shared/admin-shell.tsx`
- Modify: `src/app/(admin)/admin/commandes/page.tsx` (badge `sourceLabels` uniquement)

**Interfaces:**
- Consomme : `isPartnerOperator`, `session.user.partnerId`, guards Task 3 (`GET/POST /api/orders`, `?partenaires=1`, prix), `sourceLabels`.
- Produit : la page `/admin/commandes-partenaires`.

- [ ] **Step 1: Lire les modèles** — `src/app/(admin)/admin/commandes/page.tsx` (fetch, table, actions PATCH/`send`, formulaire draft items), `admin-top-nav.tsx` (construction des groupes + `canSee`), `admin-shell.tsx` (31 lignes).

- [ ] **Step 2: Créer la page `commandes-partenaires/page.tsx`** (client component, pattern des pages admin)

Branchée sur `useSession()` :
- **Opérateur** (`isPartnerOperator`) : en-tête « Commandes de mon partenaire » ; bloc **Nouvelle commande** (catalogue via `GET /api/produits`, prix via `GET /api/partenaires/{partnerId}/prix` → `partnerPrice ?? applyPartnerDiscount`, quantités, mode `PICKUP`/`DELIVERY` + zone via `/api/delivery-options`, notes) → `POST /api/orders { source: "PARTNER", clientId: partnerId, ... }` ; liste de **ses** commandes (`GET /api/orders`, auto-cadré) en lecture seule (statut affiché, pas d'action).
- **LCG** : filtres (recherche, partenaire, statut, date) + `GET /api/orders?partenaires=1` + **actions de traitement** réutilisant les handlers de `/admin/commandes` (PATCH statut dans `VALID_STATUS`, envoi caisse `POST /api/orders/{id}/send` si profil concerné) + bouton « Nouvelle commande au nom d'un partenaire » optionnel (réutilise le sélecteur existant, non bloquant si omis).
- Badge source avec libellé `PARTNER: { label: "Partenaire", className: "bg-orange-100 text-orange-700" }`.
- Guards serveur déjà en place : si un champ manque, afficher l'erreur API (pas de logique métier côté client).

- [ ] **Step 3: Nav minimale — `admin-top-nav.tsx`**

Si `isPartnerOperator(session?.user?.role)` : rendre **un seul lien** `{ href: "/admin/commandes-partenaires", label: "Commandes partenaires", icon: Handshake }` (groupes classiques masqués, burger mobile compris). Placer le branchement **avant** la construction des groupes (le plus tôt possible dans le rendu), sans toucher aux autres branches (commercial, caisse…).

- [ ] **Step 4: Coquille + garde-URL — `admin-shell.tsx`**

Si opérateur : ne **pas** monter `<ChatWidget />`, `<AnnouncementBanner />` (retiré du layout ou conditionné ici — si le layout l'importe séparément, conditionner dans `src/app/(admin)/layout.tsx` avec `isPartnerOperator`), ni l'effet `useNotifications` (la cloche disparaît). Ajouter une **garde client** : composant interne avec `usePathname`/`useRouter` — si opérateur et `pathname !== "/admin/commandes-partenaires"` → `router.replace("/admin/commandes-partenaires")` (une seule redirection, pas de boucle). La sécurité réelle reste les guards serveur Task 3.

- [ ] **Step 5: Badge `sourceLabels` dans `/admin/commandes`**

Ajouter l'entrée `PARTNER` (même libellé/couleur que l'étape 2) dans le `sourceLabels` de `commandes/page.tsx`.

- [ ] **Step 6: Vérifications**

Run: `npx tsc --noEmit` puis `npx eslint` sur les 4 fichiers → 0 erreur.
Puis e2e HTTP (extension du script ou one-shot) : `GET /admin/commandes-partenaires` avec cookie opérateur → **200**, avec cookie ADMIN → **200** ; `GET /admin/partenaires` ADMIN → 200.
Vérification **manuelle** (noter au rapport) : avec un vrai login opérateur — menu = 1 seul lien, pas de chat/annonces/cloche, saisie fonctionne, `/admin/commandes` saisie par URL renvoie vers la rubrique.

- [ ] **Step 7: Commit**

```bash
git add "src/app/(admin)/admin/commandes-partenaires/page.tsx" src/components/shared/admin-top-nav.tsx src/components/shared/admin-shell.tsx "src/app/(admin)/layout.tsx" "src/app/(admin)/admin/commandes/page.tsx"
git commit -m "feat(partenaires): rubrique commandes partenaires, menu et coquille isolés pour l'opérateur"
```
(revues de diff pour `admin-top-nav.tsx` partagé ; `layout.tsx`/`commandes/page.tsx` seulement si modifiés)

---

### Task 6: Section « Opérateurs » dans `/admin/partenaires`

**Files:**
- Modify: `src/app/(admin)/admin/partenaires/page.tsx` (582 l., panneau détail `selected`)

**Interfaces:**
- Consomme : API Task 4 (`GET/POST/PATCH /api/partenaires/[id]/operateurs`).

- [ ] **Step 1: Ajouter la section Opérateurs au panneau du partenaire sélectionné**

État : `operators`, `opForm {name,email,password}`, `opBusy`. Chargement au `selectedId` change (pattern `useEffect` existant, AbortController). UI : liste (nom, email, badge actif/inactif, bouton Désactiver/Réactiver, « Réinit. mot de passe » → prompt/champ + PATCH), formulaire d'ajout (3 champs, min 6 car.) → POST, erreurs API affichées, toast existant. N'afficher que pour `isPartner: true` (déjà le cas du panneau).

- [ ] **Step 2: Vérifications**

Run: `npx tsc --noEmit` + `npx eslint "src/app/(admin)/admin/partenaires/page.tsx"` → 0 erreur.
HTTP : `/admin/partenaires` ADMIN → 200. Création d'un opérateur réel via l'UI (manuel) → visible dans la liste, login opérateur OK — ou réutiliser l'e2e Task 4 (API seule) + contrôle visuel.

- [ ] **Step 3: Commit**

```bash
git add "src/app/(admin)/admin/partenaires/page.tsx"
git commit -m "feat(partenaires): gestion des opérateurs depuis l'écran partenaires"
```

---

### Task 7: E2e complet, push, déploiement, smoke live

**Files:**
- Modify: rien de nouveau ; scripts tmp relus/étendus si besoin.

- [ ] **Step 1: Revue des deux e2e + passage complet**

Run: `npx tsx scripts/tmp-partner-perm-check.ts && npx tsx scripts/tmp-partner-ops-e2e.mjs && npx tsx scripts/tmp-partner-ops-accounts-e2e.mjs`
Expected: tous OK, 0 résidu en base (compter `Client`/`User` `TMP-` = 0).

- [ ] **Step 2: Typage + lint global**

Run: `npx tsc --noEmit` puis `npx eslint src`
Expected: 0 erreur nouvelle (baseline connue : erreurs hors `src/` dans `scripts/*` — hors périmètre).

- [ ] **Step 3: Revue git + push**

`git status` + `git diff --stat` : **seulement** nos fichiers (rappel : l'agent parallèle a des mods non liés — ne pas les embarquer ; revue de diff des fichiers partagés conforme à la contrainte). Pousser :
```bash
git push origin feat/report-lcgapp3
```

- [ ] **Step 4: Déployer en prod**

Tuer le dev :3000 ; purger `.next` et `.open-next` ; écrire `%TEMP%\opencode\lcg-deploy-partners.cmd` (`cd /d <projet>` + `npm run deploy > deploy-current.log 2>&1`) ; `Start-Process cmd.exe -ArgumentList "/c","<fichier>.cmd" -WindowStyle Hidden` ; poller le log jusqu'à **« deploy: OK »** (timeout ~15 min). Puis relancer le dev (`.cmd` dédié dans `%TEMP%\opencode`).

- [ ] **Step 5: Smoke live**

- Pages : `https://lcg.cg/admin/commandes-partenaires` (cookie ADMIN) 200 ; `https://lcg.cg/admin/partenaires` 200.
- Relancer l'e2e complet avec `TEST_BASE=https://lcg.cg` (cookie `__Secure-authjs.session-token`, salt = nom complet) → 13/13 + accounts OK.

- [ ] **Step 6: Rapport final au partenaire humain**

Résumé : ce qui est livré, la liste des appels tranchés (déjà validés), la vérification manuelle restante (UI opérateur), et les fichiers commits/poussés.
