"use client"

import { useState, useEffect, useCallback } from "react"
import Image from "next/image"
import Link from "next/link"
import { ArrowRight } from "lucide-react"

const slides = [
  {
    image: "/assets/hero-ice.jpg",
    alt: "Glaçons en eau minérale LCG plongeant dans l'eau",
    title: (
      <>
        La fraîcheur pure,<br />
        livrée chez vous.
      </>
    ),
    description:
      "LCG produit des glaçons haut de gamme à base d'eau minérale : cubes, glace pilée, sphères et blocs. Commandez en ligne ou réservez pour vos événements.",
    cta: { href: "/produits", label: "Commander des glaçons" },
    ctaSecondary: { href: "/professionnels", label: "Offres professionnels" },
  },
  {
    image: "/assets/production.jpg",
    alt: "Unité de production hygiénique de glaçons LCG",
    title: (
      <>
        Production artisanale,<br />
        qualité garantie.
      </>
    ),
    description:
      "Notre unité de production à Ouenzé, Brazzaville, transforme une eau minérale rigoureusement contrôlée en glaçons cristallins. Chaque lot est tracé et conditionné en sachets scellés.",
    cta: { href: "/a-propos", label: "Découvrir LCG" },
    ctaSecondary: { href: "/produits", label: "Voir nos glaçons" },
  },
  {
    image: "/assets/qualité.png",
    alt: "Contrôle qualité des glaçons en laboratoire",
    title: (
      <>
        Contrôle qualité des glaçons<br />
        en laboratoire.
      </>
    ),
    description:
      "Chaque lot de glaçons est rigoureusement testé en laboratoire pour garantir la pureté, l'hygiène et la conformité aux normes les plus exigeantes avant d'arriver chez vous.",
    cta: { href: "/a-propos", label: "Notre processus" },
    ctaSecondary: { href: "/produits", label: "Voir nos glaçons" },
  },
]

const INTERVAL = 10000

export function HeroSlider() {
  const [current, setCurrent] = useState(0)
  const [paused, setPaused] = useState(false)
  const [hasFocus, setHasFocus] = useState(false)

  const next = useCallback(() => {
    setCurrent((i) => (i + 1) % slides.length)
  }, [])

  useEffect(() => {
    if (paused || hasFocus || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const id = setTimeout(next, INTERVAL)
    return () => clearTimeout(id)
  }, [current, hasFocus, next, paused])

  return (
    <section
      className="mx-auto max-w-6xl px-4 pt-8 sm:pt-12"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setHasFocus(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setHasFocus(false)
      }}
    >
      <div className="grid items-stretch gap-3 rounded-[1.75rem] border border-border bg-card p-3 shadow-card-soft lg:grid-cols-[1.05fr_1fr] lg:p-4">
        <div className="self-center px-4 py-6 sm:px-8 sm:py-10 lg:py-12">
          <h1 className="max-w-[19ch] text-balance font-display text-[clamp(1.9rem,4.4vw,3.4rem)] font-bold leading-[1.1] tracking-tight">
            {slides[current].title}
          </h1>
          <p className="mt-5 max-w-[48ch] text-base leading-relaxed text-muted-foreground sm:text-lg">
            {slides[current].description}
          </p>
          <div className="mt-7 flex flex-wrap gap-2.5">
            <Link
              href={slides[current].cta.href}
              className="inline-flex min-h-11 items-center gap-2 rounded-full bg-lime-highlight px-4 py-2.5 text-sm font-extrabold text-foreground transition-colors hover:bg-[#c9ed6f]"
            >
              {slides[current].cta.label}
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href={slides[current].ctaSecondary.href}
              className="inline-flex min-h-11 items-center rounded-full bg-accent px-4 py-2.5 text-sm font-bold text-accent-foreground transition-colors hover:bg-primary hover:text-primary-foreground"
            >
              {slides[current].ctaSecondary.label}
            </Link>
          </div>
        </div>

        <div className="relative isolate min-h-52 overflow-hidden rounded-[1.2rem] bg-hero-gradient sm:min-h-72 lg:min-h-104">
          {slides.map((slide, i) => (
            <Image
              key={slide.image}
              src={slide.image}
              alt={slide.alt}
              aria-hidden={i !== current}
              fill
              sizes="(min-width: 1160px) 535px, (min-width: 1024px) 48vw, 95vw"
              className={`object-cover transition-opacity duration-700 motion-reduce:transition-none ${i === current ? "opacity-100" : "opacity-0"}`}
              loading={i === 0 ? "eager" : undefined}
              fetchPriority={i === 0 ? "high" : undefined}
            />
          ))}
          <div className="absolute right-3 bottom-3 flex rounded-full bg-deep p-0.5">
            {slides.map((slide, i) => (
              <button
                key={slide.image}
                type="button"
                onClick={() => setCurrent(i)}
                aria-label={`Diapositive ${i + 1}`}
                aria-current={i === current ? "true" : undefined}
                className="grid size-11 cursor-pointer place-items-center rounded-full focus-visible:outline-white focus-visible:-outline-offset-3"
              >
                <span aria-hidden="true" className={`h-1.5 rounded-full ${i === current ? "w-5 bg-lime-highlight" : "w-2 bg-white/70"}`} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
