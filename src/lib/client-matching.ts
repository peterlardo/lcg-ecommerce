export type MatchRule = "email" | "phone" | "name" | "none"

export interface MatchableClient {
  id: string
  isActive: boolean
  updatedAt?: Date | string | null
  createdAt?: Date | string | null
  email?: string | null
  phone?: string | null
  companyName?: string | null
  tradeName?: string | null
  contactName?: string | null
  firstName?: string | null
  lastName?: string | null
}

export function normalizeEmail(v?: string | null) {
  return (v ?? "").trim().toLowerCase()
}

export function normalizePhone(v?: string | null) {
  return (v ?? "").replace(/\D/g, "")
}

export function normalizeName(v?: string | null) {
  return (v ?? "").trim().toLowerCase().replace(/\s+/g, " ")
}

export function clientNameKeys(c: MatchableClient) {
  const full = normalizeName([c.firstName, c.lastName].filter(Boolean).join(" "))
  return [c.companyName, c.tradeName, c.contactName, full].map(normalizeName).filter(Boolean)
}

export function pickActiveMostRecent<
  T extends { isActive: boolean; updatedAt?: Date | string | null; createdAt?: Date | string | null },
>(items: T[]) {
  const t = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : 0)
  return (
    [...items].sort(
      (a, b) =>
        Number(b.isActive) - Number(a.isActive) ||
        t(b.updatedAt) - t(a.updatedAt) ||
        t(b.createdAt) - t(a.createdAt),
    )[0] || null
  )
}

export function findStrongMatch(
  source: { email?: string | null; phone?: string | null; names: string[] },
  candidates: MatchableClient[],
) {
  const rules: Array<["email" | "phone" | "name", (c: MatchableClient) => boolean]> = [
    ["email", (c) => !!normalizeEmail(source.email) && normalizeEmail(c.email) === normalizeEmail(source.email)],
    ["phone", (c) => !!normalizePhone(source.phone) && normalizePhone(c.phone) === normalizePhone(source.phone)],
    ["name", (c) => source.names.filter(Boolean).some((n) => clientNameKeys(c).includes(n))],
  ]

  for (const [rule, pred] of rules) {
    const matches = candidates.filter(pred)
    if (matches.length === 1) {
      return { match: matches[0], matches, rule: rule as MatchRule, conflict: false }
    }
    if (matches.length > 1) {
      return { match: pickActiveMostRecent(matches), matches, rule: rule as MatchRule, conflict: true }
    }
  }

  return { match: null, matches: [] as MatchableClient[], rule: "none" as const, conflict: false }
}
