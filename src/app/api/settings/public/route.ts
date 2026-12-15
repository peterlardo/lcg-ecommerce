import { NextResponse } from "next/server"
import { getSettings } from "@/lib/settings"
import { cachedJson, PUBLIC_CACHE_CONTROL } from "@/lib/api-cache"

export const dynamic = "force-dynamic"

/** Réglages utiles à la boutique (frais de livraison, coordonnées) : lisibles sans connexion. */
export async function GET() {
  try {
    const data = await cachedJson("settings-public", 60, async () => {
      const { general, delivery, payment } = await getSettings()
      return { general, delivery, payment }
    })
    return NextResponse.json(data, { headers: { "Cache-Control": PUBLIC_CACHE_CONTROL } })
  } catch (error) {
    console.error("GET settings/public error:", error)
    // sans réglages lisibles, la boutique garde ses valeurs par défaut (livraison gratuite)
    return NextResponse.json({ general: {}, delivery: {}, payment: {} })
  }
}
