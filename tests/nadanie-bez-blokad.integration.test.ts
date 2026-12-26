// Tryb nadania bez blokad (pilotaż, decyzja Miłosza 2026-12-18, lib/wysylka/bez-blokad.ts) na atrapie DPDServices
// (tests/dpd-atrapa.ts) i bazie testowej:
//  1. zamówienie w ZK bez rezerwacji (pozycja z kanału bez produktu) i bez dokumentu: bramka puszcza, przycisk reguły
//     na stanowisku jest aktywny, kliknięcie tworzy przesyłkę i etykietę i wysyła ją do druku na stanowisko operatora;
//     status zamówienia zostaje (ZK), bo tryb nie zmienia statusów, dokumentów ani stanów;
//  2. ponowne kliknięcie po sukcesie (nowy klucz, odświeżony ekran) nie tworzy drugiej przesyłki u przewoźnika;
//  3. po błędzie przewoźnika ponowienie działa (ta sama referencja, próba 2);
//  4. konto w cieniu nie blokuje nadania;
//  5. NADANIE_BEZ_BLOKAD=0 przywraca blokady (ZK, tryb konta).
// vitest.config.mts ustawia NADANIE_BEZ_BLOKAD=0 dla wszystkich testów; tu tryb włącza `vi.stubEnv`.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import type { OrderRecipient } from '@/lib/adaptery/kontrakt'
import { zapiszRegule } from '@/lib/automaty/dane'
import { kliknijPrzycisk, przyciskiZamowienia } from '@/lib/automaty/silnik'
import { rekordZOdbiorcy } from '@/lib/klienci/rekord'
import { zapiszRekordKlienta } from '@/lib/klienci/zapis'
import { ingestOrder } from '@/lib/rdzen/zamowienia'
import { nadanieBezBlokad } from '@/lib/wysylka/bez-blokad'
import { bramkaNadania, utworzPrzesylke, widokPrzesylki, type DepsNadania } from '@/lib/wysylka/nadanie'
import { ORG_A, testDb, testSystemDb, truncateAll } from './db'
import { DPD_DEMO, DPD_FID, DPD_LOGIN, DPD_PASSWORD, dpdAtrapa, NADAWCA_TESTOWY } from './dpd-atrapa'
import { stanowiskoZTokenem } from './druk-pomocnicze'
import { order, seedBase, T0 } from './rdzen-fixtures'

const db = testDb()
const sys = testSystemDb()
afterAll(async () => {
  await db.$disconnect()
})

const ODBIORCA: OrderRecipient = {
  dostawa: { imieNazwisko: 'Anna Fikcyjna', firma: null, ulica: 'ul. Atrapowa', numerDomu: '9', numerLokalu: null, kodPocztowy: '60-002', miasto: 'Poznań', kraj: 'PL', telefon: '+48 511 222 333', email: 'anna@example.test' },
  punktOdbioru: null,
  faktura: null,
  problemy: [],
}
const ENV = { EKRANY_PRACA: '1', CUSTOMER_DATA_KEYS: `1:${'3'.repeat(64)}`, CUSTOMER_LOOKUP_KEY: 'c'.repeat(64), DPD_LOGIN, DPD_PASSWORD }
const KONFIG = { baseUrl: DPD_DEMO, payerFid: DPD_FID, zapisWlaczony: true, defaultSideXCm: 40, defaultSideYCm: 30, defaultSideZCm: 20, defaultWeightKg: 1 }
const POTWIERDZONE = ['waga_domyslna', 'gabaryt_podpowiedz']

let atrapa: ReturnType<typeof dpdAtrapa>
const deps = (): DepsNadania => ({ fetch: atrapa.fetchImpl, env: ENV, secrets: { env: ENV, envFallback: true } })
const numery = () => atrapa.calls.filter((c) => c.path.endsWith('/generatePackagesNumbers')).length

/** Firma: DPD z włączonym nadawaniem, konto WOO/sd w trybie `tryb`, nadawca w ustawieniach. */
async function firma(tryb: 'PRACA' | 'CIEN' = 'PRACA'): Promise<void> {
  await db.carrierRule.updateMany({ where: { carrier: 'DPD' }, data: { shippingModule: 'DPD_BEZPOSREDNIO', adapterKey: 'dpd.services.zapis.v1', config: KONFIG as object } })
  await db.channelConfig.updateMany({ where: { channel: 'WOO', channelAccountId: 'sd' }, data: { statusMode: tryb } })
  await sys.organization.update({ where: { id: ORG_A }, data: { settings: { nadawca: NADAWCA_TESTOWY } } })
}

/**
 * Zamówienie w ZK (status firmy „ZK”, etap DO_REALIZACJI) z pozycją z kanału bez produktu: bez rezerwacji w Kompletorze,
 * bez RES w Fakturowni (program do faktur nieustawiony) i bez dokumentu sprzedaży.
 */
async function zamowienieWZk(): Promise<string> {
  const r = await ingestOrder(db, order([{ offerExternalId: '1', name: 'Lampki', sku: 'ZK-LAMPKI', qty: 1, unitPriceGross: 30 }], { deliveryMethod: 'Kurier DPD', paymentState: 'PAID', paymentMethod: 'Przelew' }), { now: T0 })
  const id = r.orderId!
  await db.order.update({ where: { id }, data: { status: 'DO_REALIZACJI', companyStatus: 'ZK' } })
  await zapiszRekordKlienta(db, id, rekordZOdbiorcy(ODBIORCA), { source: 'RECZNE', fetchedAt: T0, env: ENV })
  return id
}

beforeEach(async () => {
  await truncateAll(db)
  await seedBase(db)
  atrapa = dpdAtrapa()
  vi.stubEnv('CUSTOMER_DATA_KEYS', ENV.CUSTOMER_DATA_KEYS)
  vi.stubEnv('NADANIE_BEZ_BLOKAD', '1')
})
afterEach(() => {
  vi.unstubAllEnvs()
})

describe('przełącznik', () => {
  it('domyślnie włączony, 0/false wyłącza, 1/true włącza', () => {
    expect(nadanieBezBlokad({})).toBe(true)
    expect(nadanieBezBlokad({ NADANIE_BEZ_BLOKAD: '0' })).toBe(false)
    expect(nadanieBezBlokad({ NADANIE_BEZ_BLOKAD: 'false' })).toBe(false)
    expect(nadanieBezBlokad({ NADANIE_BEZ_BLOKAD: '1' })).toBe(true)
    expect(nadanieBezBlokad({ NADANIE_BEZ_BLOKAD: ' TRUE ' })).toBe(true)
  })
})

describe('nadanie bez blokad: zamówienie w ZK', () => {
  it('nie kupuje drugiej etykiety, gdy sklep już zrealizował zamówienie', async () => {
    await firma()
    const id = await zamowienieWZk()
    const { channel, channelAccountId, externalId } = await db.order.findUniqueOrThrow({ where: { id } })
    const snap = await db.channelOrderSnapshot.create({ data: {
      channel, channelAccountId, externalId, orderId: id, channelStatus: 'completed', lifecycle: 'FULFILLED',
      revision: '2', paymentState: 'PAID', totalGross: 30, currency: 'PLN', lineCount: 1,
      createdAtChannel: T0, firstSeenAt: T0, lastSeenAt: T0,
    } })
    expect(await utworzPrzesylke(db, { orderId: id, userId: 'u-test' }, deps())).toMatchObject({ wynik: 'ODMOWA', powod: expect.stringContaining('zrealizowane') })
    expect(numery()).toBe(0)
    await db.channelOrderSnapshot.update({ where: { id: snap.id }, data: { lifecycle: 'OPEN', channelStatus: 'processing' } })
    expect((await bramkaNadania(db, id, deps()))!.powod).toBeNull()
  })

  it('ZK bez RES i bez dokumentu: przesyłka i etykieta powstają, status i dokumenty bez zmian', async () => {
    await firma()
    const id = await zamowienieWZk()
    expect(await db.reservation.count({ where: { orderId: id } })).toBe(0)
    expect(await db.invoiceAttempt.count({ where: { orderId: id } })).toBe(0)
    expect((await bramkaNadania(db, id, deps()))!.powod).toBeNull()

    const w = await utworzPrzesylke(db, { orderId: id, potwierdzoneOstrzezenia: POTWIERDZONE, userId: 'u-test' }, deps())
    expect(w).toMatchObject({ wynik: 'UTWORZONA', istniala: false })
    expect(numery()).toBe(1)
    expect((await widokPrzesylki(db, id))!).toMatchObject({ stan: 'UTWORZONA', etykieta: true })
    // tryb nie zmienia statusu (zamówienie zostaje w ZK), nie wystawia dokumentu i nie rusza rezerwacji
    expect(await db.order.findUniqueOrThrow({ where: { id }, select: { status: true, companyStatus: true } })).toEqual({ status: 'DO_REALIZACJI', companyStatus: 'ZK' })
    expect(await db.invoiceAttempt.count({ where: { orderId: id } })).toBe(0)
    expect(await db.reservation.count({ where: { orderId: id } })).toBe(0)
  })

  it('ponowne kliknięcie po sukcesie nie tworzy drugiej przesyłki', async () => {
    await firma()
    const id = await zamowienieWZk()
    const z = { orderId: id, potwierdzoneOstrzezenia: POTWIERDZONE, userId: 'u-test' }
    expect((await utworzPrzesylke(db, z, deps())).wynik).toBe('UTWORZONA')
    expect(await utworzPrzesylke(db, z, deps())).toMatchObject({ wynik: 'UTWORZONA', istniala: true })
    const [a, b] = await Promise.all([utworzPrzesylke(db, z, deps()), utworzPrzesylke(db, z, deps())])
    expect([a.wynik, b.wynik]).toEqual(['UTWORZONA', 'UTWORZONA'])
    expect(numery()).toBe(1)
    expect(await db.shipment.count({ where: { orderId: id } })).toBe(1)
  })

  it('po błędzie przewoźnika ponowienie działa: ta sama referencja, próba 2', async () => {
    await firma()
    const id = await zamowienieWZk()
    const z = { orderId: id, potwierdzoneOstrzezenia: POTWIERDZONE, userId: 'u-test' }
    atrapa = dpdAtrapa([{ status: 400, body: '{}' }])
    expect(await utworzPrzesylke(db, z, deps())).toMatchObject({ wynik: 'BLAD' })
    const s1 = await db.shipment.findFirstOrThrow({ where: { orderId: id } })
    expect(s1).toMatchObject({ state: 'BLAD', attempt: 1 })
    atrapa = dpdAtrapa()
    expect((await utworzPrzesylke(db, z, deps())).wynik).toBe('UTWORZONA')
    expect(await db.shipment.findFirstOrThrow({ where: { orderId: id } })).toMatchObject({ id: s1.id, reference: s1.reference, attempt: 2, state: 'UTWORZONA' })
    expect(await db.shipment.count({ where: { orderId: id } })).toBe(1)
  })

  it('przycisk reguły na stanowisku: aktywny przy ZK, tworzy przesyłkę i drukuje etykietę na stanowisku operatora; drugie kliknięcie bez drugiej paczki', async () => {
    await firma()
    const id = await zamowienieWZk()
    const operatora = await stanowiskoZTokenem(db, 'magazyn-operatora')
    const r = await zapiszRegule(db, { enabled: true, regula: { name: 'Gabaryt DPD', event: 'PRZYCISK', buttonLabel: 'DPD', buttonPlaces: ['pakowanie', 'karta'], conditions: [], actions: [{ typ: 'utworzPrzesylke', gabaryt: 'DPD' }, { typ: 'drukujEtykiete', stanowisko: null }] } }, 'u-test')
    const druk = vi.fn<(orderId: string, stanowisko: string | null, klucz: string) => Promise<string | null>>().mockResolvedValue(null)
    const ctx = { env: ENV, deps: { ...deps(), druk }, stanowiskoOperatora: operatora.id }

    expect(await przyciskiZamowienia(db, id, 'pakowanie', ctx)).toEqual([expect.objectContaining({ regulaId: r.id, powod: null, nadaje: true })])
    const k1 = await kliknijPrzycisk(db, r.id, id, 'klik-zk-00000001', 'pakowanie', ctx)
    expect(k1.blad).toBeNull()
    expect(k1.kroki.map((k) => k.wynik)).toEqual(['WYKONANY', 'WYKONANY'])
    expect(numery()).toBe(1)
    expect(druk).toHaveBeenCalledTimes(1)
    expect(druk).toHaveBeenLastCalledWith(id, operatora.id, expect.any(String))

    // ten sam klucz (podwójne kliknięcie): nic się nie wykonuje drugi raz
    expect((await kliknijPrzycisk(db, r.id, id, 'klik-zk-00000001', 'pakowanie', ctx)).blad).toBeNull()
    expect(druk).toHaveBeenCalledTimes(1)
    // nowy klucz (odświeżony ekran, świadome kliknięcie): bez drugiej przesyłki u przewoźnika
    expect((await kliknijPrzycisk(db, r.id, id, 'klik-zk-00000002', 'pakowanie', ctx)).blad).toBeNull()
    expect(numery()).toBe(1)
    expect(await db.shipment.count({ where: { orderId: id } })).toBe(1)
  })

  it('konto w cieniu nie blokuje nadania', async () => {
    await firma('CIEN')
    const id = await zamowienieWZk()
    expect((await bramkaNadania(db, id, deps()))!.powod).toBeNull()
    expect((await utworzPrzesylke(db, { orderId: id, potwierdzoneOstrzezenia: POTWIERDZONE, userId: 'u-test' }, deps())).wynik).toBe('UTWORZONA')
  })

  it('NADANIE_BEZ_BLOKAD=0 przywraca blokady: ZK i tryb konta, zero żądań do przewoźnika', async () => {
    vi.stubEnv('NADANIE_BEZ_BLOKAD', '0')
    await firma()
    const id = await zamowienieWZk()
    expect((await bramkaNadania(db, id, deps()))!.powod).toMatch(/ZK/)
    expect(await utworzPrzesylke(db, { orderId: id, potwierdzoneOstrzezenia: POTWIERDZONE, userId: 'u-test' }, deps())).toMatchObject({ wynik: 'ODMOWA', powod: expect.stringMatching(/ZK/) })
    await firma('CIEN')
    expect((await bramkaNadania(db, id, deps()))!.powod).toMatch(/„Tylko podgląd”/)
    expect(atrapa.calls).toEqual([])
  })
})
