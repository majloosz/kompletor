import { type Prisma, type PrismaClient, type Shipment } from '@prisma/client'
import { organizationIdOf } from '@/lib/db'
import { kluczAutomatycznejEtykiety, NIE_ZLECONO_ETYKIETY } from '@/lib/druk/klucz-etykiety'
import { BladDruku, utworzZlecenie } from '@/lib/druk/zlecenia'
import { obiekt } from '@/lib/pomocniki/json'
import { AUTOMATYCZNE_NADANIE_WLACZONE, POWOD_NADANIE_TYLKO_Z_GUZIKA } from './nadanie-automatyczne'
import { odczytajProfile, profilDlaModulu } from './profil-paczki'

type Db = Pick<Prisma.TransactionClient, 'organization' | 'packDrill' | 'printStation' | 'order' | 'orderLine' | 'shortage' | 'shipment'>
type Para = { stationId: string; ruleId: string }

const ID = /^[a-z0-9]{1,40}$/i
export const DRUK_PO_AUTOMATYCZNYM_NADANIU = 'DRUK_PO_AUTOMATYCZNYM_NADANIU'
export const adapterNadaniaPoPakowaniu = (key: string) => /^(?:inpost\.shipx|allegro\.wysylam)(?:\.zapis)?\.v\d+$/.test(key)

export function paryNadaniaPoPakowaniu(settings: unknown): Para[] {
  const p = obiekt(settings)['nadaniePoPakowaniu']
  if (!Array.isArray(p)) return []
  return p.filter((x): x is Para => typeof x?.stationId === 'string' && ID.test(x.stationId) && typeof x?.ruleId === 'string' && ID.test(x.ruleId))
}

export function jedynyProfilPoPakowaniu(settings: unknown, key: string): string | null {
  const profile = odczytajProfile(obiekt(settings)['profilePaczek']).filter((p) => profilDlaModulu(p, key))
  return profile.length === 1 ? `profil_${profile[0]!.id}` : null
}

/** Stanowiska z automatem dla reguły (`stanNadania` → stanowisko). Nadanie tylko z guzika: zawsze puste. */
export async function stanowiskaNadaniaPoPakowaniu(db: PrismaClient, ruleId: string) {
  if (!AUTOMATYCZNE_NADANIE_WLACZONE) return []
  const org = await db.organization.findUnique({ where: { id: organizationIdOf(db) }, select: { settings: true } })
  return paryNadaniaPoPakowaniu(org?.settings).filter((p) => p.ruleId === ruleId).map((p) => p.stationId)
}

export async function ustawNadaniePoPakowaniu(db: PrismaClient, para: Para, wlaczone: boolean, actorId: string) {
  if (!ID.test(para.stationId) || !ID.test(para.ruleId)) return false
  // nadanie tylko z guzika: nowej pary nie da się włączyć; wyłączenie (sprzątanie zapisanych par) działa dalej
  if (wlaczone && !AUTOMATYCZNE_NADANIE_WLACZONE) return false
  const id = organizationIdOf(db)
  return db.$transaction(async (tx) => {
    const org = await tx.$queryRaw<{ settings: Prisma.JsonValue }[]>`SELECT settings FROM "Organization" WHERE id = ${id} FOR UPDATE`
    if (!org[0]) return false
    const przed = paryNadaniaPoPakowaniu(org[0].settings)
    const istnieje = przed.some((p) => p.stationId === para.stationId && p.ruleId === para.ruleId)
    if (istnieje === wlaczone) return true
    if (wlaczone) {
      const [st, regula] = await Promise.all([
        tx.printStation.findFirst({ where: { id: para.stationId, disabledAt: null }, select: { id: true } }),
        tx.carrierRule.findUnique({ where: { id: para.ruleId }, select: { adapterKey: true } }),
      ])
      if (!st || !regula?.adapterKey || !adapterNadaniaPoPakowaniu(regula.adapterKey)) return false
    }
    const reszta = przed.filter((p) => p.stationId !== para.stationId || p.ruleId !== para.ruleId)
    const po = wlaczone ? [...reszta, para] : reszta
    await tx.organization.update({ where: { id }, data: { settings: { ...obiekt(org[0].settings), nadaniePoPakowaniu: po } } })
    await tx.auditLog.create({ data: { entity: 'Organization.nadaniePoPakowaniu', entityId: id, before: przed, after: po, actorId } })
    return true
  })
}

type ZlecenieAutomatu = Para & { orderId: string; organizationId: string; drillId: string; userId: string; adapterKey: string }

/**
 * Bramka automatycznego nadania po „Spakowane” (przed nadaniem i drugi raz pod blokadą rezerwacji). Nadanie tylko
 * z guzika (lib/wysylka/nadanie-automatyczne.ts): zawsze odmowa, także przy parze zapisanej w ustawieniach firmy.
 */
export async function bramkaNadaniaPoPakowaniu(db: Db, a: ZlecenieAutomatu): Promise<{ gabaryt: string } | { powod: string }> {
  if (!AUTOMATYCZNE_NADANIE_WLACZONE) return { powod: POWOD_NADANIE_TYLKO_Z_GUZIKA }
  return warunkiNadaniaPoPakowaniu(db, a)
}

/** Warunki automatu (para, stanowisko, całe spakowane zamówienie, jeden profil), bez wyłącznika „tylko z guzika”. */
export async function warunkiNadaniaPoPakowaniu(db: Db, a: ZlecenieAutomatu): Promise<{ gabaryt: string } | { powod: string }> {
  const [org, stanowisko, drill, zamowienie, dziecko, odrzucone, brak, dosylka] = await Promise.all([
    db.organization.findUnique({ where: { id: a.organizationId }, select: { settings: true } }),
    db.printStation.findFirst({ where: { id: a.stationId, disabledAt: null }, select: { id: true } }),
    db.packDrill.findFirst({ where: { id: a.drillId, orderId: a.orderId, actorId: a.userId, outcome: 'SPAKOWANE' }, select: { id: true } }),
    db.order.findUnique({ where: { id: a.orderId }, select: { status: true, packageNo: true, parentOrderId: true } }),
    db.order.findFirst({ where: { parentOrderId: a.orderId }, select: { id: true } }),
    db.orderLine.findFirst({ where: { orderId: a.orderId, removed: false, OR: [{ qtyRejected: { gt: 0 } }, { productId: null }] }, select: { id: true } }),
    db.shortage.findFirst({ where: { orderId: a.orderId, state: { notIn: ['RESOLVED', 'CANCELLED'] } }, select: { id: true } }),
    db.shipment.findFirst({ where: { orderId: a.orderId, extraNo: { gt: 0 }, state: { not: 'ANULOWANA' } }, select: { id: true } }),
  ])
  if (!adapterNadaniaPoPakowaniu(a.adapterKey) || !stanowisko || !paryNadaniaPoPakowaniu(org?.settings).some((p) => p.stationId === a.stationId && p.ruleId === a.ruleId)) return { powod: 'Automatyczne nadanie dla tej reguły i stanowiska jest wyłączone.' }
  if (!drill || zamowienie?.status !== 'SPAKOWANE' || zamowienie.packageNo !== 1 || zamowienie.parentOrderId || dziecko || odrzucone || brak || dosylka) return { powod: 'Automatyczne nadanie wymaga całego zamówienia spakowanego na tym stanowisku.' }
  const gabaryt = jedynyProfilPoPakowaniu(org?.settings, a.adapterKey)
  if (!gabaryt) return { powod: 'Automatyczne nadanie wymaga jednego profilu dla przewoźnika. Wybierz profil ręcznie.' }
  return { gabaryt }
}

export async function zlecDrukPoAutomatycznymNadaniu(db: PrismaClient, s: Pick<Shipment, 'id' | 'orderId' | 'attempt' | 'trackingNumber' | 'requestedBy'>, format: 'PDF' | 'ZPL', plik: Buffer, now: Date) {
  const decyzja = await db.orderEvent.findFirst({
    where: { orderId: s.orderId, kind: DRUK_PO_AUTOMATYCZNYM_NADANIU, AND: [{ data: { path: ['shipmentId'], equals: s.id } }, { data: { path: ['attempt'], equals: s.attempt } }] },
    select: { data: true },
    orderBy: { createdAt: 'desc' },
  })
  const id = obiekt(decyzja?.data)['stationId']
  if (typeof id !== 'string') return
  const klucz = kluczAutomatycznejEtykiety(s.id)
  try {
    if (await db.printJob.findFirst({ where: { idempotencyKey: klucz }, select: { id: true } })) return
    await utworzZlecenie(db, {
      stationId: id, typ: 'etykieta', zrodlo: 'PANEL', klucz, kto: s.requestedBy, orderIds: [s.orderId], now,
      rysuj: async () => ({ pliki: format === 'ZPL' ? { zpl: plik } : { pdf: plik }, opis: s.trackingNumber ? `Etykieta ${s.trackingNumber}` : 'Etykieta przesyłki' }),
    })
  } catch (e) {
    if (!(e instanceof BladDruku)) throw e
    await db.orderEvent.create({ data: { orderId: s.orderId, kind: NIE_ZLECONO_ETYKIETY, actorId: 'system:wysylka', data: { shipmentId: s.id, powod: e.message } } })
  }
}
