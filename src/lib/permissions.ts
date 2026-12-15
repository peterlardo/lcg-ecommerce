/**
 * Droits d'accès : règles communes au menu, aux écrans « Utilisateurs » / « Rôles & permissions »
 * et aux API. Aucun import serveur ici : ce fichier est utilisé des deux côtés.
 */

/**
 * Modules soumis à droits. Liste unique : un module absent d'un écran voyait ses droits effacés à
 * chaque enregistrement, et un écran du menu absent de la liste ne pouvait jamais être accordé.
 */
export const PERMISSION_MODULES = [
  "dashboard", "ventes", "tickets", "commandes", "caisse", "reservations",
  "stock", "etat-stock", "production", "lots", "tracabilite", "distribution", "livraisons",
  "points-de-vente", "produits", "promotions", "rapports",
  "clients", "clients-b2b", "partenaires", "nouveau-client", "zone-commerciale", "commercial", "creances", "encaissements", "b2b", "contrats",
  "messages", "parametres", "controle-distant", "utilisateurs", "activite", "commandes-partenaires",
] as const

/** Profils de caisse : ils reçoivent les commandes et sont seuls à établir l'état de caisse. */
export const CASHIER_ROLES = ["CAISSE", "CAISSIERE", "CAISSIER", "CASHIER"]

export const PERMISSION_MODULE_LABELS: Record<string, string> = {
  dashboard: "Tableau de bord", ventes: "Ventes", tickets: "Tickets de vente", commandes: "Commandes",
  caisse: "Caisse", reservations: "Pré-commandes", stock: "Stock", "etat-stock": "État de stock & caisse",
  production: "Production", lots: "Lots", tracabilite: "Traçabilité", distribution: "Distribution",
  livraisons: "Livraisons & livreurs", "points-de-vente": "Points de vente", produits: "Produits",
  promotions: "Promotions & coupons", rapports: "Rapports", clients: "Clients", "clients-b2b": "Clients B2B", partenaires: "Partenaires",
  "nouveau-client": "Nouveau client (B2B / B2C)",
  "zone-commerciale": "Zone commerciale", commercial: "Tableau de bord commercial", creances: "Créances",
  encaissements: "Encaissements (règlements reçus)",
  b2b: "Devis, bons et factures B2B", contrats: "Contrats et tarifs B2B",
  messages: "Messages", parametres: "Paramètres",
  "controle-distant": "Contrôle distant", utilisateurs: "Utilisateurs", activite: "Journal d'activité",
  "commandes-partenaires": "Commandes partenaires",
}

/**
 * Modules dont les données sont réservées à certains rôles, quelle que soit la case cochée :
 * leurs API refusent tout autre rôle, le menu suit la même règle (sinon l'écran s'ouvrait vide).
 */
export const MODULE_ROLES: Record<string, string[]> = {
  utilisateurs: ["ADMIN"],
  activite: ["ADMIN"],
  clients: ["ADMIN", "COMMERCIAL", "COMPTABLE"],
  "nouveau-client": ["ADMIN", "COMMERCIAL"],
  "zone-commerciale": ["ADMIN", "COMMERCIAL", "COMPTABLE"],
  commercial: ["ADMIN", "COMMERCIAL", "COMPTABLE"],
  creances: ["ADMIN", "COMMERCIAL", "COMPTABLE"],
  // la caisse valide les règlements saisis par les commerciaux
  encaissements: ["ADMIN", "COMMERCIAL", "COMPTABLE", ...CASHIER_ROLES],
  // le comptable lit les devis, commandes, factures et avoirs (sans en créer)
  b2b: ["ADMIN", "COMMERCIAL", "COMPTABLE"],
  contrats: ["ADMIN", "COMMERCIAL", "COMPTABLE"],
}

/** Écrans pilotés par le droit d'un module voisin. */
export const MODULE_ALIASES: Record<string, string> = { livreurs: "livraisons", archives: "commandes", "devis-b2b": "b2b", "bons-b2b": "b2b", "contrats-b2b": "contrats", "tarifs-b2b": "contrats", "fiches-production": "production", "programmes-production": "production", "tableau-production": "production", "sorties-chambres-froides": "production" }

/** Rôles historiques de l'administration : sans aucun droit défini, ils voient tout le menu. */
export const LEGACY_ADMIN_ROLES = ["ADMIN", "STOCK_MANAGER", "DELIVERY_AGENT", "COMMERCIAL", "COMPTABLE"]

/**
 * Modules propres au responsable commercial (profil RESPONSABLE_COMMERCIAL) : ils font partie de son rôle,
 * il les voit toujours. Les autres commerciaux gardent le menu général, selon les droits cochés sur leur fiche.
 */
export const COMMERCIAL_MODULES = ["commercial", "nouveau-client", "clients", "clients-b2b", "b2b", "contrats", "creances", "encaissements", "zone-commerciale"]

/**
 * Menu des commerciaux et du responsable commercial (demandes du 2026-10-16) : Pilotage (leur tableau de bord,
 * rapports), Ventes (sans l'écran de caisse « Ventes ») et Commercial. Ces écrans sont toujours visibles pour eux,
 * quels que soient les droits cochés ; leurs données restent limitées à ce que chaque API leur ouvre.
 */
export const COMMERCIAL_MENU_MODULES = ["dashboard", "rapports", "tickets", "commandes", "caisse", ...COMMERCIAL_MODULES]

/**
 * Rôles commerciaux. RESPONSABLE_COMMERCIAL est un profil créé par l'administrateur : il a les écrans
 * et les accès du commercial, et voit tout le portefeuille B2B (pas seulement ses propres clients).
 */
export const COMMERCIAL_MANAGER_ROLE = "RESPONSABLE_COMMERCIAL"
/** Écran d'inscription d'un client (B2B ou B2C) : ouvert d'office aux commerciaux et à leur responsable. */
export const NEW_CLIENT_MODULE = "nouveau-client"
export const COMMERCIAL_ROLES = ["COMMERCIAL", COMMERCIAL_MANAGER_ROLE]

/** Profil « PRODUCTION ET QUALITE » : son tableau de bord est le tableau de bord production. */
export function isProductionRole(role: string | null | undefined): boolean {
  return role === "PRODUCTION"
}

export function isCommercialRole(role: string | null | undefined): boolean {
  return !!role && COMMERCIAL_ROLES.includes(role)
}

/** Le responsable commercial : son propre tableau de bord et son propre menu. */
export function isCommercialManager(role: string | null | undefined): boolean {
  return role === COMMERCIAL_MANAGER_ROLE
}

/** Qui répartit le portefeuille de clients entre les commerciaux : l'administrateur et le responsable commercial. */
export function canAssignClients(user: { role?: string | null; supervisesB2b?: boolean } | null | undefined): boolean {
  return user?.role === "ADMIN" || isCommercialManager(user?.role) || user?.supervisesB2b === true
}

/** Rôle à comparer aux listes de rôles : le responsable commercial passe partout où le commercial passe. */
export function baseRole<T extends string | null | undefined>(role: T): T | "COMMERCIAL" {
  return role === COMMERCIAL_MANAGER_ROLE ? "COMMERCIAL" : role
}

export const PASSWORD_MIN_LENGTH = 6

export type PermissionAction = "view" | "create" | "edit" | "delete"
export type PermissionRow = { module: string; canView: boolean; canCreate: boolean; canEdit: boolean; canDelete: boolean }
export type PermissionUser = { role?: string | null; permissions?: PermissionRow[] | null } | null | undefined

const FIELD: Record<PermissionAction, keyof Omit<PermissionRow, "module">> = {
  view: "canView", create: "canCreate", edit: "canEdit", delete: "canDelete",
}

export function isCashierRole(role: string | null | undefined): boolean {
  return !!role && CASHIER_ROLES.includes(role)
}

/** Personnel : tout rôle autre que client (rôles système et profils créés par l'administrateur). */
export function isStaffRole(role: string | null | undefined): boolean {
  return !!role && role !== "CUSTOMER" && role !== "DISABLED"
}

/** Opérateur partenaire : voit uniquement l'écran « Commandes partenaires », droits cochés ou non. */
export const PARTNER_OPERATOR_ROLE = "OPERATEUR_PARTENAIRE"

export function isPartnerOperator(role: string | null | undefined): boolean {
  return role === PARTNER_OPERATOR_ROLE
}

/**
 * Modules d'exploitation (catalogue, stock, production) fermés aux profils de vente, même si la case est cochée
 * (demande du 2026-10-16). L'état de stock & caisse reste ouvert : la caisse y établit son état de caisse ;
 * la liste des produits reste lisible par les écrans de vente et de devis (son API ne dépend pas de ces modules).
 */
export const OPERATIONS_MODULES = ["produits", "promotions", "stock", "production", "lots", "tracabilite", "distribution"]
export const SALES_PROFILE_ROLES = ["COMMERCIAL", "RESPONSABLE_COMMERCIAL", "OPERATEUR_ACCUEIL", ...CASHIER_ROLES]

/** Le rôle peut-il recevoir ce module ? */
export function moduleOpenTo(role: string | null | undefined, module: string): boolean {
  if (role && SALES_PROFILE_ROLES.includes(role) && OPERATIONS_MODULES.includes(module)) return false
  const reserved = MODULE_ROLES[module]
  return !reserved || (!!role && reserved.includes(baseRole(role) as string))
}

/** Module d'un écran d'administration à partir de son adresse (/admin/livreurs -> livraisons). */
export function moduleOfPath(pathname: string): string {
  const slug = pathname.split("/")[2] || "dashboard"
  return MODULE_ALIASES[slug] ?? slug
}

/** Lignes de droits reçues d'un écran : modules connus seulement, une ligne par module (la dernière gagne). */
export function normalizePermissions(list: unknown): PermissionRow[] {
  if (!Array.isArray(list)) return []
  const out = new Map<string, PermissionRow>()
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue
    const p = raw as Record<string, unknown>
    const mod = typeof p.module === "string" ? p.module : ""
    if (!(PERMISSION_MODULES as readonly string[]).includes(mod)) continue
    out.set(mod, { module: mod, canView: !!p.canView, canCreate: !!p.canCreate, canEdit: !!p.canEdit, canDelete: !!p.canDelete })
  }
  return [...out.values()]
}

/** L'utilisateur a-t-il le droit `action` sur l'un des modules ? (droits cochés sur sa fiche) */
export function hasPermission(user: PermissionUser, modules: string[], action: PermissionAction = "view"): boolean {
  if (!user?.role || !isStaffRole(user.role)) return false
  if (user.role === "ADMIN") return true
  const field = FIELD[action]
  return (user.permissions ?? []).some((p) => modules.includes(p.module) && p[field] && moduleOpenTo(user.role, p.module))
}

/** Le module apparaît-il dans le menu de cet utilisateur ? */
export function canSeeModule(user: PermissionUser, module: string): boolean {
  const role = user?.role
  if (!isStaffRole(role)) return false
  if (isPartnerOperator(role)) return module === "commandes-partenaires"
  if (role === "ADMIN") return true
  if (!moduleOpenTo(role, module)) return false
  // commerciaux et responsable commercial : Pilotage, Ventes et Commercial toujours au menu
  if (isCommercialRole(role) && COMMERCIAL_MENU_MODULES.includes(module)) return true
  // Inscrire un client fait partie du métier : tout commercial a l'écran « Nouveau client », quels que soient les droits cochés
  if (isCommercialRole(role) && module === NEW_CLIENT_MODULE) return true
  // La caisse tactile reste accessible aux profils de caisse même si « ventes » n'est pas coché
  if (isCashierRole(role) && module === "ventes") return true
  const permissions = user?.permissions ?? []
  if (!permissions.length) return LEGACY_ADMIN_ROLES.includes(role as string)
  return permissions.some((p) => p.module === module && p.canView)
}
