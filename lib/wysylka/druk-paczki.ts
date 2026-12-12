import type { PrintJobStatus, PrismaClient } from '@prisma/client'
import { kluczAutomatycznejEtykiety, prefiksRecznejEtykiety } from '@/lib/druk/klucz-etykiety'
import { agentDziala, drukarkiZBazy, opisRoli } from '@/lib/druk/role'
import { stanDrukuEtykiety } from './stan-druku-etykiety'

export const ETYKIETA_ODLOZONA = 'ETYKIETA_ODLOZONA'
export const ETYKIETA_POTWIERDZONA = 'ETYKIETA_POTWIERDZONA'

const daneZlecenia = {
  id: true, role: true, status: true, createdAt: true, expiresAt: true, resultMessage: true,
  station: { select: { id: true, name: true, lastReportAt: true, disabledAt: true, printers: true } },
} as const

export const WYBOR_ZLECENIA_ETYKIETY = { ...daneZlecenia, idempotencyKey: true, fallback: { select: daneZlecenia } } as const

type Zlecenie = {
  id: string
  status: PrintJobStatus
  createdAt: Date
  expiresAt: Date
}

export const oczekujeNaDruk = (status: PrintJobStatus | null) => status === 'OCZEKUJE' || status === 'PRZYGOTOWANIE'

export function aktualneZlecenieEtykiety<T extends Zlecenie>(shipmentId: string, zlecenia: (T & { idempotencyKey: string | null; fallback: T | null })[]): T | null {
  const automatyczny = kluczAutomatycznejEtykiety(shipmentId)
  const prefiks = prefiksRecznejEtykiety(shipmentId)
  return zlecenia.reduce<T | null>((ostatni, zlecenie) => {
    const klucz = zlecenie.idempotencyKey
    if (klucz !== automatyczny && !klucz?.startsWith(prefiks)) return ostatni
    const z = zlecenie.fallback ?? zlecenie
    return !ostatni || z.createdAt >= ostatni.createdAt ? z : ostatni
  }, null)
}

export function statusEtykiety(zlecenie: Zlecenie | null, now: Date): PrintJobStatus | null {
  if (!zlecenie) return null
  return oczekujeNaDruk(zlecenie.status) && zlecenie.expiresAt <= now ? 'WYGASLO' : zlecenie.status
}

export function decyzjaDruku(shipmentId: string, zdarzenia: { data: unknown; kind: string; createdAt: Date }[], zlecenie: Zlecenie | null) {
  return zdarzenia.find((e) => e.data && typeof e.data === 'object' && 'shipmentId' in e.data && e.data.shipmentId === shipmentId
    && (!zlecenie || e.createdAt >= zlecenie.createdAt))?.kind ?? null
}

export async function drukPaczki(db: PrismaClient, shipmentId: string, orderId: string, now = new Date()) {
  const [zlecenia, zdarzenia] = await Promise.all([
    db.printJob.findMany({
      where: { type: 'etykieta', orderIds: { has: orderId }, OR: [{ idempotencyKey: kluczAutomatycznejEtykiety(shipmentId) }, { idempotencyKey: { startsWith: prefiksRecznejEtykiety(shipmentId) } }] },
      select: WYBOR_ZLECENIA_ETYKIETY,
    }),
    db.orderEvent.findMany({
      where: { orderId, kind: { in: [ETYKIETA_ODLOZONA, ETYKIETA_POTWIERDZONA] }, data: { path: ['shipmentId'], equals: shipmentId } },
      orderBy: { createdAt: 'desc' },
      take: 1,
      select: { data: true, kind: true, createdAt: true },
    }),
  ])
  const j = aktualneZlecenieEtykiety(shipmentId, zlecenia)
  const status = statusEtykiety(j, now)
  const decyzja = decyzjaDruku(shipmentId, zdarzenia, j)
  const drukarka = j ? drukarkiZBazy(j.station.printers).find((d) => d.rola === j.role) ?? null : null
  return {
    id: j?.id ?? null,
    status,
    tekst: stanDrukuEtykiety(status),
    decyzja,
    szczegoly: j?.resultMessage ?? null,
    cel: j ? { stationId: j.station.id, nazwa: j.station.name, rola: j.role, drukarka: drukarka?.nazwa ?? opisRoli(j.role), drukarkaStan: drukarka?.stan ?? null, agentDziala: !j.station.disabledAt && agentDziala(j.station.lastReportAt, now) } : null,
  }
}

export type DrukPaczki = Awaited<ReturnType<typeof drukPaczki>>
