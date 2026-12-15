"use client"

import { useState, useEffect, useCallback, useMemo } from "react"
import { useSession } from "next-auth/react"
import { canAssignClients } from "@/lib/permissions"
import { normalizePhone } from "@/lib/client-duplicates"
import {
  Users,
  Search,
  Filter,
  Plus,
  Pencil,
  Trash2,
  Building2,
  User as UserIcon,
  Phone,
  Mail,
  MapPin,
  X,
  ChevronDown,
  Loader2,
  Briefcase,
} from "lucide-react"

interface Commercial {
  id: string
  name: string | null
  email: string
  role: string
}

interface Client {
  id: string
  type: "B2B" | "B2C"
  companyName: string | null
  tradeName: string | null
  contactName: string | null
  taxId: string | null
  firstName: string | null
  lastName: string | null
  email: string | null
  phone: string | null
  city: string | null
  address: string | null
  notes: string | null
  isActive: boolean
  createdAt: string
  commercial: { id: string; name: string | null; email: string } | null
}

function displayName(c: Client): string {
  if (c.type === "B2B") {
    return c.companyName || c.tradeName || c.contactName || "(sans nom)"
  }
  const full = [c.firstName, c.lastName].filter(Boolean).join(" ")
  return full || c.email || "(sans nom)"
}

const emptyForm = {
  type: "B2C" as "B2B" | "B2C",
  companyName: "",
  tradeName: "",
  contactName: "",
  taxId: "",
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  city: "",
  address: "",
  notes: "",
  isActive: true,
  commercialId: "",
}

export default function ClientsPage() {
  const { data: session } = useSession()
  const currentRole = session?.user?.role as string | undefined
  const currentUserId = session?.user?.id as string | undefined

  const [clients, setClients] = useState<Client[]>([])
  const [commerciaux, setCommerciaux] = useState<Commercial[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")
  const [typeFilter, setTypeFilter] = useState("tous")
  const [commercialFilter, setCommercialFilter] = useState("tous")
  const [activeFilter, setActiveFilter] = useState("tous")

  const [modalOpen, setModalOpen] = useState(false)
  const [editing, setEditing] = useState<Client | null>(null)
  const [form, setForm] = useState({ ...emptyForm })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")

  // répartition du portefeuille : administrateur et responsable commercial
  const canAssign = canAssignClients(session?.user as { role?: string; supervisesB2b?: boolean } | undefined)
  const [selection, setSelection] = useState<Set<string>>(new Set())
  const [assignTo, setAssignTo] = useState("")
  const [assigning, setAssigning] = useState(false)
  // fusion de deux fiches en double : celle qu'on garde
  const [merging, setMerging] = useState<Client[] | null>(null)
  const [keepId, setKeepId] = useState("")
  const [mergeError, setMergeError] = useState("")

  // doublons possibles : même téléphone (9 derniers chiffres) parmi les clients affichés
  const duplicatePhones = useMemo(() => {
    const seen = new Map<string, number>()
    for (const c of clients) {
      const p = normalizePhone(c.phone)
      if (p.length >= 8) seen.set(p, (seen.get(p) ?? 0) + 1)
    }
    return new Set([...seen].filter(([, n]) => n > 1).map(([p]) => p))
  }, [clients])

  const toggleSelected = (id: string) =>
    setSelection((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const loadClients = useCallback(async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams()
      if (search.trim()) params.set("q", search.trim())
      if (typeFilter !== "tous") params.set("type", typeFilter)
      if (commercialFilter !== "tous") params.set("commercialId", commercialFilter)
      if (activeFilter !== "tous") params.set("active", activeFilter)
      const res = await fetch(`/api/clients?${params.toString()}`)
      if (!res.ok) throw new Error("load")
      const list: Client[] = await res.json()
      setClients(list)
      // la sélection ne garde que des clients encore affichés
      setSelection((current) => new Set(list.filter((c) => current.has(c.id)).map((c) => c.id)))
    } catch {
      setError("Impossible de charger les clients.")
    } finally {
      setLoading(false)
    }
  }, [search, typeFilter, commercialFilter, activeFilter])

  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      try {
        const res = await fetch("/api/commerciaux", { signal: controller.signal })
        if (res.ok) setCommerciaux(await res.json())
      } catch {
        /* ignore */
      }
    }
    void init()
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const t = setTimeout(loadClients, 300)
    return () => clearTimeout(t)
  }, [loadClients])

  function openCreate() {
    setEditing(null)
    const base = {
      ...emptyForm,
      commercialId:
        currentRole === "COMMERCIAL" && currentUserId ? currentUserId : "",
    }
    setForm(base)
    setError("")
    setModalOpen(true)
  }

  function openEdit(c: Client) {
    setEditing(c)
    setForm({
      type: c.type,
      companyName: c.companyName || "",
      tradeName: c.tradeName || "",
      contactName: c.contactName || "",
      taxId: c.taxId || "",
      firstName: c.firstName || "",
      lastName: c.lastName || "",
      email: c.email || "",
      phone: c.phone || "",
      city: c.city || "",
      address: c.address || "",
      notes: c.notes || "",
      isActive: c.isActive,
      commercialId: c.commercial?.id || "",
    })
    setError("")
    setModalOpen(true)
  }

  async function save() {
    setSaving(true)
    setError("")
    try {
      const payload = { ...form }
      const res = editing
        ? await fetch(`/api/clients/${editing.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await fetch("/api/clients", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })

      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || "Une erreur est survenue.")
        return
      }
      setToast(editing ? "Client mis à jour." : "Client créé.")
      setModalOpen(false)
      loadClients()
      setTimeout(() => setToast(""), 2500)
    } catch {
      setError("Erreur réseau.")
    } finally {
      setSaving(false)
    }
  }

  async function assignSelection() {
    if (assigning || selection.size === 0) return
    setAssigning(true)
    setError("")
    try {
      const res = await fetch("/api/clients/attribution", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientIds: [...selection], commercialId: assignTo === "none" ? null : assignTo }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(data.error || "Attribution impossible.")
        return
      }
      const who = assignTo === "none" ? "personne (non assignés)" : commerciaux.find((c) => c.id === assignTo)?.name || "le commercial choisi"
      setToast(`${data.updated} client${data.updated > 1 ? "s" : ""} attribué${data.updated > 1 ? "s" : ""} à ${who}.`)
      setSelection(new Set())
      loadClients()
      setTimeout(() => setToast(""), 3000)
    } catch {
      setError("Erreur réseau.")
    } finally {
      setAssigning(false)
    }
  }

  function openMerge() {
    const pair = clients.filter((c) => selection.has(c.id))
    if (pair.length !== 2) return
    setMerging(pair)
    // proposée par défaut : la fiche la plus ancienne (souvent celle qui porte l'historique)
    setKeepId([...pair].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0].id)
    setMergeError("")
  }

  async function confirmMerge() {
    if (!merging || assigning) return
    const remove = merging.find((c) => c.id !== keepId)
    if (!remove) return
    setAssigning(true)
    setMergeError("")
    try {
      const res = await fetch("/api/clients/fusion", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ keepId, removeId: remove.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        setMergeError(data.error || "Fusion impossible.")
        return
      }
      setToast(`Fiches fusionnées : « ${data.removeLabel} » rejoint « ${data.keepLabel} » (${data.documents} document${data.documents > 1 ? "s" : ""} repris).`)
      setMerging(null)
      setSelection(new Set())
      loadClients()
      setTimeout(() => setToast(""), 4000)
    } catch {
      setMergeError("Erreur réseau : rien n'a été modifié.")
    } finally {
      setAssigning(false)
    }
  }

  async function remove(c: Client) {
    if (!confirm(`Supprimer le client « ${displayName(c)} » ?`)) return
    try {
      const res = await fetch(`/api/clients/${c.id}`, { method: "DELETE" })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        // la raison du refus (documents, contrats, droits) est donnée par le serveur
        setError(data.error || "Échec de la suppression.")
        return
      }
      setToast("Client supprimé.")
      loadClients()
      setTimeout(() => setToast(""), 2500)
    } catch {
      setError("Échec de la suppression.")
    }
  }

  const inputCls =
    "w-full px-3 py-2 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
  const labelCls = "block text-xs font-medium text-adm-muted mb-1"

  return (
    <div className="space-y-4 sm:space-y-6">
      {toast && (
        <div className="fixed top-4 right-4 z-50 bg-green-600 text-white text-sm px-4 py-2 rounded-lg shadow-lg">
          {toast}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-adm-ink">Clients</h1>
          <p className="text-xs sm:text-sm text-adm-muted">
            {clients.length} client{clients.length > 1 ? "s" : ""} · B2B & B2C
          </p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 bg-linear-to-r from-adm-accent to-adm-deep text-primary-foreground px-4 py-2.5 rounded-lg text-sm font-medium hover:opacity-90 transition-opacity"
        >
          <Plus className="h-4 w-4" />
          Ajouter un client
        </button>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-2.5 rounded-lg">
          {error}
        </div>
      )}

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70" />
          <input
            type="text"
            placeholder="Rechercher (nom, email, téléphone, ville)..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${inputCls} pl-9`}
          />
        </div>
        <div className="relative">
          <Filter className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70" />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className={`${inputCls} pl-9 pr-8 appearance-none bg-white w-full sm:w-auto max-w-full`}
          >
            <option value="tous">Tous les types</option>
            <option value="B2B">B2B (entreprise)</option>
            <option value="B2C">B2C (particulier)</option>
          </select>
          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70 pointer-events-none" />
        </div>
        <div className="relative">
          <Briefcase className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70" />
          <select
            value={commercialFilter}
            onChange={(e) => setCommercialFilter(e.target.value)}
            className={`${inputCls} pl-9 pr-8 appearance-none bg-white w-full sm:w-auto max-w-full`}
          >
            <option value="tous">Tous les commerciaux</option>
            <option value="none">Non assignés</option>
            {commerciaux.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name || c.email}
              </option>
            ))}
          </select>
          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70 pointer-events-none" />
        </div>
        <div className="relative">
          <select
            value={activeFilter}
            onChange={(e) => setActiveFilter(e.target.value)}
            className={`${inputCls} pr-8 appearance-none bg-white w-full sm:w-auto max-w-full`}
          >
            <option value="tous">Tous les statuts</option>
            <option value="true">Actif</option>
            <option value="false">Inactif</option>
          </select>
          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70 pointer-events-none" />
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12 text-adm-muted/70">
          <Loader2 className="h-6 w-6 animate-spin" />
        </div>
      ) : clients.length === 0 ? (
        <div className="bg-adm-tile rounded-tile border border-adm-line p-4 sm:p-8 text-center">
          <Users className="h-10 w-10 text-adm-muted/70 mx-auto mb-3" />
          <p className="text-xs sm:text-sm text-adm-muted">Aucun client trouvé</p>
        </div>
      ) : (
        <div className="space-y-2 sm:space-y-3">
          {canAssign && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-tile border border-adm-line bg-adm-tile px-3 py-2 sm:px-4">
              <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-medium text-adm-ink/85">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-primary"
                  checked={selection.size > 0 && selection.size === clients.length}
                  ref={(el) => { if (el) el.indeterminate = selection.size > 0 && selection.size < clients.length }}
                  onChange={() => setSelection(selection.size === clients.length ? new Set() : new Set(clients.map((c) => c.id)))}
                />
                Tout sélectionner ({clients.length} affiché{clients.length > 1 ? "s" : ""})
              </label>
              <p className="text-sm text-adm-muted">Cochez des clients pour les attribuer à un commercial.</p>
            </div>
          )}
          {clients.map((c) => (
            <div
              key={c.id}
              className={`bg-white rounded-tile border p-3 sm:p-4 ${selection.has(c.id) ? "border-primary ring-1 ring-primary/30" : "border-adm-line"}`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
                <div className="flex items-center gap-3 flex-1 min-w-0">
                  {canAssign && (
                    <label className="-m-2 flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center" aria-label={`Sélectionner ${displayName(c)}`}>
                      <input type="checkbox" className="h-5 w-5 accent-primary" checked={selection.has(c.id)} onChange={() => toggleSelected(c.id)} />
                    </label>
                  )}
                  <div
                    className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center font-semibold text-xs sm:text-sm flex-shrink-0 ${
                      c.type === "B2B"
                        ? "bg-blue-100 text-blue-700"
                        : "bg-purple-100 text-purple-700"
                    }`}
                  >
                    {c.type === "B2B" ? (
                      <Building2 className="h-4 w-4" />
                    ) : (
                      <UserIcon className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <p className="min-w-0 truncate text-xs sm:text-sm font-medium text-adm-ink">
                        {displayName(c)}
                      </p>
                      <span
                        className={`px-2 py-0.5 text-xs font-semibold rounded-full ${
                          c.type === "B2B"
                            ? "bg-blue-100 text-blue-700"
                            : "bg-purple-100 text-purple-700"
                        }`}
                      >
                        {c.type}
                      </span>
                      {!c.isActive && (
                        <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-adm-head text-adm-muted">
                          Inactif
                        </span>
                      )}
                      {duplicatePhones.has(normalizePhone(c.phone)) && (
                        <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-100 text-amber-800" title="Un autre client affiché a le même numéro de téléphone">
                          Doublon possible
                        </span>
                      )}
                      {c.type === "B2B" && !c.commercial && (
                        <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-adm-head text-adm-muted">
                          Non assigné
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-adm-muted">
                      {c.email && (
                        <span className="flex min-w-0 items-center gap-1 break-words">
                          <Mail className="h-3 w-3 hidden sm:inline" />
                          {c.email}
                        </span>
                      )}
                      {c.phone && (
                        <span className="flex min-w-0 items-center gap-1 break-words">
                          <Phone className="h-3 w-3 hidden sm:inline" />
                          {c.phone}
                        </span>
                      )}
                      {c.city && (
                        <span className="flex items-center gap-1">
                          <MapPin className="h-3 w-3 hidden sm:inline" />
                          {c.city}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 sm:gap-3">
                  {c.commercial && (
                    <span className="hidden sm:flex items-center gap-1 text-xs text-adm-muted">
                      <Briefcase className="h-3 w-3" />
                      {c.commercial.name || c.commercial.email}
                    </span>
                  )}
                  <button
                    onClick={() => openEdit(c)}
                    className="p-2 text-adm-muted hover:text-adm-accent rounded-lg hover:bg-adm-soft transition-colors"
                    title="Modifier"
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  {canAssign && (
                    <button
                      onClick={() => remove(c)}
                      className="p-2 text-adm-muted hover:text-red-600 rounded-lg hover:bg-red-50 transition-colors"
                      title="Supprimer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {canAssign && selection.size > 0 && (
        <div className="sticky bottom-3 z-40 flex flex-col gap-2 rounded-tile border border-primary/30 bg-white p-3 shadow-lg sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-semibold text-adm-ink">
            {selection.size} client{selection.size > 1 ? "s" : ""} sélectionné{selection.size > 1 ? "s" : ""}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <select value={assignTo} onChange={(e) => setAssignTo(e.target.value)} className={`${inputCls} min-h-11 bg-white sm:w-64`} aria-label="Commercial à qui attribuer">
              <option value="">Attribuer à…</option>
              {commerciaux.map((c) => (
                <option key={c.id} value={c.id}>{c.name || c.email}</option>
              ))}
              <option value="none">Personne (retirer le commercial)</option>
            </select>
            <button
              type="button"
              onClick={assignSelection}
              disabled={!assignTo || assigning}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-4 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
            >
              <Briefcase className="h-4 w-4" /> {assigning ? "Attribution…" : "Attribuer"}
            </button>
            {selection.size === 2 && (
              <button type="button" onClick={openMerge} className="min-h-11 rounded-lg border border-amber-300 bg-white px-4 text-sm font-semibold text-amber-800 hover:bg-amber-50">
                Fusionner les 2 fiches…
              </button>
            )}
            <button type="button" onClick={() => setSelection(new Set())} className="min-h-11 rounded-lg border border-adm-field bg-white px-4 text-sm font-semibold text-adm-ink/85 hover:bg-adm-head">
              Désélectionner
            </button>
          </div>
        </div>
      )}

      {merging && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={(e) => { if (e.target === e.currentTarget && !assigning) setMerging(null) }}>
          <div className="w-full rounded-t-2xl bg-white p-4 shadow-xl sm:max-w-lg sm:rounded-tile sm:p-6">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-adm-ink">Fusionner deux fiches</h2>
                <p className="text-sm text-adm-muted">Choisissez la fiche à garder. L&apos;autre est supprimée après avoir transmis ses devis, factures, contrats et les informations qui manquent à la première.</p>
              </div>
              <button type="button" onClick={() => setMerging(null)} aria-label="Fermer" className="rounded-lg p-2 text-adm-muted/70 hover:bg-adm-head"><X className="h-5 w-5" /></button>
            </div>
            <div className="space-y-2">
              {merging.map((c) => (
                <label key={c.id} className={`flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border p-3 ${keepId === c.id ? "border-primary bg-adm-soft" : "border-adm-line"}`}>
                  <input type="radio" name="garder" checked={keepId === c.id} onChange={() => setKeepId(c.id)} className="mt-1 h-5 w-5 accent-primary" />
                  <span className="text-sm text-adm-ink/85">
                    <span className="block font-semibold text-adm-ink">{displayName(c)} {keepId === c.id ? "— gardée" : "— supprimée"}</span>
                    {[c.phone, c.email, c.city, c.commercial ? `commercial : ${c.commercial.name || c.commercial.email}` : "sans commercial"].filter(Boolean).join(" · ")}
                    <span className="block text-xs text-adm-muted">créée le {new Date(c.createdAt).toLocaleDateString("fr-FR")}</span>
                  </span>
                </label>
              ))}
            </div>
            {merging[0].type !== merging[1].type && <p className="mt-3 text-sm text-red-700">Un client B2B et un client B2C ne se fusionnent pas.</p>}
            {mergeError && <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{mergeError}</p>}
            <p className="mt-3 text-sm font-medium text-amber-800">Cette opération ne peut pas être annulée.</p>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setMerging(null)} disabled={assigning} className="min-h-11 rounded-lg border border-adm-field bg-white px-4 text-sm font-semibold text-adm-ink/85 hover:bg-adm-head">Annuler</button>
              <button type="button" onClick={confirmMerge} disabled={assigning || merging[0].type !== merging[1].type} className="min-h-11 rounded-lg bg-amber-600 px-5 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50">
                {assigning ? "Fusion…" : "Fusionner"}
              </button>
            </div>
          </div>
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/50 p-3 sm:p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-white rounded-tile shadow-xl my-4">
            <div className="flex items-center justify-between border-b border-adm-line px-4 sm:px-6 py-4">
              <h2 className="text-base sm:text-lg font-semibold text-adm-ink">
                {editing ? "Modifier le client" : "Nouveau client"}
              </h2>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-adm-head text-adm-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="px-4 sm:px-6 py-4 space-y-4 max-h-[70vh] overflow-y-auto">
              {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-sm px-3 py-2 rounded-lg">
                  {error}
                </div>
              )}

              <div>
                <label className={labelCls}>Type de client</label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, type: "B2C" })}
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium transition-colors ${
                      form.type === "B2C"
                        ? "border-primary bg-adm-soft text-adm-accent"
                        : "border-adm-field text-adm-muted hover:bg-adm-head"
                    }`}
                  >
                    <UserIcon className="h-4 w-4" /> B2C (particulier)
                  </button>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, type: "B2B" })}
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border text-sm font-medium transition-colors ${
                      form.type === "B2B"
                        ? "border-primary bg-adm-soft text-adm-accent"
                        : "border-adm-field text-adm-muted hover:bg-adm-head"
                    }`}
                  >
                    <Building2 className="h-4 w-4" /> B2B (entreprise)
                  </button>
                </div>
              </div>

              {form.type === "B2B" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label className={labelCls}>Raison sociale *</label>
                    <input
                      className={inputCls}
                      value={form.companyName}
                      onChange={(e) =>
                        setForm({ ...form, companyName: e.target.value })
                      }
                      placeholder="Ex: Hôtel Émeraude"
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Enseigne</label>
                    <input
                      className={inputCls}
                      value={form.tradeName}
                      onChange={(e) =>
                        setForm({ ...form, tradeName: e.target.value })
                      }
                      placeholder="Nom commercial"
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Contact principal</label>
                    <input
                      className={inputCls}
                      value={form.contactName}
                      onChange={(e) =>
                        setForm({ ...form, contactName: e.target.value })
                      }
                      placeholder="Nom du contact"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className={labelCls}>NIF / Identifiant fiscal</label>
                    <input
                      className={inputCls}
                      value={form.taxId}
                      onChange={(e) => setForm({ ...form, taxId: e.target.value })}
                      placeholder="Ex: CG-ABC-12-3456"
                    />
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className={labelCls}>Prénom *</label>
                    <input
                      className={inputCls}
                      value={form.firstName}
                      onChange={(e) =>
                        setForm({ ...form, firstName: e.target.value })
                      }
                      placeholder="Prénom"
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Nom *</label>
                    <input
                      className={inputCls}
                      value={form.lastName}
                      onChange={(e) =>
                        setForm({ ...form, lastName: e.target.value })
                      }
                      placeholder="Nom"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className={labelCls}>Email</label>
                  <input
                    type="email"
                    className={inputCls}
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    placeholder="email@exemple.cg"
                  />
                </div>
                <div>
                  <label className={labelCls}>Téléphone</label>
                  <input
                    className={inputCls}
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="+242 05 00 00 00"
                  />
                </div>
                <div>
                  <label className={labelCls}>Ville</label>
                  <input
                    className={inputCls}
                    value={form.city}
                    onChange={(e) => setForm({ ...form, city: e.target.value })}
                    placeholder="Brazzaville"
                  />
                </div>
                <div>
                  <label className={labelCls}>Commercial</label>
                  {/* le commercial attitré est choisi par l'administrateur ou le responsable commercial */}
                  <select
                    className={inputCls}
                    value={form.commercialId}
                    disabled={!canAssign}
                    onChange={(e) =>
                      setForm({ ...form, commercialId: e.target.value })
                    }
                  >
                    <option value="">Non assigné</option>
                    {commerciaux.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name || c.email}
                        {c.role === "COMMERCIAL" ? " (Commercial)" : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Adresse</label>
                  <input
                    className={inputCls}
                    value={form.address}
                    onChange={(e) =>
                      setForm({ ...form, address: e.target.value })
                    }
                    placeholder="Adresse complète"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Notes</label>
                  <textarea
                    className={inputCls}
                    rows={3}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    placeholder="Informations complémentaires..."
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-sm text-adm-ink/85">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) =>
                    setForm({ ...form, isActive: e.target.checked })
                  }
                  className="h-4 w-4 rounded border-adm-field text-adm-accent focus:ring-adm-accent/30"
                />
                Client actif
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-adm-line px-4 sm:px-6 py-4">
              <button
                onClick={() => setModalOpen(false)}
                className="px-4 py-2.5 text-sm font-medium text-adm-muted hover:bg-adm-head rounded-lg"
              >
                Annuler
              </button>
              <button
                onClick={save}
                disabled={saving}
                className="inline-flex items-center justify-center gap-2 bg-linear-to-r from-adm-accent to-adm-deep text-primary-foreground px-5 py-2.5 rounded-lg text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-60"
              >
                {saving && <Loader2 className="h-4 w-4 animate-spin" />}
                {editing ? "Enregistrer" : "Créer"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
