"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Banknote, ChevronDown, CreditCard, HandCoins, Minus, Plus, Printer, ReceiptText, RefreshCw, Search, Smartphone, Trash2, X } from "lucide-react"
import { formatPrice } from "@/lib/utils"
import { buildTicketHtml, printTicketWindow } from "@/lib/ticket-template"
import { LOW_STOCK_THRESHOLD } from "@/lib/stock-threshold"
import { repriceCart, partnerPriceFor, type PartnerClientLike } from "@/lib/partner-cart"
import { OrderPaymentDialog } from "@/components/admin/order-payment-dialog"
import { CreancesPanel } from "@/components/admin/creances-panel"

interface ProductVariant {
  id: string
  format: string
  price: number
  stock: number
  unit: string | null
}

interface Product {
  id: string
  name: string
  categoryName: string | null
  variants: ProductVariant[]
}

interface PointOfSale {
  id: string
  name: string
  code: string
  isActive: boolean
}

interface UnifiedClient extends PartnerClientLike {
  id: string
  name?: string
  companyName?: string | null
  tradeName?: string | null
  contactName?: string | null
  firstName?: string | null
  lastName?: string | null
  phone?: string | null
  email?: string | null
  address?: string | null
  type?: string
  category?: string
  isActive?: boolean
  isPartner?: boolean
  discountPercent?: number
  externalB2bId?: string | null
}

interface CatalogVariant {
  id: string
  format: string
  price: number
  partnerPrice: number | null
}

interface CatalogProduct {
  id: string
  name: string
  variants: CatalogVariant[]
}

interface PosStock { variantId: string; quantity: number; lotsAvailable: number }

interface PosStockApiItem { variantId: string; quantity: number; lotsAvailable?: number }

const clientLabel = (c: UnifiedClient) =>
  c.name ||
  c.companyName ||
  c.tradeName ||
  [c.firstName, c.lastName].filter(Boolean).join(" ") ||
  c.contactName ||
  c.phone ||
  c.id

interface SaleReceipt {
  orderNumber: string
  customerName?: string
  customerPhone?: string
  seller?: string | null
  paymentMethod?: string
  paymentStatus?: string
  total: number
  amountReceived?: number
  balance?: number
  createdAt: string
  items: { name: string; format: string; quantity: number; price: number; total: number }[]
}

interface SaleCartItem {
  variantId: string
  productName: string
  format: string
  price: number
  stock: number
  quantity: number
}

interface SaleHistoryItem {
  id: string
  orderNumber: string
  customerName: string
  customerPhone: string
  seller: { id: string; name: string | null } | null
  cashier?: { id: string; name: string | null } | null
  paymentMethod: string
  paymentStatus: string
  status: string
  total: number
  amountReceived?: number
  balance?: number
  notes: string | null
  createdAt: string
  pointOfSale: { id: string; name: string; code: string } | null
  items: { id: string; name: string; format: string; quantity: number; price: number; total: number }[]
}

const generateOrderNumber = () => `LCG-${Date.now()}`

const getWeekRange = (offset: number) => {
  const now = new Date()
  const day = now.getDay()
  const diffToMonday = day === 0 ? -6 : 1 - day
  const monday = new Date(now)
  monday.setDate(now.getDate() + diffToMonday + offset * 7)
  monday.setHours(0, 0, 0, 0)
  const sunday = new Date(monday)
  sunday.setDate(monday.getDate() + 6)
  sunday.setHours(23, 59, 59, 999)
  return { monday, sunday }
}

const paymentMethods = [
  { value: "CASH_ON_DELIVERY", label: "Espèces", icon: Banknote },
  { value: "MOBILE_MONEY_MTN", label: "MTN MoMo", icon: Smartphone },
  { value: "MOBILE_MONEY_AIRTEL", label: "Airtel Money", icon: Smartphone },
  { value: "CARD", label: "Visa / Carte", icon: CreditCard },
]

const paymentLabels: Record<string, string> = {
  CASH_ON_DELIVERY: "Espèces",
  MOBILE_MONEY_MTN: "MTN MoMo",
  MOBILE_MONEY_AIRTEL: "Airtel Money",
  CARD: "Visa / Carte",
}

const paymentMethodToApi: Record<string, string> = {
  CASH_ON_DELIVERY: "CASH_ON_DELIVERY",
  MOBILE_MONEY_MTN: "MOBILE_MONEY",
  MOBILE_MONEY_AIRTEL: "MOBILE_MONEY",
  CARD: "CARD",
}

const mobileProviders: Record<string, "MTN_MOMO" | "AIRTEL_MONEY"> = {
  MOBILE_MONEY_MTN: "MTN_MOMO",
  MOBILE_MONEY_AIRTEL: "AIRTEL_MONEY",
}

type SalesTab = "nouvelle" | "historique" | "creances" | "partenaires"

export default function VentesPage() {
  const [tab, setTab] = useState<SalesTab>(() => {
    if (typeof window === "undefined") return "nouvelle"
    const t = new URLSearchParams(window.location.search).get("tab")
    return t === "nouvelle" || t === "historique" || t === "creances" || t === "partenaires" ? t : "nouvelle"
  })
  const [products, setProducts] = useState<Product[]>([])
  const [pointsOfSale, setPointsOfSale] = useState<PointOfSale[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [success, setSuccess] = useState("")
  const [receipt, setReceipt] = useState<SaleReceipt | null>(null)
  const [search, setSearch] = useState("")
  const [cart, setCart] = useState<SaleCartItem[]>([])
  const [paymentMethod, setPaymentMethod] = useState("CASH_ON_DELIVERY")
  const [paymentOpen, setPaymentOpen] = useState(false)
  const [customerName, setCustomerName] = useState("")
  const [customerPhone, setCustomerPhone] = useState("")
  const [pointOfSaleId, setPointOfSaleId] = useState("")
  const [saleClients, setSaleClients] = useState<UnifiedClient[]>([])
  const [selectedClient, setSelectedClient] = useState<UnifiedClient | null>(null)
  const [clientSearch, setClientSearch] = useState("")
  const [showClientDropdown, setShowClientDropdown] = useState(false)
  const [partners, setPartners] = useState<UnifiedClient[]>([])
  const [priceDraft, setPriceDraft] = useState<Record<string, string>>({})
  const [partnerPrices, setPartnerPrices] = useState<Record<string, number>>({})
  const [notes, setNotes] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [amountReceivedInput, setAmountReceivedInput] = useState("")
  const [amountTouched, setAmountTouched] = useState(false)
  const [collectingSale, setCollectingSale] = useState<SaleHistoryItem | null>(null)
  const total = cart.reduce((sum, item) => sum + item.price * item.quantity, 0)
  const amountReceived = (() => {
    if (!amountTouched || amountReceivedInput.trim() === "") return total
    const n = Number(amountReceivedInput)
    return Number.isFinite(n) ? Math.min(total, Math.max(0, Math.round(n * 100) / 100)) : total
  })()
  const balanceDue = Math.max(0, Math.round((total - amountReceived) * 100) / 100)
  const [pricePartner, setPricePartner] = useState<UnifiedClient | null>(null)
  const [pricePartnerSearch, setPricePartnerSearch] = useState("")
  const [showPricePartnerDropdown, setShowPricePartnerDropdown] = useState(false)
  const [catalog, setCatalog] = useState<CatalogProduct[]>([])
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogDraft, setCatalogDraft] = useState<Record<string, string>>({})
  // prix spéciaux restés sur des produits retirés de la vente (cohérence, à retirer)
  const [retiredPrices, setRetiredPrices] = useState<{ variantId: string; price: number; productName: string; format: string }[]>([])
  const [savingVariantId, setSavingVariantId] = useState<string | null>(null)
  const [catalogSearch, setCatalogSearch] = useState("")
  const lowStockThreshold = LOW_STOCK_THRESHOLD
  const [posStocks, setPosStocks] = useState<PosStock[]>([])

  const [salesHistory, setSalesHistory] = useState<SaleHistoryItem[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)
  const [historySearch, setHistorySearch] = useState("")
  const [weekOffset, setWeekOffset] = useState(0)
  const [expandedSale, setExpandedSale] = useState<string | null>(null)
  const [historyPage, setHistoryPage] = useState(1)
  const HISTORY_PER_PAGE = 15
  const [pendingPayment, setPendingPayment] = useState<{ transactionId: string; reference: string; provider: string; paymentMethod: string; amountReceived: number; items: SaleCartItem[]; customerName: string; customerPhone: string; pointOfSaleId: string; notes: string; clientId?: string | null } | null>(null)
  const [pollingStatus, setPollingStatus] = useState<string | null>(null)
  const [todayStr] = useState(() => new Date().toISOString().slice(0, 10))

  const printReceipt = (ticket: SaleReceipt) => {
    const pointOfSale = pointsOfSale.find((point) => point.id === pointOfSaleId)
    const popup = window.open("", "ticket", "width=360,height=700")
    if (!popup) return
    popup.document.write(
      buildTicketHtml({
        orderNumber: ticket.orderNumber,
        customerName: ticket.customerName || "Client comptoir",
        customerPhone: ticket.customerPhone,
        sellerName: ticket.seller || null,
        paymentMethod: ticket.paymentMethod || "CASH_ON_DELIVERY",
        paymentStatus: ticket.paymentStatus || "PAID",
        total: ticket.total,
        amountReceived: ticket.amountReceived,
        balanceDue: ticket.balance,
        createdAt: ticket.createdAt,
        pointOfSale: pointOfSale ? { name: pointOfSale.name, code: pointOfSale.code } : null,
        items: ticket.items,
      })
    )
    popup.document.close()
    printTicketWindow(popup)
  }

  const printHistoryTicket = (sale: SaleHistoryItem) => {
    const popup = window.open("", "ticket", "width=360,height=700")
    if (!popup) return
    popup.document.write(
      buildTicketHtml({
        orderNumber: sale.orderNumber,
        customerName: sale.customerName || "Client comptoir",
        customerPhone: sale.customerPhone,
        sellerName: sale.seller?.name || null,
        paymentMethod: sale.paymentMethod || "CASH_ON_DELIVERY",
        paymentStatus: sale.paymentStatus || "PAID",
        total: sale.total,
        amountReceived: sale.amountReceived ?? Math.max(0, sale.total - Number(sale.balance ?? 0)),
        balanceDue: sale.balance,
        createdAt: sale.createdAt,
        pointOfSale: sale.pointOfSale ? { name: sale.pointOfSale.name, code: sale.pointOfSale.code } : null,
        items: sale.items,
      })
    )
    popup.document.close()
    popup.focus()
    popup.print()
  }

  const mergeSaleClients = (b2b: unknown, partnerList: unknown): UnifiedClient[] => {
    const byId = new Map<string, UnifiedClient>()
    const add = (item: unknown) => {
      if (!item || typeof item !== "object") return
      const c = item as UnifiedClient
      if (!c.id) return
      byId.set(c.id, { ...byId.get(c.id), ...c })
    }
    if (Array.isArray(b2b)) b2b.forEach(add)
    if (Array.isArray(partnerList)) partnerList.forEach(add)
    return Array.from(byId.values())
  }

  const loadProducts = useCallback(async () => {
    try {
      const [res, pointsRes, b2bRes, partnersRes] = await Promise.all([
        fetch("/api/produits"),
        fetch("/api/points-de-vente/list"),
        fetch("/api/clients-b2b"),
        fetch("/api/partenaires?active=1"),
      ])
      if (!res.ok) throw new Error("Impossible de charger les produits")
      setProducts(await res.json())
      if (pointsRes.ok) {
        const points = (await pointsRes.json()) as PointOfSale[]
        setPointsOfSale(points.filter((point) => point.isActive))
        const comptoir = points.find((point) => point.code === "PDV-COMPTOIR" && point.isActive)
        setPointOfSaleId((current) => current || comptoir?.id || points.find((point) => point.isActive)?.id || "")
      }
      const b2bData = b2bRes.ok ? await b2bRes.json() : []
      const partnersData = partnersRes.ok ? await partnersRes.json() : []
      if (Array.isArray(partnersData)) setPartners(partnersData as UnifiedClient[])
      setSaleClients(mergeSaleClients(b2bData, partnersData))
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur de chargement")
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      try {
        const [res, pointsRes, b2bRes, partnersRes] = await Promise.all([
          fetch("/api/produits", { signal: controller.signal }),
          fetch("/api/points-de-vente/list", { signal: controller.signal }),
          fetch("/api/clients-b2b", { signal: controller.signal }),
          fetch("/api/partenaires?active=1", { signal: controller.signal }),
        ])
        if (!res.ok) throw new Error("Impossible de charger les produits")
        if (controller.signal.aborted) return
        setProducts(await res.json())
        if (pointsRes.ok) {
          const points = (await pointsRes.json()) as PointOfSale[]
          setPointsOfSale(points.filter((point) => point.isActive))
          const comptoir = points.find((point) => point.code === "PDV-COMPTOIR" && point.isActive)
          setPointOfSaleId((current) => current || comptoir?.id || points.find((point) => point.isActive)?.id || "")
        }
        const b2bData = b2bRes.ok ? await b2bRes.json() : []
        const partnersData = partnersRes.ok ? await partnersRes.json() : []
        if (!controller.signal.aborted) {
          if (Array.isArray(partnersData)) setPartners(partnersData as UnifiedClient[])
          setSaleClients(mergeSaleClients(b2bData, partnersData))
        }
      } catch (err) {
        if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Erreur de chargement")
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void init()
    return () => controller.abort()
  }, [])

  const filteredSaleClients = useMemo(() => {
    if (!clientSearch.trim()) return saleClients
    const term = clientSearch.toLowerCase()
    return saleClients.filter((c) => {
      const label = clientLabel(c).toLowerCase()
      return (
        label.includes(term) ||
        (c.phone ?? "").includes(term) ||
        (c.category ?? "").toLowerCase().includes(term) ||
        (c.type ?? "").toLowerCase().includes(term)
      )
    })
  }, [saleClients, clientSearch])

  const publicPriceOf = (variantId: string): number | undefined =>
    variants.find((v) => v.id === variantId)?.price

  const pricingClient = selectedClient?.isPartner ? selectedClient : null

  const partnerPriceOf = (variantId: string): number | undefined => {
    if (!pricingClient) return undefined
    const publicPrice = publicPriceOf(variantId)
    if (publicPrice === undefined) return undefined
    return partnerPriceFor(pricingClient, variantId, publicPrice, partnerPrices)
  }

  const loadPartnerPrices = useCallback(async (partnerId: string): Promise<Record<string, number>> => {
    try {
      const res = await fetch(`/api/partenaires/${partnerId}/prix`)
      if (!res.ok) return {}
      const data = await res.json()
      const map: Record<string, number> = {}
      for (const product of data.products ?? []) {
        for (const variant of product.variants ?? []) {
          if (typeof variant.partnerPrice === "number") map[variant.id] = variant.partnerPrice
        }
      }
      return map
    } catch {
      return {}
    }
  }, [])

  const selectClient = async (client: UnifiedClient) => {
    setSelectedClient(client)
    setClientSearch("")
    setShowClientDropdown(false)
    setPriceDraft({})
    const label = clientLabel(client)
    if (label) setCustomerName(label)
    setCustomerPhone(client.phone || "")
    if (client.isPartner) {
      const prices = await loadPartnerPrices(client.id)
      setPartnerPrices(prices)
      setCart((current) => repriceCart(current, client, publicPriceOf, prices))
    } else {
      setPartnerPrices({})
      setCart((current) => repriceCart(current, null, publicPriceOf))
    }
  }

  const clearClient = () => {
    setSelectedClient(null)
    setClientSearch("")
    setPriceDraft({})
    setPartnerPrices({})
    setCart((current) => repriceCart(current, null, publicPriceOf))
  }

  const loadCatalog = useCallback(async (partnerId: string) => {
    setCatalogLoading(true)
    try {
      const res = await fetch(`/api/partenaires/${partnerId}/prix`)
      if (!res.ok) {
        setCatalog([])
        setRetiredPrices([])
        return
      }
      const data = await res.json()
      const products: CatalogProduct[] = (data.products ?? []).map((product: CatalogProduct) => ({
        id: product.id,
        name: product.name,
        variants: product.variants ?? [],
      }))
      setCatalog(products)
      setRetiredPrices(Array.isArray(data.retired) ? data.retired : [])
    } catch {
      setCatalog([])
      setRetiredPrices([])
    } finally {
      setCatalogLoading(false)
    }
  }, [setCatalog, setCatalogLoading, setRetiredPrices])

  const selectPricePartner = (partner: UnifiedClient) => {
    setPricePartner(partner)
    setPricePartnerSearch("")
    setShowPricePartnerDropdown(false)
    setCatalogDraft({})
    setCatalogSearch("")
    void loadCatalog(partner.id)
  }

  const savePartnerPrice = async (productId: string, variant: CatalogVariant) => {
    if (!pricePartner) return
    setSavingVariantId(variant.id)
    setError("")
    setSuccess("")
    try {
      const raw = catalogDraft[variant.id] ?? (variant.partnerPrice !== null ? String(variant.partnerPrice) : "")
      const payload = raw.trim() === "" ? null : Number(raw)
      const res = await fetch(`/api/partenaires/${pricePartner.id}/prix`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ variantId: variant.id, price: payload }),
      })
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error || "Impossible d'enregistrer le prix")
      }
      setCatalog((current) =>
        current.map((product) =>
          product.id === productId
            ? {
                ...product,
                variants: product.variants.map((v) =>
                  v.id === variant.id ? { ...v, partnerPrice: payload } : v
                ),
              }
            : product
        )
      )
      setCatalogDraft((current) => {
        const next = { ...current }
        delete next[variant.id]
        return next
      })
      setRetiredPrices((current) => current.filter((r) => r.variantId !== variant.id))
      setSuccess(payload === null ? "Prix préférentiel retiré." : "Prix préférentiel enregistré.")
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur")
    } finally {
      setSavingVariantId(null)
    }
  }

  const filteredPricePartners = useMemo(() => {
    if (!pricePartnerSearch.trim()) return partners
    const term = pricePartnerSearch.toLowerCase()
    return partners.filter(
      (p) =>
        clientLabel(p).toLowerCase().includes(term) ||
        (p.companyName ?? "").toLowerCase().includes(term) ||
        (p.phone ?? "").includes(term)
    )
  }, [partners, pricePartnerSearch])

  const filteredCatalog = useMemo(() => {
    if (!catalogSearch.trim()) return catalog
    const term = catalogSearch.toLowerCase()
    return catalog.filter((product) => product.name.toLowerCase().includes(term))
  }, [catalog, catalogSearch])

  const loadPosStock = useCallback(async (posId: string) => {
    if (!posId) { setPosStocks([]); return }
    try {
      const res = await fetch(`/api/points-de-vente/${posId}/stocks`)
      if (res.ok) {
        const data = await res.json()
        setPosStocks((data.stocks ?? []).map((s: PosStockApiItem) => ({ variantId: s.variantId, quantity: s.quantity, lotsAvailable: s.lotsAvailable ?? 0 })))
      }
    } catch { setPosStocks([]) }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const init = async () => {
      try {
        const res = await fetch(`/api/points-de-vente/${pointOfSaleId}/stocks`, { signal: controller.signal })
        if (res.ok && !controller.signal.aborted) {
          const data = await res.json()
          setPosStocks((data.stocks ?? []).map((s: PosStockApiItem) => ({ variantId: s.variantId, quantity: s.quantity, lotsAvailable: s.lotsAvailable ?? 0 })))
        }
      } catch {
        if (!controller.signal.aborted) setPosStocks([])
      }
    }
    void init()
    return () => controller.abort()
  }, [pointOfSaleId])

  const loadSalesHistory = useCallback(async () => {
    setHistoryLoading(true)
    try {
      const res = await fetch("/api/sales")
      if (res.ok) setSalesHistory(await res.json())
    } catch {
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  useEffect(() => {
    if (tab !== "historique") return
    const controller = new AbortController()
    const init = async () => {
      setHistoryLoading(true)
      try {
        const res = await fetch("/api/sales", { signal: controller.signal })
        if (res.ok && !controller.signal.aborted) setSalesHistory(await res.json())
      } catch {
      } finally {
        if (!controller.signal.aborted) setHistoryLoading(false)
      }
    }
    void init()
    return () => controller.abort()
  }, [tab])

  // L'apercu du ticket se ferme tout seul 5 s apres la generation : on revient
  // sur la page des ventes (liste rechargee) pour enchainer la vente suivante.
  useEffect(() => {
    if (!receipt) return
    const timer = setTimeout(() => {
      setReceipt(null)
      void loadSalesHistory()
    }, 5000)
    return () => clearTimeout(timer)
  }, [receipt, loadSalesHistory])

  useEffect(() => {
    if (!pendingPayment) return
    let cancelled = false
    let attempts = 0
    const maxAttempts = 30

    const poll = async () => {
      if (cancelled || attempts >= maxAttempts) {
        if (!cancelled) {
          setPendingPayment(null)
          setPollingStatus(null)
          setError("Délai d'attente dépassé. Vérifiez le statut du paiement dans l'historique.")
        }
        return
      }
      attempts++
      setPollingStatus(`Vérification... (${attempts}/${maxAttempts})`)
      try {
        const res = await fetch(`/api/payments/status?provider=${pendingPayment.provider}&transactionId=${pendingPayment.transactionId}`)
        if (!res.ok) return
        const data = await res.json()
        if (cancelled) return
        if (data.status === "SUCCESSFUL") {
          try {
            const saleRes = await fetch("/api/sales", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                customerName: pendingPayment.customerName,
                customerPhone: pendingPayment.customerPhone,
                paymentMethod: paymentMethodToApi[pendingPayment.paymentMethod] || "CASH_ON_DELIVERY",
                amountReceived: pendingPayment.amountReceived,
                pointOfSaleId: pendingPayment.pointOfSaleId,
                notes: `Paiement ${pendingPayment.provider} - ${pendingPayment.transactionId}`,
                clientId: pendingPayment.clientId || undefined,
                items: pendingPayment.items.map((item) => (pendingPayment.clientId ? { variantId: item.variantId, quantity: item.quantity, unitPrice: item.price } : { variantId: item.variantId, quantity: item.quantity })),
              }),
            })
            if (saleRes.ok) {
              const saleData = await saleRes.json()
              const due = Number(saleData.balance ?? 0)
              setSuccess(`Paiement confirmé et vente ${saleData.orderNumber} enregistrée - ${formatPrice(saleData.total)}${due > 0.005 ? ` (encaissé ${formatPrice(saleData.amountReceived ?? saleData.total)}, créance ${formatPrice(due)})` : ""}`)
              setReceipt(saleData)
              await loadProducts()
              await loadPosStock(pendingPayment.pointOfSaleId)
            } else {
              setSuccess(`Paiement confirmé pour ${pendingPayment.reference}. Créez la vente manuellement.`)
            }
          } catch {
            setSuccess(`Paiement confirmé pour ${pendingPayment.reference}. Créez la vente manuellement.`)
          }
          setPendingPayment(null)
          setPollingStatus(null)
          loadSalesHistory()
          return
        }
        if (data.status === "FAILED") {
          setPendingPayment(null)
          setPollingStatus(null)
          setError(`Paiement échoué pour ${pendingPayment.reference}`)
          return
        }
      } catch {}
      setTimeout(poll, 3000)
    }
    setTimeout(poll, 0)
    return () => { cancelled = true }
  }, [pendingPayment, loadProducts, loadPosStock, loadSalesHistory])

  const variants = useMemo(() => {
    const posMap = new Map(posStocks.map((s) => [s.variantId, s.quantity]))
    const lotsMap = new Map(posStocks.map((s) => [s.variantId, s.lotsAvailable]))
    const hasPos = pointOfSaleId !== ""
    return products.flatMap((product) =>
      product.variants.map((variant) => {
        const inPos = posMap.has(variant.id)
        const effectiveStock = hasPos ? (inPos ? posMap.get(variant.id)! : 0) : variant.stock
        // Vendable = en stock ET couvert par un lot non périmé (sinon la vente serait refusée au paiement).
        const sellable = hasPos ? Math.min(effectiveStock, lotsMap.get(variant.id) ?? 0) : effectiveStock
        return {
          productId: product.id,
          productName: product.name,
          categoryName: product.categoryName ?? "Sans catégorie",
          ...variant,
          stock: effectiveStock,
          sellable,
          _isPosStock: inPos,
        }
      })
    )
  }, [products, posStocks, pointOfSaleId])

  const filteredVariants = variants.filter((variant) => {
    if (variant.stock <= 0) return false
    const term = search.toLowerCase()
    return `${variant.productName} ${variant.format} ${variant.categoryName}`.toLowerCase().includes(term)
  })

  const addToCart = (variant: (typeof variants)[number]) => {
    setSuccess("")
    setError("")
    setCart((current) => {
      const existing = current.find((item) => item.variantId === variant.id)
      if (existing) {
        return current.map((item) =>
          item.variantId === variant.id
            ? { ...item, quantity: Math.min(item.stock, item.quantity + 1) }
            : item
        )
      }
      return [
        ...current,
        {
          variantId: variant.id,
          productName: variant.productName,
          format: variant.format,
          price: pricingClient ? (partnerPriceOf(variant.id) ?? variant.price) : variant.price,
          stock: variant.sellable,
          quantity: 1,
        },
      ]
    })
  }

  const updateQuantity = (variantId: string, quantity: number) => {
    setCart((current) =>
      current.map((item) =>
        item.variantId === variantId
          ? { ...item, quantity: Math.max(1, Math.min(item.stock, quantity)) }
          : item
      )
    )
  }

  const removeItem = (variantId: string) => {
    setCart((current) => current.filter((item) => item.variantId !== variantId))
  }

  const submitSale = async () => {
    setError("")
    setSuccess("")

    if (!pointOfSaleId) {
      setError("Sélectionnez un point de vente")
      return
    }

    if (cart.length === 0) {
      setError("Ajoutez au moins un produit à la vente")
      return
    }

    if (paymentMethod !== "CASH_ON_DELIVERY" && !customerPhone.trim()) {
      setError("Numéro de téléphone requis pour ce mode de paiement")
      return
    }

    setSubmitting(true)
    try {
      const isMobile = paymentMethod in mobileProviders
      const isCard = paymentMethod === "CARD"

      if (isMobile || isCard) {
        const provider = isMobile ? mobileProviders[paymentMethod] : "VISA_CARD"
        const orderNumber = generateOrderNumber()
        const origin = window.location.origin

        const payRes = await fetch("/api/payments/initiate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider,
            amount: amountReceived,
            phone: customerPhone,
            reference: orderNumber,
            description: `Vente LCG - ${cart.map((c) => c.productName).join(", ")}${balanceDue > 0.005 ? " (acompte)" : ""}`,
            origin,
          }),
        })

        const payData = await payRes.json()
        if (!payRes.ok || !payData.success) {
          throw new Error(payData.error || "Échec de l'initiation du paiement")
        }

        if (isCard && payData.redirectUrl) {
          window.open(payData.redirectUrl, "_blank")
        }

        setPendingPayment({
          transactionId: payData.transactionId,
          reference: orderNumber,
          provider: isMobile ? mobileProviders[paymentMethod] : "VISA_CARD",
          paymentMethod: paymentMethod,
          amountReceived,
          items: [...cart],
          customerName,
          customerPhone,
          pointOfSaleId,
          notes,
          clientId: selectedClient?.id || null,
        })
        const reste = Math.max(0, Math.round((total - amountReceived) * 100) / 100)
        setSuccess(`Paiement initié ${isMobile ? `- En attente de confirmation (${provider === "MTN_MOMO" ? "MTN MoMo" : "Airtel Money"})` : "- Veuillez compléter le paiement par carte"}${reste > 0.005 ? ` (acompte ${formatPrice(amountReceived)}, créance ${formatPrice(reste)})` : ""}`)
        setCart([])
        setCustomerName("")
        setCustomerPhone("")
        setSelectedClient(null)
        setClientSearch("")
        setPartnerPrices({})
        setPriceDraft({})
        setNotes("")
        setAmountReceivedInput("")
        setAmountTouched(false)
        return
      }

      const unifiedClientId = selectedClient?.id || undefined
      const res = await fetch("/api/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName,
          customerPhone,
          clientId: unifiedClientId,
          paymentMethod: paymentMethodToApi[paymentMethod] || "CASH_ON_DELIVERY",
          amountReceived,
          pointOfSaleId,
          notes,
          items: cart.map((item) => (pricingClient ? { variantId: item.variantId, quantity: item.quantity, unitPrice: item.price } : { variantId: item.variantId, quantity: item.quantity })),
        }),
      })

      const body = await res.json().catch(() => null)
      if (!res.ok) throw new Error(body?.error || "Vente refusée")

      const due = Number(body.balance ?? 0)
      setSuccess(`Vente ${body.orderNumber} enregistrée - ${formatPrice(body.total)}${due > 0.005 ? ` (encaissé ${formatPrice(body.amountReceived ?? body.total)}, créance ${formatPrice(due)})` : ""}`)
      setReceipt(body as SaleReceipt)
      setCart([])
      setCustomerName("")
      setCustomerPhone("")
      setSelectedClient(null)
      setClientSearch("")
      setPriceDraft({})
      setPartnerPrices({})
      setNotes("")
      setAmountReceivedInput("")
      setAmountTouched(false)
      await loadProducts()
      await loadPosStock(pointOfSaleId)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erreur lors de la vente")
    } finally {
      setSubmitting(false)
    }
  }

  const { monday: weekStart, sunday: weekEnd } = getWeekRange(weekOffset)

  const weekLabel = `${weekStart.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" })} — ${weekEnd.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" })}`

  const filteredHistory = useMemo(() => {
    return salesHistory.filter((sale) => {
      const saleDate = new Date(sale.createdAt)
      const inWeek = saleDate >= weekStart && saleDate <= weekEnd
      const term = historySearch.toLowerCase()
      const matchesSearch = `${sale.orderNumber} ${sale.customerName} ${sale.pointOfSale?.name || ""}`.toLowerCase().includes(term)
      return inWeek && matchesSearch
    })
  }, [salesHistory, historySearch, weekStart, weekEnd])

  const historyTotalPages = Math.max(1, Math.ceil(filteredHistory.length / HISTORY_PER_PAGE))
  const historyCurrentPage = Math.min(historyPage, historyTotalPages)
  const pagedHistory = filteredHistory.slice((historyCurrentPage - 1) * HISTORY_PER_PAGE, historyCurrentPage * HISTORY_PER_PAGE)

  const todayTotal = useMemo(() => {
    return salesHistory
      .filter((s) => s.createdAt.slice(0, 10) === todayStr)
      .reduce((sum, s) => sum + s.total, 0)
  }, [salesHistory, todayStr])

  const todayCount = useMemo(() => {
    return salesHistory.filter((s) => s.createdAt.slice(0, 10) === todayStr).length
  }, [salesHistory, todayStr])

  const variantSummary = useMemo(() => {
    const map = new Map<string, { name: string; format: string; quantity: number; total: number; posNames: Set<string> }>()
    for (const sale of filteredHistory) {
      for (const item of sale.items) {
        const key = `${item.name}||${item.format}`
        const existing = map.get(key)
        if (existing) {
          existing.quantity += item.quantity
          existing.total += item.total
          if (sale.pointOfSale?.name) existing.posNames.add(sale.pointOfSale.name)
        } else {
          map.set(key, {
            name: item.name,
            format: item.format,
            quantity: item.quantity,
            total: item.total,
            posNames: sale.pointOfSale?.name ? new Set([sale.pointOfSale.name]) : new Set(),
          })
        }
      }
    }
    return Array.from(map.values()).sort((a, b) => b.quantity - a.quantity)
  }, [filteredHistory])

  const posSummary = useMemo(() => {
    const map = new Map<string, { name: string; code: string; salesCount: number; totalRevenue: number; itemsSold: number }>()
    for (const sale of filteredHistory) {
      if (!sale.pointOfSale) continue
      const existing = map.get(sale.pointOfSale.id)
      if (existing) {
        existing.salesCount++
        existing.totalRevenue += sale.total
        existing.itemsSold += sale.items.reduce((s, i) => s + i.quantity, 0)
      } else {
        map.set(sale.pointOfSale.id, {
          name: sale.pointOfSale.name,
          code: sale.pointOfSale.code,
          salesCount: 1,
          totalRevenue: sale.total,
          itemsSold: sale.items.reduce((s, i) => s + i.quantity, 0),
        })
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalRevenue - a.totalRevenue)
  }, [filteredHistory])

  return (
    <div className="space-y-4 sm:space-y-6" suppressHydrationWarning>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-adm-ink">Mes ventes</h1>
          <p className="mt-1 text-sm sm:text-base text-adm-muted">Ventes effectuées depuis le comptoir et points de vente.</p>
        </div>
        <button onClick={() => { loadProducts(); if (tab === "historique") loadSalesHistory(); if (tab === "partenaires" && pricePartner) void loadCatalog(pricePartner.id) }} className="inline-flex items-center gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-sm font-medium text-adm-ink/85 hover:bg-adm-head">
          <RefreshCw className="h-4 w-4" /> Actualiser
        </button>
      </div>

      <div className="flex gap-2 border-b border-adm-line overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button
          onClick={() => setTab("nouvelle")}
          className={`shrink-0 px-5 sm:px-6 py-3 text-base sm:text-lg font-semibold border-b-2 transition-colors whitespace-nowrap ${
            tab === "nouvelle"
              ? "border-primary text-adm-accent"
              : "border-transparent text-adm-muted hover:text-adm-ink/85"
          }`}
        >
          <ReceiptText className="inline h-5 w-5 mr-1.5 -mt-0.5" />
          Nouvelle vente
        </button>
        <button
          onClick={() => setTab("historique")}
          className={`shrink-0 px-5 sm:px-6 py-3 text-base sm:text-lg font-semibold border-b-2 transition-colors whitespace-nowrap ${
            tab === "historique"
              ? "border-primary text-adm-accent"
              : "border-transparent text-adm-muted hover:text-adm-ink/85"
          }`}
        >
          <Search className="inline h-5 w-5 mr-1.5 -mt-0.5" />
          Historique des ventes
          {salesHistory.length > 0 && (
            <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs">{salesHistory.length}</span>
          )}
        </button>
        <button
          onClick={() => setTab("creances")}
          className={`shrink-0 px-5 sm:px-6 py-3 text-base sm:text-lg font-semibold border-b-2 transition-colors whitespace-nowrap ${
            tab === "creances"
              ? "border-primary text-adm-accent"
              : "border-transparent text-adm-muted hover:text-adm-ink/85"
          }`}
        >
          <HandCoins className="inline h-5 w-5 mr-1.5 -mt-0.5" />
          Créances
        </button>
        <button
          onClick={() => setTab("partenaires")}
          className={`shrink-0 px-5 sm:px-6 py-3 text-base sm:text-lg font-semibold border-b-2 transition-colors whitespace-nowrap ${
            tab === "partenaires"
              ? "border-primary text-adm-accent"
              : "border-transparent text-adm-muted hover:text-adm-ink/85"
          }`}
        >
          <Banknote className="inline h-5 w-5 mr-1.5 -mt-0.5" />
          Partenaires
        </button>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
      {success && <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-700">{success}</div>}

      {tab === "nouvelle" && (
        <>
          {receipt && (
            <div className="rounded-tile border border-primary/30 bg-primary/5 p-3 sm:p-5 space-y-4">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-base font-bold text-adm-accent">Vente enregistrée</p>
                  <p className="text-sm text-adm-muted">{receipt.orderNumber} · {new Date(receipt.createdAt).toLocaleString("fr-FR")} · {formatPrice(receipt.total)}</p>
                  <p className="mt-1 text-xs text-adm-muted">Cet aperçu se ferme automatiquement dans 5 secondes.</p>
                </div>
                <button type="button" onClick={() => printReceipt(receipt)} className="inline-flex items-center gap-2 rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90">
                  <Printer className="h-4 w-4" /> Imprimer le ticket
                </button>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-[340px_1fr]">
                <div className="space-y-2 rounded-lg bg-white p-3 sm:p-4 border border-adm-line">
                  <p className="text-xs font-semibold text-adm-muted uppercase tracking-wide">Détails</p>
                      <div className="space-y-1 text-xs sm:text-sm">
                    <p><span className="text-adm-muted">Client :</span> {receipt.customerName || "Client comptoir"}</p>
                    <p><span className="text-adm-muted">Paiement :</span> {receipt.paymentMethod === "MOBILE_MONEY" ? "Mobile Money" : receipt.paymentMethod === "CARD" ? "Carte" : "Espèces"}</p>
                    <p><span className="text-adm-muted">Montant reçu :</span> <span className="font-medium">{formatPrice(Number(receipt.amountReceived ?? receipt.total))}</span></p>
                    <p><span className="text-adm-muted">Statut :</span> {Number(receipt.balance ?? 0) > 0.005 ? <span className="font-medium text-amber-700">Reste à payer {formatPrice(Number(receipt.balance ?? 0))}</span> : <span className="font-medium text-green-600">Payé</span>}</p>
                  </div>
                  <div className="mt-3 border-t border-adm-line pt-3 space-y-1">
                    {receipt.items.map((item, i) => (
                      <div key={i} className="flex items-center justify-between text-sm">
                        <span className="text-adm-ink/85">{item.name} {item.format} × {item.quantity}</span>
                        <span className="font-medium">{formatPrice(item.total)}</span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 border-t border-adm-line pt-2 flex items-center justify-between text-sm sm:text-base font-bold">
                    <span>Total</span><span>{formatPrice(receipt.total)}</span>
                  </div>
                </div>
                <div className="rounded-lg border border-adm-line bg-white p-3">
                  <p className="mb-2 text-xs font-semibold text-adm-muted uppercase tracking-wide">Aperçu du ticket</p>
                  <iframe
                    ref={(el) => { if (el) { try { el.contentDocument?.open(); el.contentDocument?.write(buildTicketHtml({ orderNumber: receipt.orderNumber, customerName: receipt.customerName || "Client comptoir", customerPhone: receipt.customerPhone, sellerName: receipt.seller || null, paymentMethod: receipt.paymentMethod || "CASH_ON_DELIVERY", paymentStatus: receipt.paymentStatus || "PAID", total: receipt.total, amountReceived: receipt.amountReceived, balanceDue: receipt.balance, createdAt: receipt.createdAt, pointOfSale: (() => { const point = pointsOfSale.find((p) => p.id === pointOfSaleId); return point ? { name: point.name, code: point.code } : null })(), items: receipt.items })); el.contentDocument?.close(); } catch {} } }}
                    title="Aper�u ticket"
                    className="h-[360px] w-full rounded border-0 sm:h-[420px]"
                  />
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-[1fr_680px]">
            <section className="space-y-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adm-muted/70" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Rechercher un produit, format ou catégorie..." className="w-full rounded-lg border border-adm-field py-2 sm:py-2.5 pl-9 pr-4 text-xs sm:text-sm focus:border-adm-accent focus:outline-none focus:ring-2 focus:ring-adm-accent/30" />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {loading && <div className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-6 text-center text-xs sm:text-sm text-adm-muted md:col-span-2">Chargement...</div>}
                {!loading && !pointOfSaleId && (
                  <div className="rounded-tile border border-amber-200 bg-amber-50 p-4 sm:p-6 text-center text-xs sm:text-sm text-amber-700 md:col-span-2">
                    Sélectionnez un point de vente pour afficher les produits disponibles.
                  </div>
                )}
                {!loading && pointOfSaleId && filteredVariants.length === 0 && (
                  <div className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-6 text-center text-xs sm:text-sm text-adm-muted md:col-span-2">
                    Aucun produit disponible dans ce point de vente.
                  </div>
                )}
                {!loading && pointOfSaleId && filteredVariants.map((variant) => {
                  const outOfStock = variant.stock <= 0
                  const lowStock = variant.stock > 0 && variant.stock <= lowStockThreshold
                  const lotExpired = !outOfStock && variant.sellable <= 0
                  const disabled = outOfStock || lotExpired
                  const inCart = cart.some((item) => item.variantId === variant.id)
                  const cartQty = cart.find((item) => item.variantId === variant.id)?.quantity ?? 0
                  return (
                    <div key={variant.id} role="button" tabIndex={disabled ? -1 : 0} aria-disabled={disabled} onClick={() => { if (!disabled) addToCart(variant) }} onKeyDown={(e) => { if (!disabled && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); addToCart(variant) } }} className={`rounded-tile border p-3 sm:p-4 text-left transition ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:shadow-sm"} ${inCart ? "border-blue-600 bg-blue-50 ring-1 ring-blue-600/30" : outOfStock ? "border-red-300 bg-red-50 hover:border-red-400" : lowStock ? "border-red-200 bg-red-50 hover:border-red-300" : "border-adm-line bg-white hover:border-adm-accent/50"}`}>
                      <div className="flex items-start justify-between gap-2 sm:gap-3">
                        <div className="min-w-0">
                          <p className="text-base sm:text-lg font-bold text-adm-ink truncate">{variant.productName}</p>
                          <p className="mt-1 text-sm sm:text-base text-adm-muted truncate">{variant.format} - {variant.categoryName}</p>
                        </div>
                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          <span className="rounded-full bg-adm-soft px-2.5 py-1.5 text-sm sm:text-base font-bold text-adm-accent whitespace-nowrap">{formatPrice(variant.price)}</span>
                          {inCart && (
                            <div className="inline-flex items-center rounded-full bg-blue-600 text-white shadow-sm" onClick={(e) => e.stopPropagation()}>
                              <button type="button" aria-label={`Diminuer ${variant.productName}`} onClick={(e) => { e.stopPropagation(); if (cartQty <= 1) removeItem(variant.id); else updateQuantity(variant.id, cartQty - 1) }} className="flex items-center rounded-l-full px-3.5 py-2.5 hover:bg-blue-700 active:bg-blue-800"><Minus className="h-5 w-5 sm:h-6 sm:w-6" /></button>
                              <span className="min-w-[2.75rem] text-center px-1.5 text-lg sm:text-xl font-extrabold tabular-nums">×{cartQty}</span>
                              <button type="button" aria-label={`Augmenter ${variant.productName}`} onClick={(e) => { e.stopPropagation(); updateQuantity(variant.id, cartQty + 1) }} className="flex items-center rounded-r-full px-3.5 py-2.5 hover:bg-blue-700 active:bg-blue-800"><Plus className="h-5 w-5 sm:h-6 sm:w-6" /></button>
                            </div>
                          )}
                        </div>
                      </div>
                      <p className={`mt-2 sm:mt-3 text-sm sm:text-base font-semibold ${variant.stock <= lowStockThreshold ? "text-red-600" : "text-adm-muted"}`}>Stock : {variant.stock} {variant.unit ?? ""}</p>
                      {lotExpired && (
                        <p className="mt-1 text-sm font-semibold text-red-700">Aucun lot vendable (périmé, désactivé ou absent). Prolongez ou réactivez le lot dans Lots, ou enregistrez une nouvelle production.</p>
                      )}
                    </div>
                  )
                })}
              </div>
            </section>

            <aside className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-5 xl:sticky xl:top-6 xl:self-start">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-adm-ink"><ReceiptText className="h-4 w-4" /> Ticket de vente</h2>
                <span className="  text-adm-muted">{cart.length} ligne(s)</span>
              </div>

              <div className="space-y-3">
                <label className="block   font-medium text-adm-muted">Nom du client
                  <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} className="mt-1 w-full rounded-lg border border-adm-field px-3.5 py-2.5 text-sm sm:text-base" placeholder="Ex: Mabiala Jean" />
                </label>
                <div className="relative">
                  <label className="block   font-medium text-adm-muted">Client (B2B / partenaire)</label>
                  <div className="relative mt-1">
                    <input
                      value={selectedClient ? clientLabel(selectedClient) : clientSearch}
                      onChange={(e) => {
                        setClientSearch(e.target.value)
                        if (selectedClient) {
                          setSelectedClient(null)
                          setPriceDraft({})
                          setPartnerPrices({})
                          setCart((current) => repriceCart(current, null, publicPriceOf))
                        }
                        setCustomerPhone("")
                        setShowClientDropdown(true)
                      }}
                      onFocus={() => setShowClientDropdown(true)}
                      onBlur={() => setTimeout(() => setShowClientDropdown(false), 200)}
                      className="w-full rounded-lg border border-adm-field px-3 py-2 pr-20 text-xs sm:text-sm"
                      placeholder="Rechercher un client (B2B ou partenaire)..."
                    />
                    {selectedClient && (
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={clearClient}
                        className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 rounded-md bg-adm-head px-2 py-1 text-xs text-adm-muted hover:bg-adm-soft hover:text-adm-ink"
                      >
                        <X className="h-3.5 w-3.5" /> Retirer
                      </button>
                    )}
                  </div>
                  {selectedClient && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs">
                      {selectedClient.externalB2bId || selectedClient.category || selectedClient.type ? (
                        <span className="inline-flex items-center rounded-full bg-blue-100 px-2 py-0.5 font-medium text-blue-700">B2B{selectedClient.category ? ` · ${selectedClient.category}` : selectedClient.type ? ` · ${selectedClient.type}` : ""}</span>
                      ) : null}
                      {selectedClient.isPartner ? (
                        <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">
                          Partenaire{typeof selectedClient.discountPercent === "number" ? ` · remise ${selectedClient.discountPercent}%` : ""}
                        </span>
                      ) : null}
                    </div>
                  )}
                  {showClientDropdown && !selectedClient && filteredSaleClients.length > 0 && (
                    <div className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-adm-line bg-white shadow-lg">
                      {filteredSaleClients.map((client) => {
                        const label = clientLabel(client)
                        const isB2B = !!(client.externalB2bId || client.category)
                        return (
                          <button
                            key={client.id}
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => void selectClient(client)}
                            className="w-full text-left px-3 py-2 text-xs sm:text-sm hover:bg-primary/5 border-b border-gray-50 last:border-0"
                          >
                            <p className="font-medium text-adm-ink flex flex-wrap items-center gap-1.5">
                              <span>{label}</span>
                              {isB2B && <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">B2B</span>}
                              {client.isPartner && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">Partenaire</span>}
                            </p>
                            <p className="text-xs text-adm-muted">
                              {[client.phone, client.type || client.category, client.isPartner && typeof client.discountPercent === "number" ? `Remise ${client.discountPercent}%` : null].filter(Boolean).join(" · ")}
                            </p>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
                <label className="block   font-medium text-adm-muted">Téléphone
                  <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} className="mt-1 w-full rounded-lg border border-adm-field px-3.5 py-2.5 text-sm sm:text-base" placeholder="Optionnel" />
                </label>
                <label className="block   font-medium text-adm-muted">Point de vente
                  <select value={pointOfSaleId} onChange={(e) => setPointOfSaleId(e.target.value)} suppressHydrationWarning className="mt-1 w-full rounded-lg border border-adm-field bg-white px-3.5 py-2.5 text-sm sm:text-base">
                    <option value="">Sélectionner un point de vente</option>
                    {pointsOfSale.map((point) => <option key={point.id} value={point.id}>{point.name} ({point.code})</option>)}
                  </select>
                </label>
              </div>

              <div className="my-3 sm:my-5 space-y-2 border-y border-adm-line py-3 sm:py-4">
                {cart.map((item) => (
                    <div key={item.variantId} className="rounded-lg bg-adm-head p-2.5 sm:p-3">
                    <div className="flex items-start justify-between gap-2 sm:gap-3">
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-medium text-adm-ink truncate">{item.productName}</p>
                        <p className="  text-adm-muted">{item.format}</p>
                      </div>
                      <button onClick={() => removeItem(item.variantId)} className="text-adm-muted/70 hover:text-red-600"><Trash2 className="h-4 w-4" /></button>
                    </div>
                    <div className="mt-3 flex items-center justify-between">
                      <div className="flex items-center rounded-lg border border-adm-line bg-white">
                        <button onClick={() => updateQuantity(item.variantId, item.quantity - 1)} className="p-1.5 text-adm-muted"><Minus className="h-3.5 w-3.5" /></button>
                        <span className="min-w-8 text-center text-xs sm:text-sm font-semibold">{item.quantity}</span>
                        <button onClick={() => updateQuantity(item.variantId, item.quantity + 1)} className="p-1.5 text-adm-muted"><Plus className="h-3.5 w-3.5" /></button>
                      </div>
                      {pricingClient ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0}
                            step={25}
                            value={priceDraft[item.variantId] ?? String(item.price)}
                            onChange={(e) => {
                              const rawPrice = e.target.value
                              setPriceDraft((current) => ({ ...current, [item.variantId]: rawPrice }))
                              if (rawPrice === "") return
                              const next = Number(rawPrice)
                              if (!Number.isFinite(next) || next < 0) return
                              setCart((current) => current.map((row) => row.variantId === item.variantId ? { ...row, price: next } : row))
                            }}
                            onBlur={() => setPriceDraft((current) => {
                              if (!(item.variantId in current)) return current
                              const next = { ...current }
                              delete next[item.variantId]
                              return next
                            })}
                            className="w-24 min-h-11 rounded-lg border border-adm-field px-2 py-1.5 text-right text-xs sm:text-sm font-semibold"
                          />
                          <span className="text-xs sm:text-sm font-semibold text-adm-ink">{formatPrice(item.price * item.quantity)}</span>
                        </div>
                      ) : (
                        <span className="text-xs sm:text-sm font-semibold text-adm-ink">{formatPrice(item.price * item.quantity)}</span>
                      )}
                    </div>
                  </div>
                ))}
                {cart.length === 0 && <p className="rounded-lg bg-adm-head p-4 text-center text-sm text-adm-muted">Aucun article dans le ticket.</p>}
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between text-sm sm:text-base"><span className="font-semibold text-adm-ink">Total</span><span className="text-lg sm:text-xl font-bold text-adm-ink">{formatPrice(total)}</span></div>
                <div>
                  <button
                    type="button"
                    onClick={() => setPaymentOpen((value) => !value)}
                    aria-expanded={paymentOpen}
                    className="flex w-full items-center justify-between gap-2 rounded-lg border border-adm-line bg-adm-head px-3 py-2.5 text-left text-xs sm:text-sm font-medium text-adm-ink/85 hover:bg-adm-head"
                  >
                    <span className="truncate">Moyen de paiement : <span className="font-semibold text-adm-ink">{paymentLabels[paymentMethod] || paymentMethod}</span></span>
                    <ChevronDown className={`h-4 w-4 shrink-0 text-adm-muted/70 transition-transform ${paymentOpen ? "rotate-180" : ""}`} />
                  </button>
                  {paymentOpen && (
                    <div className="mt-2 grid grid-cols-2 gap-1.5 sm:gap-2">
                      {paymentMethods.map((method) => {
                        const Icon = method.icon
                        return <button key={method.value} onClick={() => { setPaymentMethod(method.value); setPaymentOpen(false) }} className={`rounded-lg border px-2 py-2   font-medium ${paymentMethod === method.value ? "border-adm-accent bg-adm-soft text-adm-accent" : "border-adm-line text-adm-muted hover:bg-adm-head"}`}><Icon className="mx-auto mb-1 h-4 w-4" />{method.label}</button>
                      })}
                    </div>
                  )}
                </div>
                {paymentMethod !== "CASH_ON_DELIVERY" && (
                  <input
                    type="tel"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder={paymentMethod === "CARD" ? "Email (optionnel)" : "Numéro de téléphone (ex: 06 XXX XXX)"}
                    className="w-full rounded-lg border border-adm-field px-3 py-2 text-xs sm:text-sm"
                  />
                )}
                {pendingPayment && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-700">
                    <p className="font-semibold">Paiement en attente: {pendingPayment.reference}</p>
                    {pollingStatus && <p className="mt-1">{pollingStatus}</p>}
                  </div>
                )}
                <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className="w-full resize-none rounded-lg border border-adm-field px-3 py-2 text-xs sm:text-sm" placeholder="Note optionnelle" />
                <div className="space-y-2 border-t border-adm-line pt-4">
                  <label className="block text-xs sm:text-sm font-medium text-adm-ink/85">
                    Montant encaissé (FCFA)
                    <input
                      type="number"
                      min={0}
                      max={Math.ceil(total)}
                      step="1"
                      value={amountTouched ? amountReceivedInput : (total > 0 ? String(Math.round(total)) : "")}
                      onChange={(e) => { setAmountTouched(true); setAmountReceivedInput(e.target.value) }}
                      className="mt-1 w-full rounded-lg border border-adm-field px-3 py-2 text-sm font-semibold focus:border-adm-accent focus:outline-none focus:ring-2 focus:ring-adm-accent/30"
                    />
                  </label>
                  {balanceDue > 0.005 && total > 0 && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                      Reste à payer (créance) : {formatPrice(balanceDue)}
                    </p>
                  )}
                  <button type="button" onClick={submitSale} disabled={submitting || cart.length === 0 || !!pendingPayment} aria-label="Valider la vente" className="flex min-h-10 sm:min-h-12 w-full items-center justify-center rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-4 py-2.5 sm:py-3 text-xs sm:text-sm font-bold text-primary-foreground shadow-sm hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">
                    {submitting ? "Validation..." : paymentMethod !== "CASH_ON_DELIVERY" ? (balanceDue > 0.005 ? "Initier le paiement (acompte)" : "Initier le paiement") : (balanceDue > 0.005 ? "Valider (vente à crédit partiel)" : "Valider la vente")}
                  </button>
                  {cart.length === 0 && <p className="mt-2 text-center text-xs text-adm-muted">Ajoutez un produit pour activer la validation.</p>}
                </div>
              </div>
            </aside>
          </div>
        </>
      )}

      {tab === "historique" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-4">
              <p className="  font-semibold text-adm-muted uppercase tracking-wide">Ventes aujourd&apos;hui</p>
              <p className="mt-1 text-xl sm:text-2xl font-bold text-adm-ink">{todayCount}</p>
            </div>
            <div className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-4">
              <p className="  font-semibold text-adm-muted uppercase tracking-wide">Total aujourd&apos;hui</p>
              <p className="mt-1 text-xl sm:text-2xl font-bold text-adm-accent">{formatPrice(todayTotal)}</p>
            </div>
            <div className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-4">
              <p className="  font-semibold text-adm-muted uppercase tracking-wide">Total général</p>
              <p className="mt-1 text-xl sm:text-2xl font-bold text-adm-ink">{formatPrice(salesHistory.reduce((sum, s) => sum + s.total, 0))}</p>
            </div>
          </div>

          {variantSummary.length > 0 && (
            <div className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-4">
              <h3 className="  font-semibold text-adm-muted uppercase tracking-wider mb-3">Ventes par variante (sacs)</h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[460px] text-sm sm:min-w-[560px]">
                  <thead>
                    <tr className="border-b border-adm-line">
                      <th className="text-left py-2 text-xs font-semibold text-adm-muted">Produit</th>
                      <th className="text-left py-2 text-xs font-semibold text-adm-muted">Format</th>
                      <th className="text-right py-2 text-xs font-semibold text-adm-muted">Qté vendue</th>
                      <th className="text-right py-2 text-xs font-semibold text-adm-muted">CA total</th>
                      <th className="text-left py-2 text-xs font-semibold text-adm-muted">Point de vente</th>
                    </tr>
                  </thead>
                  <tbody>
                    {variantSummary.map((v, i) => (
                      <tr key={i} className="border-b border-gray-50 last:border-0">
                        <td className="py-2 font-medium text-adm-ink">{v.name}</td>
                        <td className="py-2 text-adm-muted">{v.format}</td>
                        <td className="py-2 text-right font-semibold text-adm-accent">{v.quantity}</td>
                        <td className="py-2 text-right font-medium text-adm-ink">{formatPrice(v.total)}</td>
                        <td className="py-2">
                          {v.posNames.size > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {Array.from(v.posNames).map((name) => (
                                <span key={name} className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700">{name}</span>
                              ))}
                            </div>
                          ) : <span className="text-adm-muted/70">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-adm-line font-bold">
                      <td className="py-2 text-adm-ink" colSpan={2}>Total</td>
                      <td className="py-2 text-right text-adm-accent">{variantSummary.reduce((s, v) => s + v.quantity, 0)}</td>
                      <td className="py-2 text-right text-adm-ink">{formatPrice(variantSummary.reduce((s, v) => s + v.total, 0))}</td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {posSummary.length > 0 && (
            <div className="rounded-tile border border-adm-line bg-adm-tile p-3 sm:p-4">
              <h3 className="  font-semibold text-adm-muted uppercase tracking-wider mb-3">Stock décrémenté par point de vente</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {posSummary.map((pos, i) => (
                  <div key={i} className="rounded-lg border border-adm-line bg-adm-head p-2.5 sm:p-3">
                    <p className="text-xs sm:text-sm font-semibold text-adm-ink">{pos.name} <span className="  font-normal text-adm-muted/70">({pos.code})</span></p>
                    <div className="mt-2 space-y-1  ">
                      <div className="flex justify-between"><span className="text-adm-muted">Ventes</span><span className="font-medium text-adm-ink">{pos.salesCount}</span></div>
                      <div className="flex justify-between"><span className="text-adm-muted">Articles vendus</span><span className="font-semibold text-adm-accent">{pos.itemsSold} sacs</span></div>
                      <div className="flex justify-between"><span className="text-adm-muted">CA total</span><span className="font-medium text-adm-ink">{formatPrice(pos.totalRevenue)}</span></div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="flex flex-wrap items-center gap-2">
                <button onClick={() => setWeekOffset((v) => v - 1)} className="rounded-lg border border-adm-line bg-white px-3 py-2 text-xs sm:text-sm font-medium text-adm-muted hover:bg-adm-head">&lsaquo;</button>
                <div className="flex flex-col items-center min-w-[140px] sm:min-w-[180px]">
                  <span className="text-xs sm:text-sm font-semibold text-adm-ink">{weekLabel}</span>
                {weekOffset === 0 && <span className="text-xs text-adm-accent font-medium">Cette semaine</span>}
                {weekOffset === -1 && <span className="text-xs text-adm-muted/70">Semaine passée</span>}
              </div>
                <button onClick={() => setWeekOffset((v) => v + 1)} disabled={weekOffset >= 0} className="rounded-lg border border-adm-line bg-white px-3 py-2 text-xs sm:text-sm font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&rsaquo;</button>
              {weekOffset !== 0 && (
                <button onClick={() => setWeekOffset(0)} className="ml-1 text-xs text-adm-accent hover:underline font-medium">Aujourd&apos;hui</button>
              )}
            </div>
            <div className="relative flex-1 sm:ml-4">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-adm-muted/70" />
              <input
                type="text"
                placeholder="Rechercher par numéro, client ou point de vente..."
                value={historySearch}
                onChange={(e) => { setHistorySearch(e.target.value); setHistoryPage(1) }}
                className="w-full rounded-lg border border-adm-field py-2 sm:py-2.5 pl-9 pr-4 text-xs sm:text-sm focus:border-adm-accent focus:outline-none focus:ring-2 focus:ring-adm-accent/30"
              />
            </div>
          </div>

          {historyLoading && (
            <div className="rounded-tile border border-adm-line bg-adm-tile p-6 sm:p-8 text-center text-sm text-adm-muted">Chargement de l&apos;historique...</div>
          )}

          {!historyLoading && pagedHistory.length === 0 && (
            <div className="rounded-tile border border-adm-line bg-adm-tile p-6 sm:p-8 text-center text-sm text-adm-muted">
              Aucune vente comptoir trouvée.
            </div>
          )}

          {!historyLoading && pagedHistory.map((sale) => (
            <div key={sale.id} className="rounded-tile border border-adm-line bg-adm-tile overflow-hidden">
              <button
                onClick={() => setExpandedSale(expandedSale === sale.id ? null : sale.id)}
                className="w-full text-left p-3 sm:p-4 hover:bg-adm-head transition-colors"
              >
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm font-mono font-semibold text-adm-ink">{sale.orderNumber}</span>
                      <span className="inline-flex items-center rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-700">
                        Vente comptoir
                      </span>
                      <span className="inline-flex items-center rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-700">
                        {paymentLabels[sale.paymentMethod] || sale.paymentMethod}
                      </span>
                    </div>
                    <p className="text-sm text-adm-muted">
                      {sale.customerName}
                      {sale.seller?.name && <span className="ml-2 text-adm-muted/70">· {sale.seller.name}</span>}
                      {sale.cashier?.name && sale.cashier.id !== sale.seller?.id && <span className="ml-2 text-adm-muted/70">· encaissée par {sale.cashier.name}</span>}
                      {sale.pointOfSale && <span className="ml-2 text-adm-muted/70">· {sale.pointOfSale.name}</span>}
                    </p>
                  </div>
                  <div className="flex items-center gap-4 sm:text-right">
                    <div>
                      <p className="text-sm font-semibold text-adm-ink">{formatPrice(sale.total)}</p>
                      {Number(sale.balance ?? 0) > 0.005 ? (
                        <p className="text-xs font-medium text-amber-700">Reste � payer {formatPrice(Number(sale.balance ?? 0))}</p>
                      ) : (
                        <p className="text-xs text-adm-muted">{new Date(sale.createdAt).toLocaleDateString("fr-FR")} {new Date(sale.createdAt).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); printHistoryTicket(sale) }}
                      className="rounded-lg border border-adm-line p-2 text-adm-muted hover:bg-adm-head"
                      title="Imprimer le ticket"
                    >
                      <Printer className="h-4 w-4" />
                    </button>
                    <ChevronDown className={`h-5 w-5 text-adm-muted/70 transition-transform ${expandedSale === sale.id ? "rotate-180" : ""}`} />
                  </div>
                </div>
              </button>

              {expandedSale === sale.id && (
                <div className="border-t border-adm-line bg-adm-head p-3 sm:p-4">
                  <div className="grid grid-cols-1 gap-3 sm:gap-4 md:grid-cols-[1fr_280px]">
                    <div>
                      <h4 className="text-xs font-semibold text-adm-muted uppercase tracking-wider mb-2">Articles</h4>
                      <div className="space-y-2">
                        {sale.items.map((item, idx) => (
                          <div key={idx} className="flex items-center justify-between text-xs sm:text-sm bg-white p-2 sm:p-2.5 rounded-lg border border-adm-line">
                            <div className="min-w-0">
                              <span className="font-medium text-adm-ink">{item.name}</span>
                              {item.format && <span className="text-adm-muted ml-1.5">{item.format}</span>}
                            </div>
                            <div className="flex items-center gap-2 sm:gap-3">
                              <span className="text-adm-muted">×{item.quantity}</span>
                              <span className="font-semibold text-adm-ink w-20 sm:w-24 text-right">{formatPrice(item.total)}</span>
                            </div>
                          </div>
                        ))}
                        <div className="flex items-center justify-between text-xs sm:text-sm font-bold pt-2 border-t border-adm-line">
                          <span className="text-adm-ink">Total</span>
                          <span className="text-adm-ink">{formatPrice(sale.total)}</span>
                        </div>
                      </div>
                    </div>
                    <div className="space-y-2 text-xs sm:text-sm bg-white p-2.5 sm:p-3 rounded-lg border border-adm-line h-fit">
                      <p><span className="text-adm-muted">Client :</span> <span className="font-medium">{sale.customerName}</span></p>
                      {sale.customerPhone && <p><span className="text-adm-muted">Téléphone :</span> <span className="font-medium">{sale.customerPhone}</span></p>}
                      {sale.seller?.name && <p><span className="text-adm-muted">Vendeur :</span> <span className="font-medium">{sale.seller.name}</span></p>}
                      {sale.cashier?.name && <p><span className="text-adm-muted">Encaissée par :</span> <span className="font-medium">{sale.cashier.name}</span></p>}
                      <p><span className="text-adm-muted">Paiement :</span> <span className="font-medium">{paymentLabels[sale.paymentMethod] || sale.paymentMethod}</span></p>
                      <p><span className="text-adm-muted">Montant reçu :</span> <span className="font-medium">{formatPrice(Number(sale.amountReceived ?? (sale.total - Number(sale.balance ?? 0))))}</span></p>
                      <p><span className="text-adm-muted">Statut :</span> {Number(sale.balance ?? 0) > 0.005 ? <span className="font-medium text-amber-700">Reste à payer {formatPrice(Number(sale.balance ?? 0))}</span> : <span className="font-medium text-green-600">Payé</span>}</p>
                      {sale.pointOfSale && <p><span className="text-adm-muted">Point de vente :</span> <span className="font-medium">{sale.pointOfSale.name} ({sale.pointOfSale.code})</span></p>}
                      {sale.notes && <p><span className="text-adm-muted">Notes :</span> <span className="font-medium">{sale.notes}</span></p>}
                      {sale.paymentStatus !== "PAID" && Number(sale.balance ?? 0) > 0.005 && (
                        <button type="button" onClick={() => setCollectingSale(sale)} className="mt-2 inline-flex min-h-9 items-center rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90">Encaisser le reste</button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ))}

          {!historyLoading && filteredHistory.length > 0 && (
            <div className="flex flex-col sm:flex-row items-center justify-between rounded-tile border border-adm-line bg-adm-tile px-3 sm:px-4 py-2.5 sm:py-3 gap-2 sm:gap-0">
                      <p className="  text-adm-muted">
                {filteredHistory.length} vente{filteredHistory.length > 1 ? "s" : ""} · Page {historyCurrentPage}/{historyTotalPages}
              </p>
              <div className="flex min-w-0 max-w-full items-center gap-1 overflow-x-auto">
                <button onClick={() => setHistoryPage(1)} disabled={historyCurrentPage <= 1} className="hidden shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed sm:inline-flex">&laquo;</button>
                <button onClick={() => setHistoryPage(historyCurrentPage - 1)} disabled={historyCurrentPage <= 1} className="shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&lsaquo;</button>
                {Array.from({ length: historyTotalPages }, (_, i) => i + 1)
                  .filter((p) => p === 1 || p === historyTotalPages || Math.abs(p - historyCurrentPage) <= 1)
                  .reduce<(number | string)[]>((acc, p, i, arr) => { if (i > 0 && typeof arr[i - 1] === "number" && p - (arr[i - 1] as number) > 1) acc.push("..."); acc.push(p); return acc; }, [])
                  .map((p, i) => typeof p === "string" ? <span key={`e${i}`} className="px-1.5 text-xs text-adm-muted/70">…</span> : <button key={p} onClick={() => setHistoryPage(p)} className={`min-w-[28px] rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${p === historyCurrentPage ? "bg-linear-to-r from-adm-accent to-adm-deep text-white" : "text-adm-muted hover:bg-adm-head"}`}>{p}</button>)}
                <button onClick={() => setHistoryPage(historyCurrentPage + 1)} disabled={historyCurrentPage >= historyTotalPages} className="rounded-md px-2.5 py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed">&rsaquo;</button>
                <button onClick={() => setHistoryPage(historyTotalPages)} disabled={historyCurrentPage >= historyTotalPages} className="hidden shrink-0 rounded-md px-2.5 py-1.5 text-xs font-medium text-adm-muted hover:bg-adm-head disabled:opacity-30 disabled:cursor-not-allowed sm:inline-flex">&raquo;</button>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "creances" && <CreancesPanel />}

      {tab === "partenaires" && (
        <div className="space-y-4">
          <div className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-5 space-y-3">
            <div>
              <h2 className="text-lg font-bold text-adm-ink">Prix préférentiels par produit</h2>
              <p className="text-sm text-adm-muted">Sélectionnez un partenaire puis fixez le prix appliqué à chacun de ses produits. Laissez le champ vide pour retirer un tarif préférentiel.</p>
            </div>
            <div className="relative max-w-md">
              <label className="mb-1 block text-xs font-semibold text-adm-muted uppercase tracking-wide">Partenaire</label>
              {pricePartner ? (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-adm-ink">{clientLabel(pricePartner)}</p>
                    <p className="truncate text-xs text-adm-muted">
                      {pricePartner.companyName || pricePartner.phone || `Remise ${pricePartner.discountPercent ?? 0}%`}
                    </p>
                  </div>
                  <button type="button" onClick={() => { setPricePartner(null); setCatalog([]); setCatalogDraft({}) }} className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-adm-muted hover:bg-white">
                    Changer
                  </button>
                </div>
              ) : (
                <>
                  <input
                    type="text"
                    value={pricePartnerSearch}
                    onChange={(e) => { setPricePartnerSearch(e.target.value); setShowPricePartnerDropdown(true) }}
                    onFocus={() => setShowPricePartnerDropdown(true)}
                    placeholder="Rechercher un partenaire..."
                    className="w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:border-primary focus:outline-none"
                  />
                  {showPricePartnerDropdown && (
                    <div className="absolute z-20 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-adm-line bg-white shadow-lg">
                      {filteredPricePartners.length === 0 && (
                        <p className="px-3 py-2 text-sm text-adm-muted">Aucun partenaire</p>
                      )}
                      {filteredPricePartners.map((partner) => (
                        <button
                          key={partner.id}
                          type="button"
                          onClick={() => selectPricePartner(partner)}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-adm-head"
                        >
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-adm-ink">{clientLabel(partner)}</span>
                            <span className="block truncate text-xs text-adm-muted">{partner.companyName || partner.phone || ""}</span>
                          </span>
                          <span className="shrink-0 text-xs text-adm-muted/70">Remise {partner.discountPercent}%</span>
                        </button>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {pricePartner && (
            <div className="rounded-tile border border-adm-line bg-adm-tile p-4 sm:p-5 space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-base font-semibold text-adm-ink">Catalogue produits</h3>
                <input
                  type="text"
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="Rechercher un produit..."
                  className="w-full rounded-lg border border-adm-field px-3 py-2 text-sm focus:border-primary focus:outline-none sm:max-w-xs"
                />
              </div>

              {retiredPrices.length > 0 && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3">
                  <p className="text-sm font-semibold text-red-800">
                    {retiredPrices.length} prix spécial(aux) sur des produits retirés de la vente : ils ne servent plus, retirez-les.
                  </p>
                  <ul className="mt-2 space-y-1.5">
                    {retiredPrices.map((r) => (
                      <li key={r.variantId} className="flex flex-wrap items-center justify-between gap-2 text-sm text-red-800">
                        <span>{r.productName} · {r.format} : {formatPrice(r.price)}</span>
                        <button
                          type="button"
                          onClick={() => savePartnerPrice("", { id: r.variantId, format: r.format, price: r.price, partnerPrice: null })}
                          disabled={savingVariantId === r.variantId}
                          className="min-h-9 rounded-md border border-red-300 bg-white px-3 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                        >
                          {savingVariantId === r.variantId ? "..." : "Retirer ce prix"}
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {catalogLoading ? (
                <p className="py-6 text-center text-sm text-adm-muted">Chargement du catalogue...</p>
              ) : filteredCatalog.length === 0 ? (
                <p className="py-6 text-center text-sm text-adm-muted">Aucun produit</p>
              ) : (
                <div className="space-y-3">
                  {filteredCatalog.map((product) => (
                    <div key={product.id} className="rounded-lg border border-adm-line p-3">
                      <p className="mb-2 text-sm font-semibold text-adm-ink">{product.name}</p>
                      <div className="space-y-2">
                        {product.variants.map((variant) => {
                          const draft = catalogDraft[variant.id]
                          const value = draft !== undefined ? draft : variant.partnerPrice !== null ? String(variant.partnerPrice) : ""
                          const current = variant.partnerPrice
                          return (
                            <div key={variant.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                              <div className="min-w-0 sm:flex-1">
                                <p className="text-sm text-adm-ink/85">{variant.format}</p>
                                <p className="text-xs text-adm-muted">
                                  Prix public : {formatPrice(variant.price)}
                                  {current !== null && current !== undefined && (
                                    <span className="ml-2 font-medium text-adm-accent">Préférentiel : {formatPrice(current)}</span>
                                  )}
                                  {current !== null && current !== undefined && current > variant.price && (
                                    <span className="ml-2 font-semibold text-red-700">au-dessus du prix public : à corriger</span>
                                  )}
                                </p>
                              </div>
                              <div className="flex items-center gap-2">
                                <input
                                  type="number"
                                  min={0}
                                  step={25}
                                  value={value}
                                  onChange={(e) => setCatalogDraft((prev) => ({ ...prev, [variant.id]: e.target.value }))}
                                  placeholder="Prix préférentiel"
                                  className="w-32 rounded-lg border border-adm-field px-3 py-1.5 text-sm focus:border-primary focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => savePartnerPrice(product.id, variant)}
                                  disabled={savingVariantId === variant.id}
                                  className="shrink-0 rounded-lg bg-linear-to-r from-adm-accent to-adm-deep px-3 py-1.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50"
                                >
                                  {savingVariantId === variant.id ? "..." : current !== null && current !== undefined ? "Mettre à jour" : "Définir"}
                                </button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {collectingSale && (
        <OrderPaymentDialog
          order={{ id: collectingSale.id, orderNumber: collectingSale.orderNumber, clientName: collectingSale.customerName || "Client comptoir", balance: Number(collectingSale.balance ?? 0) }}
          onClose={() => setCollectingSale(null)}
          onDone={(msg) => { setSuccess(msg); setCollectingSale(null); void loadSalesHistory() }}
        />
      )}
    </div>
  )
}
