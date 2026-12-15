# Design — Commandes partenaires (rubrique + opérateurs partenaires)

Date : 2026-12-08
Projet : lcg-website (branche `feat/report-lcgapp3`), prod https://lcg.cg
Statut : en attente d'approbation

## Intention et pourquoi

LCG veut une rubrique dédiée qui **reçoit les commandes des partenaires** et permettre
aux **opérateurs de ces partenaires** de saisir eux-mêmes leurs commandes.

Aujourd'hui :

- Un « partenaire » = un `Client` avec `isPartner: true` (écran `/admin/partenaires`,
  API `/api/partenaires`).
- `/admin/commandes` sait déjà créer une commande pour un partenaire (sélecteur +
  prix partenaires via `ClientPrice` / `discountPercent`), mais tout passe par des
  comptes LCG : **aucun compte n'appartient à un partenaire**, aucun accès externe.
- Les commandes portent un `source` (`WEB` | `OPERATOR` | `CAISSE` | `RESERVATION`)
  et suivent la file `PENDING → CONFIRMED → … → DELIVERED`.

Le changement : donner au partenaire la possibilité de se connecter à lcg.cg/admin
avec **ses propres comptes opérateurs**, de n'y voir que **ses commandes**, et de les
y saisir ; côté LCG, une rubrique unique centralise **toutes** les commandes partenaires.

## Objectifs

1. Rubrique `/admin/commandes-partenaires` : liste de toutes les commandes dont le
   client est un partenaire (quel que soit le canal de saisie), avec traitement
   (avancement de statut, transmission caisse, etc. — actions existantes).
2. Comptes « opérateur partenaire » : rôle `OPERATEUR_PARTENAIRE`, rattachés à un
   partenaire (`User.partnerId`), qui se connectent à lcg.cg/admin et n'y voient que
   cette rubrique.
3. Formulaire de saisie côté opérateur partenaire : articles au catalogue, prix
   partenaires appliqués automatiquement, livraison/retrait, envoyés en `PENDING`.
4. Gestion des opérateurs depuis l'écran `/admin/partenaires` (création, désactivation).

## Non-objectifs (anti-goals)

- Pas d'inscription/autoservice partenaire, pas de portail externe séparé — tout
  passe par l'admin existant.
- Pas d'accès au stock, aux rapports, aux prix négociés en écriture, aux clients, à
  la caisse pour les opérateurs partenaires.
- Pas de changement de la file de statuts ni de la logique de débit de stock (le
  débit reste ce qu'il est aujourd'hui : à la facture/confirmation, cf. mémoire
  `lcg_stock`).
- Pas de modification de `/admin/commandes` (reste l'écran général).

## Contraintes (projet)

- Base Neon **PRODUCTION** : migrations = SQL additif appliqué à la main + `prisma generate`
  + redémarrage du dev :3000 (jamais `npm run build` pendant que le dev tourne).
- `getPrisma()` (un client par requête sur Workers — commit `4e4926a`).
- Vérification = `npx tsc --noEmit` + `npx eslint` sur les fichiers touchés ; e2e =
  script jetable `scripts/tmp-*.mjs` (gitignoré), qui écrit en base prod.
- AGENTS.md : lire `node_modules/next/dist/docs/` avant d'écrire du code Next.
- **Agent parallèle actif** dans le worktree : `schema.prisma`, `permissions.ts`,
  `admin-top-nav.tsx`, `globals.css`… sont déjà modifiés non commités. Ne jamais
  `git add -A` ; pour un fichier partagé, inspecter le diff et (si besoin) rejouer
  uniquement notre hunk (pattern : checkout HEAD → réappliquer notre edit → stage →
  restaurer).
- Déploiement : `npm run deploy` détaché via `.cmd` dans `%TEMP%\opencode`, poll
  `deploy-current.log` jusqu'à « deploy: OK », tuer le dev :3000 avant.

## Approches considérées

**A — Comptes partenaires (retenue).** Chaque partenaire a ses comptes opérateurs
qui se connectent à lcg.cg/admin, voient uniquement la rubrique et y saisissent ses
commandes. Nécessite : rôle + lien `User.partnerId`, cadrage des API, menu minimal.
→ Répond exactement à « opérateurs **de** ces partenaires ». Coût : accès externe à
gérer proprement (cadrage strict).

**B — Saisie par le LCG uniquement.** Pas d'accès externe ; la rubrique centralise
les commandes partenaires, saisies par les équipes LCG (existe déjà via
`/admin/commandes`). → Plus simple mais ne donne pas aux partenaires la capacité de
saisir eux-mêmes : la moitié de la demande est ignorée.

**A retenue** (choix validé par le partenaire humain : « continue » après proposition).

## Décisions de conception (lesquelles, et pourquoi)

0. **Portée LCG dans la rubrique (validé partenaire humain, « la suite »)** :
   `ADMIN` voit **toutes** les commandes partenaires ; tout autre rôle ayant le module
   garde **sa portée habituelle** (portée POS, commandes propres, filtre B2B du
   comptable…) **intersectée avec** `client.isPartner`. Rien ne fuit hors des règles
   déjà en place (ex. : le comptable reste limité aux partenaires B2B).
1. **Coquille admin pour l'opérateur (validé, idem)** : pas de chat interne, pas
   d'annonces LCG, pas de cloche de notifications pour `OPERATEUR_PARTENAIRE` —
   `admin-shell` branché sur le rôle ; l'API `GET /api/chat/users` (qui renvoie
   aujourd'hui tout le personnel) est fermée aux opérateurs partenaires. Ils n'ont
   que la rubrique.

2. **Rôle** : `OPERATEUR_PARTENAIRE` (string, comme les autres rôles ; pas d'enum).
   `isStaffRole` le traite déjà comme du personnel (pas de vérif d'email à la
   connexion, accès `/admin` autorisé par le layout).
3. **Lien** : `User.partnerId String?` → `Client` (relation `PartnerOperators`,
   `ON DELETE SET NULL`). Un opérateur = un partenaire au maximum. Migration
   additif-only (voir plus bas).
4. **Rubrique = une page partagée, deux portées** :
   - `/admin/commandes-partenaires`, module `commandes-partenaires`.
   - Côté LCG : filtre `client.isPartner = true` (celles saisies par les opérateurs
     **et** celles saisies par le LCG via le sélecteur partenaire de
     `/admin/commandes`), **intersecté avec la portée normale du rôle** (décision 0 :
     ADMIN = tout ; les autres gardent leurs règles existantes).
   - Côté opérateur partenaire : uniquement `clientId = son partnerId`.
5. **`source = "PARTNER"`** pour les commandes saisies par un opérateur partenaire
   (colonne `String`, pas de migration d'enum) + libellé badge « Partenaire » dans
   les écrans qui affichent `sourceLabels` (commandes, rubrique). Le filtre de la
   rubrique porte sur `client.isPartner`, pas sur le source : rien n'est perdu.
6. **Prix** : l'opérateur ne choisit pas son partenaire (forcé côté serveur) et voit
   les prix partenaires (logique existante `ClientPrice` puis
   `applyPartnerDiscount` — réutiliser `/api/partenaires/[id]/prix`, ouverte à
   l'opérateur **pour son propre partenaire uniquement**).
7. **File de traitement inchangée** : création en `PENDING`, le LCG confirme/traite
   avec les actions existantes (`PATCH /api/orders/[id]`, envoi caisse). L'opérateur
   partenaire est **lecture seule sur les statuts** (il crée et consulte).
8. **Menu + isolation stricte (décision builder, conforme à « ne voient que leur
   partenaire »)** : `canSeeModule` ne renvoie vrai que pour
   `commandes-partenaires` ; `admin-top-nav` affiche un lien unique ; `/admin`
   redirige vers la rubrique. **Garde-URL** : tout autre écran `/admin` atteint par
   URL directe redirige aussi (le layout ne teste aujourd'hui que `isStaffRole`).
   **Côté serveur** : une session opérateur qui appelle `POST /api/orders` avec un
   `source` ≠ `PARTNER` est refusée (403) — sinon il pourrait créer une commande
   hors de sa rubrique, invisible de lui-même.
9. **Comptes opérateurs** : CRUD dans `/admin/partenaires` (section « Opérateurs »
   par partenaire), API dédiée `GET/POST /api/partenaires/[id]/operateurs` +
   `PATCH` (désactivation / réinit mot de passe), garde ADMIN. Création = name,
   email, mot de passe (politique existante `PASSWORD_MIN_LENGTH`), rôle imposé.
10. **Notifications** : `pushNotification({type:"new_order", …})` (déjà appelé en fin
    de `POST /api/orders`) + **ajouter `"PARTNER"` à `NOTIFIED_SOURCES`** dans
    `src/app/api/notifications/route.ts` (sinon l'historique de la cloche perd les
    commandes partenaires au refresh — `pushNotification` n'est qu'en mémoire).
    Visibilité de ces entrées : mêmes règles que `WEB`. L'opérateur, lui, n'a pas de
    cloche (décision 1).
11. **Cadrage serveur (le plus important)** — jamais faire confiance au client :
    - `GET /api/orders` : si opérateur partenaire → `where = { clientId: partnerId }`
      (ou `{ id: { in: [] } }` si `partnerId` null), **avant** les autres branches ;
      la branche rubrique côté LCG s'ajoute aux branches de portée existantes
      (`AND` avec la portée du rôle, sauf ADMIN).
    - `POST /api/orders` : si session opérateur partenaire → `source` imposé
      `PARTNER` (autre valeur = 403), `clientId` forcé au partenaire (toute autre
      valeur = 400), bypass de la garde prix partenaires (ligne ~263, valable pour
      son propre partenaire) ; sans session = comportement public inchangé.
    - `GET /api/partenaires/[id]/prix` : autorisé si opérateur **et** `id === partnerId`.
    - `GET /api/chat/users` : refusé à un opérateur partenaire (décision 1).
    - `GET /api/partenaires` : inchangé (l'opérateur n'en a pas besoin — partenaire
      forcé au formulaire).
    - Toute autre API : opérateur partenaire = 403 (le module est hors de son
      menu ; `hasPermission` sans lignes de droits renvoie false pour un rôle non
      LEGACY → garde-t-on les guards existants et on n'ajoute pas le rôle dans
      `MANAGEMENT_ROLES`).

## Schéma et migration (Neon, additif)

```sql
-- prisma/partner-operators-migration.sql
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "partnerId" TEXT;
ALTER TABLE "User" ADD CONSTRAINT "User_partnerId_fkey"
  FOREIGN KEY ("partnerId") REFERENCES "Client"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "User_partnerId_idx" ON "User"("partnerId");
```

Prisma : `User.partnerId` + relation `partner Client? @relation("PartnerOperators", …)`,
`Client.operators User[]`. Puis `prisma generate` + restart dev.
⚠️ `prisma/schema.prisma` est déjà modifié par un agent parallèle : ajouter notre
bloc sans écraser le sien, stage du fichier uniquement après revue du diff.

## Fichiers prévus

| Zone | Fichiers |
|------|----------|
| Schéma | `prisma/schema.prisma`, `prisma/partner-operators-migration.sql` |
| Rôles/droits | `src/lib/permissions.ts` (`PARTNER_OPERATOR_ROLE`, `isPartnerOperator`, module + label), `src/lib/api-auth.ts` (constante + helper de portée) |
| API | `src/app/api/orders/route.ts` (GET cadré + branche rubrique LCG, POST forcé), `src/app/api/partenaires/[id]/prix/route.ts`, **nouveau** `src/app/api/partenaires/[id]/operateurs/route.ts`, `src/app/api/notifications/route.ts` (+ `PARTNER` dans `NOTIFIED_SOURCES`), `src/app/api/chat/users/route.ts` (refus opérateur) |
| Écran partagé | **nouveau** `src/app/(admin)/admin/commandes-partenaires/page.tsx` (liste + traitement côté LCG ; variante formulaire pour l'opérateur — soit une page avec branches, soit deux pages jumelles ; décision builder : une page, branchée sur `isPartnerOperator`) |
| Nav/layout/coquille | `src/components/shared/admin-top-nav.tsx` (lien unique pour l'opérateur), `src/app/(admin)/layout.tsx` ou `src/app/(admin)/admin/page.tsx` (redirect opérateur → rubrique + garde-URL des autres écrans), `src/components/shared/admin-shell.tsx` (masquer `chat-widget` / `announcement-banner` / cloche pour l'opérateur) |
| Gestion comptes | `src/app/(admin)/admin/partenaires/page.tsx` (section Opérateurs) |
| Badges | `sourceLabels` + libellés statut dans les écrans concernés (rubrique, commandes) |
| Tests | `scripts/tmp-partner-ops-e2e.mjs` (jetable, gitignoré) |

## Vérification prévue

- `npx tsc --noEmit` (0 erreur ; purger `.next/dev/types` corrompu si hors sujet) +
  `npx eslint` sur les fichiers touchés.
- e2e dev (base prod Neon) :
  1. ADMIN crée un opérateur via l'API → login réel (flux credentials) OK ;
  2. l'opérateur ne voit QUE `/admin/commandes-partenaires` (menu + API) ;
  3. `GET /api/orders` opérateur = uniquement les commandes de SON partenaire ;
  4. `POST /api/orders source=PARTNER` → 201, `clientId` forcé, prix partenaire
     appliqués, badge source PARTNER ;
  5. tentative de `clientId` d'un autre client → 400 ;
  6. `GET /api/partenaires/<autre>/prix` → 403, le sien → 200 ;
  7. l'ADMIN voit la commande dans la rubrique + notification ;
  8. compte sans `partnerId` → liste vide, pas d'erreur ;
  9. non connecté sur les endpoints cadrés → 401/403 ;
  10. opérateur + `POST /api/orders source=OPERATOR` (ou sans source) → 403 ;
  11. opérateur sur `GET /api/chat/users` → 403 ; page `/admin` (dashboard) et
      `/admin/commandes` atteintes par URL → redirection vers la rubrique ;
  12. `GET /api/notifications` en ADMIN contient la commande partenaire après
      refresh (persistée via `NOTIFIED_SOURCES`) ;
  13. un rôle non ADMIN avec le module voit la rubrique **filtrée sur sa portée
      habituelle** (ex. : un commercial ne voit que ses commandes partenaires ;
      le comptable reste en B2B).
- Pages : `/admin/commandes-partenaires` 200 (LCG + opérateur), `/admin/partenaires` 200.
- Nettoyage complet des données de test (règle `lcg_tests` : jamais `process.exit`
  dans le try, tout annuler dans le `finally`).

## Ce qui reste au builder

- Lecture de `node_modules/next/dist/docs/` avant code Next (règle AGENTS.md).
- Choix exact du composant de la page (une page vs deux) sous contrainte : comportement
  identique pour les deux rôles, guards serveur inchangés.
- Détails UI (filtres, colonnes) sur le modèle de `/admin/commandes`.
- Revue du diff de `schema.prisma` / `permissions.ts` / `admin-top-nav.tsx` face à
  l'agent parallèle avant staging.
