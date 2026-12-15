#!/usr/bin/env node
/**
 * Contrôle de parité d'un écran pendant la refonte « tuiles » de l'administration.
 *
 * Compare les textes visibles d'un fichier .tsx à ceux de sa version de référence (branche
 * feat/report-lcgapp3 par défaut) et signale tout texte disparu : un bouton, une colonne, un
 * filtre ou un libellé perdu pendant la refonte. Seul l'affichage doit changer (spec §2).
 *
 * Usage : node scripts/checks/ui-parity.mjs <chemin/page.tsx> [ref] [fichier courant à la place]
 * Sortie : « MANQUANT: <texte> » par texte disparu ; code 1 s'il en manque, 0 sinon.
 */
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import ts from "typescript"

const [file, ref = "feat/report-lcgapp3", currentOverride] = process.argv.slice(2)
if (!file) {
  console.error("usage: ui-parity.mjs <chemin/page.tsx> [ref]")
  process.exit(2)
}

const TEXT_PROPS = new Set(["label", "title", "placeholder", "aria-label", "emptyLabel", "description"])
const norm = (s) => s.replace(/\s+/g, " ").trim()

/** Textes visibles d'un source TSX : texte JSX, chaînes passées en enfant ou en attribut de libellé, et `label:` / `title:` des listes d'options. */
function visibleTexts(source) {
  const sf = ts.createSourceFile("x.tsx", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const out = new Set()
  const add = (s) => {
    const t = norm(s)
    if (t && /\p{L}/u.test(t)) out.add(t)
  }
  const isStr = (n) => n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))
  const visit = (node) => {
    if (ts.isJsxText(node)) add(node.text)
    else if (ts.isJsxExpression(node) && isStr(node.expression) && !ts.isJsxAttribute(node.parent)) add(node.expression.text)
    else if (ts.isJsxAttribute(node) && TEXT_PROPS.has(node.name.getText(sf))) {
      const init = node.initializer
      if (isStr(init)) add(init.text)
      else if (init && ts.isJsxExpression(init) && isStr(init.expression)) add(init.expression.text)
    } else if (ts.isPropertyAssignment(node) && ["label", "title"].includes(node.name.getText(sf)) && isStr(node.initializer)) {
      add(node.initializer.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return out
}

const gitPath = file.replace(/\\/g, "/")
let before
try {
  before = execFileSync("git", ["show", `${ref}:${gitPath}`], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] })
} catch {
  console.log(`(absent de ${ref} : nouveau fichier, rien à comparer)`)
  process.exit(0)
}
const after = readFileSync(currentOverride ?? file, "utf8")
const now = visibleTexts(after)
const missing = [...visibleTexts(before)].filter((t) => !now.has(t))
for (const t of missing) console.log(`MANQUANT: ${t}`)
console.log(`${missing.length} manquant(s) — ${file}`)
process.exit(missing.length ? 1 : 0)
