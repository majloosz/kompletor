// Pary stanowisko–reguła automatu po „Spakowane” zapisane wprost w ustawieniach firmy, z pominięciem
// `ustawNadaniePoPakowaniu` (od decyzji „nadanie tylko z guzika” 2026-12-19 nie da się ich włączyć). Udaje konfigurację
// zapisaną przed decyzją: testy sprawdzają, że taka para nic nie nadaje.
import type { Prisma, PrismaClient } from '@prisma/client'
import { paryNadaniaPoPakowaniu } from '@/lib/wysylka/nadanie-po-pakowaniu'

export async function zapiszParyWprost(db: PrismaClient, pary: { stationId: string; ruleId: string }[]) {
  const org = await db.organization.findFirstOrThrow({ select: { id: true, settings: true } })
  const s = (org.settings ?? {}) as Prisma.JsonObject
  await db.organization.update({ where: { id: org.id }, data: { settings: { ...s, nadaniePoPakowaniu: pary } } })
}

export async function paryWBazie(db: PrismaClient) {
  const org = await db.organization.findFirstOrThrow({ select: { settings: true } })
  return paryNadaniaPoPakowaniu(org.settings)
}
