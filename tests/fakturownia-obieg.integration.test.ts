import { ALLEGRO_SECRETS as S } from '@/lib/adaptery/allegro'
import { writeAccountSecrets } from '@/lib/adaptery/rotacja-sekretow'
import { setSecret } from '@/lib/sekrety'
import { moveOrder } from '@/lib/rdzen/przejscia'
import { sprawaDokumentu } from '@/lib/panel/sprawy-obiegu'
import { sprawyObieguNaZadanie } from '@/lib/panel/sprawy-obiegu-dane'
import { wyslijPoOdbiorze } from '@/lib/pakowanie/wyslane-po-przyjezdzie'
import { pdfFakturyZamowienia } from '@/lib/dokumenty/pdf'
import { API, AUTH, FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, FakeAllegroZapis, UA } from './allegro-zapis-atrapa'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { przebiegFakturowni } from '@/lib/fakturownia/zadanie'
import { rozpakujPdf } from '@/lib/klienci/pdf-fakturowni'
import { PUSTY_REKORD } from '@/lib/klienci/rekord'
import { zapiszRekordKlienta } from '@/lib/klienci/zapis'
import { packOrder } from '@/lib/rdzen/rozchod'
import { anulujPrzesylke } from '@/lib/wysylka/nadanie'
import { sprawdzZmianeProgramuFakturowni } from '@/lib/fakturownia/zapis'
import { cancelOrder, ingestOrder } from '@/lib/rdzen/zamowienia'
import { ORG_A, testDb, truncateAll } from './db'
import { AtrapaSprzedazy, skonfigurujObiegFakturowni } from './fakturownia-obieg-atrapa'
import { ACC, order, product, seedBase, stockOf } from './rdzen-fixtures'

const db = testDb()
const env = { APP_ENCRYPTION_KEY: 'aa'.repeat(32), CUSTOMER_DATA_KEYS: '1:' + 'b'.repeat(64), CUSTOMER_LOOKUP_KEY: 'd'.repeat(64) }
const now = new Date('2026-10-15T10:00:00Z')
afterAll(() => db.$disconnect())

beforeEach(async () => {
  await truncateAll(db)
  await seedBase(db)
  await db.warehouse.updateMany({ data: { stockSource: 'KOMPLETOR', wfirmaWarehouseId: null } })
  await db.channelConfig.updateMany({ where: ACC.WOO_SD, data: { statusMode: 'PRACA' } })
  await skonfigurujObiegFakturowni(db, env, now)
})

async function przygotuj(faktura = false, allegro = false, kosztWysylki = 0, wariant?: 'cod' | 'eur' | 'sku' | 'tylkoSku' | 'hu') {
  if (allegro) {
    await db.channelConfig.updateMany({ where: ACC.ALLEGRO, data: {
      adapterKey: 'allegro.zapis.v1', statusMode: 'PRACA', config: { apiUrl: API, authUrl: AUTH, userAgent: UA, zapisWlaczony: true },
    } })
    await setSecret(db, S.clientId, FAKE_CLIENT_ID, env, ACC.ALLEGRO)
    await setSecret(db, S.clientSecret, FAKE_CLIENT_SECRET, env, ACC.ALLEGRO)
    const pair = new FakeAllegroZapis().base.issuePair()
    await writeAccountSecrets(db, ACC.ALLEGRO, {
      [S.access]: pair.access, [S.refresh]: pair.refresh, [S.expiresAt]: new Date(Date.now() + 3600000).toISOString(),
    }, env)
  }
  const api = new AtrapaSprzedazy()
  api.towary = [
    { id: 101, name: 'Bombka z karty', code: 'BOMBKA-1', tax: 23 },
    { id: 201, name: 'Opłata za dostawę kurierską', service: true, package: false, tax: 23 },
  ]
  const wykonaj = () => przebiegFakturowni(db, { organizationId: ORG_A, now, secrets: { env, envFallback: false }, fetch: api.fetch.bind(api), minIntervalMs: 0 })
  const p = await product(db, 'BOMBKA-1', 10)
  const linie: Parameters<typeof order>[0] = wariant === 'tylkoSku' ? [] : [{ productId: p, qty: 2 }]
  if (wariant === 'sku' || wariant === 'tylkoSku') {
    await db.orderStatusDef.create({ data: { key: 'ZK', name: 'ZK', baseStatus: 'DO_REALIZACJI' } })
    api.towary.push({ id: 102, name: 'Lampki z karty', code: 'LEDC4', tax: 8 })
    linie.push({ offerExternalId: 'LED', sku: 'ledc4', name: 'Lampki z kanału', qty: 1, vatRate: wariant === 'tylkoSku' ? null : '23.00' })
  }
  const totalGross = linie.reduce((suma, l) => suma + 10 * l.qty, kosztWysylki)
  const orderId = (await ingestOrder(db, order(linie, {
    channel: allegro ? 'ALLEGRO' : 'WOO_SD', totalGross, shippingCostGross: kosztWysylki, wantInvoiceNip: faktura,
    currency: wariant === 'hu' ? 'HUF' : wariant === 'eur' ? 'EUR' : 'PLN',
    ...(wariant === 'cod' ? { paymentState: 'COD' as const, paymentMethod: 'za pobraniem' }
      : { paidAt: new Date('2026-10-13T23:15:00Z'), paidAmount: totalGross }),
  }), { now })).orderId!
  await db.orderLine.updateMany({ where: { orderId, productId: p }, data: { channelName: 'Bombka Woo', vatRate: wariant === 'eur' ? '19' : undefined } })
  await zapiszRekordKlienta(db, orderId, { ...PUSTY_REKORD,
    dostawa: { imieNazwisko: 'Jan Testowy', firma: null, ulica: 'Testowa 1', numerDomu: null, numerLokalu: null, kodPocztowy: '00-001', miasto: 'Testowo', kraj: wariant === 'hu' ? 'HU' : wariant === 'eur' ? 'DE' : 'PL' },
    faktura: faktura ? { nazwa: 'Firma Testowa', nip: wariant === 'hu' ? '12345678-2-42' : '5260001246', ulica: 'Testowa 1', kodPocztowy: '00-001', miasto: 'Testowo', kraj: wariant === 'hu' ? 'HU' : 'PL' } : null,
    email: 'klient@example.test',
  }, { source: 'KANAL', fetchedAt: now, env })
  expect(await wykonaj()).toMatchObject({ rezerwacje: { UTWORZONA: 1 }, bledy: [] })
  await packOrder(db, orderId, { now })
  const s = await db.shipment.create({ data: {
    orderId, packageNo: 1, reference: 'PACZKA-1', adapterKey: 'shipx', carrier: 'PACZKOMATY', state: 'UTWORZONA', trackingNumber: '630123456789012345678901',
  } })
  expect((await wykonaj()).bledy).toEqual([])
  expect(api.faktury).toHaveLength(0)
  await db.shipment.update({ where: { id: s.id }, data: {
    labelFormat: 'PDF', labelFetchedAt: now, labelCiphertext: Buffer.from([8]), labelIv: Buffer.alloc(12), labelAuthTag: Buffer.alloc(16), labelKeyVersion: 1,
  } })
  const status = async () => (await db.order.findUniqueOrThrow({ where: { id: orderId } })).status
  return { api, wykonaj, orderId, p, status }
}

describe('Woo, od etykiety do dokumentu i rozchodu', () => {
  it('zamyka sprzedaż z samym SKU kanału bez lokalnego ruchu magazynowego', async () => {
    const { api, wykonaj, orderId, status } = await przygotuj(false, false, 0, 'tylkoSku')
    expect(await db.reservation.count({ where: { orderId } })).toBe(0)
    expect((await wykonaj()).bledy).toEqual([])
    expect(api.faktury).toMatchObject([{ kind: 'receipt', price_gross: '10.00', positions: [{ product_id: 102, quantity: '1', tax: '8' }] }])
    expect(api.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 102, quantity: '1' }] }])
    expect(await status()).toBe('WYSLANE')
  })

  it.each([false, true])('rozlicza SKU z kanału bez produktu lokalnego razem z lokalną rezerwacją (faktura: %s)', async (faktura) => {
    const { api, wykonaj, orderId, status } = await przygotuj(faktura, false, 0, 'sku')
    expect(await db.orderLine.findFirst({ where: { orderId, channelSku: 'ledc4' } })).toMatchObject({ productId: null })
    expect(api.dokumenty).toMatchObject([{ kind: 'res', warehouse_actions: expect.arrayContaining([expect.objectContaining({ product_id: 102 })]) }])
    api.ksef = true
    expect((await wykonaj()).bledy).toEqual([])
    expect(api.faktury).toMatchObject([{ kind: faktura ? 'vat' : 'receipt', price_gross: '30.00', positions: expect.arrayContaining([
      expect.objectContaining({ product_id: 101, quantity: '2' }),
      expect.objectContaining({ product_id: 102, quantity: '1', name: faktura ? 'Lampki z kanału' : 'Lampki z karty', tax: '23', total_price_gross: '10.00' }),
    ]) }])
    expect(api.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: expect.arrayContaining([
      expect.objectContaining({ product_id: 101, quantity: '2' }), expect.objectContaining({ product_id: 102, quantity: '1' }),
    ]) }])
    expect(await status()).toBe('WYSLANE')
  })

  it('pobiera kartę płatnej dostawy, wystawia pozycję z ustawioną stawką i uzgadnia WZ bez usługi', async () => {
    const { api, wykonaj, status } = await przygotuj(false, false, 12.5)
    expect((await wykonaj()).bledy).toEqual([])
    expect(api.zadania).toContainEqual({ metoda: 'GET', sciezka: '/products/201.json' })
    expect(api.faktury).toMatchObject([{ price_gross: '32.50', positions: [
      { product_id: 101, quantity: '2' },
      { product_id: 201, name: 'Opłata za dostawę kurierską', quantity: '1', tax: '5', total_price_gross: '12.50' },
    ] }])
    expect(api.faktury[0]).not.toHaveProperty('wysylkaProduktId')
    expect(api.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '2' }] }])
    expect(await status()).toBe('WYSLANE')
  })

  it('wstrzymuje dokument dla częściowego zamówienia i wyświetla przyczynę przy RES', async () => {
    const { api, wykonaj, orderId, status } = await przygotuj()
    await db.orderLine.updateMany({ where: { orderId }, data: { qtyRejected: 1 } })
    expect((await wykonaj()).bledy).toEqual([expect.stringContaining('kompletność paczki')])
    expect(await db.fakturowniaRezerwacja.findFirst({ where: { orderId } })).toMatchObject({
      stan: 'AKTYWNA', lastError: expect.stringContaining('Wstrzymano dokument'),
    })
    expect(api.faktury).toHaveLength(0)
    expect(await status()).toBe('SPAKOWANE')
  })

  it('przełączenie konta w cień nie pozwala ominąć rozpoczętej sprzedaży', async () => {
    const { api, wykonaj, orderId, status } = await przygotuj(true)
    await wykonaj()
    await db.channelConfig.updateMany({ where: ACC.WOO_SD, data: { statusMode: 'CIEN' } })
    api.ksef = true
    await wykonaj()
    await expect(moveOrder(db, orderId, 'DO_WYSLANIA')).rejects.toThrow('Obieg ZK')
    expect(await status()).toBe('SPAKOWANE')
    await db.channelConfig.updateMany({ where: ACC.WOO_SD, data: { statusMode: 'PRACA' } })
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(api.faktury).toHaveLength(1)
  })

  it('przy pobraniu nie rejestruje wpłaty przed rozliczeniem', async () => {
    const { api, wykonaj, status } = await przygotuj(false, false, 0, 'cod')
    expect((await wykonaj()).bledy).toEqual([])
    expect(api.faktury).toMatchObject([{ kind: 'receipt', payment_type: 'Opłata za pobraniem', paid: '0.00' }])
    expect(api.faktury[0]).not.toHaveProperty('paid_date')
    expect(await status()).toBe('WYSLANE')
  })

  it('dla sprzedaży w EUR bez NIP wybiera FS i zachowuje walutę', async () => {
    const { api, wykonaj, status } = await przygotuj(false, false, 0, 'eur')
    expect((await wykonaj()).bledy).toEqual([])
    expect(api.faktury).toMatchObject([{ kind: 'vat', currency: 'EUR', paid: '20.00', positions: [{ tax: '23' }], gov_save_and_send: false }])
    expect(await status()).toBe('WYSLANE')
  })

  it('po niedostępności PDF wznawia pobranie bez drugiej sprzedaży i WZ', async () => {
    const { api, wykonaj, orderId, status } = await przygotuj()
    await db.orderStatusDef.createMany({ data: [
      { key: 'BLAD', name: 'Błąd', baseStatus: 'DO_REALIZACJI' },
      { key: 'GENEROWANIE_DOKUMENTU', name: 'Generowanie dokumentu', baseStatus: 'SPAKOWANE' },
    ] })
    api.brakPdf = true
    expect((await wykonaj()).bledy.length).toBeGreaterThan(0)
    expect(await status()).toBe('SPAKOWANE')
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ companyStatus: 'BLAD' })
    expect(await db.orderEvent.findFirst({ where: { orderId, kind: 'STATUS_OBIEGU_ZK', data: { path: ['na'], equals: 'GENEROWANIE_DOKUMENTU' } } })).not.toBeNull()
    api.brakPdf = false
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ companyStatus: null })
    expect(api.faktury).toHaveLength(1)
    expect(api.dokumenty).toHaveLength(1)
  })

  it('po utracie odpowiedzi PA i WZ odzyskuje obie operacje, zapisuje PDF i wydaje tylko raz', async () => {
    const { api, wykonaj, orderId, p, status } = await przygotuj()
    api.bladFaktury = { status: 500, poZapisie: true }
    api.utrataWz = true
    const pierwszy = await wykonaj()
    expect(api.faktury, JSON.stringify(pierwszy)).toMatchObject([{ kind: 'receipt', payment_type: 'tpay', paid: '20.00', paid_date: '2026-10-14', department_id: 7,
      positions: [{ name: 'Bombka z karty', tax: '8' }], gov_save_and_send: false }])
    expect(await status()).toBe('SPAKOWANE')
    await wykonaj()
    expect(api.dokumenty).toMatchObject([{ kind: 'wz' }])
    expect(await status()).toBe('SPAKOWANE')
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect((await wykonaj()).bledy).toEqual([])
    const d = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    expect(d).toMatchObject({ state: 'UZGODNIONY', completedAt: expect.any(Date), pdfSavedAt: expect.any(Date) })
    expect(Buffer.from(rozpakujPdf(env, d), 'base64').toString()).toContain('%PDF-')
    expect(JSON.stringify(d.saleSnapshot)).not.toMatch(/Jan Testowy|Testowa 1|klient@example/)
    expect(await db.invoiceAttempt.findMany({ where: { orderId } })).toMatchObject([{ state: 'ISSUED', documentOnly: true, wfirmaDocId: d.saleId }])
    expect(api.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    expect(await stockOf(db, p)).toMatchObject({ physical: 8, reserved: 0 })
  })
  it('FS z NIP czeka na potwierdzenie KSeF bez ponownego zlecenia sprzedaży', async () => {
    const { api, wykonaj, status } = await przygotuj(true)
    const pierwszy = await wykonaj()
    expect(api.faktury, JSON.stringify(pierwszy)).toMatchObject([{ kind: 'vat', positions: [{ name: 'Bombka Woo', tax: '23' }], gov_save_and_send: true }])
    expect(await status()).toBe('SPAKOWANE')
    expect(api.zadania.some(x => x.sciezka.includes('.pdf'))).toBe(false)
    api.ksef = true
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(api.faktury).toHaveLength(1)
    expect(api.dokumenty).toHaveLength(1)
  })
  it('pozostawia RES i zatrzymuje sprzedaż gdy istnieje dokument o tym oid', async () => {
    const { api, wykonaj, status, orderId } = await przygotuj()
    api.faktury.push({ id: 301, oid: orderId + '/1/1', kind: 'receipt' })
    await wykonaj()
    expect(await status()).toBe('SPAKOWANE')
    expect(api.dokumenty).toMatchObject([{ kind: 'res' }])
    expect(api.zadania.some(x => x.metoda === 'DELETE')).toBe(false)
    expect(await db.invoiceAttempt.count()).toBe(0)
  })
})

describe('Allegro, od etykiety do potwierdzenia dokumentu', () => {
  it('WDT na Węgry zachowuje 0% na towarze i dostawie oraz po KSeF przekazuje PDF tylko raz', async () => {
    const { api, wykonaj, status, orderId } = await przygotuj(true, true, 10, 'hu')
    const pierwszy = await wykonaj()
    expect(api.faktury, JSON.stringify(pierwszy)).toMatchObject([{
      kind: 'wdt', currency: 'HUF', buyer_tax_no: 'HU12345678', buyer_tax_no_kind: 'nip_ue',
      seller_tax_no: 'PL5260001246', seller_tax_no_kind: 'nip_ue', seller_name: 'Sprzedawca testowy',
      should_update_department: '0', gov_save_and_send: true, positions: [{ tax: '0' }, { tax: '0' }],
    }])
    expect(api.wysylki).toBe(0)
    const d = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    expect(d.saleSnapshot).toMatchObject({ fakturownia: { kind: 'wdt' } })
    expect(JSON.stringify(d.saleSnapshot)).not.toMatch(/seller_|buyer_|HU12345678|PL5260001246/)
    api.ksef = true
    api.weryfikacjaPdf = 'ACCEPTED'
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(api.faktury).toHaveLength(1)
    expect(api.dokumentyAllegro).toHaveLength(1)
    expect(api.wysylki).toBe(1)
  })
  it.each([undefined, 'tylkoSku'] as const)('wstrzymuje wydanie do akceptacji PDF i nie wysyła go drugi raz (%s)', async (wariant) => {
    const { api, wykonaj, status, orderId } = await przygotuj(true, true, 0, wariant)
    api.ksef = true
    await expect(moveOrder(db, orderId, 'DO_WYSLANIA')).rejects.toThrow('Obieg ZK')
    const r = await wykonaj()
    expect(r.bledy).toEqual([expect.stringContaining('weryfikację PDF')])
    expect(await status()).toBe('SPAKOWANE')
    await expect(moveOrder(db, orderId, 'ODEBRANE')).rejects.toThrow('tylko dla zamówienia bez wysyłki')
    const pdf = await pdfFakturyZamowienia(db, orderId, { actorId: 'test', secrets: { env, envFallback: false }, fetch: async () => { throw new Error('brak połączenia') } })
    expect(Buffer.from(pdf.bytes).toString()).toContain('%PDF-')
    expect(api.dokumentyAllegro).toEqual([pdf.numer])
    api.weryfikacjaPdf = 'ACCEPTED'
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(api.wysylki).toBe(1)
    expect(api.faktury).toHaveLength(1)
  })
  it('po utracie odpowiedzi odzyskuje link do paragonu z listy Allegro', async () => {
    const { api, wykonaj, status } = await przygotuj(false, true)
    await wykonaj()
    expect(await status()).toBe('SPAKOWANE')
    expect(api.linki).toEqual([{ id: 'pa', url: 'https://sklep-testowy.fakturownia.pl/invoice/testowy.pdf' }])
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(api.wysylki).toBe(1)
    expect(api.faktury).toHaveLength(1)
  })
})

// Decyzja 18.12.2026: „Wysłane” dopiero po poprawnym dokumencie i przeniesieniu PDF; inaczej Błąd (sprawa obiegu
// w „Wymaga działania”), nie „Wysłane”. Każda droga do „Wysłane” (przebieg, przyjazd kuriera, ręcznie) przechodzi
// przez bramkę rdzenia `blokadaWysylkiZk`.
describe('„Wysłane” dopiero po dokumencie i PDF', () => {
  const sprawa = async (orderId: string, kanal: 'WOO' | 'ALLEGRO') =>
    sprawaDokumentu(await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } }), kanal, now)
  // 1.5: ta sama sprawa musi dotrzeć do „Wymaga działania” (`sprawyObieguNaZadanie`), nie tylko wynikać z reguły
  const wWidoku = async (orderId: string) => (await sprawyObieguNaZadanie(db)).get(orderId)?.sprawy ?? []

  it('sukces dokumentu i PDF: „Wysłane”, bez sprawy', async () => {
    const { wykonaj, orderId, status } = await przygotuj()
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })).toMatchObject({ pdfSavedAt: expect.any(Date), completedAt: expect.any(Date), deliveryError: null })
    expect(await sprawa(orderId, 'WOO')).toBeNull()
  })

  it('błąd dokumentu: Błąd (sprawa sprzedaży), nie „Wysłane”, także ręcznie', async () => {
    const { api, wykonaj, orderId, status } = await przygotuj()
    api.bladFaktury = { status: 422, poZapisie: false }
    expect((await wykonaj()).bledy).toEqual([expect.stringContaining(`dokument ${orderId}`)])
    expect(await status()).toBe('SPAKOWANE')
    expect(await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })).toMatchObject({ completedAt: null, pdfSavedAt: null, deliveryError: expect.any(String) })
    expect(await sprawa(orderId, 'WOO')).toMatchObject({ rodzaj: 'sprzedaz' })
    expect(await wWidoku(orderId)).toContainEqual(expect.objectContaining({ rodzaj: 'sprzedaz', powod: 'Brak potwierdzenia wystawienia PA lub FS.' }))
    await expect(moveOrder(db, orderId, 'DO_WYSLANIA')).rejects.toThrow('Obieg ZK')
    expect(await wyslijPoOdbiorze(db, orderId, { actorId: 'test', env: { EKRANY_PRACA: '1' }, now })).toMatchObject({ ok: false, powod: expect.stringContaining('Obieg ZK') })
    expect(await status()).toBe('SPAKOWANE')
  })

  it('błąd przeniesienia PDF: Błąd (sprawa PDF), nie „Wysłane”; po naprawie „Wysłane” bez drugiej sprzedaży', async () => {
    const { api, wykonaj, orderId, status } = await przygotuj()
    api.brakPdf = true
    expect((await wykonaj()).bledy).toEqual([expect.stringContaining(`dokument ${orderId}`)])
    expect(await status()).toBe('SPAKOWANE')
    expect(await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })).toMatchObject({ state: 'UZGODNIONY', pdfSavedAt: null, completedAt: null, deliveryError: expect.any(String) })
    expect(await sprawa(orderId, 'WOO')).toMatchObject({ rodzaj: 'pdf' })
    expect(await wWidoku(orderId)).toContainEqual(expect.objectContaining({ rodzaj: 'pdf', powod: 'Brakuje PDF dokumentu sprzedaży.' }))
    await expect(moveOrder(db, orderId, 'DO_WYSLANIA')).rejects.toThrow('Obieg ZK')
    api.brakPdf = false
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(await sprawa(orderId, 'WOO')).toBeNull()
    expect(await wWidoku(orderId)).toEqual([])
    expect(api.faktury).toHaveLength(1)
  })

  it('Allegro odrzuca PDF: Błąd (sprawa Allegro), nie „Wysłane”', async () => {
    const { api, wykonaj, orderId, status } = await przygotuj(true, true)
    api.ksef = true
    api.odmowaPdf = true
    expect((await wykonaj()).bledy).toEqual([expect.stringContaining('Allegro odrzuciło dokument')])
    expect(await status()).toBe('SPAKOWANE')
    expect(await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })).toMatchObject({ pdfSavedAt: expect.any(Date), allegroDocumentId: null, completedAt: null })
    expect(await sprawa(orderId, 'ALLEGRO')).toMatchObject({ rodzaj: 'allegro', powod: 'Allegro odrzuciło dokument sprzedaży.' })
    expect(await wWidoku(orderId)).toContainEqual(expect.objectContaining({ rodzaj: 'allegro', powod: 'Allegro odrzuciło dokument sprzedaży.', etap: 'PDF zapisany w Kompletorze' }))
    await expect(moveOrder(db, orderId, 'DO_WYSLANIA')).rejects.toThrow('Obieg ZK')
  })
})

it('podczas oczekiwania na KSeF chroni powiązanie przesyłki i kieruje anulowaną sprzedaż do korekty', async () => {
  const { wykonaj, orderId, p, api } = await przygotuj(true)
  await wykonaj()
  const d = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
  expect(d.saleStartedAt).not.toBeNull()
  await db.shipment.update({ where: { id: d.shipmentId }, data: { externalRef: 'test' } })
  expect(await anulujPrzesylke(db, d.shipmentId, { userId: 'test' })).toMatchObject({ wynik: 'ODMOWA', komunikat: expect.stringContaining('Fakturowni') })
  await expect(sprawdzZmianeProgramuFakturowni(db, true)).rejects.toThrow('Rozlicz')
  await cancelOrder(db, orderId)
  api.ksef = true
  await wykonaj()
  expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'ANULOWANE', flags: { doKorekty: true } })
  expect(await stockOf(db, p)).toMatchObject({ physical: 8, reserved: 0 })
  expect(await db.fakturowniaDokument.findFirst({ where: { orderId } })).toMatchObject({ state: 'DO_WYJASNIENIA', completedAt: null })
  expect(api.faktury).toHaveLength(1)
})

it('zapisuje datę i kwotę wpłaty otrzymanej w kolejnej rewizji Woo', async () => {
  const productId = await product(db, 'TEST-DATA', 5)
  const wejscie = order([{ productId, qty: 2 }], { paymentState: 'UNPAID', totalGross: 20 })
  const { orderId } = await ingestOrder(db, wejscie, { now })
  const paidAt = new Date('2026-10-13T23:15:00Z')
  await ingestOrder(db, { ...wejscie, externalRevision: '2', paymentState: 'PAID', paidAt }, { now })
  const po = await db.order.findUniqueOrThrow({ where: { id: orderId! } })
  expect(po).toMatchObject({ paymentState: 'PAID', flags: { platnoscKanalu: { data: paidAt.toISOString(), kwota: '20.00' } } })
})
