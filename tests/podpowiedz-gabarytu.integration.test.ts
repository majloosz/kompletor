import type { Channel, PrismaClient, ShipmentState } from '@prisma/client'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { ostatnieNadanie, podpowiedzGabarytu } from '@/lib/wysylka/podpowiedz-gabarytu'
import { PROFIL_NADANIA } from '@/lib/wysylka/korekta-etykiety'
import type { ProfilPaczki } from '@/lib/wysylka/profil-paczki'
import { ORG_B, testDb, truncateAll } from './db'

const a = testDb()
const b = testDb({ organizationId: ORG_B })
const gabaryty = [{ kod: 'INPOST_A' }, { kod: 'INPOST_B' }, { kod: 'INPOST_C' }, { kod: 'profil_karton' }, { kod: 'ALLEGRO_A' }]
const profil: ProfilPaczki = { id: 'karton', nazwa: 'Karton', lengthCm: 40, widthCm: 30, heightCm: 15, weightG: 2000, operator: 'allegro' }
type Linia = { productId?: string | null; channelSku?: string | null; qty: number; qtyRejected?: number; removed?: boolean }
let nob: string
let sosna: string
let seq = 0
const sklad = (): Linia[] => [{ productId: nob, channelSku: 'g-nob', qty: 2 }, { productId: sosna, channelSku: 'g-sosny', qty: 1 }]

async function zamowienie(db: PrismaClient, lines: Linia[] = sklad(), over: { channel?: Channel; deliveryMethod?: string | null; parentOrderId?: string; packageNo?: number; status?: 'ANULOWANE' } = {}) {
  seq++
  return db.order.create({ data: {
    channel: 'WOO', channelAccountId: 'test', externalId: `historia-${seq}`, status: 'SPAKOWANE',
    deliveryMethod: 'Paczkomaty InPost', paymentState: 'PAID', paymentMethod: 'BLIK', totalGross: 100,
    createdAtChannel: new Date('2026-11-01'), ...over,
    lines: { create: lines.map((l, i) => ({ externalLineId: `l${i}`, unitPriceGross: 10, ...l })) },
  } })
}

async function nadanie(db: PrismaClient, orderId: string, parcelSize = 'INPOST_B', state: ShipmentState = 'UTWORZONA', extra: { extraNo?: number; packageNo?: number; createdAt?: Date } = {}) {
  seq++
  return db.shipment.create({ data: {
    orderId, packageNo: 1, reference: `historia-${seq}`, adapterKey: 'allegro.wysylam.v1', carrier: 'ALLEGRO',
    parcelSize, state, ...extra,
    ...(extra.extraNo ? { extraKind: 'DOSYLKA', extraReason: 'Dosyłka testowa' } : {}),
  } })
}

async function wpis(db: PrismaClient, orderId: string, shipmentId: string, p: ProfilPaczki | null, createdAt: Date) {
  await db.orderEvent.create({ data: { orderId, kind: PROFIL_NADANIA, actorId: 'test', data: { shipmentId, profil: p ? { ...p } : null }, createdAt } })
}

beforeEach(async () => {
  await truncateAll()
  nob = (await a.product.create({ data: { sku: 'g-nob', nameAccounting: 'g-nob', title: 'G-nob', kind: 'STOCKED', unit: 'SZT' } })).id
  sosna = (await a.product.create({ data: { sku: 'g-sosny', nameAccounting: 'g-sosny', title: 'G-sosny', kind: 'STOCKED', unit: 'SZT' } })).id
})
afterAll(async () => { await a.$disconnect(); await b.$disconnect() })

describe('podpowiedź opakowania z identycznego zamówienia', () => {
  it('2× g-nob + 1× g-sosny: sumuje rozdzielone linie i ignoruje kolejność oraz opis SKU przy stabilnym productId', async () => {
    const stare = await zamowienie(a)
    await nadanie(a, stare.id)
    const teraz = await zamowienie(a, [{ productId: sosna, qty: 1 }, { productId: nob, channelSku: 'inna-nazwa', qty: 1 }, { productId: nob, qty: 1 }])
    expect(await podpowiedzGabarytu(a, teraz.id, gabaryty)).toBe('INPOST_B')
  })

  it('wybiera ostatnie udane nadanie i pomija błędy oraz anulowane próby', async () => {
    const stare = await zamowienie(a)
    await nadanie(a, stare.id, 'INPOST_A', 'UTWORZONA', { createdAt: new Date('2026-11-01') })
    const nowsze = await zamowienie(a)
    await nadanie(a, nowsze.id, 'INPOST_B', 'UTWORZONA', { createdAt: new Date('2026-11-02') })
    for (const stan of ['BLAD', 'ANULOWANA'] as const) await nadanie(a, (await zamowienie(a)).id, 'INPOST_C', stan, { createdAt: new Date('2026-11-03') })
    expect(await podpowiedzGabarytu(a, (await zamowienie(a)).id, gabaryty)).toBe('INPOST_B')
  })

  it.each(['ilosc', 'dodatkowy-produkt', 'dostawa', 'kanal', 'anulowane', 'podzial', 'dodatkowa', 'obca-firma'] as const)('nie dopasowuje: %s', async (wariant) => {
    const stare = await zamowienie(a)
    await nadanie(a, stare.id)
    let lines = sklad()
    if (wariant === 'ilosc') lines[0]!.qty = 1
    if (wariant === 'dodatkowy-produkt') lines.push({ channelSku: 'inny-produkt', qty: 1 })
    if (wariant === 'anulowane') await a.order.update({ where: { id: stare.id }, data: { status: 'ANULOWANE' } })
    if (wariant === 'podzial') await zamowienie(a, [], { parentOrderId: stare.id, packageNo: 2 })
    if (wariant === 'dodatkowa') await nadanie(a, stare.id, 'INPOST_C', 'UTWORZONA', { extraNo: 1 })
    const db = wariant === 'obca-firma' ? b : a
    // Identyczne SKU bez produktu również nie mogą sięgnąć do historii obcej firmy.
    if (wariant === 'obca-firma') {
      await a.orderLine.updateMany({ where: { orderId: stare.id }, data: { productId: null } })
      lines = sklad().map((l) => ({ ...l, productId: null }))
    }
    const teraz = await zamowienie(db, lines, { ...(wariant === 'dostawa' ? { deliveryMethod: 'Kurier InPost' } : {}), ...(wariant === 'kanal' ? { channel: 'ALLEGRO' } : {}) })
    expect(await podpowiedzGabarytu(db, teraz.id, gabaryty)).toBeNull()
  })

  it('pomija pozycje usunięte i odrzucone oraz liczy pozostałą ilość', async () => {
    const stare = await zamowienie(a, [...sklad(), { channelSku: 'usuniety', qty: 9, removed: true }, { qty: 5, qtyRejected: 5 }])
    await nadanie(a, stare.id)
    const teraz = await zamowienie(a, [{ productId: nob, qty: 3, qtyRejected: 1 }, { productId: sosna, qty: 1 }])
    expect(await podpowiedzGabarytu(a, teraz.id, gabaryty)).toBe('INPOST_B')
  })

  it('obsługuje channelSku bez produktu i odrzuca nierozpoznaną pozycję po dowolnej stronie', async () => {
    const lines = [{ channelSku: 'g-nob', qty: 2 }, { channelSku: 'g-sosny', qty: 1 }]
    const stare = await zamowienie(a, lines)
    await nadanie(a, stare.id)
    const teraz = await zamowienie(a, lines.slice().reverse())
    expect(await podpowiedzGabarytu(a, teraz.id, gabaryty)).toBe('INPOST_B')
    const nierozpoznane = await zamowienie(a, [...lines, { channelSku: ' ', qty: 1 }])
    expect(await podpowiedzGabarytu(a, nierozpoznane.id, gabaryty)).toBeNull()
    await a.orderLine.create({ data: { orderId: stare.id, externalLineId: 'brak', qty: 1, unitPriceGross: 1 } })
    expect(await podpowiedzGabarytu(a, teraz.id, gabaryty)).toBeNull()
  })

  it('nie używa samego siebie, pustego zamówienia ani niedostępnego rozmiaru', async () => {
    const stare = await zamowienie(a)
    await nadanie(a, stare.id)
    expect(await ostatnieNadanie(a, stare.id)).toBeNull()
    expect(await podpowiedzGabarytu(a, (await zamowienie(a, [])).id, gabaryty)).toBeNull()
    expect(await podpowiedzGabarytu(a, (await zamowienie(a)).id, [{ kod: 'INPOST_A' }])).toBeNull()
  })

  it.each(['OPEN', 'SHIP_LATER'] as const)('nie podpowiada dla niepełnej paczki z brakiem %s po obu stronach', async (state) => {
    const stare = await zamowienie(a)
    await nadanie(a, stare.id)
    const teraz = await zamowienie(a)
    for (const orderId of [stare.id, teraz.id]) {
      const line = await a.orderLine.findFirstOrThrow({ where: { orderId, productId: nob } })
      await a.shortage.create({ data: { orderId, orderLineId: line.id, productId: nob, qtyBase: 1, state } })
      expect(await podpowiedzGabarytu(a, teraz.id, gabaryty)).toBeNull()
      await a.shortage.updateMany({ where: { orderId }, data: { state: 'RESOLVED' } })
    }
  })

  it('czyta faktyczny profil z ostatniego PROFIL_NADANIA, bez mylenia go z ALLEGRO_A', async () => {
    await a.organization.updateMany({ data: { settings: { profilePaczek: [{ ...profil }] } } })
    const stare = await zamowienie(a)
    const s = await nadanie(a, stare.id, 'ALLEGRO_A')
    await wpis(a, stare.id, s.id, { ...profil, id: 'poprzedni' }, new Date('2026-11-01'))
    await wpis(a, stare.id, s.id, profil, new Date('2026-11-02'))
    const teraz = await zamowienie(a)
    expect(await ostatnieNadanie(a, teraz.id)).toEqual({ parcelSize: 'ALLEGRO_A', profil })
    expect(await podpowiedzGabarytu(a, teraz.id, gabaryty)).toBe('profil_karton')
    await wpis(a, stare.id, s.id, null, new Date('2026-11-03'))
    expect(await podpowiedzGabarytu(a, teraz.id, gabaryty)).toBe('ALLEGRO_A')
  })

  it.each(['usuniety', 'wymiary', 'niedostepny'] as const)('nie zastępuje faktycznego kartonu technicznym ALLEGRO_A: %s', async (wariant) => {
    await a.organization.updateMany({ data: { settings: { profilePaczek: wariant === 'usuniety' ? [] : [{ ...profil, ...(wariant === 'wymiary' ? { heightCm: 25 } : {}) }] } } })
    const stare = await zamowienie(a)
    const s = await nadanie(a, stare.id, 'ALLEGRO_A')
    await wpis(a, stare.id, s.id, profil, new Date('2026-11-02'))
    expect(await podpowiedzGabarytu(a, (await zamowienie(a)).id, wariant === 'niedostepny' ? [{ kod: 'ALLEGRO_A' }] : gabaryty)).toBeNull()
  })
})
