/**
 * Recherche « Aller à… » de l'administration (Ctrl + K).
 * Cherche parmi les liens que le rôle connecté a le droit de voir (les sections déjà filtrées du menu),
 * sans tenir compte des accents ni des majuscules.
 */
import { slugify } from "./utils"

export interface NavSearchSection {
  title: string
  links: { href: string; label: string }[]
}

export interface NavSearchResult {
  href: string
  label: string
  group: string
}

/** Liens dont le libellé ou le groupe contient la requête : d'abord ceux dont le libellé commence par elle, puis le contient, puis ceux trouvés par le groupe. */
export function searchNavLinks(sections: NavSearchSection[], query: string): NavSearchResult[] {
  const q = slugify(query)
  const seen = new Set<string>()
  const ranked: { r: NavSearchResult; rank: number; i: number }[] = []
  let i = 0
  for (const section of sections) {
    const group = slugify(section.title)
    for (const link of section.links) {
      if (seen.has(link.href)) continue
      const label = slugify(link.label)
      const rank = !q ? 0 : label.startsWith(q) ? 0 : label.includes(q) ? 1 : group.includes(q) ? 2 : -1
      if (rank < 0) continue
      seen.add(link.href)
      ranked.push({ r: { href: link.href, label: link.label, group: section.title }, rank, i: i++ })
    }
  }
  return ranked.sort((a, b) => a.rank - b.rank || a.i - b.i).map((x) => x.r)
}
