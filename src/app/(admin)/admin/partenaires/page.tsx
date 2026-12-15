"use client"
import { useState, useEffect, useCallback, useMemo } from "react"
import { useSession } from "next-auth/react"
import { hasPermission } from "@/lib/permissions"
import { Handshake, Plus, Search, Trash2, X, Loader2, Power, PowerOff, Save } from "lucide-react"

interface PartnerClient {
  id: string
  name: string
  type: "B2B" | "B2C" | string
  companyName: string | null
  tradeName: string | null
  contactName: string | null
  firstName: string | null
  lastName: string | null
  phone: string | null
  email: string | null
  address: string | null
  notes: string | null
  category: string | null
  isActive: boolean
  isPartner: boolean
  discountPercent: number
}

const inputCls =
  "w-full px-3 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
const labelCls = "block text-xs font-medium text-adm-muted mb-1"
const btnPrimary =
  "inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-linear-to-r from-adm-accent to-adm-deep rounded-lg hover:bg-linear-to-r from-adm-accent to-adm-deep disabled:opacity-50"
const btnSecondary =
  "inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-adm-ink/85 bg-white border border-adm-field rounded-lg hover:bg-adm-head disabled:opacity-50"
const btnDanger =
  "inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2 text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-50"

const emptyForm = {
  name: "",
  companyName: "",
  tradeName: "",
  contactName: "",
  firstName: "",
  lastName: "",
  phone: "",
  email: "",
  address: "",
  notes: "",
  type: "B2C" as "B2B" | "B2C",
  discountPercent: "0",
}

export default function PartenairesPage() {
  const { data: session } = useSession()
  const canEdit = hasPermission(session?.user, ["partenaires"], "edit")
  const canCreate = hasPermission(session?.user, ["partenaires"], "create")
  const canDelete = hasPermission(session?.user, ["partenaires"], "delete")

  const [partners, setPartners] = useState<PartnerClient[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState("")
  const [activeFilter, setActiveFilter] = useState<"all" | "active" | "inactive">("all")
  const [typeFilter, setTypeFilter] = useState<"all" | "B2B" | "B2C" | "PARTNER">("all")
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [selected, setSelected] = useState<PartnerClient | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [showCreate, setShowCreate] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [toast, setToast] = useState("")

  const loadPartners = useCallback(async () => {
    try {
      const res = await fetch("/api/partenaires?scope=all")
      if (!res.ok) {
        setError("Impossible de charger les partenaires.")
        return
      }
      setPartners(await res.json())
    } catch {
      setError("Impossible de charger les partenaires.")
    }
  }, [])

  useEffect(() => {
    const init = async () => {
      setLoading(true)
      await loadPartners()
      setLoading(false)
    }
    void init()
  }, [loadPartners])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(""), 3000)
    return () => clearTimeout(t)
  }, [toast])

  const loadDetail = useCallback(async (id: string) => {
    try {
      const res = await fetch(`/api/partenaires/${id}`)
      if (!res.ok) {
        setSelected(null)
        setError("Partenaire introuvable.")
        return
      }
      const p: PartnerClient = await res.json()
      setSelected(p)
      setSelectedId(id)
      setForm({
        name: p.name ?? "",
        companyName: p.companyName ?? "",
        tradeName: p.tradeName ?? "",
        contactName: p.contactName ?? "",
        firstName: p.firstName ?? "",
        lastName: p.lastName ?? "",
        phone: p.phone ?? "",
        email: p.email ?? "",
        address: p.address ?? "",
        notes: p.notes ?? "",
        type: p.type === "B2B" ? "B2B" : "B2C",
        discountPercent: String(p.discountPercent ?? 0),
      })
      setError("")
    } catch {
      setError("Impossible de charger le partenaire.")
    }
  }, [])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    return partners.filter((p) => {
      if (activeFilter === "active" && !p.isActive) return false
      if (activeFilter === "inactive" && p.isActive) return false
      if (typeFilter === "PARTNER" && !p.isPartner) return false
      if (typeFilter !== "all" && typeFilter !== "PARTNER" && p.type !== typeFilter) return false
      if (!q) return true
      const hay = [p.name, p.companyName, p.tradeName, p.contactName, p.firstName, p.lastName, p.phone, p.email]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
      return hay.includes(q)
    })
  }, [partners, search, activeFilter, typeFilter])

  async function createPartner() {
    setSaving(true)
    setError("")
    try {
      const isB2B = form.type === "B2B"
      const res = await fetch("/api/partenaires", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: form.type,
          name: form.name || form.companyName || [form.firstName, form.lastName].filter(Boolean).join(" "),
          companyName: (isB2B ? form.companyName || form.name : form.companyName) || undefined,
          tradeName: form.tradeName || undefined,
          contactName: form.contactName || undefined,
          firstName: !isB2B ? form.firstName || undefined : undefined,
          lastName: !isB2B ? form.lastName || undefined : undefined,
          phone: form.phone || undefined,
          email: form.email || undefined,
          address: form.address || undefined,
          notes: form.notes || undefined,
          discountPercent: Number(form.discountPercent) || 0,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? "Erreur lors de la création.")
        return
      }
      setShowCreate(false)
      setForm(emptyForm)
      await loadPartners()
      await loadDetail(data.id)
      setToast("Client partenaire créé.")
    } catch {
      setError("Erreur réseau.")
    } finally {
      setSaving(false)
    }
  }

  async function saveInfo() {
    if (!selected) return
    setSaving(true)
    setError("")
    try {
      const isB2B = form.type === "B2B"
      const res = await fetch(`/api/partenaires/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: form.type,
          name: form.name || form.companyName || [form.firstName, form.lastName].filter(Boolean).join(" "),
          companyName: (isB2B ? form.companyName || form.name : form.companyName) || null,
          tradeName: form.tradeName || null,
          contactName: form.contactName || null,
          firstName: !isB2B ? form.firstName || null : null,
          lastName: !isB2B ? form.lastName || null : null,
          phone: form.phone || null,
          email: form.email || null,
          address: form.address || null,
          notes: form.notes || null,
          discountPercent: Number(form.discountPercent) || 0,
        }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? "Erreur lors de l'enregistrement.")
        return
      }
      await loadPartners()
      await loadDetail(selected.id)
      setToast("Fiche mise à jour.")
    } catch {
      setError("Erreur réseau.")
    } finally {
      setSaving(false)
    }
  }

  async function toggleActive() {
    if (!selected) return
    setSaving(true)
    try {
      const res = await fetch(`/api/partenaires/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !selected.isActive }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setError(data?.error ?? "Erreur.")
        return
      }
      await loadPartners()
      await loadDetail(selected.id)
      setToast(selected.isActive ? "Partenaire désactivé." : "Partenaire réactivé.")
    } catch {
      setError("Erreur réseau.")
    } finally {
      setSaving(false)
    }
  }

  async function promotePartner() {
    if (!selected) return
    setSaving(true)
    setError("")
    try {
      const res = await fetch(`/api/partenaires/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPartner: true }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => null)
        setError(data?.error ?? "Erreur.")
        return
      }
      await loadPartners()
      await loadDetail(selected.id)
      setToast("Statut partenaire activé.")
    } catch {
      setError("Erreur réseau.")
    } finally {
      setSaving(false)
    }
  }

  async function removePartner() {
    if (!selected) return
    if (!window.confirm(`Retirer le statut partenaire de « ${selected.name} » ?`)) return
    setSaving(true)
    try {
      const res = await fetch(`/api/partenaires/${selected.id}`, { method: "DELETE" })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError(data?.error ?? "Suppression refusée.")
        return
      }
      setSelected(null)
      setSelectedId(null)
      setForm(emptyForm)
      await loadPartners()
      setToast("Statut partenaire retiré.")
    } catch {
      setError("Erreur réseau.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold text-adm-ink flex items-center gap-2">
          <Handshake className="h-5 w-5 text-adm-accent" /> Partenaires
        </h1>
        {canCreate && (
          <button onClick={() => { setForm(emptyForm); setShowCreate(true) }} className={btnPrimary}>
            <Plus className="h-4 w-4" /> Nouveau partenaire
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 flex items-start justify-between gap-2">
          <span>{error}</span>
          <button onClick={() => setError("")} aria-label="Fermer" className="p-1 min-h-[44px] min-w-[44px] -my-2">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {toast && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{toast}</div>}

      {showCreate && (
        <div className="rounded-tile border border-adm-line bg-adm-tile p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-adm-ink">Nouveau client partenaire</h2>
            <button onClick={() => setShowCreate(false)} className="p-2 min-h-[44px] min-w-[44px]" aria-label="Annuler">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={labelCls}>Type</label>
              <select className={inputCls} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as "B2B" | "B2C" })}>
                <option value="B2C">B2C (particulier)</option>
                <option value="B2B">B2B (entreprise)</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Nom affiché *</label>
              <input className={inputCls} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={form.type === "B2B" ? "Raison sociale" : "Nom / prénom"} />
            </div>
            {form.type === "B2B" ? (
              <>
                <div>
                  <label className={labelCls}>Raison sociale</label>
                  <input className={inputCls} value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} />
                </div>
                <div>
                  <label className={labelCls}>Enseigne</label>
                  <input className={inputCls} value={form.tradeName} onChange={(e) => setForm({ ...form, tradeName: e.target.value })} />
                </div>
                <div>
                  <label className={labelCls}>Contact</label>
                  <input className={inputCls} value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className={labelCls}>Prénom</label>
                  <input className={inputCls} value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
                </div>
                <div>
                  <label className={labelCls}>Nom</label>
                  <input className={inputCls} value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
                </div>
              </>
            )}
            <div>
              <label className={labelCls}>Téléphone</label>
              <input className={inputCls} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            <div>
              <label className={labelCls}>Email</label>
              <input className={inputCls} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </div>
            <div className="sm:col-span-2">
              <label className={labelCls}>Adresse</label>
              <input className={inputCls} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </div>
            <div>
              <label className={labelCls}>Remise (%)</label>
              <input className={inputCls} type="number" min={0} max={100} value={form.discountPercent} onChange={(e) => setForm({ ...form, discountPercent: e.target.value })} />
            </div>
            <div className="sm:col-span-3">
              <label className={labelCls}>Notes</label>
              <input className={inputCls} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
          </div>
          <button onClick={createPartner} disabled={saving || (!form.name.trim() && !form.companyName.trim() && !form.firstName.trim() && !form.lastName.trim())} className={btnPrimary}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Créer le partenaire
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70" />
          <input
            className={inputCls + " pl-9"}
            placeholder="Rechercher (nom, société, téléphone)…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="flex rounded-lg border border-adm-field overflow-hidden">
          {([["all", "Tous"], ["active", "Actifs"], ["inactive", "Inactifs"]] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setActiveFilter(key)}
              className={"min-h-[44px] px-4 text-sm font-medium " + (activeFilter === key ? "bg-linear-to-r from-adm-accent to-adm-deep text-white" : "bg-white text-adm-muted")}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex rounded-lg border border-adm-field overflow-hidden">
          {([["all", "Tous"], ["B2B", "B2B"], ["B2C", "B2C"], ["PARTNER", "Partenaires"]] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTypeFilter(key)}
              className={"min-h-[44px] px-4 text-sm font-medium " + (typeFilter === key ? "bg-linear-to-r from-adm-accent to-adm-deep text-white" : "bg-white text-adm-muted")}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-tile border border-adm-line bg-adm-tile divide-y divide-adm-line max-h-[70vh] overflow-y-auto">
          {loading ? (
            <div className="p-6 flex items-center gap-2 text-sm text-adm-muted">
              <Loader2 className="h-4 w-4 animate-spin" /> Chargement…
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6 text-sm text-adm-muted">Aucun client (B2B ou partenaire).</div>
          ) : (
            filtered.map((p) => (
              <button
                key={p.id}
                onClick={() => void loadDetail(p.id)}
                className={"w-full text-left px-4 py-3 min-h-[56px] flex items-center justify-between gap-2 " + (selectedId === p.id ? "bg-adm-soft" : "hover:bg-adm-head")}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-adm-ink truncate">{p.name}</span>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${p.type === "B2B" ? "bg-blue-100 text-blue-700" : "bg-emerald-100 text-emerald-700"}`}>
                      {p.type}
                    </span>
                    {p.isPartner && (
                      <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold bg-amber-100 text-amber-700">Partenaire</span>
                    )}
                  </div>
                  <div className="text-xs text-adm-muted truncate">
                    {[p.companyName && p.companyName !== p.name ? p.companyName : null, p.phone, p.isPartner ? `Remise ${p.discountPercent}%` : null].filter(Boolean).join(" · ") || "—"}
                  </div>
                </div>
                <span className={"shrink-0 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium " + (p.isActive ? "bg-green-100 text-green-700" : "bg-adm-head text-adm-muted")}>
                  {p.isActive ? "Actif" : "Inactif"}
                </span>
              </button>
            ))
          )}
        </div>

        <div className="rounded-tile border border-adm-line bg-adm-tile p-4">
          {!selected ? (
            <div className="text-sm text-adm-muted py-8 text-center">Sélectionnez un client pour afficher sa fiche.</div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${form.type === "B2B" ? "bg-blue-100 text-blue-700" : "bg-emerald-100 text-emerald-700"}`}>{form.type}</span>
                {selected.isPartner && (
                  <span className="rounded-full px-2 py-0.5 text-xs font-semibold bg-amber-100 text-amber-700">Partenaire</span>
                )}
                <span className="text-xs text-adm-muted">Client unifié (remise &amp; prix spéciaux via ClientPrice)</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Type</label>
                  <select className={inputCls} disabled={!canEdit} value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as "B2B" | "B2C" })}>
                    <option value="B2C">B2C</option>
                    <option value="B2B">B2B</option>
                  </select>
                </div>
                <div>
                  <label className={labelCls}>Nom affiché</label>
                  <input className={inputCls} disabled={!canEdit} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
                </div>
                {form.type === "B2B" ? (
                  <>
                    <div>
                      <label className={labelCls}>Raison sociale</label>
                      <input className={inputCls} disabled={!canEdit} value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} />
                    </div>
                    <div>
                      <label className={labelCls}>Enseigne</label>
                      <input className={inputCls} disabled={!canEdit} value={form.tradeName} onChange={(e) => setForm({ ...form, tradeName: e.target.value })} />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={labelCls}>Contact</label>
                      <input className={inputCls} disabled={!canEdit} value={form.contactName} onChange={(e) => setForm({ ...form, contactName: e.target.value })} />
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className={labelCls}>Prénom</label>
                      <input className={inputCls} disabled={!canEdit} value={form.firstName} onChange={(e) => setForm({ ...form, firstName: e.target.value })} />
                    </div>
                    <div>
                      <label className={labelCls}>Nom</label>
                      <input className={inputCls} disabled={!canEdit} value={form.lastName} onChange={(e) => setForm({ ...form, lastName: e.target.value })} />
                    </div>
                  </>
                )}
                <div>
                  <label className={labelCls}>Téléphone</label>
                  <input className={inputCls} disabled={!canEdit} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
                </div>
                <div>
                  <label className={labelCls}>Email</label>
                  <input className={inputCls} disabled={!canEdit} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Adresse</label>
                  <input className={inputCls} disabled={!canEdit} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelCls}>Notes</label>
                  <textarea className={inputCls} disabled={!canEdit} rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                </div>
              </div>
              {canEdit && (
                <button onClick={saveInfo} disabled={saving || (!form.name.trim() && !form.companyName.trim() && !form.firstName.trim() && !form.lastName.trim())} className={btnPrimary}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />} Enregistrer la fiche
                </button>
              )}

              <div>
                <h3 className="text-sm font-semibold text-adm-ink mb-2">Remise partenaire</h3>
                <p className="text-xs text-adm-muted mb-2">
                  Pourcentage appliqué aux prix publics (arrondi au multiple de 25 FCFA), sauf tarif préférentiel produit (ClientPrice) défini depuis l&apos;onglet Partenaires de la page Vente.
                </p>
                <div className="max-w-[160px]">
                  <label className={labelCls}>Remise (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step={1}
                    disabled={!canEdit}
                    className={inputCls}
                    value={form.discountPercent}
                    onChange={(e) => setForm({ ...form, discountPercent: e.target.value })}
                  />
                </div>
              </div>

              {canEdit && (
                <div className="flex flex-wrap gap-2 border-t border-adm-line pt-3">
                  <button onClick={toggleActive} disabled={saving} className={btnSecondary}>
                    {selected.isActive ? <PowerOff className="h-4 w-4" /> : <Power className="h-4 w-4" />}
                    {selected.isActive ? "Désactiver" : "Réactiver"}
                  </button>
                  {!selected.isPartner && (
                    <button onClick={promotePartner} disabled={saving} className={btnSecondary}>
                      <Handshake className="h-4 w-4" /> Activer le statut partenaire
                    </button>
                  )}
                  {canDelete && selected.isPartner && (
                    <button onClick={removePartner} disabled={saving} className={btnDanger}>
                      <Trash2 className="h-4 w-4" /> Retirer le statut partenaire
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
