import type { PrintJobStatus, PrismaClient } from '@prisma/client'
import { kluczAutomatycznejEtykiety, prefiksRecznejEtykiety } from '@/lib/druk/klucz-etykiety'
import { agentDziala, drukarkiZBazy, opisRoli } from '@/lib/druk/role'
import { stanDrukuEtykiety } from './stan-druku-etykiety'

export const ETYKIETA_ODLOZONA = 'ETYKIETA_ODLOZONA'
export const ETYKIETA_POTWIERDZONA = 'ETYKIETA_POTWIERDZONA'
/** „Wznów paczkę”: osoba wyjaśniła odłożoną paczkę; zdejmuje wstrzymanie sprzedaży i numeru przesyłki (decyzja 18.12.2026). */
export const ETYKIETA_WZNOWIONA = 'ETYKIETA_WZNOWIONA'
/** Zdarzenia decyzji o paczce; obowiązuje najnowsze, nie starsze niż bieżące zlecenie druku (`decyzjaDruku`). */
export const DECYZJE_DRUKU = [ETYKIETA_ODLOZONA, ETYKIETA_POTWIERDZONA, ETYKIETA_WZNOWIONA] as const
export const POWOD_WSTRZYMANIA_ODLOZONEJ = 'Paczka odłożona do wyjaśnienia. PA lub FS, WZ, „Wysłane” i numer przesyłki dla sklepu czekają na wznowienie.'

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

/**
 * Czy pasek „Wydruk etykiety” pozwala zlecić ponowny druk tej samej etykiety (ta sama przesyłka, bez nowego nadania).
 * Przy znanym zleceniu (wynik nieznany, błąd, wygaśnięcie, przyjęcie przez Windows) operator najpierw potwierdza,
 * że sprawdził fizyczny wydruk i kolejkę Windows; zlecenie w toku i potwierdzona etykieta blokują ponowienie.
 */
export function mozliwePonowienieDruku(p: { stan: string; etykieta: boolean; druk: { id: string | null; status: PrintJobStatus | null; decyzja: string | null } }, sprawdzono: boolean) {
  return p.stan === 'UTWORZONA' && p.etykieta && !oczekujeNaDruk(p.druk.status) && (!p.druk.id || sprawdzono) && p.druk.decyzja !== ETYKIETA_POTWIERDZONA
}

/** Dostępne drukarki zapasowe: działający agent, drukarka DOSTEPNA, inna niż ta, na którą poszło bieżące zlecenie. */
export function drukarkiZapasowe(
  stanowiska: { id: string; name: string; agentDziala: boolean; drukarki?: { rola: string; nazwa: string; stan: string }[] | null }[] | null,
  cel: { stationId: string; rola: string } | null,
) {
  return (stanowiska ?? []).flatMap((s) => (s.drukarki ?? [])
    .filter((d) => s.agentDziala && d.stan === 'DOSTEPNA' && (s.id !== cel?.stationId || d.rola !== cel.rola))
    .map((d) => ({ id: `${s.id}:${d.rola}`, nazwa: `${s.name}, ${d.nazwa}` })))
}

type OdczytDruku = Pick<PrismaClient, 'printJob' | 'orderEvent'>

const zleceniaPaczki = (db: OdczytDruku, shipmentId: string, orderId: string) => db.printJob.findMany({
  where: { type: 'etykieta', orderIds: { has: orderId }, OR: [{ idempotencyKey: kluczAutomatycznejEtykiety(shipmentId) }, { idempotencyKey: { startsWith: prefiksRecznejEtykiety(shipmentId) } }] },
  select: WYBOR_ZLECENIA_ETYKIETY,
})

const ostatniaDecyzja = (db: OdczytDruku, shipmentId: string, orderId: string) => db.orderEvent.findMany({
  where: { orderId, kind: { in: [...DECYZJE_DRUKU] }, data: { path: ['shipmentId'], equals: shipmentId } },
  orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  take: 1,
  select: { data: true, kind: true, createdAt: true },
})

/**
 * Czy paczka (przesyłka główna) jest odłożona do wyjaśnienia: obowiązująca decyzja to ETYKIETA_ODLOZONA (ta sama reguła,
 * którą widać na stanowisku, w drodze paczki i w „Wymaga działania”). Odłożenie wstrzymuje sprzedaż w obiegu ZK
 * (PA/FS, WZ, PDF, „Wysłane”) i numer przesyłki dla kanału. Zdejmują je „Wznów paczkę”, „Etykieta jest na paczce” albo
 * nowe zlecenie druku tej etykiety (decyzja sprzed zlecenia nie obowiązuje).
 */
export async function paczkaOdlozona(db: OdczytDruku, orderId: string, shipmentId: string): Promise<boolean> {
  const zdarzenia = await ostatniaDecyzja(db, shipmentId, orderId)
  if (zdarzenia[0]?.kind !== ETYKIETA_ODLOZONA) return false
  return decyzjaDruku(shipmentId, zdarzenia, aktualneZlecenieEtykiety(shipmentId, await zleceniaPaczki(db, shipmentId, orderId))) === ETYKIETA_ODLOZONA
}

/** `paczkaOdlozona` dla bieżącej przesyłki głównej zamówienia (UTWORZONA, `extraNo` 0, najnowsza). */
export async function zamowienieOdlozone(db: OdczytDruku & Pick<PrismaClient, 'shipment'>, orderId: string): Promise<boolean> {
  const s = await db.shipment.findFirst({ where: { orderId, extraNo: 0, state: 'UTWORZONA' }, orderBy: { createdAt: 'desc' }, select: { id: true } })
  return !!s && paczkaOdlozona(db, orderId, s.id)
}

export async function drukPaczki(db: PrismaClient, shipmentId: string, orderId: string, now = new Date()) {
  const [zlecenia, zdarzenia] = await Promise.all([zleceniaPaczki(db, shipmentId, orderId), ostatniaDecyzja(db, shipmentId, orderId)])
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
