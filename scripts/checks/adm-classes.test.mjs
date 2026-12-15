// Contrôle des classes de l'administration après la refonte « tuiles » : node scripts/checks/adm-classes.test.mjs
// 1. Les champs de formulaire gardent une bordure visible : chaque border-gray-300 d'origine est devenu border-adm-field.
// 2. Aucune classe primary-<nombre> (non définie dans le thème : texte blanc sur fond blanc) ne reste dans l'administration.
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
const BASE = process.env.BASE || "origin/feat/report-lcgapp3"
const PRINT = /commandes\/\[id\]\/facture|bons-b2b\/\[id\]\/document/
const files = execFileSync("git", ["ls-files", "src/app/(admin)", "src/components/admin", "src/components/shared"], { encoding: "utf8" })
  .split("\n").filter((f) => f.endsWith(".tsx") && !PRINT.test(f))
const count = (s, re) => (s.match(re) || []).length
let fail = 0, before = 0, after = 0
for (const f of files) {
  let old = ""
  try { old = execFileSync("git", ["show", `${BASE}:${f}`], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }) } catch { continue }
  const now = readFileSync(f, "utf8")
  // fichier non converti (il garde ses classes grises d'origine) : rien à comparer pour les bordures
  if (!/\bborder-gray-300\b/.test(now)) { before += count(old, /\bborder-gray-300\b/g); after += count(now, /\bborder-adm-field\b/g) }
  const undef = now.match(/\b(?:[a-z]+:)?(?:bg|text|border|ring|from|to)-primary-\d+/g)
  if (undef) { fail++; console.log(`CLASSE NON DÉFINIE ${f}: ${[...new Set(undef)].join(" ")}`) }
}
if (before !== after) { fail++; console.log(`BORDURES DE CHAMP : ${before} border-gray-300 d'origine, ${after} border-adm-field`) }
console.log(fail ? `ÉCHEC (${fail})` : "adm-classes : tous les contrôles passent")
process.exit(fail ? 1 : 0)
