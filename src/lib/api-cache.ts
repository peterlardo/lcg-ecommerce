// Cache à 2 niveaux pour les endpoints publics (boutique) :
// 1. Cache edge Cloudflare (Cache API `caches.default`) — partagé par tous les isolates du colo.
// 2. Cache mémoire TTL dans le Worker — le plus rapide, isolate-local.
// Le Worker tourne à Francfort (placement ciblé) : le cache profite à tous les visiteurs.
// Ne JAMAIS utiliser pour des réponses authentifiées / par utilisateur.

const store = new Map<string, { expiresAt: number; value: unknown }>()

/** In-flight : un seul exécute fn, les autres attendent la même promesse. */
const inflight = new Map<string, Promise<unknown>>()

/** Headers pour les GET publics : navigateur 30 s, edge/CDN 60 s, revalidate en arrière-plan. */
export const PUBLIC_CACHE_CONTROL = "public, max-age=30, s-maxage=60, stale-while-revalidate=120"

/** Clé d'URL synthétique pour la Cache API Cloudflare (namespace interne, jamais routée). */
export function edgeCacheUrl(key: string): string {
  return `https://lcg-api-cache.internal/${encodeURIComponent(key)}`
}

type EdgeCacheLike = {
  match(request: Request): Promise<Response | undefined>
  put(request: Request, response: Response): Promise<void>
  delete(request: Request): Promise<boolean>
}

/** Cache edge si présent (Workers) ; null en dev Node local. */
function getEdgeCache(): EdgeCacheLike | null {
  try {
    const g = globalThis as { caches?: { default?: EdgeCacheLike } }
    const edge = g.caches?.default
    if (edge && typeof edge.match === "function" && typeof edge.put === "function") {
      return edge
    }
  } catch {
    /* pas d'environnement Cache API */
  }
  return null
}

/** Clés écrites sur l'edge dans cette isolate (pour clearApiCache). */
const edgeKeys = new Set<string>()

async function edgeMatch<T>(key: string): Promise<T | undefined> {
  const edge = getEdgeCache()
  if (!edge) return undefined
  try {
    const res = await edge.match(new Request(edgeCacheUrl(key), { method: "GET" }))
    if (!res) return undefined
    return (await res.json()) as T
  } catch {
    return undefined
  }
}

async function edgePut(key: string, value: unknown, ttlSec: number): Promise<void> {
  const edge = getEdgeCache()
  if (!edge) return
  try {
    await edge.put(
      new Request(edgeCacheUrl(key), { method: "GET" }),
      new Response(JSON.stringify(value), {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": `public, max-age=${ttlSec}`,
        },
      }),
    )
    edgeKeys.add(key)
  } catch {
    /* best-effort : l'edge n'est jamais bloquant */
  }
}

/**
 * Retourne la valeur de `fn` mise en cache pour `key` pendant `ttlSec` secondes.
 * - TTL ≤ 0 → toujours frais (passe direct par fn).
 * - Erreur dans fn → rien n'est caché, l'erreur se propage.
 * - Appels concurrents sur la même clé → une seule exécution de fn.
 * - Lecture : mémoire isolate → edge Cloudflare → fn. Écriture : mémoire + edge.
 */
export async function cachedJson<T>(key: string, ttlSec: number, fn: () => Promise<T>): Promise<T> {
  if (ttlSec > 0) {
    const hit = store.get(key)
    if (hit && hit.expiresAt > Date.now()) {
      return hit.value as T
    }
    const pending = inflight.get(key)
    if (pending) {
      return pending as Promise<T>
    }
    // Edge : seul chemin async avant l'enregistrement inflight → re-vérifier après l'await
    // (une requête concurrente a pu remplir le store ou l'inflight pendant ce temps).
    const edge = getEdgeCache()
    if (edge) {
      try {
        const res = await edge.match(new Request(edgeCacheUrl(key), { method: "GET" }))
        if (res) {
          const edgeValue = (await res.json()) as T
          store.set(key, { expiresAt: Date.now() + ttlSec * 1000, value: edgeValue })
          return edgeValue
        }
      } catch {
        /* edge indisponible → fn */
      }
      const hit2 = store.get(key)
      if (hit2 && hit2.expiresAt > Date.now()) {
        return hit2.value as T
      }
      const pending2 = inflight.get(key)
      if (pending2) {
        return pending2 as Promise<T>
      }
    }
  }

  const run = (async () => {
    try {
      const value = await fn()
      if (ttlSec > 0) {
        store.set(key, { expiresAt: Date.now() + ttlSec * 1000, value })
        await edgePut(key, value, ttlSec)
      }
      return value
    } finally {
      inflight.delete(key)
    }
  })()

  if (ttlSec > 0) {
    inflight.set(key, run)
  }
  return run as Promise<T>
}

/** Vide le cache mémoire et tente de purger les clés edge connues (tests / invalidation grossière). */
export async function clearApiCache(): Promise<void> {
  store.clear()
  inflight.clear()
  const edge = getEdgeCache()
  if (edge && edgeKeys.size > 0) {
    await Promise.all(
      [...edgeKeys].map(async (key) => {
        try {
          await edge.delete(new Request(edgeCacheUrl(key), { method: "GET" }))
        } catch {
          /* best-effort */
        }
      }),
    )
  }
  edgeKeys.clear()
}
