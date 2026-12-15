"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useSession } from "next-auth/react"
import { AlertCircle, ArrowRight, Check, ChevronLeft, ChevronRight, FileText, HandCoins, Pencil, Plus, Printer, RotateCcw, Search, Send, Trash2, X } from "lucide-react"
import { formatPrice } from "@/lib/utils"
import { contractDiscount, productOptions } from "@/lib/b2b-contract"
import { InvoicePaymentDialog, type PayableInvoice } from "@/components/admin/invoice-payment-dialog"

// Écran commun aux devis et aux bons B2B (commande, livraison, facture) : liste, création, suite de la chaîne
// devis -> bon de commande -> bon de livraison -> facture. Portage de devis-b2b.php et bons-b2b.php (lcgapp3).

export type DocType = "DEVIS" | "COMMANDE" | "LIVRAISON" | "FACTURE" | "AVOIR"

interface LinkedDoc {
  id: string
  reference: string
  type: DocType
  status?: string
  total?: number
}

interface B2bDocument {
  id: string
  type: DocType
  reference: string
  status: string
  clientName: string
  subtotal: number
  discount: number
  total: number
  notes: string | null
  validUntil: string | null
  requestedDeliveryDate: string | null
  createdAt: string
  /** règlements validés (factures) */
  paid?: number
  /** règlements saisis, en attente de validation (factures) */
  pending?: number
  /** avoirs émis (factures) */
  credited?: number
  parent: LinkedDoc | null
  children: LinkedDoc[]
  _count: { items: number }
}

interface ClientOption {
  id: string
  companyName: string | null
  tradeName: string | null
  contactName: string | null
  phone?: string | null
  email?: string | null
  address?: string | null
  city?: string | null
  creditLimit?: number | null
  isActive: boolean
}

/** Jour (AAAA-MM-JJ) à Brazzaville, pour les champs de type date. */
const dayInBrazzaville = (d: Date) => d.toLocaleDateString("fr-CA", { timeZone: "Africa/Brazzaville" })

interface VariantOption {
  id: string
  label: string
  price: number
}

/** Contrat en cours du client choisi : ses prix négociés et sa remise sont proposés dans le formulaire. */
interface ClientContract {
  clientId: string
  discountPercent: number
  minOrderAmount: number
  paymentTermsDays: number
  prices: Map<string, number>
}

interface DraftLine {
  variantId: string
  quantity: string
  unitPrice: string
}

/**
 * Chaîne de vente : devis validé par le client → facture → bon de livraison (une fois la facture payée).
 * `next` : libellé du bouton qui crée le document suivant. Ancienne chaîne, encore servie : un bon de
 * commande existant se facture, ainsi qu'un bon de livraison établi depuis une commande.
 */
export const TYPE_LABEL: Record<DocType, { one: string; many: string; next?: string }> = {
  DEVIS: { one: "Devis", many: "Devis", next: "Validé par le client : créer la facture" },
  COMMANDE: { one: "Bon de commande", many: "Anciens bons de commande", next: "Créer la facture" },
  FACTURE: { one: "Facture", many: "Factures", next: "Créer le bon de livraison" },
  LIVRAISON: { one: "Bon de livraison", many: "Livraisons", next: "Créer la facture" },
  AVOIR: { one: "Avoir", many: "Avoirs" },
}

/** États utiles au filtre de chaque liste. Factures et avoirs : état de vie du document (émis, annulé) ;
 *  l'état de règlement des factures a son propre sélecteur (filtre serveur `payment`). */
const STATUS_BY_TYPE: Record<DocType, string[]> = {
  DEVIS: ["DRAFT", "SENT", "CONFIRMED", "REJECTED", "CANCELLED"],
  COMMANDE: ["DRAFT", "SENT", "CONFIRMED", "INVOICED", "CANCELLED"],
  FACTURE: ["INVOICED", "CANCELLED"],
  LIVRAISON: ["DRAFT", "CONFIRMED", "DELIVERED", "CANCELLED"],
  AVOIR: ["INVOICED", "CANCELLED"],
}

/**
 * Document suivant dans la chaîne. N'en sont pas : les avoirs d'une facture, ni un ancien bon de commande
 * non facturé (le bon de commande est retiré de la chaîne : la facture du devis le remplace).
 */
const nextInChain = <T extends { type: DocType; status?: string }>(doc: { children: T[] }): T | undefined =>
  doc.children.find((c) => c.type !== "AVOIR" && !(c.type === "COMMANDE" && c.status !== "INVOICED"))

/** Facture : reste dû (avoirs déduits) et payée en entier ? Seuls les règlements validés comptent. */
export function invoiceState(doc: { total: number; paid?: number; credited?: number }) {
  const due = Math.max(0, doc.total - (doc.credited ?? 0))
  const rest = Math.max(0, due - (doc.paid ?? 0))
  return { due, rest, cancelled: (doc.credited ?? 0) > 0 && due <= 0.005, paid: due > 0.005 && rest <= 0.005 }
}

/**
 * Le document peut-il donner le suivant ? Devis (et ancien bon de commande) : ouvert ; facture : émise et
 * payée en entier ; bon de livraison : seulement ceux de l'ancienne chaîne. Jamais deux fois.
 */
export function canCreateNext(doc: { type: DocType; status: string; total: number; paid?: number; credited?: number; parent: { type: DocType } | null; children: { type: DocType; status?: string }[] }) {
  if (nextInChain(doc)) return false
  const open = doc.status === "DRAFT" || doc.status === "SENT" || doc.status === "CONFIRMED"
  if (doc.type === "DEVIS" || doc.type === "COMMANDE") return open
  if (doc.type === "FACTURE") return doc.status === "INVOICED" && invoiceState(doc).paid
  if (doc.type === "LIVRAISON") return open && doc.parent?.type === "COMMANDE"
  return false
}

/** Avertissement avant de créer le document suivant (ce qui sera irréversible). */
const NEXT_CONFIRM: Partial<Record<DocType, string>> = {
  DEVIS: "Le client a validé ce devis. La facture sera émise et ne pourra plus être modifiée (un avoir permet de la corriger).",
  COMMANDE: "La facture sera émise et ne pourra plus être modifiée (un avoir permet de la corriger).",
  FACTURE: "Le bon de livraison sera créé et la facture marquée comme livrée. Le stock du comptoir n'est pas modifié.",
  LIVRAISON: "La facture sera émise et ne pourra plus être modifiée (un avoir permet de la corriger).",
}

/** Jour (AAAA-MM-JJ) dans N jours, à Brazzaville. */
const dayPlus = (days: number) => new Date(Date.now() + days * 864e5).toLocaleDateString("fr-CA", { timeZone: "Africa/Brazzaville" })

export const STATUS_LABEL: Record<string, { label: string; className: string }> = {
  DRAFT: { label: "Brouillon", className: "bg-adm-head text-adm-ink/85" },
  SENT: { label: "Envoyé", className: "bg-blue-100 text-blue-700" },
  CONFIRMED: { label: "Confirmé", className: "bg-emerald-100 text-emerald-700" },
  REJECTED: { label: "Refusé", className: "bg-rose-100 text-rose-700" },
  DELIVERED: { label: "Livré", className: "bg-indigo-100 text-indigo-700" },
  INVOICED: { label: "Facturé", className: "bg-green-100 text-green-700" },
  CANCELLED: { label: "Annulé", className: "bg-adm-head text-adm-muted" },
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" })
}

/** Libellé d'état adapté au type : une facture émise se dit « Émise », pas « Facturé ». */
const statusLabel = (type: DocType, key: string) =>
  type === "FACTURE" && key === "INVOICED" ? "Émise" : STATUS_LABEL[key]?.label ?? key

/** État de règlement des factures (filtre serveur `payment`). */
const PAYMENT_OPTIONS: { value: string; label: string }[] = [
  { value: "PAID", label: "Payée" },
  { value: "PARTIAL", label: "Partiellement réglée" },
  { value: "UNPAID", label: "Non réglée" },
  { value: "CANCELLED", label: "Annulée par avoir" },
]

/** Tri disponible sur les listes (paramètre `sort` de l'API). */
const SORT_OPTIONS: { value: string; label: string }[] = [
  { value: "date_desc", label: "Plus récents" },
  { value: "date_asc", label: "Plus anciens" },
  { value: "amount_desc", label: "Montant décroissant" },
  { value: "amount_asc", label: "Montant croissant" },
]

const EMPTY_LINE: DraftLine = { variantId: "", quantity: "1", unitPrice: "" }

export function B2bDocumentsScreen({ title, subtitle, types, creatable }: { title: string; subtitle: string; types: DocType[]; creatable: DocType | null }) {
  const { data: session } = useSession()
  const [type, setType] = useState<DocType>(types[0])
  const [status, setStatus] = useState("")
  const [search, setSearch] = useState("")
  const [query, setQuery] = useState("")
  const [page, setPage] = useState(1)
  // documents par page : 5 par défaut (demande du 2026-10-23), au choix 5, 10 ou 20 (mêmes valeurs côté serveur)
  const [perPage, setPerPage] = useState(5)
  // filtres de liste : client, période de création, état de règlement (factures), tri
  const [clientIdFilter, setClientIdFilter] = useState("")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")
  const [payment, setPayment] = useState("")
  const [sort, setSort] = useState("date_desc")
  const [filterClients, setFilterClients] = useState<ClientOption[]>([])
  // compteurs par type : servent aux badges des onglets
  const [counts, setCounts] = useState<Partial<Record<DocType, number>>>({})
  const [documents, setDocuments] = useState<B2bDocument[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [message, setMessage] = useState("")
  const [reload, setReload] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  // document qui vient d'être créé : mis en évidence dans la liste
  const [highlightId, setHighlightId] = useState("")
  // facture en cours d'encaissement (formulaire ouvert depuis la liste)
  const [paying, setPaying] = useState<PayableInvoice | null>(null)
  const [loadedAt, setLoadedAt] = useState(0)
  const canWrite = session?.user?.role !== "COMPTABLE"
  const isAdmin = session?.user?.role === "ADMIN"

  // formulaire de création (ou de modification d'un brouillon : `editing`)
  const [creating, setCreating] = useState(false)
  const [editing, setEditing] = useState<{ id: string; reference: string; type: DocType; parentReference: string | null } | null>(null)
  const [validUntil, setValidUntil] = useState("")
  const [clients, setClients] = useState<ClientOption[]>([])
  const [variants, setVariants] = useState<VariantOption[]>([])
  // chargement des produits : explicite (chargement / prêt / erreur) — ne jamais le déduire de variants.length,
  // sinon une erreur réseau s'affiche éternellement comme « Chargement… ».
  const [productsState, setProductsState] = useState<"loading" | "ready" | "error">("loading")
  const [productsReload, setProductsReload] = useState(0)
  const [clientId, setClientId] = useState("")
  const [contract, setContract] = useState<ClientContract | null>(null)
  const [lines, setLines] = useState<DraftLine[]>([EMPTY_LINE])
  const [discount, setDiscount] = useState("")
  const [notes, setNotes] = useState("")
  const [today, setToday] = useState("")
  const [formError, setFormError] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [deleting, setDeleting] = useState<string | null>(null)
  // lu par l'effet du contrat : les prix d'un brouillon rouvert ne sont pas recalcul�s
  const quoteRef = useRef("")

  const removeDoc = async (doc: B2bDocument) => {
    if (deleting || !confirm(`Supprimer ${doc.reference} ? Cette action est irréversible.`)) return
    setDeleting(doc.id)
    setError("")
    setMessage("")
    try {
      const res = await fetch(`/api/b2b-documents/${doc.id}`, { method: "DELETE" })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error || "Suppression impossible")
        return
      }
      setMessage(`Document ${doc.reference} supprimé`)
      setReload((r) => r + 1)
    } catch {
      setError("Connexion au serveur impossible")
    } finally {
      setDeleting(null)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      const params = new URLSearchParams({ type, page: String(page), perPage: String(perPage), sort })
      if (status) params.set("status", status)
      if (query) params.set("q", query)
      if (clientIdFilter) params.set("clientId", clientIdFilter)
      if (fromDate) params.set("from", fromDate)
      if (toDate) params.set("to", toDate)
      if (payment) params.set("payment", payment)
      try {
        const res = await fetch(`/api/b2b-documents?${params.toString()}`, { signal: controller.signal })
        const data = await res.json().catch(() => null)
        if (controller.signal.aborted) return
        if (!res.ok) {
          setError(res.status === 403 ? "Cet écran est réservé à l'administrateur et aux commerciaux." : data?.error || "Chargement impossible")
          return
        }
        setError("")
        setDocuments(data.documents ?? [])
        setTotal(data.total ?? 0)
        setCounts(Object.fromEntries(((data.counts ?? []) as { type: DocType; _count: { _all: number } }[]).map((c) => [c.type, c._count._all])))
        // heure de lecture : sert à repérer les devis dont la validité est dépassée
        setLoadedAt(Date.now())
      } catch (e) {
        if (!(e instanceof DOMException && e.name === "AbortError")) setError("Connexion au serveur impossible")
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void init()
    return () => controller.abort()
  }, [type, status, query, page, perPage, reload, clientIdFilter, fromDate, toDate, payment, sort])

  // clients B2B du filtre de liste : chargés une fois à l'arrivée (l'API restreint déjà le
  // portefeuille d'un simple commercial ; le responsable, l'administrateur et le comptable voient tout)
  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      try {
        const res = await fetch("/api/clients?type=B2B&active=true", { signal: controller.signal })
        if (controller.signal.aborted || !res.ok) return
        setFilterClients(await res.json())
      } catch {}
    }
    void init()
    return () => controller.abort()
  }, [])

  // clients et produits du formulaire, chargés à chaque ouverture.
  // Deux lectures indépendantes : l'échec de l'une ne bloque pas l'autre (contrairement à un Promise.all,
  // où un rejet effaçait le résultat de l'autre appel). Ne jamais dépendre de clients.length ici :
  // setClients relancerait l'effet et annulerait (abort) le fetch produits encore en vol.
  useEffect(() => {
    if (!creating) return
    const controller = new AbortController()
    const loadClients = async () => {
      try {
        // un commercial ne propose que ses clients ; l'administrateur les voit tous
        const mine = session?.user?.role === "COMMERCIAL" ? `&commercialId=${session.user.id}` : ""
        const res = await fetch(`/api/clients?type=B2B&active=true${mine}`, { signal: controller.signal })
        if (controller.signal.aborted || !res.ok) return
        setClients(await res.json())
      } catch {}
    }
    const loadProducts = async () => {
      try {
        const res = await fetch("/api/produits?all=1", { signal: controller.signal })
        if (controller.signal.aborted) return
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        const products = await res.json()
        if (controller.signal.aborted) return
        setVariants(productOptions(products))
        setProductsState("ready")
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return
        setProductsState("error")
      }
    }
    void loadClients()
    void loadProducts()
    return () => controller.abort()
  }, [creating, session?.user?.id, session?.user?.role, productsReload])

  // contrat du client choisi dans le formulaire : seul un contrat actif et dans sa période s'applique
  useEffect(() => {
    if (!creating || !clientId) return
    const controller = new AbortController()
    const init = async () => {
      let next: ClientContract | null = null
      try {
        const res = await fetch(`/api/b2b-contracts?clientId=${encodeURIComponent(clientId)}&status=ACTIVE`, { signal: controller.signal })
        const data = await res.json().catch(() => null)
        const found = res.ok ? (data?.contracts ?? []).find((c: { applicable: boolean }) => c.applicable) : null
        if (found) {
          next = {
            clientId,
            discountPercent: Number(found.discountPercent) || 0,
            minOrderAmount: Number(found.minOrderAmount) || 0,
            paymentTermsDays: Number(found.paymentTermsDays) || 0,
            prices: new Map((found.items ?? []).map((i: { productVariantId: string; unitPrice: number }) => [i.productVariantId, i.unitPrice])),
          }
        }
      } catch {}
      if (controller.signal.aborted) return
      setContract(next)
      // les prix d'un devis repris restent ceux du devis
      if (quoteRef.current) return
      // les articles déjà choisis prennent les prix de ce client
      setLines((current) => current.map((l) => {
        if (!l.variantId) return l
        const price = next?.prices.get(l.variantId) ?? variants.find((v) => v.id === l.variantId)?.price
        return price === undefined ? l : { ...l, unitPrice: String(price) }
      }))
    }
    void init()
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seul le changement de client relance la lecture du contrat
  }, [creating, clientId])

  const totalPages = Math.max(1, Math.ceil(total / perPage))
  const subtotal = useMemo(() => lines.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0), [lines])
  // contrat du client actuellement choisi (celui d'un client précédent ne compte plus)
  const activeContract = contract && contract.clientId === clientId ? contract : null
  // Remise : laissée vide, c'est celle du contrat (même calcul que le serveur) ; saisie, elle la remplace.
  const autoDiscount = useMemo(
    () => contractDiscount(
      activeContract?.discountPercent,
      lines.filter((l) => l.variantId).map((l) => ({ productVariantId: l.variantId, lineTotal: (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0) })),
      new Set(activeContract?.prices.keys() ?? []),
    ),
    [activeContract, lines],
  )
  const discountValue = discount === "" ? autoDiscount : Number(discount) || 0

  const changeType = (next: DocType) => { setType(next); setStatus(""); setPayment(""); setPage(1); setLoading(true) }
  // au moins un critère actif : affiche le bouton Réinitialiser et oriente l'état vide
  const hasFilters = Boolean(query || status || clientIdFilter || fromDate || toDate || payment || sort !== "date_desc")
  const resetFilters = () => {
    setSearch("")
    setQuery("")
    setStatus("")
    setClientIdFilter("")
    setFromDate("")
    setToDate("")
    setPayment("")
    setSort("date_desc")
    setPage(1)
  }
  const retryProducts = () => { setProductsState("loading"); setProductsReload((n) => n + 1) }
  const updateLine = (index: number, patch: Partial<DraftLine>) => setLines((current) => current.map((l, i) => (i === index ? { ...l, ...patch } : l)))

  /** Liste remise à zéro sur un document : son onglet, sans filtre, en tête et mis en évidence. */
  const showDocument = (docType: DocType, id: string) => {
    if (!types.includes(docType)) {
      // document d'un autre écran (ex. bon de commande créé depuis un devis) : on y va
      window.location.href = `/admin/bons-b2b?type=${docType}&doc=${encodeURIComponent(id)}`
      return
    }
    setType(docType)
    setStatus("")
    setSearch("")
    setQuery("")
    setClientIdFilter("")
    setFromDate("")
    setToDate("")
    setPayment("")
    setPage(1)
    setHighlightId(id)
    setReload((n) => n + 1)
  }

  // arrivée depuis un autre écran : ?type=COMMANDE&doc=<id> ouvre le bon onglet et met le document en évidence
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const wanted = params.get("type") as DocType | null
    const doc = params.get("doc")
    // lecture de l'adresse au premier affichage seulement
    // eslint-disable-next-line react-hooks/set-state-in-effect -- état initial tiré de l'adresse
    if (wanted && types.includes(wanted)) setType(wanted)
    if (doc) setHighlightId(doc)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une seule fois, à l'arrivée
  }, [])

  // le document mis en évidence est amené à l'écran
  useEffect(() => {
    if (!highlightId || loading) return
    document.getElementById(`doc-${highlightId}`)?.scrollIntoView({ behavior: "smooth", block: "center" })
  }, [highlightId, loading, documents])

  const openCreate = () => {
    setEditing(null)
    setValidUntil(dayPlus(30))
    setCreating(true)
    quoteRef.current = ""
    setClientId("")
    setContract(null)
    setLines([EMPTY_LINE])
    setDiscount("")
    setNotes("")
    setToday(dayInBrazzaville(new Date()))
    setFormError("")
    setProductsState("loading")
  }

  /** Modification d'un brouillon de devis : même formulaire, prérempli. */
  const openEdit = async (doc: B2bDocument) => {
    if (busy) return
    setBusy(`edit-${doc.id}`)
    setError("")
    try {
      const res = await fetch(`/api/b2b-documents/${doc.id}`)
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.document) { setError(data?.error || "Brouillon illisible"); return }
      const d = data.document as {
        id: string; reference: string; type: DocType; status: string; clientId: string | null; discount: number; notes: string | null
        validUntil: string | null
        parent: { reference: string } | null
        items: { productVariantId: string | null; quantity: number; unitPrice: number }[]
      }
      if (d.status !== "DRAFT") { setError(`${d.reference} n'est plus un brouillon : il ne se modifie plus.`); return }
      setEditing({ id: d.id, reference: d.reference, type: d.type, parentReference: d.parent?.reference ?? null })
      // les prix enregistrés sont gardés (pas de recalcul par le contrat à l'ouverture)
      quoteRef.current = d.id
      setClientId(d.clientId ?? "")
      setLines(d.items.filter((i) => i.productVariantId).map((i) => ({ variantId: i.productVariantId as string, quantity: String(i.quantity), unitPrice: String(i.unitPrice) })))
      setDiscount(String(d.discount ?? 0))
      setNotes(d.notes ?? "")
      setValidUntil(d.validUntil ? dayInBrazzaville(new Date(d.validUntil)) : "")
      setToday(dayInBrazzaville(new Date()))
      setFormError("")
      setProductsState("loading")
      setCreating(true)
    } catch {
      setError("Connexion au serveur impossible")
    } finally {
      setBusy(null)
    }
  }

  const submitCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting || !creatable) return
    const items = lines.filter((l) => l.variantId).map((l) => ({ productVariantId: l.variantId, quantity: Number(l.quantity), unitPrice: Number(l.unitPrice) }))
    if (!clientId) { setFormError("Choisissez un client"); return }
    if (items.length === 0) { setFormError("Ajoutez au moins un article"); return }
    if (items.some((i) => !Number.isInteger(i.quantity) || i.quantity < 1)) { setFormError("Les quantités doivent être des nombres entiers"); return }
    if (discountValue < 0 || discountValue > subtotal) { setFormError("La remise ne peut pas dépasser le total"); return }
    const formType = editing?.type ?? creatable
    if (formType === "DEVIS" && validUntil && validUntil < today) { setFormError("La date de validité du devis est déjà passée"); return }
    setSubmitting(true)
    setFormError("")
    // mêmes champs en création et en modification
    const fields = {
      items,
      notes,
      ...(formType === "DEVIS" ? { validUntil: validUntil ? `${validUntil}T23:59:59+01:00` : null } : {}),
    }
    try {
      const res = editing
        ? await fetch(`/api/b2b-documents/${editing.id}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ ...fields, discount: discountValue }),
          })
        : await fetch("/api/b2b-documents", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            // remise non saisie : le serveur applique celle du contrat
            body: JSON.stringify({ type: creatable, clientId, ...fields, ...(discount === "" ? {} : { discount: discountValue }) }),
          })
      const data = await res.json().catch(() => null)
      if (!res.ok) { setFormError(data?.error || (editing ? "Modification impossible" : "Création impossible")); return }
      if (editing) {
        setMessage(`${editing.reference} modifié.`)
        setCreating(false)
        showDocument(editing.type, editing.id)
        setEditing(null)
        return
      }
      setMessage(`${TYPE_LABEL[creatable].one} ${data.document.reference} créé en brouillon.`)
      setCreating(false)
      showDocument(creatable, data.document.id)
    } catch {
      setFormError(editing ? "Connexion au serveur impossible : rien n'a été modifié" : "Connexion au serveur impossible : rien n'a été créé")
    } finally {
      setSubmitting(false)
    }
  }

  const act = async (doc: B2bDocument, action: "send" | "confirm" | "reject" | "cancel" | "transform") => {
    if (busy) return
    let cancelReason: string | null = null
    if (action === "cancel") {
      cancelReason = window.prompt(`Motif de l'annulation de ${doc.reference} :`)
      if (!cancelReason?.trim()) return
    }
    if (action === "reject" && !window.confirm(`Marquer ${doc.reference} comme refusé par le client ?`)) return
    if (action === "transform" && NEXT_CONFIRM[doc.type] && !window.confirm(`${TYPE_LABEL[doc.type].next} de ${doc.reference} ?\n\n${NEXT_CONFIRM[doc.type]}`)) return
    setBusy(`${action}-${doc.id}`)
    setError("")
    setMessage("")
    try {
      const res = await fetch(`/api/b2b-documents/${doc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...(cancelReason ? { cancelReason: cancelReason.trim() } : {}) }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) { setError(data?.error || "Action impossible"); return }
      const done: Record<string, string> = {
        send: `${doc.reference} marqué comme envoyé au client.`,
        confirm: `${doc.reference} confirmé.`,
        reject: `${doc.reference} marqué comme refusé.`,
        cancel: `${doc.reference} annulé.`,
        transform: `${TYPE_LABEL[data.document.type as DocType]?.one ?? "Document"} ${data.document.reference} ${data.document.type === "FACTURE" ? "créée" : "créé"} à partir de ${doc.reference}.`,
      }
      setMessage(done[action])
      // le document créé s'affiche aussitôt : son onglet (ou son écran), sans filtre, mis en évidence
      if (action === "transform" && data?.document?.id) showDocument(data.document.type as DocType, data.document.id)
      else setReload((n) => n + 1)
    } catch {
      setError("Connexion au serveur impossible")
    } finally {
      setBusy(null)
    }
  }

  const actionButton = "inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-50"

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold text-adm-ink sm:text-2xl">
            <FileText className="h-6 w-6 text-adm-accent" />
            {title}
          </h1>
          <p className="mt-1 text-sm text-adm-muted">{subtitle}</p>
        </div>
        {creatable && canWrite && (
          <button type="button" onClick={openCreate} className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-4 py-2.5 text-sm font-semibold text-white hover:opacity-90">
            <Plus className="h-4 w-4" /> Nouveau {TYPE_LABEL[creatable].one.toLowerCase()}
          </button>
        )}
      </div>

      {types.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {types.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => changeType(t)}
              aria-pressed={type === t}
              className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${type === t ? "bg-linear-to-r from-adm-accent to-adm-deep text-white" : "border border-adm-line bg-white text-adm-ink/85 hover:bg-adm-head"}`}
            >
              {TYPE_LABEL[t].many}
              {counts[t] !== undefined && (
                <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-xs font-semibold ${type === t ? "bg-white/25 text-white" : "bg-adm-head text-adm-muted"}`}>{counts[t]}</span>
              )}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-3 rounded-tile border border-adm-line bg-adm-tile p-3 sm:flex-row sm:flex-wrap sm:items-center sm:p-4">
        <div className="relative w-full sm:min-w-[14rem] sm:flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adm-muted/70" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") { setQuery(search.trim()); setPage(1) } }}
            placeholder="Référence ou client, puis Entrée"
            className="w-full rounded-lg border border-adm-field py-2.5 pl-9 pr-9 text-sm focus:border-adm-accent focus:outline-none focus:ring-2 focus:ring-adm-accent/30"
          />
          {search && (
            <button type="button" aria-label="Effacer la recherche" onClick={() => { setSearch(""); setQuery(""); setPage(1) }} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-adm-muted/70 hover:bg-adm-head hover:text-adm-muted">
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {filterClients.length > 0 && (
          <select value={clientIdFilter} onChange={(e) => { setClientIdFilter(e.target.value); setPage(1) }} className="rounded-lg border border-adm-field bg-white px-3 py-2.5 text-sm" aria-label="Client">
            <option value="">Tous les clients</option>
            {filterClients.map((c) => <option key={c.id} value={c.id}>{c.companyName || c.tradeName || c.contactName || "Client"}</option>)}
          </select>
        )}
        {STATUS_BY_TYPE[type].length > 0 && (
          <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }} className="rounded-lg border border-adm-field bg-white px-3 py-2.5 text-sm" aria-label="État">
            <option value="">Tous les états</option>
            {STATUS_BY_TYPE[type].map((key) => <option key={key} value={key}>{statusLabel(type, key)}</option>)}
          </select>
        )}
        {type === "FACTURE" && (
          <select value={payment} onChange={(e) => { setPayment(e.target.value); setPage(1) }} className="rounded-lg border border-adm-field bg-white px-3 py-2.5 text-sm" aria-label="Règlement">
            <option value="">Tous les règlements</option>
            {PAYMENT_OPTIONS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        )}
        <div className="flex items-center gap-1.5">
          <input type="date" value={fromDate} onChange={(e) => { setFromDate(e.target.value); setPage(1) }} max={toDate || undefined} aria-label="Du" className="rounded-lg border border-adm-field px-2 py-2.5 text-sm" />
          <span className="text-sm text-adm-muted/70">au</span>
          <input type="date" value={toDate} onChange={(e) => { setToDate(e.target.value); setPage(1) }} min={fromDate || undefined} aria-label="Au" className="rounded-lg border border-adm-field px-2 py-2.5 text-sm" />
        </div>
        <select value={sort} onChange={(e) => { setSort(e.target.value); setPage(1) }} className="rounded-lg border border-adm-field bg-white px-3 py-2.5 text-sm" aria-label="Tri">
          {SORT_OPTIONS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
        {hasFilters && (
          <button type="button" onClick={resetFilters} className="inline-flex items-center gap-1.5 rounded-lg border border-adm-field px-3 py-2.5 text-sm font-medium text-adm-ink/85 hover:bg-adm-head">
            <RotateCcw className="h-4 w-4" /> Réinitialiser
          </button>
        )}
        <p className="text-sm text-adm-muted sm:ml-auto">{total} {total > 1 ? TYPE_LABEL[type].many.toLowerCase() : TYPE_LABEL[type].one.toLowerCase()}</p>
      </div>

      {message && (
        <div role="status" className="flex items-center justify-between gap-3 rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">
          <span className="flex items-center gap-2"><Check className="h-4 w-4 shrink-0" /> {message}</span>
          <button type="button" onClick={() => setMessage("")} aria-label="Fermer" className="p-2 text-green-600 hover:text-green-800"><X className="h-4 w-4" /></button>
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertCircle className="h-4 w-4 shrink-0" /> {error}
        </div>
      )}

      <div className="overflow-hidden rounded-tile border border-adm-line bg-adm-tile">
        {loading && <p className="p-4 text-sm text-adm-muted">Chargement...</p>}
        {!loading && documents.length === 0 && <p className="p-8 text-center text-sm text-adm-muted">{hasFilters ? "Aucun document pour ces critères." : "Aucun document pour l'instant."}</p>}
        {!loading && documents.length > 0 && (
          <ul className="divide-y divide-adm-line">
            {documents.map((doc, index) => {
              const next = nextInChain(doc)
              const credits = doc.children.filter((c) => c.type === "AVOIR")
              const canTransform = canWrite && canCreateNext(doc)
              const open = doc.status === "DRAFT" || doc.status === "SENT"
              const isInvoice = doc.type === "FACTURE" && doc.status === "INVOICED"
              const inv = invoiceState(doc)
              const docLink = "font-mono text-adm-accent underline-offset-2 hover:underline"
              return (
                <li
                  key={doc.id}
                  id={`doc-${doc.id}`}
                  className={`flex flex-col gap-3 p-3 sm:p-4 lg:flex-row lg:items-center lg:justify-between ${doc.id === highlightId ? "bg-primary/5 ring-2 ring-inset ring-primary" : index % 2 === 1 ? "bg-blue-100" : "bg-white"}`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Link href={`/admin/bons-b2b/${doc.id}/document`} className="font-mono text-sm font-semibold text-adm-ink underline-offset-2 hover:underline">{doc.reference}</Link>
                      {doc.id === highlightId && <span className="rounded-full bg-linear-to-r from-adm-accent to-adm-deep px-2 py-0.5 text-xs font-semibold text-white">Nouveau</span>}
                      {/* devis encore ouvert dont la date de validité est passée : à refaire ou à reconfirmer avec le client */}
                      {doc.type === "DEVIS" && open && !next && doc.validUntil && new Date(doc.validUntil).getTime() < loadedAt && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Validité dépassée</span>
                      )}
                      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${STATUS_LABEL[doc.status]?.className ?? "bg-adm-head text-adm-ink/85"}`}>{(doc.type === "AVOIR" || doc.type === "FACTURE") && doc.status === "INVOICED" ? "Émis" + (doc.type === "FACTURE" ? "e" : "") : STATUS_LABEL[doc.status]?.label ?? doc.status}</span>
                      {isInvoice && (() => {
                        // état du paiement : seuls les règlements validés comptent ; les avoirs réduisent le dû
                        const state =
                          inv.cancelled ? { label: "Annulée par avoir", className: "bg-adm-head text-adm-muted" }
                          : inv.paid ? { label: "Payée", className: "bg-green-100 text-green-700" }
                          : (doc.paid ?? 0) > 0 || (doc.credited ?? 0) > 0 ? { label: `Reste ${formatPrice(inv.rest)}`, className: "bg-amber-100 text-amber-800" }
                          : { label: "Non payée", className: "bg-rose-100 text-rose-700" }
                        return <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${state.className}`}>{state.label}</span>
                      })()}
                    </div>
                    <p className="mt-1 text-sm font-medium text-adm-ink">{doc.clientName}</p>
                    {/* place dans la chaîne : document d'origine et document suivant, cliquables */}
                    {(doc.parent || next || credits.length > 0) && (
                      <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-adm-muted">
                        {doc.parent && (
                          <span>
                            {doc.type === "AVOIR" ? "Sur la facture" : `Issu ${({ DEVIS: "du devis", COMMANDE: "du bon de commande", FACTURE: "de la facture", LIVRAISON: "du bon de livraison", AVOIR: "de l'avoir" } as Record<DocType, string>)[doc.parent.type]}`}{" "}
                            <Link href={`/admin/bons-b2b/${doc.parent.id}/document`} className={docLink}>{doc.parent.reference}</Link>
                          </span>
                        )}
                        {next && (
                          <span>
                            → {TYPE_LABEL[next.type].one.toLowerCase()} <Link href={`/admin/bons-b2b/${next.id}/document`} className={docLink}>{next.reference}</Link>
                          </span>
                        )}
                        {credits.map((c) => (
                          <span key={c.id}>Avoir <Link href={`/admin/bons-b2b/${c.id}/document`} className={docLink}>{c.reference}</Link></span>
                        ))}
                      </p>
                    )}
                    <p className="text-xs text-adm-muted">
                      du {formatDate(doc.createdAt)} · {doc._count.items} article{doc._count.items > 1 ? "s" : ""}
                      {doc.type === "DEVIS" && doc.validUntil ? ` · valable jusqu'au ${formatDate(doc.validUntil)}` : ""}
                      {doc.requestedDeliveryDate && doc.type !== "FACTURE" ? ` · livraison souhaitée le ${formatDate(doc.requestedDeliveryDate)}` : ""}
                      {doc.discount > 0 ? ` · remise ${formatPrice(doc.discount)}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                    <span className="mr-1 whitespace-nowrap text-base font-bold text-adm-ink">{formatPrice(doc.total)}</span>
                    <Link href={`/admin/bons-b2b/${doc.id}/document`} className={`${actionButton} border-adm-field bg-white text-adm-ink/85 hover:bg-adm-head`}>
                      <Printer className="h-4 w-4" /> Voir
                    </Link>
                    {canWrite && doc.status === "DRAFT" && doc.type === "DEVIS" && (
                      <button type="button" onClick={() => openEdit(doc)} disabled={busy !== null} className={`${actionButton} border-adm-field bg-white text-adm-ink/85 hover:bg-adm-head`}>
                        <Pencil className="h-4 w-4" /> {busy === `edit-${doc.id}` ? "Ouverture…" : "Modifier"}
                      </button>
                    )}
                    {canWrite && doc.status === "DRAFT" && doc.type === "DEVIS" && (
                      <button type="button" onClick={() => act(doc, "send")} disabled={busy !== null} className={`${actionButton} border-adm-field bg-white text-adm-ink/85 hover:bg-adm-head`}>
                        <Send className="h-4 w-4" /> Envoyé au client
                      </button>
                    )}
                    {/* devis validé par le client : le bouton principal crée directement sa facture */}
                    {canWrite && doc.type === "LIVRAISON" && open && (
                      <button type="button" onClick={() => act(doc, "confirm")} disabled={busy !== null} className={`${actionButton} border-green-300 bg-white text-green-700 hover:bg-green-50`}>
                        <Check className="h-4 w-4" /> Reçu par le client
                      </button>
                    )}
                    {canTransform && (
                      <button type="button" onClick={() => act(doc, "transform")} disabled={busy !== null} className={`${actionButton} border-primary bg-linear-to-r from-adm-accent to-adm-deep text-white hover:opacity-90`}>
                        <ArrowRight className="h-4 w-4" /> {busy === `transform-${doc.id}` ? "Création…" : TYPE_LABEL[doc.type].next}
                      </button>
                    )}
                    {/* facture pas encore payée : le bon de livraison attend l'encaissement */}
                    {isInvoice && !next && !inv.paid && !inv.cancelled && (() => {
                      // reste à encaisser : les règlements déjà saisis, en attente de validation, ne se ressaisissent pas
                      const toCollect = Math.max(0, inv.rest - (doc.pending ?? 0))
                      return toCollect > 0.005 ? (
                        <button type="button" onClick={() => setPaying({ id: doc.id, reference: doc.reference, clientName: doc.clientName, balance: toCollect })} className={`${actionButton} border-amber-300 bg-white text-amber-800 hover:bg-amber-50`} title="Le bon de livraison s'établit une fois la facture entièrement payée">
                          <HandCoins className="h-4 w-4" /> Encaisser ({formatPrice(toCollect)})
                        </button>
                      ) : (
                        <span className="rounded-full bg-amber-100 px-3 py-1.5 text-sm font-semibold text-amber-800">Règlement à valider ({formatPrice(doc.pending ?? 0)})</span>
                      )
                    })()}
                    {canWrite && open && doc.type === "DEVIS" && (
                      <button type="button" onClick={() => act(doc, "reject")} disabled={busy !== null} className={`${actionButton} border-adm-field bg-white text-adm-ink/85 hover:bg-adm-head`}>
                        Refusé par le client
                      </button>
                    )}
                    {canWrite && open && !next && (
                      <button type="button" onClick={() => act(doc, "cancel")} disabled={busy !== null || deleting !== null} className={`${actionButton} border-red-200 bg-white text-red-600 hover:bg-red-50`}>
                        <X className="h-4 w-4" /> Annuler
                      </button>
                    )}
                    {isAdmin && ["DEVIS", "FACTURE", "COMMANDE"].includes(doc.type) && (
                      <button type="button" onClick={() => removeDoc(doc)} disabled={busy !== null || deleting !== null} className={`${actionButton} border-red-200 bg-white text-red-600 hover:bg-red-50`}>
                        <Trash2 className="h-4 w-4" /> {deleting === doc.id ? "Suppression…" : "Supprimer"}
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {!loading && total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-tile border border-adm-line bg-adm-tile px-3 py-2 sm:px-4">
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-sm text-adm-muted">
              {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} sur {total} · Page <strong>{page}</strong>/{totalPages}
            </p>
            <label className="flex items-center gap-2 text-sm text-adm-muted">
              Par page
              <select value={perPage} onChange={(e) => { setPerPage(Number(e.target.value)); setPage(1) }} className="min-h-11 rounded-lg border border-adm-field bg-white px-3 text-sm" aria-label="Documents par page">
                {[5, 10, 20].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
          </div>
          {totalPages > 1 && (
            <div className="flex items-center gap-2">
              <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-adm-field px-4 text-sm font-medium text-adm-ink/85 disabled:opacity-40">
                <ChevronLeft className="h-4 w-4" /> Précédent
              </button>
              <button type="button" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-adm-field px-4 text-sm font-medium text-adm-ink/85 disabled:opacity-40">
                Suivant <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      )}

      {paying && (
        <InvoicePaymentDialog
          invoice={paying}
          onClose={() => setPaying(null)}
          onDone={(text) => { setMessage(text); setPaying(null); setReload((n) => n + 1) }}
        />
      )}

      {creating && creatable && (
        <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/40 sm:items-center sm:p-4">
          <form onSubmit={submitCreate} className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-4 shadow-xl sm:max-w-3xl sm:rounded-tile sm:p-6">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-adm-ink">
                  {editing ? `Modifier ${TYPE_LABEL[editing.type].one.toLowerCase()} ${editing.reference}` : `Nouveau ${TYPE_LABEL[creatable].one.toLowerCase()}`}
                </h2>
                <p className="text-sm text-adm-muted">
                  {editing ? "Brouillon : il reste modifiable tant qu'il n'est pas envoyé au client." : "Créé en brouillon : vous pourrez le vérifier et le modifier avant de l'envoyer."}
                </p>
              </div>
              <button type="button" onClick={() => setCreating(false)} aria-label="Fermer" className="rounded-lg p-2 text-adm-muted/70 hover:bg-adm-head hover:text-adm-muted"><X className="h-5 w-5" /></button>
            </div>

            {/* modification : le client ne change pas */}
            {editing && (
              <p className="mb-4 rounded-lg border border-adm-line bg-adm-head px-3 py-2 text-sm text-adm-ink/85">
                Client : <span className="font-semibold">{clients.find((c) => c.id === clientId)?.companyName || documents.find((d) => d.id === editing.id)?.clientName || "—"}</span>
                {editing.parentReference && <> · issu du devis <span className="font-mono">{editing.parentReference}</span></>}
              </p>
            )}

            {!editing && (
              <>
                <label className="block text-sm font-medium text-adm-ink/85">
                  Client B2B
                  <select value={clientId} onChange={(e) => setClientId(e.target.value)} required className="mt-1 w-full rounded-lg border border-adm-field bg-white px-3 py-2.5">
                    <option value="">Choisir un client…</option>
                    {clients.map((c) => <option key={c.id} value={c.id}>{c.companyName || c.tradeName || c.contactName || "Client"}</option>)}
                  </select>
                </label>
                {clients.length === 0 && <p className="mt-1 text-sm text-amber-700">Aucun client B2B disponible : créez-le d&apos;abord dans l&apos;écran Clients B2B.</p>}
              </>
            )}
            {activeContract && (
              <p className="mt-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900">
                Contrat en cours : {activeContract.prices.size} prix négocié{activeContract.prices.size > 1 ? "s" : ""}
                {activeContract.discountPercent > 0 ? ` · remise ${activeContract.discountPercent} %` : ""}
                {` · paiement à ${activeContract.paymentTermsDays} jour${activeContract.paymentTermsDays > 1 ? "s" : ""}`}
                {activeContract.minOrderAmount > 0 ? ` · commande minimum ${formatPrice(activeContract.minOrderAmount)}` : ""}
              </p>
            )}

            {productsState === "error" && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                <span>Les produits n&apos;ont pas pu être chargés : le sélecteur reste vide.</span>
                <button type="button" onClick={retryProducts} className="rounded-lg border border-amber-400 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100">Réessayer</button>
              </div>
            )}

            <div className="mt-4">
              <div className="mb-2 flex items-center justify-between">
                <p className="text-sm font-medium text-adm-ink/85">
                  Articles
                  {lines.length > 0 && <span className="font-normal text-adm-muted"> ({lines.length})</span>}
                </p>
                <button type="button" onClick={() => setLines((current) => [...current, EMPTY_LINE])} className="inline-flex items-center gap-1 rounded-lg border border-adm-field px-3 py-2 text-sm font-semibold text-adm-accent hover:bg-adm-head disabled:opacity-40">
                  <Plus className="h-4 w-4" /> Ajouter un article
                </button>
              </div>
              <div className="space-y-2">
                {/* Une ligne par article à partir de 768 px ; en dessous, le produit prend toute la largeur
                    (sinon son nom était coupé). Les titres restent visibles une fois les cases remplies. */}
                {lines.length === 0 && (
                  <p className="rounded-lg border border-dashed border-adm-field p-4 text-center text-sm text-adm-muted">
                    Aucun article : ajoutez-en un.
                  </p>
                )}
                {lines.length > 0 && (
                  <div aria-hidden="true" className="hidden gap-2 px-2.5 text-xs font-semibold uppercase tracking-wide text-adm-muted md:grid md:grid-cols-[1fr_6rem_8rem_7rem_2.75rem]">
                    <span>Produit</span><span>Quantité</span><span>Prix unitaire</span><span>Total</span><span />
                  </div>
                )}
                {lines.map((line, index) => (
                  <div key={index} className="grid grid-cols-2 gap-2 rounded-lg border border-adm-line bg-adm-head p-2.5 md:grid-cols-[1fr_6rem_8rem_7rem_2.75rem] md:items-center">
                    <select
                      value={line.variantId}
                      onChange={(e) => {
                        const variant = variants.find((v) => v.id === e.target.value)
                        // prix proposé : celui du contrat du client, à défaut le prix public
                        updateLine(index, { variantId: e.target.value, unitPrice: variant ? String(activeContract?.prices.get(variant.id) ?? variant.price) : "" })
                      }}
                      aria-label="Produit"
                      className="col-span-2 w-full min-w-0 rounded-lg border border-adm-field bg-white px-3 py-2.5 md:col-span-1"
                    >
                      <option value="">{productsState === "ready" ? (variants.length ? "Choisir un produit…" : "Aucun produit disponible") : productsState === "error" ? "Produits indisponibles…" : "Chargement des produits…"}</option>
                      {/* le prix figure dans la liste : celui du contrat du client s'il en a un, sinon le prix public */}
                      {variants.map((v) => <option key={v.id} value={v.id}>{`${v.label} · ${formatPrice(activeContract?.prices.get(v.id) ?? v.price)}${activeContract?.prices.has(v.id) ? " (contrat)" : ""}`}</option>)}
                    </select>
                    <label className="text-xs font-medium text-adm-muted md:contents">
                      <span className="md:sr-only">Quantité</span>
                      <input type="number" min={1} step={1} value={line.quantity} onChange={(e) => updateLine(index, { quantity: e.target.value })} placeholder="Qté" className="mt-1 w-full min-w-0 rounded-lg border border-adm-field bg-white px-3 py-2.5 text-base font-normal text-adm-ink md:mt-0" />
                    </label>
                    <label className="text-xs font-medium text-adm-muted md:contents">
                      <span className="md:sr-only">Prix unitaire (FCFA)</span>
                      <input type="number" min={0} step={1} value={line.unitPrice} onChange={(e) => updateLine(index, { unitPrice: e.target.value })} placeholder="Prix" className="mt-1 w-full min-w-0 rounded-lg border border-adm-field bg-white px-3 py-2.5 text-base font-normal text-adm-ink md:mt-0" />
                    </label>
                    <p className="self-center whitespace-nowrap text-sm font-semibold text-adm-ink">
                      <span className="font-normal text-adm-muted md:hidden">Total : </span>
                      {formatPrice((Number(line.quantity) || 0) * (Number(line.unitPrice) || 0))}
                    </p>
                    <button type="button" onClick={() => setLines((current) => current.filter((_, i) => i !== index))} disabled={lines.length === 1} aria-label="Retirer l'article" className="justify-self-end rounded-lg p-2 text-adm-muted/70 hover:bg-red-50 hover:text-red-600 disabled:opacity-30">
                      <Trash2 className="h-4 w-4" />
                    </button>
                    {activeContract?.prices.has(line.variantId) && (
                      <p className="col-span-2 text-xs font-medium text-blue-700 md:col-span-5">
                        Prix du contrat : {formatPrice(activeContract.prices.get(line.variantId) ?? 0)}
                        {Number(line.unitPrice) !== activeContract.prices.get(line.variantId) ? " (prix modifié à la main)" : ""}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-sm font-medium text-adm-ink/85">
                Devis valable jusqu&apos;au
                <input type="date" value={validUntil} min={today || undefined} onChange={(e) => setValidUntil(e.target.value)} className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2.5" />
                <span className="mt-1 block text-xs font-normal text-adm-muted">30 jours par défaut. Passé cette date, le devis est signalé « validité dépassée ».</span>
              </label>
              <label className="block text-sm font-medium text-adm-ink/85">
                Remise (FCFA)
                <input type="number" min={0} step={1} value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder={autoDiscount > 0 ? String(autoDiscount) : "0"} className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2.5" />
                {activeContract && activeContract.discountPercent > 0 && (
                  <span className="mt-1 block text-xs font-normal text-adm-muted">
                    {discount === ""
                      ? `Remise du contrat (${activeContract.discountPercent} %) appliquée automatiquement. Saisissez un montant pour la remplacer, 0 pour ne pas en faire.`
                      : `Remise saisie à la main. Videz le champ pour revenir à celle du contrat (${activeContract.discountPercent} %).`}
                  </span>
                )}
              </label>
              <label className="block text-sm font-medium text-adm-ink/85">
                Remarques
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} placeholder="Conditions, délais…" className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2.5" />
              </label>
            </div>

            <div className="mt-4 rounded-lg bg-adm-head p-3 text-sm">
              <p className="flex justify-between text-adm-muted"><span>Sous-total</span><span>{formatPrice(subtotal)}</span></p>
              {discountValue > 0 && <p className="flex justify-between text-adm-muted"><span>{discount === "" ? `Remise du contrat (${activeContract?.discountPercent} %)` : "Remise"}</span><span>− {formatPrice(discountValue)}</span></p>}
              <p className="mt-1 flex justify-between text-lg font-bold text-adm-ink"><span>Total</span><span>{formatPrice(Math.max(0, subtotal - discountValue))}</span></p>
            </div>

            {activeContract && activeContract.minOrderAmount > 0 && subtotal > 0 && subtotal - discountValue < activeContract.minOrderAmount && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Le contrat prévoit une commande minimum de {formatPrice(activeContract.minOrderAmount)} : ce document est en dessous.</p>
            )}

            {formError && <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>}

            <div className="mt-5 flex justify-end gap-2">
              <button type="button" onClick={() => setCreating(false)} disabled={submitting} className="rounded-lg border border-adm-field bg-white px-4 py-2.5 text-sm font-semibold text-adm-ink/85 hover:bg-adm-head">Annuler</button>
              <button type="submit" disabled={submitting} aria-busy={submitting} className="rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-5 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:cursor-wait disabled:opacity-60">
                {submitting ? "Enregistrement…" : editing ? "Enregistrer les modifications" : "Créer le brouillon"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
