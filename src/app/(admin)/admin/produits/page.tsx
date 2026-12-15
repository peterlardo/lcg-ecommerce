"use client"

import { useState, useEffect } from "react"
import Image from "next/image"
import { Package, Plus, Edit, Trash2, Search, Filter, ChevronDown, X, DollarSign, RefreshCw, Check } from "lucide-react"
import { formatPrice } from "@/lib/utils"
import { categories } from "@/data/products"
import type { Product } from "@/data/products"

// id : variante existante (édition) — permet de renommer un format sans perdre stock et historique.
const emptyVariant: { id?: string; format: string; price: number; unit: string; stock: number } = { format: "", price: 0, unit: "", stock: 0 }

interface UnlocatedRow { variantId: string; productName: string; format: string; unlocated: number }

async function errorOf(res: Response): Promise<string> {
  const data = await res.json().catch(() => null)
  return data?.error || "Erreur lors de l'enregistrement"
}

export default function ProduitsPage() {
  const [products, setProducts] = useState<Product[]>([])
  const [search, setSearch] = useState("")
  const [selectedCategory, setSelectedCategory] = useState("all")
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all")
  const [showModal, setShowModal] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [form, setForm] = useState({
    name: "",
    subtitle: "",
    description: "",
    image: "",
    categoryId: "",
    categorySlug: "",
    categoryName: "",
    isFeatured: false,
    isActive: true,
    badge: "",
    variants: [{ ...emptyVariant }],
  })
  const [loading, setLoading] = useState(true)
  const [activeTab, setActiveTab] = useState<"catalogue" | "prix">("catalogue")
  const [priceEdits, setPriceEdits] = useState<Record<string, number>>({})
  const [priceSaving, setPriceSaving] = useState(false)
  const [priceSaved, setPriceSaved] = useState(false)
  const [formError, setFormError] = useState("")
  const [saving, setSaving] = useState(false)
  const [toggling, setToggling] = useState(false)
  const [notice, setNotice] = useState("")
  // Stock global sans point de vente : il existe mais la caisse ne le voit pas.
  const [unlocated, setUnlocated] = useState<UnlocatedRow[]>([])
  const [placing, setPlacing] = useState("")

  const fetchUnlocated = async () => {
    try {
      const res = await fetch("/api/lots/coherence")
      if (!res.ok) return
      const data = await res.json()
      setUnlocated((data.rows ?? []).filter((r: UnlocatedRow) => r.unlocated > 0))
    } catch {}
  }

  const placeAtComptoir = async (row: UnlocatedRow) => {
    setPlacing(row.variantId)
    try {
      const res = await fetch("/api/stock/hors-point-de-vente", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variantId: row.variantId, action: "placer" }),
      })
      if (!res.ok) return setNotice(await errorOf(res))
      const data = await res.json()
      setNotice(`${data.placed} unité(s) de « ${row.productName} · ${row.format} » placée(s) au ${data.pointOfSale} : vendables en caisse.`)
      await fetchUnlocated()
    } catch {
      setNotice("Connexion impossible, réessayez")
    } finally {
      setPlacing("")
    }
  }

  const fetchProducts = async () => {
    void fetchUnlocated()
    try {
      const res = await fetch("/api/produits?all=1")
      if (res.ok) {
        const data = await res.json()
        setProducts(data)
        const edits: Record<string, number> = {}
        for (const p of data) {
          for (const v of p.variants) {
            edits[v.id] = v.price
          }
        }
        setPriceEdits(edits)
      }
    } catch (err) {
      console.error("Erreur:", err)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      try {
        const res = await fetch("/api/produits?all=1", { signal: controller.signal })
        if (res.ok) {
          const data = await res.json()
          if (controller.signal.aborted) return
          setProducts(data)
          const edits: Record<string, number> = {}
          for (const p of data) {
            for (const v of p.variants) {
              edits[v.id] = v.price
            }
          }
          setPriceEdits(edits)
        }
      } catch (err) {
        if (!controller.signal.aborted) console.error("Erreur:", err)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    const initUnlocated = async () => {
      try {
        const res = await fetch("/api/lots/coherence", { signal: controller.signal })
        if (!res.ok) return
        const data = await res.json()
        if (!controller.signal.aborted) setUnlocated((data.rows ?? []).filter((r: UnlocatedRow) => r.unlocated > 0))
      } catch {}
    }
    void init()
    void initUnlocated()
    return () => controller.abort()
  }, [])

  const handlePriceSync = async () => {
    setPriceSaving(true)
    try {
      const prices = Object.entries(priceEdits).map(([variantId, price]) => ({ variantId, price }))
      const res = await fetch("/api/produits/sync-prices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prices }),
      })
      if (res.ok) {
        setPriceSaved(true)
        await fetchProducts()
        setTimeout(() => setPriceSaved(false), 2000)
      } else {
        setNotice(await errorOf(res))
      }
    } catch (err) {
      console.error("Erreur sync:", err)
    } finally {
      setPriceSaving(false)
    }
  }

  const getMinPrice = (variants: { price: number }[]) =>
    Math.min(...variants.map((v) => v.price))
  const getMaxPrice = (variants: { price: number }[]) =>
    Math.max(...variants.map((v) => v.price))
  const getTotalStock = (variants: { stock: number }[]) =>
    variants.reduce((sum, v) => sum + v.stock, 0)

  const openCreate = () => {
    setEditingId(null)
    setForm({
      name: "",
      subtitle: "",
      description: "",
      image: "",
      categoryId: "",
      categorySlug: "",
      categoryName: "",
      isFeatured: false,
      isActive: true,
      badge: "",
      variants: [{ ...emptyVariant }],
    })
    setFormError("")
    setShowModal(true)
  }

  const openEdit = (product: Product) => {
    setEditingId(product.id)
    setFormError("")
    setForm({
      name: product.name,
      subtitle: product.subtitle || "",
      description: product.description || "",
      image: product.image || "",
      categoryId: product.categoryId || "",
      categorySlug: product.categorySlug || "",
      categoryName: product.categoryName || "",
      isFeatured: product.isFeatured,
      isActive: product.isActive,
      badge: product.badge || "",
      variants: product.variants.map((v) => ({
        id: v.id,
        format: v.format,
        price: v.price,
        unit: v.unit || "",
        stock: v.stock,
      })),
    })
    setShowModal(true)
  }

  const handleCategoryChange = (catSlug: string) => {
    const cat = categories.find((c) => c.slug === catSlug)
    setForm({
      ...form,
      categorySlug: catSlug,
      categoryId: cat?.id || "",
      categoryName: cat?.name || "",
    })
  }

  const addVariant = () => {
    setForm({ ...form, variants: [...form.variants, { ...emptyVariant }] })
  }

  const removeVariant = (index: number) => {
    if (form.variants.length <= 1) return
    setForm({ ...form, variants: form.variants.filter((_, i) => i !== index) })
  }

  const updateVariant = (index: number, field: "format" | "price" | "unit" | "stock", value: string | number) => {
    setForm((prev) => {
      const variants = prev.variants.map((v, i) => {
        if (i !== index) return v
        if (field === "format") return { ...v, format: String(value) }
        if (field === "price") return { ...v, price: Number(value) }
        if (field === "stock") return { ...v, stock: Number(value) }
        return { ...v, unit: String(value) }
      })
      return { ...prev, variants }
    })
  }

  const handleSave = async () => {
    if (!form.name.trim()) return setFormError("Le nom du produit est requis")
    if (form.variants.some((v) => !v.format.trim())) return setFormError("Chaque variante doit avoir un format")
    setFormError("")
    setSaving(true)
    try {
      const payload = editingId
        ? {
            ...form,
            // Le stock se gère dans Stock : en édition on n'envoie pas de stock.
            variants: form.variants.map((v) => ({ id: v.id, format: v.format, price: v.price, unit: v.unit })),
          }
        : form
      const res = await fetch(editingId ? `/api/produits/${editingId}` : "/api/produits", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      })
      if (!res.ok) return setFormError(await errorOf(res))
      await fetchProducts()
      setShowModal(false)
    } catch (err) {
      console.error("Erreur:", err)
      setFormError("Connexion impossible, réessayez")
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async (id: string, name: string) => {
    if (!window.confirm(`Supprimer "${name}" ?`)) return
    try {
      const res = await fetch(`/api/produits/${id}`, { method: "DELETE" })
      if (!res.ok) return setNotice(await errorOf(res))
      const data = await res.json()
      setNotice(
        data.result === "archived"
          ? `« ${name} » a déjà été vendu ou stocké : il ne peut pas être supprimé. Il a été masqué du site (statut Inactif).`
          : `« ${name} » a été supprimé.`
      )
      await fetchProducts()
    } catch (err) {
      console.error("Erreur:", err)
      setNotice("Connexion impossible, réessayez")
    }
  }

  // Activer / désactiver tout de suite, sans toucher au reste de la fiche.
  const setActive = async (id: string, name: string, isActive: boolean) => {
    setToggling(true)
    setFormError("")
    try {
      const res = await fetch(`/api/produits/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive }),
      })
      if (!res.ok) {
        const message = await errorOf(res)
        return showModal ? setFormError(message) : setNotice(message)
      }
      if (editingId === id) setForm((prev) => ({ ...prev, isActive }))
      setNotice(
        isActive
          ? `« ${name} » est actif : visible sur le site, en caisse (Ventes) et dans les devis.`
          : `« ${name} » est désactivé : masqué du site, de la caisse et des devis.`
      )
      await fetchProducts()
    } catch (err) {
      console.error("Erreur:", err)
      setFormError("Connexion impossible, réessayez")
    } finally {
      setToggling(false)
    }
  }

  const filtered = products.filter((p) => {
    const matchesSearch = p.name.toLowerCase().includes(search.toLowerCase())
    const matchesCategory =
      selectedCategory === "all" || p.categorySlug === selectedCategory
    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "active" && p.isActive) ||
      (statusFilter === "inactive" && !p.isActive)
    return matchesSearch && matchesCategory && matchesStatus
  })

  return (
    <div className="space-y-4 sm:space-y-6">
      {notice && (
        <div role="status" className="flex items-start justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>{notice}</span>
          <button onClick={() => setNotice("")} aria-label="Fermer" className="shrink-0 text-amber-700 hover:text-amber-900">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {unlocated.length > 0 && (
        <div className="rounded-tile border border-amber-200 bg-amber-50 p-3 sm:p-4">
          <p className="text-sm font-semibold text-amber-900">Stock invisible en caisse</p>
          <p className="mt-0.5 text-sm text-amber-800">Ce stock n&apos;est dans aucun point de vente : la caisse ne l&apos;affiche pas. Placez-le au Comptoir LCG pour le vendre.</p>
          <ul className="mt-3 divide-y divide-amber-200">
            {unlocated.map((row) => (
              <li key={row.variantId} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
                <span className="text-sm text-amber-900">
                  <span className="font-semibold">{row.productName}</span> · {row.format} : <span className="font-semibold">{row.unlocated}</span> unité(s)
                </span>
                <button onClick={() => placeAtComptoir(row)} disabled={placing !== ""}
                  className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-green-600 px-4 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50">
                  <Check className="h-4 w-4" /> {placing === row.variantId ? "Placement…" : "Placer au Comptoir LCG"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <h1 className="text-xl sm:text-2xl font-bold text-adm-ink">Produits</h1>
        <div className="flex flex-1 sm:flex-none gap-2">
          <button
            onClick={() => setActiveTab("catalogue")}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeTab === "catalogue" ? "bg-linear-to-r from-adm-accent to-adm-deep text-white" : "bg-white text-adm-ink/85 border border-adm-field hover:bg-adm-head"
            }`}
          >
            <Package className="h-4 w-4" />
            Catalogue
          </button>
          <button
            onClick={() => setActiveTab("prix")}
            className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
              activeTab === "prix" ? "bg-linear-to-r from-adm-accent to-adm-deep text-white" : "bg-white text-adm-ink/85 border border-adm-field hover:bg-adm-head"
            }`}
          >
            <DollarSign className="h-4 w-4" />
            <span className="hidden sm:inline">Synchroniser les prix</span>
            <span className="sm:hidden">Prix</span>
          </button>
          {activeTab === "catalogue" && (
            <button
              onClick={openCreate}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 bg-linear-to-r from-adm-accent to-adm-deep text-white text-sm font-medium rounded-lg hover:opacity-90 transition-colors"
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Ajouter un produit</span>
              <span className="sm:hidden">Ajouter</span>
            </button>
          )}
        </div>
      </div>

      {activeTab === "prix" ? (
        <div className="bg-adm-tile rounded-tile border border-adm-line overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 px-3 sm:px-4 py-2.5 sm:py-3 bg-adm-head border-b border-adm-line">
            <p className="text-xs sm:text-sm text-adm-muted">
              <span className="font-semibold text-adm-ink">{Object.keys(priceEdits).length}</span> variantes — Modifiez les prix puis cliquez « Synchroniser »
            </p>
            <button
              onClick={handlePriceSync}
              disabled={priceSaving}
              className={`inline-flex items-center justify-center gap-2 px-3 sm:px-4 py-2 text-sm font-medium rounded-lg transition-colors ${
                priceSaved
                  ? "bg-green-100 text-green-700 border border-green-300"
                  : "bg-linear-to-r from-adm-accent to-adm-deep text-white hover:opacity-90"
              } disabled:opacity-60`}
            >
              {priceSaved ? (
                <><Check className="h-4 w-4" /> Sauvegardé !</>
              ) : priceSaving ? (
                <><RefreshCw className="h-4 w-4 animate-spin" /> Enregistrement...</>
              ) : (
                <><RefreshCw className="h-4 w-4" /> Synchroniser les prix</>
              )}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[500px]">
              <thead>
                <tr className="border-b border-adm-line bg-adm-head">
                  <th className="text-left px-3 sm:px-4 py-2.5 sm:py-3 text-xs font-semibold text-adm-muted uppercase tracking-wider">Produit</th>
                  <th className="text-left px-3 sm:px-4 py-2.5 sm:py-3 text-xs font-semibold text-adm-muted uppercase tracking-wider">Format</th>
                  <th className="text-right px-3 sm:px-4 py-2.5 sm:py-3 text-xs font-semibold text-adm-muted uppercase tracking-wider">Prix actuel</th>
                  <th className="text-right px-3 sm:px-4 py-2.5 sm:py-3 text-xs font-semibold text-adm-muted uppercase tracking-wider">Nouveau prix (FCFA)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-adm-line">
                {products.filter((p) => {
                  const matchSearch = p.name.toLowerCase().includes(search.toLowerCase())
                  const matchCat = selectedCategory === "all" || p.categorySlug === selectedCategory
                  return matchSearch && matchCat
                }).map((product) =>
                  product.variants.map((v) => {
                    const changed = priceEdits[v.id] !== undefined && priceEdits[v.id] !== v.price
                    return (
                      <tr key={v.id} className={`hover:bg-adm-head transition-colors ${changed ? "bg-blue-50/40" : ""}`}>
                        <td className="px-3 sm:px-4 py-2 sm:py-2.5">
                          <span className="text-sm font-medium text-adm-ink">{product.name}</span>
                        </td>
                        <td className="px-3 sm:px-4 py-2 sm:py-2.5">
                          <span className="text-sm text-adm-muted">{v.format}</span>
                        </td>
                        <td className="px-3 sm:px-4 py-2 sm:py-2.5 text-right">
                          <span className="text-sm text-adm-muted">{formatPrice(v.price)}</span>
                        </td>
                        <td className="px-3 sm:px-4 py-2 sm:py-2.5 text-right">
                          <input
                            type="number"
                            value={priceEdits[v.id] ?? v.price}
                            onChange={(e) => setPriceEdits({ ...priceEdits, [v.id]: Number(e.target.value) })}
                            className={`w-24 sm:w-32 text-right rounded-lg border px-2.5 py-1.5 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-adm-accent/30 ${
                              changed ? "border-blue-400 bg-blue-50" : "border-adm-field"
                            }`}
                          />
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <>
      <div className="flex flex-col sm:flex-row gap-2 sm:gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70" />
          <input
            type="text"
            placeholder="Rechercher un produit..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-4 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
          />
        </div>
        <div className="relative sm:w-auto">
          <Filter className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70" />
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="w-full sm:w-auto pl-9 pr-8 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent appearance-none bg-white"
          >
            <option value="all">Toutes catégories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.slug}>
                {cat.name}
              </option>
            ))}
          </select>
          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70 pointer-events-none" />
        </div>
        <div className="relative sm:w-auto">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="w-full sm:w-auto pl-3 pr-8 py-2.5 text-sm border border-adm-field rounded-lg focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent appearance-none bg-white"
          >
            <option value="all">Tous statuts</option>
            <option value="active">Actifs</option>
            <option value="inactive">Inactifs</option>
          </select>
          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-adm-muted/70 pointer-events-none" />
        </div>
      </div>

      {loading ? (
        <div className="bg-adm-tile rounded-tile border border-adm-line p-6 sm:p-8 text-center">
          <p className="text-sm text-adm-muted">Chargement...</p>
        </div>
      ) : (
        <>
          <div className="hidden lg:block bg-adm-tile rounded-tile border border-adm-line overflow-hidden">
            <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-adm-line bg-adm-head">
                  <th className="text-left px-4 py-3 text-xs font-semibold text-adm-muted uppercase tracking-wider">Produit</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-adm-muted uppercase tracking-wider">Catégorie</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-adm-muted uppercase tracking-wider">Prix</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-adm-muted uppercase tracking-wider">Stock</th>
                  <th className="text-left px-4 py-3 text-xs font-semibold text-adm-muted uppercase tracking-wider">Statut</th>
                  <th className="text-right px-4 py-3 text-xs font-semibold text-adm-muted uppercase tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-adm-line">
                {filtered.map((product) => (
                  <tr key={product.id} className="hover:bg-adm-head transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-12 h-12 bg-gray-200 rounded-lg flex-shrink-0 overflow-hidden">
                          {product.image ? (
                            <Image src={product.image} alt={product.name} width={48} height={48} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <Package className="h-5 w-5 text-adm-muted/70" />
                            </div>
                          )}
                        </div>
                        <div>
                          <p className="text-sm font-medium text-adm-ink">{product.name}</p>
                          <p className="text-xs text-adm-muted">
                            {product.variants.length} variante{product.variants.length > 1 ? "s" : ""}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-sm text-adm-muted">{product.categoryName}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-sm font-medium text-adm-ink">
                        {getMinPrice(product.variants) === getMaxPrice(product.variants)
                          ? formatPrice(getMinPrice(product.variants))
                          : `${formatPrice(getMinPrice(product.variants))} - ${formatPrice(getMaxPrice(product.variants))}`}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`text-sm font-medium ${
                        getTotalStock(product.variants) < 20 ? "text-red-600" : getTotalStock(product.variants) < 50 ? "text-yellow-600" : "text-adm-ink"
                      }`}>
                        {getTotalStock(product.variants)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full ${
                          product.isActive ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
                        }`}>
                          {product.isActive ? "Actif" : "Inactif"}
                        </span>
                        <span className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-full ${
                          product.isFeatured ? "bg-green-100 text-green-700" : "bg-adm-head text-adm-muted"
                        }`}>
                          {product.isFeatured ? "En vedette" : "Standard"}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {!product.isActive && (
                          <button onClick={() => setActive(product.id, product.name, true)} disabled={toggling}
                            className="mr-1 rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50">
                            Activer
                          </button>
                        )}
                        <button onClick={() => openEdit(product)} className="p-2 text-adm-muted/70 hover:text-adm-accent hover:bg-adm-soft rounded-lg transition-colors">
                          <Edit className="h-4 w-4" />
                        </button>
                        <button onClick={() => handleDelete(product.id, product.name)} className="p-2 text-adm-muted/70 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
            {filtered.length === 0 && (
              <div className="p-6 sm:p-8 text-center">
                <Package className="h-10 w-10 text-adm-muted/70 mx-auto mb-3" />
                <p className="text-sm text-adm-muted">Aucun produit trouvé</p>
              </div>
            )}
          </div>

          <div className="lg:hidden grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
            {filtered.map((product) => (
              <div key={product.id} className="bg-adm-tile rounded-tile border border-adm-line p-3 sm:p-4 hover:shadow-sm transition-shadow">
                <div className="flex items-start gap-2.5 sm:gap-3 mb-2.5 sm:mb-3">
                  <div className="w-10 h-10 sm:w-12 sm:h-12 bg-gray-200 rounded-lg flex-shrink-0 overflow-hidden">
                    {product.image ? (
                      <Image src={product.image} alt={product.name} width={48} height={48} className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Package className="h-5 w-5 text-adm-muted/70" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-adm-ink truncate">{product.name}</p>
                    <p className="text-xs text-adm-muted">{product.categoryName}</p>
                  </div>
                  <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${
                    product.isActive ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"
                  }`}>
                    {product.isActive ? "Actif" : "Inactif"}
                  </span>
                  <span className={`px-2 py-0.5 text-xs font-medium rounded-full ${
                    product.isFeatured ? "bg-green-100 text-green-700" : "bg-adm-head text-adm-muted"
                  }`}>
                    {product.isFeatured ? "En vedette" : "Standard"}
                  </span>
                </div>
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-adm-ink">
                    {getMinPrice(product.variants) === getMaxPrice(product.variants)
                      ? formatPrice(getMinPrice(product.variants))
                      : `${formatPrice(getMinPrice(product.variants))} - ${formatPrice(getMaxPrice(product.variants))}`}
                  </span>
                  <span className={`font-medium ${getTotalStock(product.variants) < 20 ? "text-red-600" : "text-adm-ink"}`}>
                    Stock: {getTotalStock(product.variants)}
                  </span>
                </div>
                <div className="flex items-center justify-end gap-1 mt-2.5 sm:mt-3 pt-2.5 sm:pt-3 border-t border-adm-line">
                  {!product.isActive && (
                    <button onClick={() => setActive(product.id, product.name, true)} disabled={toggling}
                      className="mr-auto flex items-center gap-1 rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50">
                      <Check className="h-3.5 w-3.5" /> Activer
                    </button>
                  )}
                  <button onClick={() => openEdit(product)} className="flex items-center gap-1 px-3 py-1.5 text-xs text-adm-accent hover:bg-adm-soft rounded-lg transition-colors">
                    <Edit className="h-3.5 w-3.5" /> Modifier
                  </button>
                  <button onClick={() => handleDelete(product.id, product.name)} className="flex items-center gap-1 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50 rounded-lg transition-colors">
                    <Trash2 className="h-3.5 w-3.5" /> Supprimer
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
        )}
        </>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4">
          <div className="bg-white rounded-tile shadow-xl w-full max-w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between p-4 sm:p-6 border-b border-adm-line">
              <h2 className="text-base sm:text-lg font-bold text-adm-ink">
                {editingId ? "Modifier le produit" : "Ajouter un produit"}
              </h2>
              <button onClick={() => setShowModal(false)} className="p-2 text-adm-muted/70 hover:text-adm-muted rounded-lg hover:bg-adm-head transition-colors">
                <X className="h-5 w-5" />
              </button>
            </div>
            {editingId && (
              <div className={`mx-4 sm:mx-6 mt-4 sm:mt-6 flex flex-col gap-3 rounded-tile border p-3 sm:flex-row sm:items-center sm:justify-between ${
                form.isActive ? "border-green-200 bg-green-50" : "border-red-200 bg-red-50"
              }`}>
                <p className={`text-sm ${form.isActive ? "text-green-800" : "text-red-800"}`}>
                  <span className="font-bold">{form.isActive ? "Produit actif" : "Produit inactif"}</span>
                  {form.isActive
                    ? " : visible sur le site, en caisse (Ventes) et dans les devis."
                    : " : il n'apparaît ni sur le site, ni en caisse (Ventes), ni dans les devis."}
                </p>
                {form.isActive ? (
                  <button type="button" onClick={() => setActive(editingId, form.name, false)} disabled={toggling}
                    className="min-h-11 shrink-0 rounded-lg border border-adm-field bg-white px-4 text-sm font-semibold text-adm-ink/85 hover:bg-adm-head disabled:opacity-50">
                    {toggling ? "…" : "Désactiver"}
                  </button>
                ) : (
                  <button type="button" onClick={() => setActive(editingId, form.name, true)} disabled={toggling}
                    className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg bg-green-600 px-4 text-sm font-semibold text-white hover:bg-green-700 disabled:opacity-50">
                    <Check className="h-4 w-4" /> {toggling ? "Activation…" : "Activer le produit"}
                  </button>
                )}
              </div>
            )}
            <div className="p-4 sm:p-6 space-y-4 sm:space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                <label className="block text-sm font-semibold sm:col-span-2">
                  Nom du produit *
                  <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                    placeholder="Ex: Glaçons cubes — Sac 1 kg" />
                </label>
                <label className="block text-sm font-semibold sm:col-span-2">
                  Sous-titre
                  <input value={form.subtitle} onChange={(e) => setForm({ ...form, subtitle: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                    placeholder="Ex: Cubes classiques en eau minérale" />
                </label>
                <label className="block text-sm font-semibold sm:col-span-2">
                  Description
                  <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
                    rows={3}
                    className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent resize-none"
                    placeholder="Description détaillée..." />
                </label>
                <label className="block text-sm font-semibold">
                  Image (URL)
                  <input value={form.image} onChange={(e) => setForm({ ...form, image: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                    placeholder="/assets/product.jpg" />
                </label>
                <label className="block text-sm font-semibold">
                  Badge
                  <input value={form.badge} onChange={(e) => setForm({ ...form, badge: e.target.value })}
                    className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent"
                    placeholder="Ex: Best-seller, Premium" />
                </label>
                <label className="block text-sm font-semibold">
                  Catégorie
                  <select value={form.categorySlug} onChange={(e) => handleCategoryChange(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-adm-accent/30 focus:border-adm-accent">
                    <option value="">Sélectionner...</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.slug}>{cat.name}</option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-3 mt-6">
                  <input type="checkbox" checked={form.isFeatured}
                    onChange={(e) => setForm({ ...form, isFeatured: e.target.checked })}
                    className="h-4 w-4 rounded border-adm-field text-adm-accent focus:ring-adm-accent/30" />
                  <span className="text-sm font-semibold">Produit en vedette</span>
                </label>
                <label className="flex items-center gap-3 mt-6">
                  <input type="checkbox" checked={form.isActive}
                    onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                    className="h-4 w-4 rounded border-adm-field text-adm-accent focus:ring-adm-accent/30" />
                  <span className="text-sm font-semibold">Actif (site, caisse et devis)</span>
                </label>
              </div>

              <div className="border-t border-adm-line pt-4 sm:pt-5">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-bold text-adm-ink">Variantes</h3>
                  <button onClick={addVariant} className="text-xs font-medium text-adm-accent hover:text-adm-accent">
                    + Ajouter une variante
                  </button>
                </div>
                <div className="space-y-3">
                  {form.variants.map((v, i) => (
                    <div key={i} className="flex items-start gap-2 p-2.5 sm:p-3 bg-adm-head rounded-lg">
                      <div className={`flex-1 grid grid-cols-2 gap-2 ${editingId ? "sm:grid-cols-3" : "sm:grid-cols-4"}`}>
                        <input value={v.format} onChange={(e) => updateVariant(i, "format", e.target.value)}
                          className="rounded-lg border border-adm-field px-2.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-adm-accent/30"
                          placeholder="Format (ex: sac 1 kg)" />
                        <input type="number" value={v.price || ""} onChange={(e) => updateVariant(i, "price", Number(e.target.value))}
                          className="rounded-lg border border-adm-field px-2.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-adm-accent/30"
                          placeholder="Prix FCFA" />
                        <input value={v.unit} onChange={(e) => updateVariant(i, "unit", e.target.value)}
                          className="rounded-lg border border-adm-field px-2.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-adm-accent/30"
                          placeholder="Unité (sac, boîte)" />
                        {!editingId && (
                          <input type="number" min={0} value={v.stock || ""} onChange={(e) => updateVariant(i, "stock", Number(e.target.value))}
                            className="rounded-lg border border-adm-field px-2.5 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-adm-accent/30"
                            placeholder="Stock initial" />
                        )}
                      </div>
                      <button onClick={() => removeVariant(i)} className="p-2 text-adm-muted/70 hover:text-red-600 shrink-0 mt-0.5">
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>
            {formError && (
              <p role="alert" className="mx-4 sm:mx-6 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{formError}</p>
            )}
            <div className="flex items-center justify-end gap-3 p-4 sm:p-6 border-t border-adm-line">
              <button onClick={() => setShowModal(false)}
                className="px-4 py-2 text-sm font-medium text-adm-ink/85 bg-white border border-adm-field rounded-lg hover:bg-adm-head transition-colors">
                Annuler
              </button>
              <button onClick={handleSave} disabled={saving}
                className="px-4 py-2 text-sm font-medium text-white bg-linear-to-r from-adm-accent to-adm-deep rounded-lg hover:opacity-90 transition-colors disabled:opacity-50">
                {saving ? "Enregistrement…" : editingId ? "Enregistrer" : "Ajouter"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
