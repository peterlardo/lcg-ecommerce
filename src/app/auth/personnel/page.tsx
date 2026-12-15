"use client"

import { useState } from "react"
import Image from "next/image"
import { signIn } from "next-auth/react"
import { useRouter } from "next/navigation"
import Link from "next/link"

const DEVICE_KEY = "lcg-device-id"

/** Identifiant de cet appareil, tiré au hasard une fois pour toutes : il distingue deux appareils du même modèle. */
function getDeviceId(): string | undefined {
  try {
    let id = window.localStorage.getItem(DEVICE_KEY)
    if (!id) {
      id = crypto.randomUUID()
      window.localStorage.setItem(DEVICE_KEY, id)
    }
    return id
  } catch {
    return undefined
  }
}

export default function PersonnelLoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)
  // Compte déjà ouvert ailleurs : propose de reprendre la session ici (l'autre poste est déconnecté)
  const [busy, setBusy] = useState(false)

  const handleSubmit = async (e: React.FormEvent, takeover = false) => {
    e.preventDefault()
    setError("")
    setBusy(false)
    setLoading(true)

    try {
      const result = await signIn("credentials", {
        email,
        password,
        deviceId: getDeviceId() ?? "",
        takeover: takeover ? "1" : "",
        redirect: false,
      })

      if (result?.error) {
        const open = result.code === "session_ouverte"
        setBusy(open)
        setError(
          open
            ? "Ce compte est déjà connecté sur un autre appareil (inactif depuis moins de 10 minutes)."
            : "Email ou mot de passe incorrect. Vérifiez l'adresse (nom@lcg.cg) et le mot de passe."
        )
        setLoading(false)
        return
      }

      const callbackUrl = new URLSearchParams(window.location.search).get("callbackUrl")
      router.push(callbackUrl || "/admin")
      router.refresh()
    } catch {
      setError("Erreur de connexion. Veuillez réessayer.")
      setLoading(false)
    }
  }

  return (
    <div className="lcg-theme pos-touch flex min-h-screen w-full flex-col items-center justify-center bg-hero-gradient px-4 py-10 sm:px-6">
      <div className="w-full max-w-xl">
        <div className="flex flex-col items-center text-center">
          <div className="rounded-full bg-white p-3 shadow-frost sm:p-4">
            <Image
              src="/logo-lcg-transparent.png"
              alt="LCG — La Congolaise des Glaçons"
              width={104}
              height={101}
              loading="eager"
              className="h-14 w-auto object-contain sm:h-16"
            />
          </div>
          <h1 className="mt-6 font-display text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Gestion des Ventes
          </h1>
          <p className="mt-2 text-base text-white/70 sm:text-lg">Espace staff &amp; administration</p>
        </div>

        <form onSubmit={handleSubmit} className="mt-7 space-y-5 rounded-[1.75rem] border border-border bg-card p-5 text-foreground shadow-frost sm:p-8">
          {error && (
            <div
              role="alert"
              className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-base text-red-800"
            >
              {error}
            </div>
          )}
          {busy && (
            <button
              type="button"
              disabled={loading}
              onClick={(e) => void handleSubmit(e as unknown as React.FormEvent, true)}
              className="w-full rounded-xl bg-accent px-6 py-3.5 text-base font-bold text-accent-foreground transition hover:bg-muted disabled:opacity-60"
            >
              Me connecter ici et déconnecter l&apos;autre appareil
            </button>
          )}

          <div>
            <label htmlFor="email" className="mb-2 block text-sm font-semibold">
              Email professionnel
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
              placeholder="nom@lcg.cg"
              className="w-full rounded-xl border border-input bg-background px-4 py-3 text-base placeholder:text-muted-foreground"
            />
          </div>

          <div>
            <label htmlFor="password" className="mb-2 block text-sm font-semibold">
              Mot de passe
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              placeholder="••••••••"
              className="w-full rounded-xl border border-input bg-background px-4 py-3 text-base placeholder:text-muted-foreground"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-lime-highlight px-6 py-3.5 text-base font-extrabold text-foreground transition-colors hover:bg-[#c9ed6f] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading ? (
              <span className="inline-flex items-center justify-center gap-2">
                <svg
                  className="h-5 w-5 animate-spin"
                  viewBox="0 0 24 24"
                  fill="none"
                  aria-hidden="true"
                >
                  <circle className="opacity-30" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path
                    className="opacity-90"
                    fill="currentColor"
                    d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z"
                  />
                </svg>
                Connexion…
              </span>
            ) : (
              "Accéder au tableau de bord"
            )}
          </button>

          <div className="text-center">
            <Link
              href="/auth/forgot-password"
              className="text-sm font-semibold text-primary underline underline-offset-4"
            >
              Mot de passe oublié ?
            </Link>
          </div>
        </form>

        <p className="mt-6 text-center text-xs text-white/75">
          © {new Date().getFullYear()} La Congolaise des Glaçons — Espace réservé au personnel
        </p>
      </div>
    </div>
  )
}
