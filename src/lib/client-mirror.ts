import type { Prisma, PrismaClient } from "@prisma/client"

type Db = PrismaClient | Prisma.TransactionClient

/**
 * Miroir neutralisé : la fusion clients B2B/partenaires rend B2BClient obsolète.
 * Ces fonctions sont conservées comme no-op pour compatibilité des importeurs non migrés.
 */
export interface MirrorableClient {
  id: string
  type: "B2B" | "B2C"
  companyName: string | null
  tradeName: string | null
  contactName: string | null
  firstName: string | null
  lastName: string | null
  email: string | null
  phone: string | null
  address: string | null
  city: string | null
  latitude: number | null
  longitude: number | null
  category: string | null
  isActive: boolean
}

export async function createClientMirror(_db: Db, _client: MirrorableClient): Promise<void> {
  // no-op: miroir supprimé
}

export async function updateClientMirror(_db: Db, _client: MirrorableClient): Promise<void> {
  // no-op: miroir supprimé
}

export async function updateClientMirrorGeo(_db: Db, _clientId: string, _latitude: number, _longitude: number): Promise<void> {
  // no-op: miroir supprimé
}

export async function deactivateClientMirror(_db: Db, _clientId: string): Promise<void> {
  // no-op: miroir supprimé
}
