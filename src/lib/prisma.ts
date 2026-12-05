import { PrismaClient } from "@prisma/client"
import { PrismaNeon } from "@prisma/adapter-neon"
import { neonConfig } from "@neondatabase/serverless"
import { getCloudflareContext } from "@opennextjs/cloudflare"

// Node (local dev): TCP driver via @prisma/adapter-pg — persistent connection
// pool, far lower latency per query than the Neon HTTP driver.
// Workers (production): Hyperdrive + @prisma/adapter-pg — Hyperdrive proxies
// Postgres over TCP (Cloudflare-edge sockets), avoiding outbound WebSockets to
// external hosts (blocked on the edge) AND retaining interactive transactions.
// Falls back to Neon HTTP mode (poolQueryViaFetch) without the binding.
function pooledUrl(): string {
  const url = new URL(process.env.DATABASE_URL!)
  url.hostname = url.hostname.replace(/^(ep-[^.]+)\./, "$1-pooler.")
  return url.toString()
}

function directUrl(): string {
  const url = new URL(process.env.DATABASE_URL!)
  url.hostname = url.hostname.replace(/-pooler\./, ".")
  return url.toString()
}

function createPgClient(connectionString: string): PrismaClient {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Pool } = require("pg") as typeof import("pg")
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { PrismaPg } = require("@prisma/adapter-pg") as typeof import("@prisma/adapter-pg")
  // Base locale (essais sur le poste de développement) : pas de chiffrement.
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(new URL(connectionString).hostname)
  const pool = new Pool({
    connectionString,
    max: 10,
    ssl: local ? false : { rejectUnauthorized: false },
  })
  const adapter = new PrismaPg(pool)
  return new PrismaClient({ adapter, transactionOptions: { maxWait: 5000, timeout: 15000 } })
}

function createHyperdriveClient(): PrismaClient {
  const { env } = getCloudflareContext()
  const binding = (env as { HYPERDRIVE?: { connectionString: string } }).HYPERDRIVE
  if (!binding?.connectionString) {
    return createNeonClient()
  }
  return createPgClient(binding.connectionString)
}

function createNeonClient(): PrismaClient {
  // Works only via HTTP on Cloudflare Workers (WS outbound unsupported).
  neonConfig.poolQueryViaFetch = true
  const adapter = new PrismaNeon({ connectionString: pooledUrl() })
  return new PrismaClient({ adapter, transactionOptions: { maxWait: 5000, timeout: 15000 } })
}

function createNodeClient(): PrismaClient {
  return createPgClient(directUrl())
}

function isNodeRuntime(): boolean {
  // nodejs_compat in Workerd also defines process.versions.node, so detect the
  // Cloudflare context symbol (defined only in the Workers entrypoint init.js).
  const cfContext = typeof globalThis !== "undefined"
    && Object.getOwnPropertyDescriptor(globalThis, Symbol.for("__cloudflare-context__")) !== undefined
  if (cfContext) {
    return false
  }
  return typeof process !== "undefined" && typeof process.versions?.node === "string"
}

const nodeGlobal = globalThis as unknown as { lcgPrisma?: PrismaClient }

// Workers : UN PrismaClient par requête (jamais par isolate, jamais par appel).
//
// Pourquoi pas un singleton global : le runtime I/O de workerd est lié à la
// requête qui crée le socket — un pool réutilisé entre deux requêtes reçoit des
// réponses "morte" et pend à jamais (« Worker's code had hung » → 500 vide).
//
// Pourquoi pas `cache()` de React : hors rendu RSC il n'y a pas de dispatcher,
// c'est un no-op → chaque appel créait un NOUVEAU client (16 par /api/reports,
// ~156 Mo de heap → 503 "Worker exceeded memory limit").
//
// OpenNext stocke le contexte Cloudflare dans un AsyncLocalStorage avec un
// objet NEUF par requête (templates/init.js : `ALS.run({env,ctx,cf}, …)`) →
// c'est la clé parfaite : client unique pendant toute la requête, puis
// libéré (GC) dès que la requête se termine.
const requestClients = new WeakMap<object, PrismaClient>()

export const getPrisma = (): PrismaClient => {
  if (isNodeRuntime()) {
    if (!nodeGlobal.lcgPrisma) {
      nodeGlobal.lcgPrisma = createNodeClient()
    }
    return nodeGlobal.lcgPrisma
  }
  // getCloudflareContext() lève une erreur hors requête — comportement identique
  // à l'ancien cache() qui appelait createHyperdriveClient() au premier miss.
  const ctx = getCloudflareContext()
  let client = requestClients.get(ctx)
  if (!client) {
    client = createHyperdriveClient()
    requestClients.set(ctx, client)
  }
  return client
}