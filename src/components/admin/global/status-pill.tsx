"use client"

import { getStatusLabel } from "@/lib/utils"
import { Pill, statusTone } from "@/components/admin/ui"

/** Pastille de statut colorée, aux couleurs du design « tuiles » (tonalité donnée par statusTone). */
export function StatusPill({ status, label }: { status: string; label?: string }) {
  return <Pill tone={statusTone(status)}>{label ?? getStatusLabel(status)}</Pill>
}
