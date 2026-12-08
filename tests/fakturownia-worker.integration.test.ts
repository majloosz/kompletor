import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { defaultRegistry } from '@/lib/adaptery/domyslne'
import { dokumentyZFormularza, programyDoWyboru, zapiszDokumentySprzedazy } from '@/lib/dokumenty/zapis'
import { CENNIK, MAGAZYN, TOWARY } from '@/lib/fakturownia/__fixtures__/katalog'
import { fakturowniaZFormularza } from '@/lib/fakturownia/zapis'
import { przebiegFakturowni } from '@/lib/fakturownia/zadanie'
import { FAKTUROWNIA_JOB, FAKTUROWNIA_KEY, parseUstawieniaFakturowni, SEKRET_DOMENA, SEKRET_TOKEN, SEKRETY_FAKTUROWNI } from '@/lib/fakturownia/ustawienia'
import { organizationIdOf } from '@/lib/db'
import { cancelOrder, ingestOrder } from '@/lib/rdzen/zamowienia'
import { DEFAULT_WAREHOUSE } from '@/lib/rdzen/stan'
import { resolveSecrets } from '@/lib/sekrety'
import { harmonogramZEnv } from '@/lib/worker/harmonogram'
import { handlers } from '@/lib/worker/zadania'
import { testDb, truncateAll } from './db'
import { AtrapaFakturowni } from './fakturownia-atrapa'
import { ACC, order, product, seedBase, stockOf } from './rdzen-fixtures'

const db = testDb()
const secrets = { env: { APP_ENCRYPTION_KEY: 'aa'.repeat(32) }, envFallback: false }
const programy = programyDoWyboru(defaultRegistry().list())
const start = new Date('2026-12-08T10:00:00Z')
const krok = (min: number) => new Date(start.getTime() + min * 60_000)
const actorId = 'operator-testowy'

afterAll(() => db.$disconnect())
beforeEach(async () => {
  await truncateAll(db)
  await seedBase(db)
  await db.warehouse.updateMany({ where: { id: DEFAULT_WAREHOUSE }, data: { stockSource: 'KOMPLETOR' } })
})

function ustawienia(values: Record<string, string> = {}) {
  const form = new FormData()
  for (const [k, v] of Object.entries({ program: FAKTUROWNIA_KEY, wystawiajPrzy: 'SPAKOWANE', rodzaj: 'faktura', fakturyWlaczonePole: 'tak', fakturowniaPole: 'tak', 'fakturownia.magazynId': '30115', 'fakturownia.subdomena': 'sklep-testowy', 'fakturownia.token': 'token-fixtury-api', ...values })) form.set(k, v)
  return form
}

async function zapisz(form: FormData, now = start) {
  return zapiszDokumentySprzedazy(db, { zrodlo: null, dokumenty: dokumentyZFormularza(form) }, actorId, programy, { env: secrets.env, now, fakturownia: fakturowniaZFormularza(form)! })
}

function uruchom(now: Date, fetch: (url: string, init?: RequestInit) => Promise<Response>) {
  return przebiegFakturowni(db, { organizationId: organizationIdOf(db), secrets, now, fetch, minIntervalMs: 0, odbiorca: async () => null })
}

describe('Dokończenie integracji Fakturowni: ustawienia i okresowa synchronizacja workerem', () => {
  it('suchy przebieg planuje bez zapisu; zapis zmienia tylko wybrane SKU i tylko co 10 min', async () => {
    const harmonogram = harmonogramZEnv({})
    expect(harmonogram.find((z) => z.kind === FAKTUROWNIA_JOB)?.everyMs).toBe(120_000)
    expect(handlers[FAKTUROWNIA_JOB]).toBeTypeOf('function')
    const jeden = await product(db, 'BOMBKA-1', 17)
    const dwa = await product(db, 'BOMBKA-2', 13)
    const poza = await product(db, 'SZYSZKI-KG', 1200, { unit: 'KG' })
    const cennik = await db.priceList.create({ data: { key: 'detal', name: 'Detal', source: 'KOMPLETOR', currency: 'PLN' } })
    const fetch = async (url: string, init?: RequestInit) => {
      const u = new URL(url)
      if (u.origin !== 'https://sklep-testowy.fakturownia.pl' || init?.method !== 'GET') throw new Error('Synchronizacja nie może zapisywać w Fakturowni')
      if (u.pathname === '/products.json') return Response.json(u.searchParams.get('warehouse_id') === '30115' ? MAGAZYN : TOWARY)
      if (u.pathname === '/price_lists/5407.json') return Response.json(CENNIK)
      return Response.json({}, { status: 404 })
    }
    const pola = { 'fakturownia.stany': 'tak', 'fakturownia.ceny': 'tak', 'fakturownia.produkty': ' BOMBKA-1\nbombka-2 ', 'fakturownia.cennikId': '5407', 'fakturownia.cennikKlucz': 'detal' }
    await zapisz(ustawienia(pola))
    const suchy = await uruchom(start, fetch)
    expect(suchy).toMatchObject({ suchy: true, katalog: { zmian: { stany: 2, ceny: 1 }, zapisane: { stany: 0, ceny: 0 } }, bledy: [] })
    expect((await stockOf(db, jeden)).physical).toBe(17)
    expect(await db.priceListEntry.count()).toBe(0)

    await zapisz(ustawienia({ ...pola, 'fakturownia.tryb': 'zapis', 'fakturownia.subdomena': '', 'fakturownia.token': '' }), krok(1))
    const wykonany = await uruchom(krok(1), fetch)
    expect(wykonany).toMatchObject({ katalog: { zapisane: { stany: 2, ceny: 1 } }, bledy: [] })
    expect((await stockOf(db, jeden)).physical).toBe(7)
    expect((await stockOf(db, dwa)).physical).toBe(0)
    expect((await stockOf(db, poza)).physical).toBe(1200)
    const ceny = await db.priceListEntry.findMany({ where: { priceListId: cennik.id } })
    expect(ceny.map((c) => [c.productId, c.priceGross.toFixed(2), c.source])).toEqual([[jeden, '12.99', 'FAKTUROWNIA']])
    expect(await db.stockMovement.count({ where: { actorId: 'system:fakturownia', source: 'OWN_CORRECTION' } })).toBe(2)
    expect((await uruchom(krok(10), fetch)).katalog).toBeUndefined()
    expect((await uruchom(krok(11), fetch)).katalog?.zapisane).toEqual({ stany: 0, ceny: 0 })
    expect(await db.stockMovement.count({ where: { actorId: 'system:fakturownia', source: 'OWN_CORRECTION' } })).toBe(2)
  })

  it('zmiana ustawień nie zapisuje sekretów w JSON ani audycie i nie włącza zaległych rezerwacji', async () => {
    const przed = await product(db, 'BOMBKA-1', 50)
    const oStare = (await ingestOrder(db, order([{ productId: przed, qty: 1 }]), { now: krok(-2) })).orderId!
    await db.orderEvent.updateMany({ where: { orderId: oStare, kind: 'PRZYJETE' }, data: { createdAt: krok(-2) } })
    await db.channelConfig.updateMany({ where: ACC.WOO_SD, data: { statusMode: 'PRACA' } })
    await zapisz(ustawienia({ 'fakturownia.produkty': 'BOMBKA-1', 'fakturownia.rezerwacje': 'tak', 'fakturownia.tryb': 'zapis' }))
    const ustawione = (await db.organization.findFirstOrThrow({ select: { settings: true } })).settings
    expect(parseUstawieniaFakturowni(ustawione)).toMatchObject({ rezerwacje: true, rezerwacjeOd: start.toISOString(), stany: false, ceny: false, dokumenty: false })
    expect(JSON.stringify(ustawione)).not.toMatch(/token-fixtury-api|sklep-testowy/)
    expect(JSON.stringify(await db.auditLog.findMany())).not.toMatch(/token-fixtury-api|sklep-testowy/)
    expect(await resolveSecrets(db, SEKRETY_FAKTUROWNI, secrets)).toEqual({ [SEKRET_DOMENA]: 'sklep-testowy', [SEKRET_TOKEN]: 'token-fixtury-api' })
    const nowe = (await ingestOrder(db, order([{ productId: przed, qty: 3 }]), { now: krok(1) })).orderId!
    const atrapa = new AtrapaFakturowni()
    atrapa.towary = TOWARY
    const r = await uruchom(krok(2), atrapa.fetch.bind(atrapa))
    expect(r.rezerwacje).toEqual({ UTWORZONA: 1 })
    expect(atrapa.dokumenty.map((d) => [d['number'], d['warehouse_actions']])).toEqual([[`REZ/${nowe}`, [{ product_id: 101, quantity: 3 }]]])
    await cancelOrder(db, nowe, { now: krok(3) })
    expect((await uruchom(krok(4), atrapa.fetch.bind(atrapa))).zwolnienia).toEqual({ ZWOLNIONA: 1 })
    expect(atrapa.dokumenty).toHaveLength(0)
  })
})
