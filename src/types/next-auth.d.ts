import { DefaultSession } from "next-auth"

type Role = string
type SessionPermission = { module: string; canView: boolean; canCreate: boolean; canEdit: boolean; canDelete: boolean }

declare module "next-auth" {
  interface User {
    role?: Role
    sessionId?: string
    partnerId?: string | null
  }
  interface Session {
    user: {
      id: string
      role: Role
      permissions: SessionPermission[]
      sessionId?: string
      /** voit tous les clients et documents B2B, pas seulement les siens */
      supervisesB2b?: boolean
      partnerId: string | null
    } & DefaultSession["user"]
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    role: Role
    id: string
    permissions?: SessionPermission[]
    sessionId?: string
    partnerId?: string | null
  }
}
