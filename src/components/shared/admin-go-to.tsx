"use client"

/**
 * « Aller à… » : ouvre n'importe quelle page de l'administration en tapant son nom (Ctrl + K ou ⌘ + K).
 * Ne propose que les pages du menu de l'utilisateur connecté (sections déjà filtrées par ses droits).
 */
import { useEffect, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { Search } from "lucide-react"
import { searchNavLinks, type NavSearchSection } from "@/lib/nav-search"

export function AdminGoTo({ sections, compact = false }: { sections: NavSearchSection[]; compact?: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const results = useMemo(() => searchNavLinks(sections, query).slice(0, 12), [sections, query])

  const show = () => {
    setQuery("")
    setActive(0)
    setOpen(true)
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault()
        show()
      }
    }
    document.addEventListener("keydown", onKeyDown)
    return () => document.removeEventListener("keydown", onKeyDown)
  }, [])

  useEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])

  const go = (href: string) => {
    setOpen(false)
    router.push(href)
  }

  return (
    <>
      <button
        type="button"
        onClick={show}
        aria-label="Aller à une page"
        className={compact
          ? "rounded-full p-2.5 text-adm-muted transition-colors hover:bg-adm-head hover:text-adm-ink"
          : "flex min-h-10 items-center gap-2 rounded-full bg-adm-head px-3.5 text-sm text-adm-muted transition-colors hover:text-adm-ink"}
      >
        <Search className="h-4 w-4 shrink-0" />
        {!compact && (
          <>
            <span className="hidden 2xl:inline">Aller à…</span>
            <kbd className="hidden rounded-md border border-adm-line bg-white px-1.5 text-[11px] font-medium 2xl:inline">Ctrl K</kbd>
          </>
        )}
      </button>

      {open && (
        <div className="fixed inset-0 z-[60] flex items-start justify-center bg-adm-ink/30 px-3 pt-[12vh]" onMouseDown={() => setOpen(false)}>
          <div
            role="dialog"
            aria-label="Aller à une page"
            className="w-full max-w-lg overflow-hidden rounded-tile border border-adm-line bg-white shadow-2xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-adm-line px-4">
              <Search className="h-4 w-4 shrink-0 text-adm-muted" />
              <input
                ref={inputRef}
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setActive(0)
                }}
                onKeyDown={(event) => {
                  if (event.key === "Escape") setOpen(false)
                  else if (event.key === "ArrowDown") {
                    event.preventDefault()
                    setActive((i) => Math.min(i + 1, results.length - 1))
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault()
                    setActive((i) => Math.max(i - 1, 0))
                  } else if (event.key === "Enter" && results[active]) go(results[active].href)
                }}
                placeholder="Aller à… (nom de la page)"
                className="min-h-12 flex-1 bg-transparent text-base text-adm-ink outline-none placeholder:text-adm-muted"
              />
            </div>
            <ul className="max-h-[50vh] overflow-y-auto py-1.5">
              {results.length === 0 && <li className="px-4 py-3 text-sm text-adm-muted">Aucune page ne correspond.</li>}
              {results.map((result, index) => (
                <li key={result.href}>
                  <button
                    type="button"
                    onMouseEnter={() => setActive(index)}
                    onClick={() => go(result.href)}
                    className={`flex min-h-11 w-full items-center justify-between gap-3 px-4 text-left text-sm ${index === active ? "bg-adm-soft text-adm-ink" : "text-adm-ink"}`}
                  >
                    <span className="font-medium">{result.label}</span>
                    <span className="text-xs text-adm-muted">{result.group}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </>
  )
}
