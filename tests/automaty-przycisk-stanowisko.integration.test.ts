// Przycisk reguły na stanowisku pakowania na bazie (błędy przycisków gabarytów, 2026-12-18):
//  1. kliknięcie z błędem i powtórka tym samym kluczem = błąd (nie „zrobione”); nowy klucz po błędzie naprawdę ponawia
//     kroki; powtórka klucza po sukcesie nic nie wykonuje drugi raz;
//  2. etykieta z kroku „Wydrukuj etykietę” idzie na stanowisko druku operatora, nie na najstarsze aktywne; stanowisko
//     operatora wyłączone albo nieznane = dotychczasowe „pierwsze aktywne”.
// Druk przez `deps.druk` (bez agenta druku), przesyłka wstawiona wprost (bez przewoźnika).
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { zapiszRegule } from '@/lib/automaty/dane'
import { kliknijPrzycisk } from '@/lib/automaty/silnik'
import { ingestOrder } from '@/lib/rdzen/zamowienia'
import { testDb, truncateAll } from './db'
import { stanowiskoZTokenem } from './druk-pomocnicze'
import { order, product, seedBase } from './rdzen-fixtures'

const db = testDb()
afterAll(async () => {
  await db.$disconnect()
})
beforeEach(async () => {
  await truncateAll()
  await seedBase(db)
})

const ENV = { EKRANY_PRACA: '1' }

async function przygotuj() {
  const stare = await stanowiskoZTokenem(db, 'magazyn-stare')
  const operatora = await stanowiskoZTokenem(db, 'magazyn-operatora')
  await db.printStation.update({ where: { id: stare.id }, data: { createdAt: new Date('2026-01-01T00:00:00Z') } })
  await db.printStation.update({ where: { id: operatora.id }, data: { createdAt: new Date('2026-06-01T00:00:00Z') } })
  const r = await zapiszRegule(db, { enabled: true, regula: { name: 'Etykieta', event: 'PRZYCISK', buttonLabel: 'Etykieta', buttonPlaces: ['pakowanie'], conditions: [], actions: [{ typ: 'drukujEtykiete', stanowisko: null }] } }, 'u-test')
  const p = await product(db, `SKU-PRZYCISK-${Math.random().toString(36).slice(2, 8)}`, 10)
  const orderId = (await ingestOrder(db, order([{ productId: p, qty: 1 }], { deliveryMethod: 'Kurier DPD' }))).orderId!
  return { stare, operatora, regulaId: r.id, orderId }
}
const przesylka = (orderId: string) => db.shipment.create({ data: { orderId, packageNo: 1, reference: `ref-${orderId}`, state: 'UTWORZONA', adapterKey: 'dpd.services.zapis.v1', carrier: 'DPD', trackingNumber: '12345' } })

describe('przycisk reguły na stanowisku', () => {
  it('błąd 1: po błędzie powtórka tym samym kluczem to błąd, nowy klucz ponawia, powtórka po sukcesie bez dubla', async () => {
    const { regulaId, orderId, operatora } = await przygotuj()
    const druk = vi.fn<(orderId: string, stanowisko: string | null, klucz: string) => Promise<string | null>>()
    const ctx = { env: ENV, deps: { druk }, stanowiskoOperatora: operatora.id }
    // bez przesyłki: krok pominięty → błąd na ekranie
    const k1 = await kliknijPrzycisk(db, regulaId, orderId, 'klik-blad-000001', 'pakowanie', ctx)
    expect(k1.blad).toMatch(/nie ma utworzonej przesyłki/)
    // ten sam klucz (stary ekran, podwójne kliknięcie): dalej błąd, nie „zrobione”, bez drugiego wykonania
    const k1b = await kliknijPrzycisk(db, regulaId, orderId, 'klik-blad-000001', 'pakowanie', ctx)
    expect(k1b.blad).toBe(k1.blad)
    expect(await db.automationRun.count({ where: { ruleId: regulaId } })).toBe(1)
    // drukarka odmawia: błąd z kroku
    await przesylka(orderId)
    druk.mockResolvedValueOnce('drukarka niedostępna')
    expect((await kliknijPrzycisk(db, regulaId, orderId, 'klik-blad-000002', 'pakowanie', ctx)).blad).toBe('drukarka niedostępna')
    expect((await kliknijPrzycisk(db, regulaId, orderId, 'klik-blad-000002', 'pakowanie', ctx)).blad).toBe('drukarka niedostępna')
    expect(druk).toHaveBeenCalledTimes(1)
    // nowy klucz po błędzie: kroki naprawdę idą jeszcze raz
    druk.mockResolvedValue(null)
    expect((await kliknijPrzycisk(db, regulaId, orderId, 'klik-ok-00000003', 'pakowanie', ctx)).blad).toBeNull()
    expect(druk).toHaveBeenCalledTimes(2)
    // powtórka klucza po sukcesie: bez błędu i bez drugiego wykonania
    expect((await kliknijPrzycisk(db, regulaId, orderId, 'klik-ok-00000003', 'pakowanie', ctx)).blad).toBeNull()
    expect(druk).toHaveBeenCalledTimes(2)
    expect(await db.automationRun.count({ where: { ruleId: regulaId } })).toBe(3)
  })

  it('błąd 2: etykieta na stanowisko operatora; operator bez stanowiska albo z wyłączonym = pierwsze aktywne', async () => {
    const { regulaId, orderId, stare, operatora } = await przygotuj()
    await przesylka(orderId)
    const druk = vi.fn<(orderId: string, stanowisko: string | null, klucz: string) => Promise<string | null>>().mockResolvedValue(null)
    expect((await kliknijPrzycisk(db, regulaId, orderId, 'klik-stan-000001', 'pakowanie', { env: ENV, deps: { druk }, stanowiskoOperatora: operatora.id })).blad).toBeNull()
    expect(druk).toHaveBeenLastCalledWith(orderId, operatora.id, expect.any(String))
    expect((await kliknijPrzycisk(db, regulaId, orderId, 'klik-stan-000002', 'pakowanie', { env: ENV, deps: { druk } })).blad).toBeNull()
    expect(druk).toHaveBeenLastCalledWith(orderId, stare.id, expect.any(String))
    await db.printStation.update({ where: { id: operatora.id }, data: { disabledAt: new Date() } })
    expect((await kliknijPrzycisk(db, regulaId, orderId, 'klik-stan-000003', 'pakowanie', { env: ENV, deps: { druk }, stanowiskoOperatora: operatora.id })).blad).toBeNull()
    expect(druk).toHaveBeenLastCalledWith(orderId, stare.id, expect.any(String))
  })
})
