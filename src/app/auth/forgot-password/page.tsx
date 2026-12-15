"use client"

import { useState } from "react"
import Link from "next/link"

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("")
  const [message, setMessage] = useState("")
  const [error, setError] = useState("")
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError("")
    setMessage("")
    setLoading(true)

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      })
      const data = await res.json()
      setMessage(data.message || "Un lien de réinitialisation a été envoyé.")
    } catch {
      setError("Erreur de connexion. Veuillez réessayer.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex min-h-screen w-full items-center justify-center lcg-theme bg-hero-gradient p-4 sm:p-8">

      <div className="w-full max-w-xl">
        <div className="flex flex-1 flex-col justify-center rounded-3xl border border-border bg-card p-5 shadow-frost sm:p-9">
          <div className="mb-8 flex flex-col items-center text-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- Logo statique simple (fichier public), next/image non requis */}
            <img
              src="/logo-lcg.jpeg"
              alt="LCG — La Congolaise des Glaçons"
              className="size-16 rounded-full object-cover ring-4 ring-accent sm:size-20"
            />
            <h1 className="mt-5 font-display text-2xl font-bold text-foreground sm:text-3xl">
              Mot de passe oublié
            </h1>
            <p className="mt-2 text-base text-muted-foreground">
              Entrez votre email pour recevoir un lien de réinitialisation
            </p>
          </div>

          {message ? (
            <div className="mx-auto w-full max-w-xl space-y-4">
              <div className="rounded-xl border border-green-200 bg-green-50 p-5 text-base text-green-700">
                {message}
              </div>
              <Link
                href="/auth/personnel"
                className="block w-full rounded-xl bg-primary px-6 py-4 text-center text-lg font-semibold text-white shadow-md transition-all hover:bg-primary/90 hover:shadow-lg"
              >
                Retour à la connexion
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mx-auto w-full max-w-xl space-y-6">
              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-base text-red-600">
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="email" className="mb-2 block text-base font-medium text-foreground">
                  Email professionnel
                </label>
                <input
                  id="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus
                  className="w-full rounded-xl border border-input bg-background px-5 py-4 text-lg text-foreground transition-colors focus:border-primary"
                  placeholder="nom@lcg.cg"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full rounded-xl bg-primary px-6 py-4 text-lg font-semibold text-white shadow-card-soft transition-all hover:bg-primary/90 hover:shadow-lg disabled:cursor-not-allowed disabled:opacity-50"
              >
                {loading ? (
                  <span className="inline-flex items-center gap-2">
                    <svg className="h-5 w-5 animate-spin" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" /><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" /></svg>
                    Envoi en cours...
                  </span>
                ) : (
                  "Envoyer le lien de réinitialisation"
                )}
              </button>

              <div className="text-center">
                <Link
                  href="/auth/personnel"
                  className="text-base text-muted-foreground underline underline-offset-4 transition-colors hover:text-foreground"
                >
                  Retour à la connexion
                </Link>
              </div>
            </form>
          )}
        </div>

        <p className="mt-6 text-center text-sm text-white/40">
          © {new Date().getFullYear()} La Congolaise des Glaçons — Espace réservé au personnel
        </p>
      </div>
    </div>
  )
}
