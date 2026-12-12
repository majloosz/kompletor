import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { wykonajKroki } from '@/lib/automaty/wykonanie'
import { kluczAutomatycznejEtykiety } from '@/lib/druk/klucz-etykiety'
import { zlecZPanelu } from '@/lib/druk/panel'
import { zaszyfrujEtykiete } from '@/lib/klienci/etykieta'
import { ingestOrder } from '@/lib/rdzen/zamowienia'
import { ORG_A, testDb, truncateAll } from './db'
import { stanowiskoZTokenem } from './druk-pomocnicze'
import { order, product, seedBase } from './rdzen-fixtures'
import { ponowDrukPaczki, stanDrukuPaczki, zapiszDecyzjeDruku } from '@/app/(stanowisko)/stanowisko/akcje-druku'
import { ETYKIETA_ODLOZONA, ETYKIETA_POTWIERDZONA } from '@/lib/wysylka/druk-paczki'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/panel/kontekst', () => ({ requirePermission: () => ({ db, user: { id: 'u-test' } }) }))
const db = testDb()
const env = { CUSTOMER_DATA_KEYS: `1:${'3'.repeat(64)}` }
const now = new Date('2026-11-04T08:00:00Z')

beforeEach(async () => {
  await truncateAll()
  await seedBase(db)
  vi.stubEnv('CUSTOMER_DATA_KEYS', env.CUSTOMER_DATA_KEYS)
})
afterEach(() => vi.unstubAllEnvs())
afterAll(async () => { await db.$disconnect() })

describe('KOMP-9: panel i automat dzielą zlecenie etykiety przesyłki', () => {
  it('odkłada paczkę z nieznanym wynikiem i ponawia ten sam plik na innej drukarce po sprawdzeniu kolejki', async () => {
    const now = new Date()
    await db.carrierRule.updateMany({ where: { carrier: 'DPD' }, data: { shippingModule: 'DPD_BEZPOSREDNIO', adapterKey: 'dpd.services.zapis.v1', config: { zapisWlaczony: true } } })
    const st = await stanowiskoZTokenem(db, 'magazyn-glowny')
    const zapas = await stanowiskoZTokenem(db, 'magazyn-zapas')
    const drukarki = [{ rola: 'TERMICZNA_1', nazwa: 'Zebra', stan: 'DOSTEPNA', zleceniaWKolejce: 0 }]
    await db.printStation.updateMany({ data: { lastReportAt: now, printers: drukarki } })
    const produkt = await product(db, 'SKU-DRUK-POWTORKA', 10)
    const orderId = (await ingestOrder(db, order([{ productId: produkt, qty: 1 }], { deliveryMethod: 'Kurier DPD' }))).orderId!
    const przesylka = await db.shipment.create({ data: { orderId, packageNo: 1, reference: 'druk-testowy', state: 'UTWORZONA', adapterKey: 'dpd.services.zapis.v1', carrier: 'DPD', trackingNumber: '12345' } })
    const plik = Buffer.from('%PDF-etykieta-do-powtorki')
    await db.shipment.update({ where: { id: przesylka.id }, data: { ...zaszyfrujEtykiete(env, ORG_A, przesylka.id, plik), labelFormat: 'PDF', labelFetchedAt: now } })
    const { zlecenie } = await zlecZPanelu(db, { userId: 'u-test', nazwa: 'Magazyn' }, { typ: 'etykieta', ids: [orderId], stationId: st.id, klucz: kluczAutomatycznejEtykiety(przesylka.id) }, { now })
    const ponowienie = { orderId, shipmentId: przesylka.id, stationId: zapas.id, rola: 'TERMICZNA_1', sprawdzono: true, klucz: '9557a2ae-3e89-491a-b162-a33705fe0f0b' }
    expect(await ponowDrukPaczki(ponowienie)).toContain('nadal czeka')
    await db.printJob.update({ where: { id: zlecenie.id }, data: { status: 'BLAD' } })
    await db.order.update({ where: { id: orderId }, data: { status: 'WYSLANE' } })
    expect(await zapiszDecyzjeDruku(orderId, przesylka.id, 'odloz')).toBe(true)
    expect(await stanDrukuPaczki(orderId)).toMatchObject({ druk: { status: 'BLAD', decyzja: ETYKIETA_ODLOZONA } })
    expect(await ponowDrukPaczki({ ...ponowienie, sprawdzono: false })).toContain('Sprawdź fizyczny wydruk')
    expect(await ponowDrukPaczki(ponowienie)).toBeNull()
    expect(await ponowDrukPaczki(ponowienie)).toBeNull()
    expect(await db.printJob.count()).toBe(2)
    expect(await db.shipment.count({ where: { orderId } })).toBe(1)
    const wydruk = await db.printJob.findFirstOrThrow({ where: { stationId: zapas.id }, include: { files: true } })
    expect(Buffer.from(wydruk.files[0]!.data)).toEqual(plik)
    expect(await stanDrukuPaczki(orderId)).toMatchObject({ druk: { id: wydruk.id, status: 'OCZEKUJE', decyzja: null } })
    expect(await zapiszDecyzjeDruku(orderId, przesylka.id, 'potwierdz')).toBe(true)
    expect(await stanDrukuPaczki(orderId)).toMatchObject({ druk: { decyzja: ETYKIETA_POTWIERDZONA } })
  })

  it.each(['panel', 'automat'] as const)('kolejność %s i ponowienie po błędzie nie tworzą kolejnego zlecenia', async (pierwszy) => {
    const st = await stanowiskoZTokenem(db, 'magazyn-1')
    await db.printStation.update({ where: { id: st.id }, data: { lastReportAt: now, printers: [{ rola: 'TERMICZNA_1', nazwa: 'Zebra', stan: 'DOSTEPNA', zleceniaWKolejce: 0 }] } })
    const p = await product(db, 'SKU-ETYKIETA', 10)
    const orderId = (await ingestOrder(db, order([{ productId: p, qty: 1 }], { deliveryMethod: 'Kurier DPD' }))).orderId!
    const shipment = await db.shipment.create({ data: { orderId, packageNo: 1, reference: 'przesylka-testowa', state: 'UTWORZONA', adapterKey: 'dpd.services.zapis.v1', carrier: 'DPD' } })
    await db.shipment.update({ where: { id: shipment.id }, data: { ...zaszyfrujEtykiete(env, ORG_A, shipment.id, Buffer.from('%PDF-etykieta-testowa')), labelFormat: 'PDF' } })
    const panel = () => zlecZPanelu(db, { userId: 'u-test', nazwa: 'Magazyn' }, { typ: 'etykieta', ids: [orderId], stationId: st.id, klucz: kluczAutomatycznejEtykiety(shipment.id) }, { now })
    const automat = () => wykonajKroki(db, orderId, [{ typ: 'drukujEtykiete', stanowisko: st.id }], { regulaId: 'regula', regulaNazwa: 'Druk', lancuch: 0, okazja: 'przesylka', statusy: [], env, now })
    if (pierwszy === 'panel') {
      await panel()
      expect((await automat())[0]?.wynik).toBe('WYKONANY')
    } else {
      expect((await automat())[0]?.wynik).toBe('WYKONANY')
      expect((await panel()).istnialo).toBe(true)
    }
    const jobs = await db.printJob.findMany()
    expect(jobs).toHaveLength(1)
    await db.printJob.update({ where: { id: jobs[0]!.id }, data: { status: 'BLAD', resultMessage: 'Sprawdź fizyczny wydruk i kolejkę Windows.' } })
    expect((await automat())[0]).toMatchObject({ wynik: 'BLAD', opis: 'Sprawdź fizyczny wydruk i kolejkę Windows.' })
    expect((await panel()).istnialo).toBe(true)
    expect(await db.printJob.count()).toBe(1)
  })
})
