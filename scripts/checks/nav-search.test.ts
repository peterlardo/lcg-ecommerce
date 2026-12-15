// Test de la recherche « Aller à… » de l'administration : npx tsx scripts/checks/nav-search.test.ts
import assert from "node:assert/strict"
import { searchNavLinks } from "../../src/lib/nav-search"

const S = [
  { title: "Pilotage", links: [{ href: "/admin", label: "Tableau de bord" }, { href: "/admin/rapports", label: "Rapports" }] },
  { title: "Ventes", links: [{ href: "/admin/caisse", label: "Caisse" }, { href: "/admin/ventes", label: "Ventes" }] },
  {
    title: "Opérations",
    links: [
      { href: "/admin/stock", label: "Stock" },
      { href: "/admin/etat-stock", label: "État de stock & caisse" },
      { href: "/admin/tracabilite", label: "Traçabilité" },
    ],
  },
  { title: "Commercial", links: [{ href: "/admin/rapports", label: "Rapports" }] },
]

for (const q of ["traca", "Traçabilité", "TRAÇA"]) {
  assert.equal(searchNavLinks(S, q)[0]?.href, "/admin/tracabilite", `« ${q} » doit trouver Traçabilité en premier`)
}

const caissiere = [{ title: "Ventes", links: [{ href: "/admin/caisse", label: "Caisse" }, { href: "/admin/ventes", label: "Ventes" }] }]
assert.deepEqual(searchNavLinks(caissiere, "stock"), [], "une caissière ne doit pas trouver le stock")

const distinct = new Set(S.flatMap((s) => s.links.map((l) => l.href))).size
assert.equal(searchNavLinks(S, "").length, distinct, "requête vide : tous les liens, sans doublon")
assert.equal(searchNavLinks(S, "rapports").filter((r) => r.href === "/admin/rapports").length, 1, "un lien présent dans deux groupes n'apparaît qu'une fois")

// libellé qui commence par la requête avant libellé qui la contient
const stock = searchNavLinks(S, "stock").map((r) => r.href)
assert.deepEqual(stock.slice(0, 2), ["/admin/stock", "/admin/etat-stock"])
// recherche par nom de groupe
assert.ok(searchNavLinks(S, "operations").some((r) => r.href === "/admin/tracabilite"), "le nom du groupe compte aussi")

console.log("nav-search : tous les contrôles passent")
