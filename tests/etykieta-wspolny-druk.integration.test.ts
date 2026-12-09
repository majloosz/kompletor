import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { wykonajKroki } from '@/lib/automaty/wykonanie'
import { kluczAutomatycznejEtykiety } from '@/lib/druk/klucz-etykiety'
import { zlecZPanelu } from '@/lib/druk/panel'
import { zaszyfrujEtykiete } from '@/lib/klienci/etykieta'
import { ingestOrder } from '@/lib/rdzen/zamowienia'
import { ORG_A, testDb, truncateAll } from './db'
import { stanowiskoZTokenem } from './druk-pomocnicze'
import { order, product, seedBase } from './rdzen-fixtures'

vi.mock('server-only', () => ({}))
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
