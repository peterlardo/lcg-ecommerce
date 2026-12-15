"use client"

import { WifiOff } from "lucide-react"

export default function OfflinePage() {
  return (
    <div className="lcg-theme grid min-h-screen place-items-center bg-background px-4 text-center">
      <div className="max-w-md space-y-4 rounded-tile border border-border bg-card p-6 shadow-card-soft sm:p-8">
        <div className="mx-auto grid size-12 place-items-center rounded-xl bg-accent text-accent-foreground"><WifiOff aria-hidden="true" className="size-6" /></div>
        <h1 className="font-display text-2xl font-bold text-foreground">Hors ligne</h1>
        <p className="text-muted-foreground">
          Vous n&apos;êtes pas connecté au serveur LCG. Vérifiez votre connexion réseau puis réessayez.
        </p>
        <button
          onClick={() => window.location.reload()}
          className="inline-flex items-center justify-center rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90"
        >
          Réessayer
        </button>
      </div>
    </div>
  )
}
