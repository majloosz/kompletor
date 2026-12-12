import { afterAll, beforeEach, expect, it } from 'vitest'
import { startPicking } from '@/lib/rdzen/przejscia'
import { stanObieguZk } from '@/lib/fakturownia/obieg-zk'
import { ingestOrder } from '@/lib/rdzen/zamowienia'
import { testDb, truncateAll } from './db'
import { expectInvariants, order, product, seedBase, T0 } from './rdzen-fixtures'

const db = testDb()
beforeEach(async () => {
  await truncateAll(db)
  await seedBase(db)
  await db.orderStatusDef.create({ data: { key: 'ZK', name: 'ZK', baseStatus: 'DO_REALIZACJI' } })
})
afterAll(() => db.$disconnect())

it('Woo i Allegro przyjmuje do ZK albo Nowych także bez powiązania i przewoźnika', async () => {
  for (const [channel, paymentState, paymentMethod, companyStatus] of [
    ['ALLEGRO', 'PAID', 'ONLINE (AF)', 'ZK'],
    ['WOO_SD', 'COD', 'Pobranie', 'ZK'],
    ['WOO_SD', 'UNPAID', 'Przelew', 'ZK'],
    ['WOO_SD', 'UNPAID', 'Przelewy24', null],
  ] as const) {
    const input = order([{ offerExternalId: 'bez-produktu', qty: 1 }], { channel, paymentState, paymentMethod, deliveryMethod: 'Teleportacja' })
    const { orderId } = await ingestOrder(db, input, { now: T0 })
    const row = await db.order.findUniqueOrThrow({ where: { id: orderId! } })
    expect(row).toMatchObject({ status: companyStatus ? 'DO_REALIZACJI' : 'NOWE', companyStatus, statusBeforeClarify: null, paymentState, carrier: channel === 'ALLEGRO' ? 'ALLEGRO' : 'BRAK' })
  }
  await expectInvariants(db)
})

it('wpłata lub zmiana na przelew przenosi do ZK, a anulowanie pozostaje skuteczne', async () => {
  const productId = await product(db, 'A', 5)
  for (const [paymentState, paymentMethod] of [['PAID', 'BLIK'], ['UNPAID', 'Przelew bankowy']] as const) {
    const input = order([{ productId, qty: 1 }], { paymentState: 'UNPAID' })
    const { orderId } = await ingestOrder(db, input, { now: T0 })
    const nowy = { ...input, paymentState, paymentMethod, externalRevision: '2' }
    await ingestOrder(db, nowy, { now: T0 })
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId! } })).toMatchObject({ status: 'DO_REALIZACJI', companyStatus: 'ZK', paymentState })
    expect(await db.reservation.count({ where: { orderId: orderId!, state: 'ACTIVE' } })).toBe(1)
    expect(await stanObieguZk(db, orderId!)).toMatchObject({ stan: 'OCZEKUJE' })
    await expect(startPicking(db, orderId!)).rejects.toThrow('czeka w ZK')
    expect((await ingestOrder(db, { ...nowy, externalRevision: '3', cancelled: true }, { now: T0 })).status).toBe('ANULOWANE')
  }
  await expectInvariants(db)
})

it('kanał spoza Woo i Allegro zachowuje dotychczasowe wyjątki', async () => {
  const input = order([{ offerExternalId: 'brak', qty: 1 }], { channel: 'EMPIK' })
  expect((await ingestOrder(db, input, { now: T0 })).status).toBe('DO_WYJASNIENIA')
})
