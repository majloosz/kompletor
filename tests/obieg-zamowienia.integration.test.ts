import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { appendFileSync } from 'node:fs'
import { afterAll, afterEach, beforeEach, describe, expect, it, onTestFailed, vi } from 'vitest'
import { skanujKarte, usunBrak, zapiszBrak, zapiszWynik } from '@/app/(stanowisko)/stanowisko/akcje'
import { ponowDrukPaczki, zapiszDecyzjeDruku } from '@/app/(stanowisko)/stanowisko/akcje-druku'
import { pobierzEtykieteAkcja, rozstrzygnijPrzesylkeAkcja, sprawdzPrzesylkeAkcja, utworzPrzesylkeAkcja } from '@/app/(panel)/zamowienia/[id]/akcje-przesylka'
import { kluczAutomatycznejEtykiety, prefiksRecznejEtykiety } from '@/lib/druk/klucz-etykiety'
import { defaultRegistry } from '@/lib/adaptery/domyslne'
import { loadChannelAccounts } from '@/lib/adaptery/konta'
import { ALLEGRO_SECRETS } from '@/lib/adaptery/allegro'
import { writeAccountSecrets } from '@/lib/adaptery/rotacja-sekretow'
import { createUserWithHash, grantMembership } from '@/lib/auth/sesje'
import { pollAccount } from '@/lib/cien/odczyt-zamowien'
import { zapiszZKanalu } from '@/lib/klienci/zapis'
import { pdfFakturyZamowienia } from '@/lib/dokumenty/pdf'
import { przebiegFakturowni } from '@/lib/fakturownia/zadanie'
import { BRAK_TOWARU_ZK, OSTRZEZENIE_NADANIA_Z_BRAKIEM_ZK, POWOD_BRAKU_TOWARU_ZK, stanObieguZk, ZDARZENIE_STATUSU_ZK } from '@/lib/fakturownia/obieg-zk'
import { NADANIE_CZEKA_NA_DOKUMENT, przebiegZapisuKanalow } from '@/lib/kanaly/zapis-host'
import { nadanieCzekaNaDokument } from '@/lib/fakturownia/statusy-obiegu'
import { requirePermission } from '@/lib/panel/kontekst'
import { rozliczenie, zapiszPlatnosc } from '@/lib/karta/platnosci'
import { dzienWystawienia } from '@/lib/dokumenty/platnosci'
import { wybierzStatusFirmy } from '@/lib/panel/statusy'
import { drukujKarty } from '@/lib/stanowisko/karty'
import { oznaczWygasle, WAZNOSC_MS } from '@/lib/druk/zlecenia'
import { stanDrukuEtykiety } from '@/lib/wysylka/stan-druku-etykiety'
import { drukPaczki, ETYKIETA_ODLOZONA, ETYKIETA_WZNOWIONA, POWOD_WSTRZYMANIA_ODLOZONEJ } from '@/lib/wysylka/druk-paczki'
import { sprawyObieguNaZadanie } from '@/lib/panel/sprawy-obiegu-dane'
import { gabarytyDla } from '@/lib/stanowisko/gabaryty'
import { cancelPicking, moveOrder } from '@/lib/rdzen/przejscia'
import { changeLineQty } from '@/lib/rdzen/edycja'
import { REGULY_SHIPX_ALLEGRO } from '@/lib/rdzen/przewoznicy'
import { setSecret } from '@/lib/sekrety'
import { widokPrzesylki, ZADANIE_NADANIA } from '@/lib/wysylka/nadanie'
import { zapiszProfilePaczek } from '@/lib/wysylka/profile-paczki-baza'
import { checkoutForm } from './allegro-atrapa'
import { BC_ETYKIETA, BC_KEY, BC_LOGIN, BC_SANDBOX, bcAtrapa } from './basecourier-atrapa'
import { API, AUTH, deliveryProposal, FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, FakeAllegroZapis, ORDERS_WRITE, UA } from './allegro-zapis-atrapa'
import { ORG_A, testDb, testSystemDb, truncateAll } from './db'
import { NADAWCA_TESTOWY } from './dpd-atrapa'
import { drukarka, fetchDruku, raportStanu, stanowiskoZTokenem, zadanie, zaleznosci } from './druk-pomocnicze'
import { AtrapaSprzedazy, skonfigurujObiegFakturowni } from './fakturownia-obieg-atrapa'
import { INPOST_ORG, INPOST_SANDBOX, INPOST_TOKEN, inpostAtrapa } from './inpost-atrapa'
import { ACC, expectInvariants, offer, product, seedBase, stockOf } from './rdzen-fixtures'

vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/panel/kontekst', () => ({ requirePermission: vi.fn() }))

const db = testDb()
const sys = testSystemDb()
const WOO = 'https://woo.example.test'
const FAKTUROWNIA = 'https://sklep-testowy.fakturownia.pl'
const WO_ID = '48213'
const AL_ID = '29a8e3c0-7f1b-11ef-9d6f-0d1c5b7a1e01'
const SKU = 'BOMBKA-1'
const KONTO_POBRAN_BC = '1'.repeat(26)
// Allegro InPost przez ShipX: pełny maskowany e-mail transakcji Allegro (wymóg usług `inpost_*_allegro`) i paczkomat z formularza
const EMAIL_ALLEGRO_SHIPX = 'test1234+abcdef1234@allegromail.pl'
const PUNKT_ALLEGRO_SHIPX = 'POZ08M'
// Allegro za pobraniem przez ShipX: płatna dostawa w formularzu, więc pobranie = totalToPay (towar 20 zł + dostawa)
const DOSTAWA_ALLEGRO_COD = 8.99
const POBRANIE_ALLEGRO_COD = 28.99
const KARTA_DOSTAWY = { id: 201, name: 'Opłata za dostawę kurierską', service: true, package: false, tax: 23 }
// Allegro za pobraniem przez Wysyłam z Allegro: metoda spoza reguł ShipX (punkt z formularza), rachunek do wypłaty pobrań
// z ustawień konta przewoźnika (poprawny IBAN fikcyjny jak w lib/adaptery/allegro-wysylam-zapis.test.ts) i właściciel
// z ustawień (wygrywa z nazwą zaproponowaną przez Allegro)
const METODA_WYSYLAM_COD = 'Allegro One Box pobranie'
const KONTO_POBRAN_ALLEGRO = 'PL48109024022441789739167589'
const WLASCICIEL_POBRAN_ALLEGRO = 'Sklep Testowy Sp. z o.o.'
const now = new Date(Date.now() - 10 * 60_000)
const minutesLater = (min: number) => new Date(now.getTime() + min * 60_000)
const createdAt = minutesLater(2).toISOString()
const wersja = process.env.GITHUB_SHA ?? `${execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()} (kopia robocza)`
const env = {
  APP_MODE: 'self-host', EKRANY_PRACA: '1', DANE_KLIENTA_ZAPIS: '1', INPOST_TOKEN,
  APP_ENCRYPTION_KEY: 'aa'.repeat(32), CUSTOMER_DATA_KEYS: `1:${'b'.repeat(64)}`, CUSTOMER_LOOKUP_KEY: 'd'.repeat(64),
}
const secrets = { env, envFallback: false }
const registry = defaultRegistry()
const http = { minIntervalMs: 0, pollDelayMs: 0, retry: { attempts: 1, baseDelayMs: 0 } }
const kartaTowaru = { id: 101, name: 'Bombka z karty', code: SKU, tax: 23 }
let userId: string

beforeEach(async () => {
  await truncateAll()
  await seedBase(db)
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v)
  await db.warehouse.updateMany({ data: { stockSource: 'KOMPLETOR', wfirmaWarehouseId: null } })
  const osoba = { email: 'magazyn@example.test', name: 'Magazyn' }
  const { id } = await createUserWithHash(sys, { ...osoba, passwordHash: 'test' })
  const user = { id, ...osoba }
  userId = id
  await grantMembership(sys, { email: osoba.email, organizationId: ORG_A, role: 'MAGAZYN' })
  vi.mocked(requirePermission).mockResolvedValue({ db, user, permissions: new Set(['pakowanie.stanowisko']) } as Awaited<ReturnType<typeof requirePermission>>)
  await skonfigurujObiegFakturowni(db, env, now)
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
afterAll(() => db.$disconnect())

// 'Woo PA' i 'Woo COD' nadają przez ShipX, 'Woo Base Courier PA' i 'Woo Base Courier COD' przez Base Courier (docelowy przepływ Woo, luka 1.1).
// 'Woo Base Courier Kurier' to Kurier InPost pod adres przez Base Courier (usługa `inpost`, bez punktu odbioru, luka 1.1 nr 4).
// 'Allegro InPost ShipX PA' i 'Allegro InPost ShipX COD' nadają Allegro InPost przez konto ShipX (reguły `REGULY_SHIPX_ALLEGRO`);
// COD to „Paczkomaty InPost pobranie” z płatną dostawą (pobranie = totalToPay z dostawą).
// 'Allegro Wysyłam COD' to pobranie przez Wysyłam z Allegro (propozycja `POSTPAID` z `cashOnDelivery`, ta sama płatna dostawa).
// 'Częściowa paczka' i 'Moment sprzedaży bez wyniku druku' to tylko nazwy w raporcie prób: przebieg przygotowuje `uruchom('Woo Base Courier PA')`.
type Scenariusz = 'Woo PA' | 'Woo Base Courier PA' | 'Woo Base Courier COD' | 'Allegro FS' | 'Allegro PA' | 'Allegro PA – opóźniona etykieta' | 'Woo COD' | 'Anulowanie' | 'Częściowa paczka' | 'Woo Base Courier PA – utrata odpowiedzi nadania' | 'Moment sprzedaży bez wyniku druku' | 'Odłożona paczka wstrzymuje sprzedaż' | 'Allegro PA – awaria drukarki' | 'Allegro InPost ShipX PA' | 'Woo Base Courier COD – brak konta pobrań' | 'Woo Base Courier PA – błąd walidacji nadania' | 'Anulowanie Allegro PA' | 'Anulowanie Woo PA po spakowaniu' | 'Woo Base Courier Kurier' | 'Allegro InPost ShipX COD' | 'Allegro Wysyłam COD'

function odpowiedziWoo(cod: boolean, baseCourier: boolean, kurier = false) {
  const order = {
    id: Number(WO_ID), status: 'processing', total: '20.00', shipping_total: '0.00', shipping_tax: '0.00', currency: 'PLN',
    date_created_gmt: createdAt, date_modified_gmt: createdAt, date_paid_gmt: cod ? null : createdAt,
    payment_method: cod ? 'cod' : 'tpay', payment_method_title: cod ? 'Za pobraniem' : 'Tpay',
    line_items: [{ id: 7, product_id: 10, name: 'Bombka ze sklepu', quantity: 2, total: '16.26', total_tax: '3.74' }],
    shipping_lines: [{ method_title: kurier || (cod && !baseCourier) ? 'Kurier InPost' : 'Paczkomaty InPost', total: '0.00', total_tax: '0.00' }],
    billing: { first_name: 'Jan', last_name: 'Testowy', address_1: 'Testowa 1', postcode: '60-001', city: 'Poznań', country: 'PL', phone: '+48500100200', email: 'jan@example.test' },
    // dostawa kurierem pod adres: sklep nie zapisuje paczkomatu (z punktem Base Courier odmówiłby kuriera InPost)
    meta_data: kurier ? [] : [{ key: '_punkt', value: 'POZ08M' }],
  }
  const notatki: { note: string }[] = []
  const zmianyStatusu: string[] = []
  function fetch(url: URL, init?: RequestInit): Response {
    const metoda = init?.method ?? 'GET'
    const path = url.pathname.replace('/wp-json/wc/v3', '')
    if (path === '/orders' && metoda === 'GET') return Response.json([order])
    if (path === `/orders/${WO_ID}` && metoda === 'GET') return Response.json(order)
    if (path === `/orders/${WO_ID}` && metoda === 'PUT') {
      const { status } = JSON.parse(String(init?.body))
      zmianyStatusu.push(status)
      order.status = status
      return Response.json(order)
    }
    if (path === `/orders/${WO_ID}/notes` && metoda === 'GET') return Response.json(notatki)
    if (path === `/orders/${WO_ID}/notes` && metoda === 'POST') {
      const wpis = { id: notatki.length + 1, ...JSON.parse(String(init?.body)) }
      notatki.push(wpis)
      return Response.json(wpis, { status: 201 })
    }
    throw new Error(`Nieoczekiwane żądanie Woo: ${metoda} ${path}`)
  }
  return { order, notatki, zmianyStatusu, fetch }
}

async function uruchom(scenariusz: Scenariusz, opcje: { brakSku?: boolean; brakEtykiety?: boolean; brakKontaPobran?: boolean } = {}) {
  const allegro = scenariusz.startsWith('Allegro')
  // Allegro InPost przez konto ShipX ze stawkami Allegro (ścieżka pilotażowa); pozostałe przebiegi Allegro idą przez Wysyłam z Allegro
  const allegroShipx = scenariusz === 'Allegro InPost ShipX PA' || scenariusz === 'Allegro InPost ShipX COD'
  // Allegro za pobraniem (`CASH_ON_DELIVERY`, bez wpłaty) z płatną dostawą: pobranie ShipX i karta dostawy w Fakturowni
  // (ShipX albo Wysyłam z Allegro)
  const allegroWysylamCod = scenariusz === 'Allegro Wysyłam COD'
  const allegroCod = scenariusz === 'Allegro InPost ShipX COD' || allegroWysylamCod
  const faktura = scenariusz === 'Allegro FS'
  const cod = scenariusz === 'Woo COD' || scenariusz === 'Woo Base Courier COD'
  const baseCourier = scenariusz.startsWith('Woo Base Courier ')
  const kurierBc = scenariusz === 'Woo Base Courier Kurier'
  const externalId = allegro ? AL_ID : WO_ID
  const konto = allegro ? ACC.ALLEGRO : ACC.WOO_SD
  const woo = odpowiedziWoo(cod, baseCourier, kurierBc)
  const al = new FakeAllegroZapis()
  const shipx = inpostAtrapa()
  const bc = bcAtrapa()
  const fk = new AtrapaSprzedazy()
  fk.towary = opcje.brakSku ? [] : [kartaTowaru]
  if (allegroCod) fk.towary.push(KARTA_DOSTAWY)
  fk.ksef = true
  fk.weryfikacjaPdf = 'ACCEPTED'
  const transport = {
    opoznionaEtykieta: !!opcje.brakEtykiety,
    fetch: async (url: string, init?: RequestInit) => {
      const adres = new URL(url)
      if (adres.origin === WOO) return woo.fetch(adres, init)
      const dokumentAllegro = adres.origin === API && (adres.pathname.startsWith(`/order/${AL_ID}/billing-documents/`) || adres.pathname === `/order/checkout-forms/${AL_ID}/invoices`)
      if (adres.origin === FAKTUROWNIA || dokumentAllegro) return fk.fetch(url, init)
      if (adres.origin === API && adres.pathname === '/shipment-management/label' && init?.method === 'POST' && transport.opoznionaEtykieta) {
        return Response.json({ errors: [{ code: 'NOT_FOUND' }] }, { status: 404 })
      }
      if (adres.origin === API || adres.origin === AUTH) return al.fetch(url, init)
      if (adres.origin === INPOST_SANDBOX) {
        if (transport.opoznionaEtykieta && adres.pathname.endsWith('/label')) return new Response(null, { status: 404 })
        return shipx.fetchImpl(url, init)
      }
      if (adres.origin === new URL(BC_SANDBOX).origin) return bc.fetchImpl(url, init)
      throw new Error(`Nieznany host próby: ${adres.origin}`)
    },
  }
  vi.stubGlobal('fetch', transport.fetch)
  const nowImport = minutesLater(3)
  if (allegro) {
    al.base.clock = () => nowImport.getTime()
    const form = checkoutForm({
      id: AL_ID, updatedAt: createdAt, lines: [{ id: '7', offerId: '10', qty: 2, price: 10 }], invoice: faktura,
      ...(allegroCod ? { paymentType: 'CASH_ON_DELIVERY', paid: null, total: POBRANIE_ALLEGRO_COD } : { paid: 20 }),
      deliveryMethod: allegroShipx ? (allegroCod ? 'Allegro Paczkomaty InPost pobranie' : 'Allegro Paczkomaty InPost') : allegroCod ? METODA_WYSYLAM_COD : 'Allegro One Box',
      pickupPoint: allegroShipx ? { id: PUNKT_ALLEGRO_SHIPX, name: 'Paczkomat fikcyjny' } : { id: 'WAW01A', name: 'Punkt fikcyjny' },
    })
    if (!faktura) delete form.invoice
    if (allegroCod) (form.delivery as Record<string, unknown>).cost = { amount: DOSTAWA_ALLEGRO_COD.toFixed(2), currency: 'PLN' }
    if (allegroShipx) (form.buyer as Record<string, unknown>).email = EMAIL_ALLEGRO_SHIPX
    al.base.forms.set(AL_ID, form)
    const proposal = deliveryProposal(AL_ID)
    const input = proposal.suggestedInput as Record<string, unknown>
    input.cashOnDelivery = null
    if (allegroWysylamCod) {
      // propozycja Allegro dla zamówienia za pobraniem: kwota = totalToPay w PLN, rachunek i właściciel z ustawień Allegro,
      // jedna opcja paczki `POSTPAID` z limitem pobrania wymagającym rachunku (`forceRequireIban`)
      input.cashOnDelivery = { amount: POBRANIE_ALLEGRO_COD.toFixed(2), currency: 'PLN', ownerName: 'Właściciel z Allegro', iban: KONTO_POBRAN_ALLEGRO }
      const [opcja] = proposal.deliveryOptions as Record<string, unknown>[]
      proposal.deliveryOptions = [{ ...opcja, paymentType: 'POSTPAID', limits: { ...(opcja!.limits as object), cashOnDelivery: { amount: '5000.00', currency: 'PLN', forceRequireIban: true } } }]
    }
    al.wys.proposals.set(AL_ID, proposal)
    await db.channelConfig.updateMany({ where: konto, data: { statusMode: 'PRACA', adapterKey: 'allegro.zapis.v1', config: { apiUrl: API, authUrl: AUTH, userAgent: UA, zapisWlaczony: true } } })
    await setSecret(db, ALLEGRO_SECRETS.clientId, FAKE_CLIENT_ID, env, konto)
    await setSecret(db, ALLEGRO_SECRETS.clientSecret, FAKE_CLIENT_SECRET, env, konto)
    const pair = al.base.issuePair([ORDERS_WRITE, 'allegro:api:orders:read', 'allegro:api:shipments:write', 'allegro:api:shipments:read'].join(' '))
    await writeAccountSecrets(db, konto, { [ALLEGRO_SECRETS.access]: pair.access, [ALLEGRO_SECRETS.refresh]: pair.refresh, [ALLEGRO_SECRETS.expiresAt]: new Date(Date.now() + 3600000).toISOString() }, env)
    // rachunek i właściciel do wypłaty pobrań jak w Ustawienia → Wysyłka i druk → Przewoźnicy → Konta przewoźników → Wysyłam z Allegro
    const pobraniaWysylam = allegroWysylamCod ? { kontoPobran: KONTO_POBRAN_ALLEGRO, wlascicielPobran: WLASCICIEL_POBRAN_ALLEGRO } : {}
    await db.carrierRule.updateMany({ where: { carrier: 'ALLEGRO' }, data: { adapterKey: 'allegro.wysylam.zapis.v1', config: { zapisWlaczony: true, ...pobraniaWysylam } } })
    // reguły startowe Allegro InPost → ShipX (priorytet przed regułą Wysyłam z Allegro, która zostaje z zapisem: nadanie ma jej nie użyć)
    if (allegroShipx) {
      for (const r of REGULY_SHIPX_ALLEGRO) await db.carrierRule.create({ data: { ...r, config: { baseUrl: INPOST_SANDBOX, organizationId: INPOST_ORG, zapisWlaczony: true } } })
    }
  } else {
    await db.channelConfig.updateMany({ where: konto, data: { statusMode: 'PRACA', trackingMode: 'PRACA', adapterKey: 'woo.rest.zapis.v1', config: { baseUrl: WOO, pickupPointMetaKey: '_punkt', zapisWlaczony: true } } })
    for (const k of ['WOO_CONSUMER_KEY', 'WOO_CONSUMER_SECRET', 'WOO_WRITE_KEY', 'WOO_WRITE_SECRET']) await setSecret(db, k, `test-${k}`, env, konto)
    if (baseCourier) {
      // Paczkomaty InPost z Woo przez Base Courier: sekrety z env (self-host), nadawca w ustawieniach firmy (bez niego
      // Base Courier odmawia), reguła PACZKOMATY jak w tests/basecourier-nadanie.integration.test.ts.
      vi.stubEnv('BASE_COURIER_LOGIN', BC_LOGIN)
      vi.stubEnv('BASE_COURIER_API_KEY', BC_KEY)
      const org = await sys.organization.findUniqueOrThrow({ where: { id: ORG_A }, select: { settings: true } })
      await sys.organization.update({ where: { id: ORG_A }, data: { settings: { ...((org.settings as object | null) ?? {}), nadawca: NADAWCA_TESTOWY } } })
      await db.carrierRule.updateMany({ where: { carrier: 'PACZKOMATY' }, data: { shippingModule: 'BASE_COURIER', adapterKey: 'basecourier.zapis.v1', config: { baseUrl: BC_SANDBOX, zapisWlaczony: true, ...(cod && !opcje.brakKontaPobran ? { kontoPobran: KONTO_POBRAN_BC } : {}) } } })
      // Kurier InPost przez Base Courier: reguła jak w Ustawienia → Wysyłka i druk → Przewoźnicy, przed regułą
      // presetu „dpd|kurier” → DPD (priorytet 40), z kodem usługi `inpost` (kurier pod adres, nie paczkomat).
      if (kurierBc) await db.carrierRule.create({ data: { priority: 5, pattern: 'kurier inpost', carrier: 'INPOST_KURIER', shippingModule: 'BASE_COURIER', adapterKey: 'basecourier.zapis.v1', config: { baseUrl: BC_SANDBOX, zapisWlaczony: true, courierCode: 'inpost' } } })
    }
    const shipxRegula = { shippingModule: 'INPOST_SHIPX', adapterKey: 'inpost.shipx.zapis.v1', config: { baseUrl: INPOST_SANDBOX, organizationId: INPOST_ORG, zapisWlaczony: true, codLimit: 100 } } as const
    if (cod && !baseCourier) await db.carrierRule.create({ data: { ...shipxRegula, priority: 5, pattern: 'kurier inpost', carrier: 'INPOST_KURIER' } })
    else if (!baseCourier) await db.carrierRule.updateMany({ where: { carrier: 'PACZKOMATY' }, data: shipxRegula })
  }
  await zapiszProfilePaczek(db, [{ id: 'test', nazwa: 'Karton próbny', operator: allegroShipx ? 'shipx' : allegro ? 'allegro' : baseCourier ? 'basecourier' : 'shipx', lengthCm: 30, widthCm: 20, heightCm: 8, weightG: 500 }], userId)
  const productId = await product(db, SKU, 10)
  await offer(db, allegro ? 'ALLEGRO' : 'WOO_SD', '10', productId)
  const acc = (await loadChannelAccounts(db)).find(k => k.channel === konto.channel && k.channelAccountId === konto.channelAccountId)!
  const poll = (at = nowImport) => pollAccount(db, acc, { registry, secrets, fetch: transport.fetch, http, now: () => at })
  expect(await poll()).toMatchObject({ nowe: 1, doPonowienia: 0, bledyTrwale: 0 })
  expect(await poll()).toMatchObject({ nowe: 0, doPonowienia: 0, bledyTrwale: 0 })
  const order = await db.order.findFirstOrThrow({ where: { ...konto, externalId } })
  if (allegro) expect(order).toMatchObject(allegroShipx
    ? { status: 'DO_REALIZACJI', carrier: 'PACZKOMATY', shippingModule: 'INPOST_SHIPX' }
    : { status: 'DO_REALIZACJI', carrier: 'ALLEGRO', shippingModule: 'WYSYLAM_Z_ALLEGRO' })
  const orderId = order.id
  await zapiszZKanalu(db, orderId, { registry, secrets, actorId: 'system:test', fetch: transport.fetch, now: () => nowImport })
  expect(await db.orderCustomer.count({ where: { orderId } })).toBe(1)
  const wykonaj = () => przebiegFakturowni(db, { organizationId: ORG_A, now: nowImport, secrets, fetch: transport.fetch, minIntervalMs: 0 })
  const status = async () => (await db.order.findUniqueOrThrow({ where: { id: orderId } })).status
  const rez = () => db.fakturowniaRezerwacja.findFirst({ where: { orderId } })
  const paczka = () => db.shipment.findFirstOrThrow({ where: { orderId } })
  const wydane = () => db.stockMovement.findMany({ where: { orderId, deltaPhysical: { lt: 0 } } })
  return { orderId, externalId, status, rez, paczka, wydane, wykonaj, transport, productId, poll, woo, al, fk, shipx, bc }
}

type Obieg = Awaited<ReturnType<typeof uruchom>>

async function potwierdzRezerwacje(obieg: Obieg) {
  expect(await obieg.wykonaj()).toMatchObject({ rezerwacje: { UTWORZONA: 1 }, bledy: [] })
  const rez = await obieg.rez()
  expect(rez).toMatchObject({ stan: 'AKTYWNA', docId: expect.any(String), lastError: null })
  expect(obieg.fk.dokumenty).toMatchObject([{ id: Number(rez!.docId), kind: 'res', warehouse_actions: [{ product_id: 101, quantity: 2 }] }])
  expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 10, reserved: 2 })
  return rez!.docId!
}

/** Zbieranie, karta i skan na stanowisku: okno z jedną pozycją (domyślnie 2 szt.), dane do „Spakowano”. */
async function otworzNaStanowisku(obieg: Obieg, ilosc = 2) {
  await moveOrder(db, obieg.orderId, 'ZBIERANIE', { actorId: `user:${userId}` })
  const { wydruki } = await drukujKarty(db, [obieg.orderId], { userId, nazwa: 'Magazyn' })
  const ekran = await skanujKarte(`]C1${wydruki[0]!.kod}\r\n`, false)
  expect(ekran).toMatchObject({ typ: 'ok', zamowienie: { id: obieg.orderId, tryb: 'PRACA', pozycje: [{ sku: SKU, ilosc }] } })
  if (ekran.typ !== 'ok') throw new Error('Zamówienie nie otworzyło się na stanowisku')
  const dane = { drillId: ekran.cwiczenie.drillId, wynik: 'SPAKOWANE' as const, gabaryt: gabarytyDla(ekran.zamowienie.carrier)[0]!, uwagiOdhaczone: true }
  return { dane, klucz: ekran.zamowienie.pozycje[0]!.klucz }
}

async function spakuj(obieg: Obieg) {
  const { dane, klucz } = await otworzNaStanowisku(obieg)
  expect(await zapiszWynik({ ...dane, zebrane: { [klucz]: 1 } })).toMatchObject({ ok: false, komunikat: expect.stringMatching(/Nie wszystko zebrane/) })
  expect(await obieg.status()).toBe('ZBIERANIE')
  expect(await db.shipment.count({ where: { orderId: obieg.orderId } })).toBe(0)
  expect(await obieg.wykonaj()).toMatchObject({ bledy: [] })
  expect(obieg.fk.faktury).toHaveLength(0)
  expect(await zapiszWynik({ ...dane, zebrane: { [klucz]: 2 } })).toMatchObject({ ok: true, wynik: { wynik: 'SPAKOWANE' } })
  expect(await obieg.status()).toBe('SPAKOWANE')
  expect(await db.packDrill.findUnique({ where: { id: dane.drillId } })).toMatchObject({ orderId: obieg.orderId, outcome: 'SPAKOWANE', lines: [{ p: obieg.productId, q: 2, zebrane: 2 }] })
  await obieg.wykonaj()
  expect(obieg.fk.faktury).toHaveLength(0)
  return dane.drillId
}

async function nadaj(orderId: string, stanowisko: string) {
  const pierwszy = await utworzPrzesylkeAkcja(orderId, 'profil_test', [], stanowisko)
  const ostrzezenia = pierwszy.doPotwierdzenia
  return ostrzezenia?.length
    ? utworzPrzesylkeAkcja(orderId, 'profil_test', ostrzezenia.map(p => p.kod), stanowisko, ostrzezenia)
    : pierwszy
}

/** Zlecenia druku zamówienia (kolejność utworzenia): komputer docelowy i klucz idempotencji. */
const zleceniaDruku = (orderId: string) =>
  db.printJob.findMany({ where: { orderIds: { has: orderId } }, orderBy: { createdAt: 'asc' }, select: { id: true, stationId: true, idempotencyKey: true } })

async function przygotujDruk() {
  const st = await stanowiskoZTokenem(db)
  const fetch = fetchDruku(zaleznosci(sys, { [ORG_A]: db }))
  const raport = (id: string, dane: Record<string, unknown>) => zadanie(fetch, st.token, 'POST', `/api/druk/zlecenia/${id}/wynik`, { stanowisko: st.code, ...dane })
  const kolejka = () => zadanie(fetch, st.token, 'GET', `/api/druk/zlecenia?stanowisko=${st.code}`).then(r => r.json())
  await raportStanu(fetch, st.token, st.code, ['A4', 'TERMICZNA_1', 'TERMICZNA_2'].map(rola => drukarka(rola)))
  return { ...st, raport, kolejka, plik: (id: string) => zadanie(fetch, st.token, 'GET', `/api/druk/pliki/${id}`).then(r => r.text()) }
}

/**
 * Obieg ZK Base Courier do braku 1 z 2 szt. po potwierdzonym RES (decyzja 19.12.2026, 17:00): „Na półce nie było”
 * na stanowisku daje „Błąd” z przyczyną braku. `przed` = status firmy sprzed braku.
 */
async function brakTowaruPoRes() {
  await db.orderStatusDef.createMany({ data: [
    { key: 'ZK', name: 'ZK', baseStatus: 'DO_REALIZACJI' },
    { key: 'BLAD', name: 'Błąd', baseStatus: 'DO_REALIZACJI' },
    { key: 'GENEROWANIE_DOKUMENTU', name: 'Generowanie dokumentu', baseStatus: 'SPAKOWANE' },
  ] })
  const obieg = await uruchom('Woo Base Courier PA')
  const resId = await potwierdzRezerwacje(obieg)
  const { dane, klucz } = await otworzNaStanowisku(obieg)
  const przed = (await db.order.findUniqueOrThrow({ where: { id: obieg.orderId }, select: { companyStatus: true } })).companyStatus
  const brak = await zapiszBrak(dane.drillId, klucz, 1)
  expect(brak).toMatchObject({ ok: true, wynik: { ilosc: 1, doZebrania: [{ klucz, ilosc: 1 }] } })
  expect(await db.order.findUniqueOrThrow({ where: { id: obieg.orderId } })).toMatchObject({ status: 'ZBIERANIE', companyStatus: 'BLAD' })
  // „Nie ma na półce” (spec 4.4, `markMissingInTx`): sztuki fizycznie nie ma, więc ruch STOCK_MISSING (MANUAL, −1)
  // obniża stan fizyczny razem z rezerwacją (10 → 9, 2 → 1); to jedyny spadek stanu przed wydaniem (WZ)
  expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 9, reserved: 1, pendingDelta: -1 })
  expect(await db.pendingMovement.findMany({ where: { orderId: obieg.orderId }, select: { type: true, delta: true, state: true } }))
    .toEqual([{ type: 'STOCK_MISSING', delta: -1, state: 'MANUAL' }])
  return { obieg, resId, dane, klucz, przed }
}

/** Korekta ilości przez biuro istniejącym mechanizmem karty: „Przerwij zbieranie”, potem ilość pozycji 2 → 1 (brak CANCELLED). */
async function poprawIlosc(orderId: string) {
  await cancelPicking(db, orderId, { actorId: `user:${userId}` })
  const linia = await db.orderLine.findFirstOrThrow({ where: { orderId, removed: false }, select: { id: true } })
  expect(await changeLineQty(db, orderId, linia.id, 1, { actorId: `user:${userId}` })).toEqual({ reserved: 0, short: 0 })
  expect(await db.shortage.findMany({ where: { orderId }, select: { state: true } })).toEqual([{ state: 'CANCELLED' }])
}

function zapiszWynikProby(scenariusz: Scenariusz, wynik: 'zaliczony' | 'błąd', identyfikatory: Record<string, string | null>) {
  const wpis = { scenariusz, wersja, data: new Date().toISOString(), wynik, ...identyfikatory }
  if (process.env.RAPORT_OBIEGU_ZAMOWIEN) appendFileSync(process.env.RAPORT_OBIEGU_ZAMOWIEN, `- \`${JSON.stringify(wpis)}\`\n`)
  console.info(JSON.stringify(wpis))
}

describe('Pełny obieg zamówienia ZK', () => {
  it.each(['Woo PA', 'Woo Base Courier PA', 'Woo Base Courier PA – utrata odpowiedzi nadania', 'Woo Base Courier COD', 'Allegro FS', 'Allegro PA', 'Allegro PA – opóźniona etykieta', 'Woo COD'] as const)('%s przez stanowisko, przewoźnika, druk i sprzedaż', async (scenariusz) => {
    const allegro = scenariusz.startsWith('Allegro')
    const faktura = scenariusz === 'Allegro FS'
    const cod = scenariusz === 'Woo COD' || scenariusz === 'Woo Base Courier COD'
    const utrataOdpowiedziNadania = scenariusz === 'Woo Base Courier PA – utrata odpowiedzi nadania'
    const opoznienia = scenariusz === 'Woo PA'
    const opoznionaEtykietaAllegro = scenariusz === 'Allegro PA – opóźniona etykieta'
    const opoznionaEtykieta = opoznienia || opoznionaEtykietaAllegro
    const baseCourier = scenariusz.startsWith('Woo Base Courier ')
    const identyfikatory: Record<string, string | null> = { externalId: allegro ? AL_ID : WO_ID }
    onTestFailed(() => zapiszWynikProby(scenariusz, 'błąd', identyfikatory))
    if (opoznionaEtykietaAllegro) {
      await db.orderStatusDef.createMany({ data: [
        { key: 'ZK', name: 'ZK', baseStatus: 'DO_REALIZACJI' },
        { key: 'BLAD', name: 'Błąd', baseStatus: 'DO_REALIZACJI' },
        { key: 'GENEROWANIE_DOKUMENTU', name: 'Generowanie dokumentu', baseStatus: 'SPAKOWANE' },
      ] })
    }
    const obieg = await uruchom(scenariusz, { brakSku: opoznienia, brakEtykiety: opoznionaEtykieta })
    const { orderId, status, wykonaj, paczka, fk, shipx, al, bc } = obieg
    identyfikatory.orderId = orderId
    if (opoznionaEtykietaAllegro) {
      expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'DO_REALIZACJI', companyStatus: 'ZK' })
    }
    if (opoznienia) {
      expect(await wykonaj()).toMatchObject({ rezerwacje: { BLAD: 1 } })
      expect(await obieg.rez()).toMatchObject({ stan: 'BLAD', lastError: expect.stringMatching(/SKU bombka-1/i) })
      await expect(moveOrder(db, orderId, 'ZBIERANIE')).rejects.toThrow(/RES|SKU|Fakturown/)
      expect(obieg.fk.dokumenty).toHaveLength(0)
      fk.towary.push(kartaTowaru)
    }
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    if (opoznionaEtykietaAllegro) {
      expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'DO_REALIZACJI', companyStatus: 'DO_REALIZACJI' })
    }
    identyfikatory.pakowanieId = await spakuj(obieg)
    const druk = await przygotujDruk()
    // Atrapa Base Courier zapisuje zlecenie przed rzuceniem błędu transportu (socket hang up).
    if (utrataOdpowiedziNadania) bc.awarie['createOrderV2.json'] = ['zgubiona']
    const pierwszeNadanie = baseCourier && cod
      ? await utworzPrzesylkeAkcja(orderId, 'profil_test', [], druk.id)
      : await nadaj(orderId, druk.id)
    if (utrataOdpowiedziNadania) {
      const niejasna = await paczka()
      const blad = `Nie wiadomo, czy przesyłka powstała u przewoźnika. Nie twórz jej drugi raz: sprawdź ją w panelu przewoźnika po referencji ${niejasna.reference} i użyj „Rozstrzygnij ręcznie”.`
      expect(pierwszeNadanie).toMatchObject({ blad })
      expect(pierwszeNadanie.druk ?? null).toBeNull()
      identyfikatory.shipmentId = niejasna.id
      expect(niejasna).toMatchObject({ state: 'NIEJEDNOZNACZNA', failureKind: 'NIEJEDNOZNACZNY', externalRef: null, trackingNumber: null, labelCiphertext: null, labelFetchedAt: null })
      expect(bc.zamowienia).toHaveLength(1)
      const zlecenie = bc.zamowienia[0]!
      Object.assign(identyfikatory, { operatorPrzesylkiId: String(zlecenie.id), numerNadania: zlecenie.waybill_no })
      expect(zlecenie.package_content).toContain(niejasna.reference)
      expect(zlecenie.status).toBe('created')
      expect(bc.ile('createOrderV2.json')).toBe(1)
      const alert = { kind: 'PRZESYLKA_NIEJEDNOZNACZNA', ref: orderId, dedupeKey: `przesylka:${niejasna.id}` }
      expect(await db.alert.count({ where: { ...alert, closedAt: null } })).toBe(1)
      expect(await zleceniaDruku(orderId)).toEqual([])
      expect(await db.fakturowniaDokument.count({ where: { orderId } })).toBe(0)

      // Ponowne kliknięcie i „Sprawdź u przewoźnika” nie tworzą drugiej przesyłki.
      const ponowne = await nadaj(orderId, druk.id)
      expect(ponowne).toMatchObject({ blad })
      expect(ponowne.druk ?? null).toBeNull()
      expect(await sprawdzPrzesylkeAkcja(orderId, niejasna.id)).toMatchObject({ blad: expect.stringContaining(niejasna.reference) })
      expect((await wykonaj()).bledy).toEqual([])
      expect((await wykonaj()).bledy).toEqual([])
      expect(await db.shipment.findMany({ where: { orderId }, select: { id: true, state: true } })).toEqual([{ id: niejasna.id, state: 'NIEJEDNOZNACZNA' }])
      expect(await widokPrzesylki(db, orderId)).toMatchObject({ id: niejasna.id, stan: 'NIEJEDNOZNACZNA', doSprawdzenia: true, referencja: niejasna.reference, etykieta: false })
      expect(await db.alert.count({ where: { ...alert, closedAt: null } })).toBe(1)
      expect(bc.ile('createOrderV2.json')).toBe(1)
      expect(bc.zamowienia).toMatchObject([{ id: zlecenie.id, waybill_no: zlecenie.waybill_no, status: 'created' }])
      expect(await db.job.count({ where: { kind: ZADANIE_NADANIA, payload: { path: ['orderId'], equals: orderId } } })).toBe(0)
      expect(bc.ile('getWaybill.json')).toBe(0)
      expect(shipx.calls).toEqual([])
      expect(await zleceniaDruku(orderId)).toEqual([])
      expect(await druk.kolejka()).toEqual({ zlecenia: [] })
      expect(await status()).toBe('SPAKOWANE')
      expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'AKTYWNA' })
      expect(await db.fakturowniaDokument.count({ where: { orderId } })).toBe(0)
      expect(fk.faktury).toEqual([])
      expect(fk.dokumenty).toMatchObject([{ id: Number(resId), kind: 'res' }])
      expect(await obieg.wydane()).toEqual([])
      expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 10, reserved: 2 })

      // Operator odszukuje przesyłkę w panelu Base Courier po referencji i wpisuje numer listu.
      // Kontrola dostępu jest atrapą, tak jak w pozostałych przebiegach.
      const ctx = await requirePermission('pakowanie.stanowisko')
      vi.mocked(requirePermission).mockResolvedValueOnce({ ...ctx, permissions: new Set(ctx.permissions).add('przesylki.rozstrzyganie') })
      expect(await rozstrzygnijPrzesylkeAkcja(orderId, niejasna.id, 'ISTNIEJE', zlecenie.waybill_no)).toMatchObject({ blad: null, info: expect.stringContaining('przesyłka istnieje u przewoźnika') })
      expect(await paczka()).toMatchObject({ id: niejasna.id, reference: niejasna.reference, state: 'UTWORZONA', failureKind: null, externalRef: String(zlecenie.id), trackingNumber: zlecenie.waybill_no, labelFetchedAt: expect.any(Date) })
      expect(bc.ile('getOrderDetailsByWaybillNo.json')).toBe(1)
      expect(await db.alert.findMany({ where: alert, select: { closedAt: true } })).toEqual([{ closedAt: expect.any(Date) }])
      expect(await db.auditLog.findMany({ where: { entity: 'PRZESYLKA_ROZSTRZYGNIECIE', entityId: niejasna.id }, select: { actorId: true, after: true } })).toMatchObject([{ actorId: `user:${userId}`, after: { wariant: 'ISTNIEJE', numer: zlecenie.waybill_no, reference: niejasna.reference, orderId } }])
      expect(await zleceniaDruku(orderId)).toEqual([])
    } else {
      expect(pierwszeNadanie).toMatchObject({ blad: null })
    }
    const przesylka = await paczka()
    Object.assign(identyfikatory, { shipmentId: przesylka.id, numerNadania: przesylka.trackingNumber, operatorPrzesylkiId: przesylka.externalRef })
    expect(przesylka).toMatchObject({ state: 'UTWORZONA', trackingNumber: expect.any(String), externalRef: expect.any(String) })
    if (baseCourier) {
      // Base Courier: numer listu i etykieta po nadaniu lub ręcznym potwierdzeniu, bez ShipX.
      // Wymiary z profilu „Karton próbny” 30×20×8 cm, 500 g (Base Courier: side_x najkrótszy bok).
      expect(przesylka).toMatchObject({ carrier: 'PACZKOMATY', adapterKey: 'basecourier.zapis.v1', labelFormat: 'PDF', labelError: null })
      expect(bc.calls.map(c => c.endpoint)).toEqual(utrataOdpowiedziNadania
        ? ['createOrderV2.json', 'getOrderDetailsByWaybillNo.json', 'getWaybill.json']
        : ['createOrderV2.json', 'getWaybill.json'])
      expect(bc.zamowienia).toMatchObject([{ id: Number(przesylka.externalRef), waybill_no: przesylka.trackingNumber, status: 'created', Order: { taker_point: 'POZ08M' }, CourierSearch: { courier_code: 'paczkomaty', side_x: 8, side_y: 20, side_z: 30, weight: 0.5 } }])
      expect(bc.zamowienia[0]!.package_content).toContain(przesylka.reference)
      if (cod) {
        expect(Number(przesylka.codAmount)).toBe(20)
        // Przy profilu cover = max(wartość zamówienia, pobranie); obie kwoty to 20 PLN.
        expect(bc.zamowienia[0]).toMatchObject({ CourierSearch: { uptake: 20, cover: 20 }, Order: { account: KONTO_POBRAN_BC } })
      }
      expect(shipx.shipments).toEqual([])
      expect(shipx.calls).toEqual([])
    }
    // pobrania etykiety u przewoźnika: Base Courier getWaybill, Wysyłam z Allegro POST /shipment-management/label,
    // ShipX GET /v1/shipments/{id}/label (w „Woo PA” 404 opóźnionej etykiety zwraca transport, atrapa go nie liczy)
    const pobraniaEtykiety = () =>
      baseCourier ? bc.ile('getWaybill.json')
        : allegro ? al.requests.filter(r => r.endsWith(' /shipment-management/label')).length
          : shipx.calls.filter(c => c.method === 'GET' && /^\/v1\/shipments\/[^/]+\/label$/.test(c.path)).length
    let printId: string
    if (utrataOdpowiedziNadania) {
      // Rozstrzygnięcie zapisuje etykietę. Operator zleca jej wydruk na stanowisku.
      const klucz = randomUUID()
      expect(await ponowDrukPaczki({ orderId, shipmentId: przesylka.id, stationId: druk.id, sprawdzono: false, klucz })).toBeNull()
      const zlecenia = await zleceniaDruku(orderId)
      expect(zlecenia).toEqual([{ id: expect.any(String), stationId: druk.id, idempotencyKey: prefiksRecznejEtykiety(przesylka.id) + klucz }])
      printId = zlecenia[0]!.id
    } else if (opoznionaEtykieta) {
      // etykieta opóźniona: pierwsze kliknięcie tworzy przesyłkę bez pliku, więc nie zleca druku
      expect(pierwszeNadanie.druk ?? null).toBeNull()
      expect(przesylka).toMatchObject({ labelCiphertext: null, labelError: expect.stringMatching(/Etykieta jeszcze niedostępna/) })
      expect(await druk.kolejka()).toEqual({ zlecenia: [] })
      expect(await zleceniaDruku(orderId)).toEqual([])
      expect((await wykonaj()).bledy).toEqual([])
      expect(fk.faktury).toHaveLength(0)
      expect(await status()).toBe('SPAKOWANE')
      if (opoznionaEtykietaAllegro) {
        expect(przesylka).toMatchObject({ labelFetchedAt: null, labelError: expect.stringMatching(/HTTP 404/) })
        expect(al.created).toEqual([przesylka.externalRef])
        expect(await nadaj(orderId, druk.id)).toMatchObject({ blad: null, druk: null })
        expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
        expect(await zleceniaDruku(orderId)).toEqual([])
        expect((await wykonaj()).bledy).toEqual([])
        expect(await status()).toBe('SPAKOWANE')
        expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'AKTYWNA' })
        expect(await db.fakturowniaDokument.count({ where: { orderId } })).toBe(0)
        expect(fk.faktury).toEqual([])
        expect(fk.wysylki).toBe(0)
        expect(fk.dokumenty).toMatchObject([{ id: Number(resId), kind: 'res' }])
        expect(await obieg.wydane()).toEqual([])
        expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 10, reserved: 2 })
        expect(pobraniaEtykiety()).toBe(0)
      }
      obieg.transport.opoznionaEtykieta = false
      expect(await pobierzEtykieteAkcja(orderId, przesylka.id)).toMatchObject({ blad: null })
      expect(await paczka()).toMatchObject({ id: przesylka.id, labelFormat: 'PDF', labelFetchedAt: expect.any(Date) })
      // wydruk drogą z ekranu stanowiska („Ponów wydruk tej etykiety”, druk-paczki.tsx), nie drugim „Utwórz przesyłkę”;
      // jeszcze bez zlecenia, więc bez „Sprawdziłem wydruk i kolejkę Windows”
      expect(await ponowDrukPaczki({ orderId, shipmentId: przesylka.id, stationId: druk.id, sprawdzono: false, klucz: randomUUID() })).toBeNull()
      const zlecenia = await zleceniaDruku(orderId)
      expect(zlecenia).toEqual([{ id: expect.any(String), stationId: druk.id, idempotencyKey: expect.stringMatching(new RegExp(`^${prefiksRecznejEtykiety(przesylka.id)}[a-f0-9-]{36}$`)) }])
      printId = zlecenia[0]!.id
      if (opoznionaEtykietaAllegro) {
        expect(await paczka()).toMatchObject({ id: przesylka.id, externalRef: przesylka.externalRef, trackingNumber: przesylka.trackingNumber, labelError: null })
        expect(pobraniaEtykiety()).toBe(1)
      }
    } else {
      // etykieta od razu: zlecenie druku powstaje przy PIERWSZYM kliknięciu, z kluczem automatycznej etykiety przesyłki
      expect(pierwszeNadanie).toMatchObject({ druk: { id: expect.any(String) } })
      printId = pierwszeNadanie.druk!.id
      expect(await zleceniaDruku(orderId)).toEqual([{ id: printId, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
      expect(await paczka()).toMatchObject({ id: przesylka.id, labelFormat: 'PDF', labelFetchedAt: expect.any(Date) })
      // kolejne kliknięcia: ta sama przesyłka, to samo zlecenie, bez ponownego pobrania etykiety
      expect(await nadaj(orderId, druk.id)).toMatchObject({ blad: null, druk: { id: printId } })
      expect((await nadaj(orderId, druk.id)).druk?.id).toBe(printId)
      expect(await zleceniaDruku(orderId)).toEqual([{ id: printId, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
      expect(pobraniaEtykiety()).toBe(1)
      expect(await db.shipment.count({ where: { orderId } })).toBe(1)
    }
    identyfikatory.printId = printId
    expect(await druk.kolejka()).toMatchObject({ zlecenia: [{ id: printId }] })
    const etykieta = await druk.plik(printId)
    expect(etykieta).toMatch(/^%PDF-/)
    if (opoznionaEtykietaAllegro) expect(etykieta).toBe('%PDF-1.4 atrapa etykiety')
    if (baseCourier) expect(etykieta).toBe(BC_ETYKIETA)
    let zapasId: string | null = null
    if (opoznienia) {
      expect((await druk.raport(printId, { wynik: 'BLAD', komunikat: 'Drukarka odrzuciła próbny wydruk', rolaZapasowa: 'TERMICZNA_2' })).ok).toBe(true)
      const zapas = await db.printJob.findFirstOrThrow({ where: { fallbackOfId: printId } })
      zapasId = zapas.id
      identyfikatory.zapasId = zapasId
      expect(zapas).toMatchObject({ orderIds: [orderId], role: 'TERMICZNA_2', status: 'OCZEKUJE' })
      expect(await druk.kolejka()).toMatchObject({ zlecenia: [{ id: zapas.id }] })
      expect(await druk.plik(zapas.id)).toBe(etykieta)
      expect((await druk.raport(zapas.id, { wynik: 'OK', drukarka: 'Termiczna zapasowa' })).ok).toBe(true)
      fk.bladFaktury = { status: 500, poZapisie: true }
      fk.utrataWz = true
      expect((await wykonaj()).bledy.length).toBeGreaterThan(0)
      expect(await status()).toBe('SPAKOWANE')
      expect(fk.faktury).toHaveLength(1)
      expect((await wykonaj()).bledy.length).toBeGreaterThan(0)
      expect(fk.dokumenty).toMatchObject([{ kind: 'wz' }])
    } else {
      expect((await druk.raport(printId, { wynik: 'OK', drukarka: 'Termiczna testowa' })).ok).toBe(true)
    }
    if (faktura) {
      fk.odmowaPdf = true
      expect((await wykonaj()).bledy).toEqual([expect.stringContaining('Allegro odrzuciło dokument')])
      expect(await status()).toBe('SPAKOWANE')
      expect(fk.dokumentyAllegro).toHaveLength(0)
      fk.odmowaPdf = false
      fk.weryfikacjaPdf = 'REJECTED'
      expect((await wykonaj()).bledy).toEqual([expect.stringContaining('Allegro odrzuciło PDF faktury')])
      expect(await status()).toBe('SPAKOWANE')
      expect((await wykonaj()).bledy).toEqual([expect.stringContaining('Allegro odrzuciło PDF faktury')])
      expect(fk.dokumentyAllegro).toHaveLength(1)
      // Atrapa potwierdza istniejący wpis po interwencji u dostawcy. Worker wznawia odczyt tego samego ID.
      fk.weryfikacjaPdf = 'ACCEPTED'
    }
    if (allegro && !faktura) {
      expect((await wykonaj()).bledy.length).toBeGreaterThan(0)
      expect(await status()).toBe('SPAKOWANE')
    }
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    const dokument = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    Object.assign(identyfikatory, { saleId: dokument.saleId, wzId: dokument.wzId, allegroDocumentId: dokument.allegroDocumentId })
    const pdf = await pdfFakturyZamowienia(db, orderId, { actorId: 'system:test', secrets, fetch: async () => { throw new Error('PDF ma być zapisany w Kompletorze') } })
    expect(Buffer.from(pdf.bytes).toString()).toMatch(/^%PDF-/)
    expect(dokument).toMatchObject({ orderId, shipmentId: przesylka.id, rezId: resId, saleId: String(fk.faktury[0]?.id), wzId: String(fk.dokumenty[0]?.id), completedAt: expect.any(Date) })
    expect(fk.faktury).toMatchObject([{ number: pdf.numer, kind: faktura ? 'vat' : 'receipt', warehouse_document_id: fk.dokumenty[0]?.id, paid: cod ? '0.00' : '20.00' }])
    expect(fk.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '2' }] }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    const rozchody = await obieg.wydane()
    expect(rozchody).toMatchObject([{ productId: obieg.productId, deltaPhysical: -2 }])
    if (cod) {
      expect(fk.faktury[0]).not.toHaveProperty('paid_date')
      if (!baseCourier) expect(shipx.shipments[0]?.body).toMatchObject({ cod: { amount: 20, currency: 'PLN' } })
    }
    if (allegro) {
      expect(al.created).toEqual([przesylka.externalRef])
      expect(dokument.allegroDocumentId).toBe(faktura ? 'fv' : 'pa')
      expect(fk.dokumentyAllegro).toEqual(faktura ? [pdf.numer] : [])
      expect(fk.linki).toEqual(faktura ? [] : [{ id: 'pa', url: `${FAKTUROWNIA}/invoice/testowy.pdf` }])
      expect(fk.wysylki).toBe(faktura ? 2 : 1)
    } else {
      if (baseCourier) {
        expect(bc.ile('createOrderV2.json')).toBe(1)
        expect(bc.zamowienia.map(z => String(z.id))).toEqual([przesylka.externalRef])
        expect(shipx.shipments).toEqual([])
      } else {
        expect(shipx.shipments.map(s => String(s.id))).toEqual([przesylka.externalRef])
        expect(bc.calls).toEqual([])
      }
      const zapisy = () => przebiegZapisuKanalow(db, { registry, secrets, fetch: obieg.transport.fetch, http, now: new Date() })
      await zapisy()
      await zapisy()
      expect(obieg.woo.zmianyStatusu).toEqual(['completed'])
      expect(obieg.woo.notatki).toMatchObject([{ note: expect.stringContaining(przesylka.trackingNumber!) }])
    }
    expect((await wykonaj()).bledy).toEqual([])
    expect(await paczka()).toMatchObject({ id: przesylka.id, trackingNumber: przesylka.trackingNumber })
    expect(await db.shipment.count({ where: { orderId } })).toBe(1)
    expect(await db.fakturowniaDokument.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: dokument.id }])
    expect(await obieg.wydane()).toEqual(rozchody)
    if (opoznionaEtykietaAllegro) {
      expect(await status()).toBe('WYSLANE')
      expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
      expect(al.created).toEqual([przesylka.externalRef])
      expect(al.requests.filter(r => r === 'POST /shipment-management/shipments/create-commands')).toHaveLength(1)
      expect(pobraniaEtykiety()).toBe(1)
      expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
      expect(fk.faktury).toHaveLength(1)
      expect(fk.dokumenty).toMatchObject([{ id: Number(dokument.wzId), kind: 'wz' }])
      expect(fk.linki).toHaveLength(1)
      expect(fk.wysylki).toBe(1)
    }
    if (utrataOdpowiedziNadania) {
      expect(await status()).toBe('WYSLANE')
      expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
      expect(bc.ile('createOrderV2.json')).toBe(1)
      expect(bc.zamowienia).toMatchObject([{ id: Number(przesylka.externalRef), waybill_no: przesylka.trackingNumber, status: 'created' }])
      expect(pobraniaEtykiety()).toBe(1)
      expect(shipx.calls).toEqual([])
      expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
      expect(fk.faktury).toHaveLength(1)
      expect(fk.dokumenty).toMatchObject([{ id: Number(dokument.wzId), kind: 'wz' }])
    }
    if (baseCourier && cod) {
      expect(bc.calls.map(c => c.endpoint)).toEqual(['createOrderV2.json', 'getWaybill.json'])
      expect(shipx.calls).toEqual([])
      expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
      expect(await status()).toBe('WYSLANE')
      expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    }
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, orderBy: { createdAt: 'asc' }, select: { id: true, status: true } }))
      .toEqual(zapasId ? [{ id: printId, status: 'BLAD' }, { id: zapasId, status: 'OK' }] : [{ id: printId, status: 'OK' }])
    expect(await druk.kolejka()).toEqual({ zlecenia: [] })
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 8, reserved: 0 })
    await expectInvariants(db)
    zapiszWynikProby(scenariusz, 'zaliczony', { ...identyfikatory, stockMovementId: rozchody[0]!.id })
  }, 60_000)

  it('Woo Base Courier COD bez kontoPobran: odmowa nadania bez zapytań do przewoźnika i bez druku', async () => {
    const identyfikatory: Record<string, string | null> = { externalId: WO_ID }
    onTestFailed(() => zapiszWynikProby('Woo Base Courier COD – brak konta pobrań', 'błąd', identyfikatory))
    const obieg = await uruchom('Woo Base Courier COD', { brakKontaPobran: true })
    const { orderId, bc, shipx } = obieg
    identyfikatory.orderId = orderId
    identyfikatory.resId = await potwierdzRezerwacje(obieg)
    identyfikatory.pakowanieId = await spakuj(obieg)
    const druk = await przygotujDruk()
    const wynik = await nadaj(orderId, druk.id)
    expect(wynik).toMatchObject({ blad: expect.stringMatching(/rachunku do zwrotu pobrań/) })
    expect(wynik.druk ?? null).toBeNull()
    expect(bc.calls).toEqual([])
    expect(bc.zamowienia).toEqual([])
    expect(shipx.calls).toEqual([])
    expect(await zleceniaDruku(orderId)).toEqual([])
    expect(await druk.kolejka()).toEqual({ zlecenia: [] })
    expect(await obieg.status()).toBe('SPAKOWANE')
    expect(await obieg.rez()).toMatchObject({ stan: 'AKTYWNA' })
    zapiszWynikProby('Woo Base Courier COD – brak konta pobrań', 'zaliczony', identyfikatory)
  }, 60_000)

  it('Base Courier: błąd createOrderV2 przy pierwszym kliknięciu, bez druku i sprzedaży; ponowienie po naprawie = jedna przesyłka, jedno zlecenie, PA, WZ, PDF i „Wysłane” bez duplikatów', async () => {
    const identyfikatory: Record<string, string | null> = { externalId: WO_ID }
    onTestFailed(() => zapiszWynikProby('Woo Base Courier PA – błąd walidacji nadania', 'błąd', identyfikatory))
    const obieg = await uruchom('Woo Base Courier PA')
    const { orderId, status, wykonaj, paczka, fk, bc, shipx, woo } = obieg
    identyfikatory.orderId = orderId
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    identyfikatory.pakowanieId = await spakuj(obieg)
    const druk = await przygotujDruk()
    // zapis numeru odłożony do dokumentu wraca po `retryAfterMs`: każdy przebieg kanałów dalej w czasie (jak w „odłożonej paczce”)
    let minuty = 0
    const zapisy = () => przebiegZapisuKanalow(db, { registry, secrets, fetch: obieg.transport.fetch, http, now: new Date(Date.now() + (minuty += 10) * 60_000) })
    // pewna odmowa (błędy walidacji): przesyłka na pewno nie powstała, więc stan BLAD i wolno ponowić. Odmowa
    // `success:false` BEZ `validationErrors` (np. brak środków) daje NIEJEDNOZNACZNA bez ponowienia
    // (tests/basecourier-nadanie.integration.test.ts), nie BLAD.
    bc.awarie['createOrderV2.json'] = [{ status: 200, body: JSON.stringify({ success: false, message: 'Błąd walidacji', data: { validationErrors: { Cart: [{ Order: { taker_phone: ['Nieprawidłowy numer telefonu'] } }] } } }) }]
    const pierwsze = await nadaj(orderId, druk.id)
    expect(pierwsze).toMatchObject({ blad: expect.stringMatching(/^Przewoźnik nie utworzył przesyłki/) })
    expect(pierwsze.druk ?? null).toBeNull()
    expect(await zleceniaDruku(orderId)).toEqual([])
    expect(await druk.kolejka()).toEqual({ zlecenia: [] })
    const bledna = await paczka()
    identyfikatory.shipmentId = bledna.id
    expect(bledna).toMatchObject({ state: 'BLAD', failureKind: 'TRWALY', trackingNumber: null, labelCiphertext: null })
    expect(bc.ile('createOrderV2.json')).toBe(1)
    expect(bc.ile('getWaybill.json')).toBe(0)
    expect(bc.zamowienia).toEqual([])
    // po odmowie: bez PA/FS, WZ i „Wysłane”, RES aktywny, bez rozchodu i bez zapisu do Woo
    expect((await wykonaj()).bledy).toEqual([])
    await zapisy()
    expect(await status()).toBe('SPAKOWANE')
    expect(await db.fakturowniaDokument.count({ where: { orderId } })).toBe(0)
    expect(fk.faktury).toEqual([])
    expect(fk.dokumenty).toMatchObject([{ id: Number(resId), kind: 'res' }])
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'AKTYWNA' })
    expect(await obieg.wydane()).toEqual([])
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 10, reserved: 2 })
    // przesyłka bez numeru: żadnej notatki z numerem i bez „completed”
    expect(woo.notatki).toEqual([])
    expect(woo.zmianyStatusu).not.toContain('completed')
    expect(bc.ile('createOrderV2.json')).toBe(1)
    // naprawa atrapy: kolejka wymuszonych odpowiedzi pusta, następne createOrderV2 przyjmuje zamówienie
    bc.awarie['createOrderV2.json'] = []
    const ponowne = await nadaj(orderId, druk.id)
    expect(ponowne).toMatchObject({ blad: null, druk: { id: expect.any(String) } })
    const przesylka = await paczka()
    // ten sam wiersz przesyłki (ponowienie po BLAD), teraz UTWORZONA z numerem i etykietą
    expect(przesylka).toMatchObject({ id: bledna.id, reference: bledna.reference, state: 'UTWORZONA', adapterKey: 'basecourier.zapis.v1', trackingNumber: expect.any(String), externalRef: expect.any(String), labelFetchedAt: expect.any(Date) })
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true, state: true } })).toEqual([{ id: przesylka.id, state: 'UTWORZONA' }])
    expect(bc.ile('createOrderV2.json')).toBe(2)
    expect(bc.ile('getWaybill.json')).toBe(1)
    expect(bc.zamowienia.map(z => String(z.id))).toEqual([przesylka.externalRef])
    expect(shipx.shipments).toEqual([])
    expect(await zleceniaDruku(orderId)).toEqual([{ id: ponowne.druk!.id, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
    expect(await druk.kolejka()).toMatchObject({ zlecenia: [{ id: ponowne.druk!.id }] })
    expect(await druk.plik(ponowne.druk!.id)).toBe(BC_ETYKIETA)
    const printId = ponowne.druk!.id
    Object.assign(identyfikatory, { shipmentId: przesylka.id, numerNadania: przesylka.trackingNumber, operatorPrzesylkiId: przesylka.externalRef, printId })
    expect((await druk.raport(printId, { wynik: 'OK', drukarka: 'Termiczna testowa' })).ok).toBe(true)

    // sprzedaż po ponowionym nadaniu: PA i WZ, PDF w Kompletorze, „Wysłane”, ten sam RES zwolniony
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    const dokument = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    Object.assign(identyfikatory, { saleId: dokument.saleId, wzId: dokument.wzId })
    const pdf = await pdfFakturyZamowienia(db, orderId, { actorId: 'system:test', secrets, fetch: async () => { throw new Error('PDF ma być zapisany w Kompletorze') } })
    expect(Buffer.from(pdf.bytes).toString()).toMatch(/^%PDF-/)
    expect(dokument).toMatchObject({ orderId, shipmentId: przesylka.id, rezId: resId, saleId: String(fk.faktury[0]?.id), wzId: String(fk.dokumenty[0]?.id), pdfSavedAt: expect.any(Date), completedAt: expect.any(Date) })
    expect(fk.faktury).toMatchObject([{ number: pdf.numer, kind: 'receipt', warehouse_document_id: fk.dokumenty[0]?.id, paid: '20.00' }])
    expect(fk.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '2' }] }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
    const rozchody = await obieg.wydane()
    expect(rozchody).toMatchObject([{ productId: obieg.productId, deltaPhysical: -2 }])

    // zapis do Woo po dokumencie: „completed” i notatka z numerem przesyłki, raz
    const numerWSklepie = () => woo.notatki.filter(n => n.note.includes(przesylka.trackingNumber!)).length
    await zapisy()
    await zapisy()
    expect(woo.zmianyStatusu.filter(s => s === 'completed')).toHaveLength(1)
    expect(numerWSklepie()).toBe(1)

    // bez duplikatów po kolejnych przebiegach: dwa createOrderV2 (odmowa + ponowienie), jedno pobranie etykiety,
    // jedno zlecenie druku, jeden dokument, jeden rozchód, RES zwolniony raz, numer w Woo raz
    expect((await wykonaj()).bledy).toEqual([])
    await zapisy()
    expect(await status()).toBe('WYSLANE')
    expect(bc.ile('createOrderV2.json')).toBe(2)
    expect(bc.ile('getWaybill.json')).toBe(1)
    expect(bc.zamowienia.map(z => String(z.id))).toEqual([przesylka.externalRef])
    expect(shipx.calls).toEqual([])
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true, state: true } })).toEqual([{ id: przesylka.id, state: 'UTWORZONA' }])
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, select: { id: true, status: true } })).toEqual([{ id: printId, status: 'OK' }])
    expect(await druk.kolejka()).toEqual({ zlecenia: [] })
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
    expect(fk.faktury).toHaveLength(1)
    expect(await db.fakturowniaDokument.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: dokument.id }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(await obieg.wydane()).toEqual(rozchody)
    expect(woo.zmianyStatusu.filter(s => s === 'completed')).toHaveLength(1)
    expect(numerWSklepie()).toBe(1)
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 8, reserved: 0 })
    await expectInvariants(db)
    zapiszWynikProby('Woo Base Courier PA – błąd walidacji nadania', 'zaliczony', { ...identyfikatory, stockMovementId: rozchody[0]!.id })
  }, 60_000)

  // Luka 1.1 nr 4: Woo „Kurier InPost” pod adres przez Base Courier (usługa `inpost`, bez `taker_point`), cały obieg ZK
  // jak „Woo Base Courier PA”: import, RES, stanowisko, nadanie przyciskiem z drukiem przy pierwszym kliknięciu,
  // PA, WZ, PDF, „Wysłane”, numer do Woo raz, ten sam RES zwolniony raz, bez ShipX i Wysyłam z Allegro.
  it('Woo Base Courier Kurier: kurier InPost pod adres przez stanowisko, nadanie przyciskiem, druk po pierwszym kliknięciu, PA, WZ, PDF, „Wysłane” i numer do Woo raz', async () => {
    const identyfikatory: Record<string, string | null> = { externalId: WO_ID }
    onTestFailed(() => zapiszWynikProby('Woo Base Courier Kurier', 'błąd', identyfikatory))
    const obieg = await uruchom('Woo Base Courier Kurier')
    const { orderId, status, wykonaj, paczka, fk, bc, shipx, al, woo } = obieg
    identyfikatory.orderId = orderId
    // import: metoda „Kurier InPost” trafia do reguły kuriera Base Courier, nie do presetu „dpd|kurier” → DPD
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'DO_REALIZACJI', carrier: 'INPOST_KURIER', shippingModule: 'BASE_COURIER' })
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    identyfikatory.pakowanieId = await spakuj(obieg)
    const druk = await przygotujDruk()
    let minuty = 0
    const zapisy = () => przebiegZapisuKanalow(db, { registry, secrets, fetch: obieg.transport.fetch, http, now: new Date(Date.now() + (minuty += 10) * 60_000) })

    // nadanie przyciskiem: przesyłka kurierska Base Courier, etykieta i zlecenie druku przy pierwszym kliknięciu
    const pierwsze = await nadaj(orderId, druk.id)
    expect(pierwsze).toMatchObject({ blad: null, druk: { id: expect.any(String) } })
    const printId = pierwsze.druk!.id
    const przesylka = await paczka()
    Object.assign(identyfikatory, { shipmentId: przesylka.id, numerNadania: przesylka.trackingNumber, operatorPrzesylkiId: przesylka.externalRef, printId })
    expect(przesylka).toMatchObject({ state: 'UTWORZONA', carrier: 'INPOST_KURIER', adapterKey: 'basecourier.zapis.v1', trackingNumber: expect.any(String), externalRef: expect.any(String), labelFormat: 'PDF', labelError: null, labelFetchedAt: expect.any(Date) })
    expect(bc.calls.map(c => c.endpoint)).toEqual(['createOrderV2.json', 'getWaybill.json'])
    // kurier pod adres: kod `inpost`, pusty `taker_point`, adres z Woo rozdzielony na ulicę i numer, wymiary z profilu
    // „Karton próbny” 30×20×8 cm, 500 g (side_x najkrótszy bok), bez pobrania i rachunku zwrotu pobrań
    expect(bc.zamowienia).toMatchObject([{
      id: Number(przesylka.externalRef), waybill_no: przesylka.trackingNumber, status: 'created',
      Order: { taker_point: '', taker_street: 'Testowa', taker_house_no: '1', taker_postal: '60-001', taker_city: 'Poznań' },
      CourierSearch: { courier_code: 'inpost', side_x: 8, side_y: 20, side_z: 30, weight: 0.5 },
    }])
    expect(bc.zamowienia[0]!.CourierSearch).not.toHaveProperty('uptake')
    expect(bc.zamowienia[0]!.Order).not.toHaveProperty('account')
    expect(bc.zamowienia[0]!.package_content).toContain(przesylka.reference)
    expect(await zleceniaDruku(orderId)).toEqual([{ id: printId, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
    // kolejne kliknięcia: ta sama przesyłka i to samo zlecenie, bez drugiego createOrderV2 i pobrania etykiety
    expect(await nadaj(orderId, druk.id)).toMatchObject({ blad: null, druk: { id: printId } })
    expect((await nadaj(orderId, druk.id)).druk?.id).toBe(printId)
    expect(await zleceniaDruku(orderId)).toEqual([{ id: printId, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
    expect(bc.ile('createOrderV2.json')).toBe(1)
    expect(bc.ile('getWaybill.json')).toBe(1)
    expect(await db.shipment.count({ where: { orderId } })).toBe(1)
    expect(await druk.kolejka()).toMatchObject({ zlecenia: [{ id: printId }] })
    expect(await druk.plik(printId)).toBe(BC_ETYKIETA)

    // przed dokumentem numer przesyłki nie idzie do Woo
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(true)
    await zapisy()
    const numerWSklepie = () => woo.notatki.filter(n => n.note.includes(przesylka.trackingNumber!)).length
    expect(numerWSklepie()).toBe(0)
    expect(woo.zmianyStatusu).not.toContain('completed')
    expect(await status()).toBe('SPAKOWANE')
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'AKTYWNA' })

    // wydruk OK, potem sprzedaż: PA i WZ, PDF w Kompletorze, „Wysłane”, ten sam RES zwolniony
    expect((await druk.raport(printId, { wynik: 'OK', drukarka: 'Termiczna testowa' })).ok).toBe(true)
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    const dokument = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    Object.assign(identyfikatory, { saleId: dokument.saleId, wzId: dokument.wzId })
    const pdf = await pdfFakturyZamowienia(db, orderId, { actorId: 'system:test', secrets, fetch: async () => { throw new Error('PDF ma być zapisany w Kompletorze') } })
    expect(Buffer.from(pdf.bytes).toString()).toMatch(/^%PDF-/)
    expect(dokument).toMatchObject({ orderId, shipmentId: przesylka.id, rezId: resId, saleId: String(fk.faktury[0]?.id), wzId: String(fk.dokumenty[0]?.id), pdfSavedAt: expect.any(Date), completedAt: expect.any(Date) })
    expect(fk.faktury).toMatchObject([{ number: pdf.numer, kind: 'receipt', warehouse_document_id: fk.dokumenty[0]?.id, paid: '20.00' }])
    expect(fk.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '2' }] }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
    const rozchody = await obieg.wydane()
    expect(rozchody).toMatchObject([{ productId: obieg.productId, deltaPhysical: -2 }])

    // zapis do Woo po dokumencie: „completed” i notatka z numerem przesyłki, raz
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(false)
    await zapisy()
    await zapisy()
    expect(woo.zmianyStatusu.filter(s => s === 'completed')).toHaveLength(1)
    expect(numerWSklepie()).toBe(1)

    // bez duplikatów po kolejnych przebiegach; zero zapytań do ShipX i Allegro (w tym Wysyłam z Allegro)
    expect((await wykonaj()).bledy).toEqual([])
    await zapisy()
    expect(await status()).toBe('WYSLANE')
    expect(bc.calls.map(c => c.endpoint)).toEqual(['createOrderV2.json', 'getWaybill.json'])
    expect(bc.zamowienia.map(z => String(z.id))).toEqual([przesylka.externalRef])
    expect(shipx.calls).toEqual([])
    expect(shipx.shipments).toEqual([])
    expect(al.requests).toEqual([])
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true, state: true, trackingNumber: true } })).toEqual([{ id: przesylka.id, state: 'UTWORZONA', trackingNumber: przesylka.trackingNumber }])
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, select: { id: true, status: true } })).toEqual([{ id: printId, status: 'OK' }])
    expect(await druk.kolejka()).toEqual({ zlecenia: [] })
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
    expect(fk.faktury).toHaveLength(1)
    expect(await db.fakturowniaDokument.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: dokument.id }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(await obieg.wydane()).toEqual(rozchody)
    expect(woo.zmianyStatusu.filter(s => s === 'completed')).toHaveLength(1)
    expect(numerWSklepie()).toBe(1)
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 8, reserved: 0 })
    await expectInvariants(db)
    zapiszWynikProby('Woo Base Courier Kurier', 'zaliczony', { ...identyfikatory, stockMovementId: rozchody[0]!.id })
  }, 60_000)

  // Brak cofnięty przed spakowaniem (luka 1.1): obieg ZK z RES w Fakturowni wystawia WZ i PA tylko dla całej paczki
  // zgodnej z RES (`pozycjePelnejPaczki` w etapie dokumentu). Brak zgłoszony na stanowisku wstrzymuje „Spakowano”
  // (decyzja Miłosza 19.12.2026, 17:00: bez paczki częściowej, `POWOD_BRAKU_TOWARU_ZK`): bez przesyłki, druku i dokumentu,
  // RES bez zmian. „Jednak jest” cofa brak, a cała paczka przechodzi nadanie Base Courier, druk, sprzedaż i PDF bez
  // duplikatów. Status „Błąd” i korekta ilości przez biuro: test „brak towaru w obiegu ZK” niżej.
  it('brak cofnięty przed spakowaniem (Base Courier): brak 1 z 2 szt. wstrzymuje „Spakowano” bez przesyłki, druku i dokumentu; po „Jednak jest” jedna przesyłka, jeden dokument i jedno zlecenie druku', async () => {
    const identyfikatory: Record<string, string | null> = { externalId: WO_ID }
    onTestFailed(() => zapiszWynikProby('Częściowa paczka', 'błąd', identyfikatory))
    const obieg = await uruchom('Woo Base Courier PA')
    const { orderId, status, wykonaj, paczka, fk, bc, shipx } = obieg
    identyfikatory.orderId = orderId
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    const { dane, klucz } = await otworzNaStanowisku(obieg)
    identyfikatory.pakowanieId = dane.drillId

    // „Na półce nie było” 1 z 2 szt.: brak w rdzeniu, do zebrania zostaje 1 szt.; ponowione zgłoszenie nic nie dubluje
    const brak = await zapiszBrak(dane.drillId, klucz, 1)
    expect(brak).toMatchObject({ ok: true, wynik: { ilosc: 1, doZebrania: [{ klucz, ilosc: 1 }] } })
    if (!brak.ok) throw new Error(brak.komunikat)
    expect(await zapiszBrak(dane.drillId, klucz, 1)).toMatchObject({ ok: true, wynik: { fixId: brak.wynik.fixId, ilosc: 1 } })
    expect(await db.shortage.findMany({ where: { orderId }, select: { state: true, qtyBase: true } })).toEqual([{ state: 'OPEN', qtyBase: 1 }])
    expect(await db.pendingMovement.count({ where: { orderId, type: 'STOCK_MISSING' } })).toBe(1)

    // „Spakowano” z resztą: odmowa w obiegu ZK z przyczyną braku, nic nie zapisane (okno otwarte, status bez zmian)
    expect(await stanObieguZk(db, orderId)).toEqual({ stan: 'OCZEKUJE', powod: POWOD_BRAKU_TOWARU_ZK })
    expect(await zapiszWynik({ ...dane, zebrane: { [klucz]: 1 } })).toMatchObject({ ok: false, komunikat: expect.stringContaining('Brak towaru przy kompletacji') })
    expect(await status()).toBe('ZBIERANIE')
    expect(await db.packDrill.findUnique({ where: { id: dane.drillId } })).toMatchObject({ outcome: null })
    expect(await db.shipment.count({ where: { orderId } })).toBe(0)
    expect(await zleceniaDruku(orderId)).toEqual([])
    expect(await wykonaj()).toMatchObject({ bledy: [] })
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'AKTYWNA' })
    expect(await db.fakturowniaDokument.count({ where: { orderId } })).toBe(0)
    expect(fk.faktury).toHaveLength(0)
    expect(fk.dokumenty).toMatchObject([{ id: Number(resId), kind: 'res' }])
    expect(bc.calls).toEqual([])

    // wznowienie: „Jednak jest” cofa brak w rdzeniu (rezerwacja wraca), drugi klik nic nie zmienia
    expect(await usunBrak(dane.drillId, brak.wynik.fixId)).toMatchObject({ ok: true, wynik: { wrocilo: 1, pozycje: [{ klucz, ilosc: 2 }] } })
    expect(await usunBrak(dane.drillId, brak.wynik.fixId)).toMatchObject({ ok: true, wynik: { wrocilo: 0 } })
    expect(await db.shortage.count({ where: { orderId, state: { in: ['OPEN', 'SHIP_LATER'] } } })).toBe(0)
    expect(await db.pendingMovement.findMany({ where: { orderId, type: 'STOCK_MISSING' }, select: { state: true } })).toEqual([{ state: 'CANCELLED' }])
    expect(await stockOf(db, obieg.productId)).toMatchObject({ reserved: 2, pendingDelta: 0 })
    expect(await db.alert.count({ where: { ref: orderId, kind: BRAK_TOWARU_ZK, closedAt: null } })).toBe(0)
    expect(await zapiszWynik({ ...dane, zebrane: { [klucz]: 2 } })).toMatchObject({ ok: true, wynik: { wynik: 'SPAKOWANE' } })
    expect(await status()).toBe('SPAKOWANE')
    expect(await db.packDrill.findUnique({ where: { id: dane.drillId } })).toMatchObject({ orderId, outcome: 'SPAKOWANE', lines: [{ p: obieg.productId, q: 2, zebrane: 2 }] })

    // nadanie Base Courier: etykieta i zlecenie druku przy pierwszym kliknięciu, ponowienie bez duplikatów
    const druk = await przygotujDruk()
    const pierwsze = await nadaj(orderId, druk.id)
    expect(pierwsze).toMatchObject({ blad: null, druk: { id: expect.any(String) } })
    const printId = pierwsze.druk!.id
    const przesylka = await paczka()
    Object.assign(identyfikatory, { shipmentId: przesylka.id, numerNadania: przesylka.trackingNumber, operatorPrzesylkiId: przesylka.externalRef, printId })
    expect(przesylka).toMatchObject({ state: 'UTWORZONA', carrier: 'PACZKOMATY', adapterKey: 'basecourier.zapis.v1', labelFormat: 'PDF', labelError: null, trackingNumber: expect.any(String), externalRef: expect.any(String) })
    expect(await nadaj(orderId, druk.id)).toMatchObject({ blad: null, druk: { id: printId } })
    expect(await zleceniaDruku(orderId)).toEqual([{ id: printId, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
    expect(bc.calls.map(c => c.endpoint)).toEqual(['createOrderV2.json', 'getWaybill.json'])
    expect(shipx.shipments).toEqual([])
    expect(await druk.plik(printId)).toBe(BC_ETYKIETA)
    expect((await druk.raport(printId, { wynik: 'OK', drukarka: 'Termiczna testowa' })).ok).toBe(true)

    // sprzedaż: PA i WZ na spakowane 2 szt., PDF w Kompletorze, status „Wysłane”
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    const dokument = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    Object.assign(identyfikatory, { saleId: dokument.saleId, wzId: dokument.wzId })
    const pdf = await pdfFakturyZamowienia(db, orderId, { actorId: 'system:test', secrets, fetch: async () => { throw new Error('PDF ma być zapisany w Kompletorze') } })
    expect(Buffer.from(pdf.bytes).toString()).toMatch(/^%PDF-/)
    expect(dokument).toMatchObject({ orderId, shipmentId: przesylka.id, rezId: resId, saleId: String(fk.faktury[0]?.id), wzId: String(fk.dokumenty[0]?.id), completedAt: expect.any(Date) })
    expect(fk.faktury).toMatchObject([{ number: pdf.numer, kind: 'receipt', warehouse_document_id: fk.dokumenty[0]?.id, paid: '20.00' }])
    expect(fk.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '2' }] }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    const rozchody = await obieg.wydane()
    expect(rozchody).toMatchObject([{ productId: obieg.productId, deltaPhysical: -2 }])

    // ponowiony przebieg: ta sama przesyłka, dokument, rozchód i zlecenie druku
    expect((await wykonaj()).bledy).toEqual([])
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
    expect(bc.ile('createOrderV2.json')).toBe(1)
    expect(await db.fakturowniaDokument.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: dokument.id }])
    expect(await obieg.wydane()).toEqual(rozchody)
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, select: { id: true, status: true } })).toEqual([{ id: printId, status: 'OK' }])
    expect(await druk.kolejka()).toEqual({ zlecenia: [] })
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 8, reserved: 0 })
    await expectInvariants(db)
    zapiszWynikProby('Częściowa paczka', 'zaliczony', { ...identyfikatory, stockMovementId: rozchody[0]!.id })
  }, 60_000)

  // Brak towaru w obiegu ZK (decyzja Miłosza 19.12.2026, 17:00, zastępuje poranną paczkę częściową): brak → status „Błąd”,
  // biuro poprawia ilości na te, które są na stanie, magazyn wysyła poprawione zamówienie zwykłym tokiem. Bez wysyłki
  // częściowej przed korektą i bez ręcznego domykania. Brak 1 z 2 szt. daje „Błąd” z przyczyną w historii, alercie,
  // „Wymaga działania” i banerze (`stanObieguZk`), a „Spakowano”, nadanie z guzika, dokument i lista „Do zwrotu” czekają.
  // Korekta ilości istniejącym mechanizmem biura („Przerwij zbieranie” i zmiana ilości pozycji, `changeLineQty`) zamyka
  // brak. Dalszy tok (RES na poprawioną ilość, pakowanie, nadanie, dokument, „Wysłane”): `it.todo` niżej, luka w planie 1.1.
  it('brak towaru w obiegu ZK (Base Courier): „Błąd” z przyczyną, „Spakowano” częściowe odrzucone, bez przesyłki, druku i dokumentu; korekta ilości przez biuro zamyka brak', async () => {
    const identyfikatory: Record<string, string | null> = { externalId: WO_ID }
    onTestFailed(() => zapiszWynikProby('Częściowa paczka', 'błąd', identyfikatory))
    await db.orderStatusDef.createMany({ data: [
      { key: 'ZK', name: 'ZK', baseStatus: 'DO_REALIZACJI' },
      { key: 'BLAD', name: 'Błąd', baseStatus: 'DO_REALIZACJI' },
      { key: 'GENEROWANIE_DOKUMENTU', name: 'Generowanie dokumentu', baseStatus: 'SPAKOWANE' },
    ] })
    const obieg = await uruchom('Woo Base Courier PA')
    const { orderId, status, wykonaj, fk, bc } = obieg
    identyfikatory.orderId = orderId
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    const { dane, klucz } = await otworzNaStanowisku(obieg)
    identyfikatory.pakowanieId = dane.drillId
    const przed = (await db.order.findUniqueOrThrow({ where: { id: orderId }, select: { companyStatus: true } })).companyStatus

    // „Na półce nie było” 1 z 2 szt.: zamówienie od razu do „Błąd” z przyczyną, ponowione zgłoszenie nic nie dubluje
    const brak = await zapiszBrak(dane.drillId, klucz, 1)
    expect(brak).toMatchObject({ ok: true, wynik: { ilosc: 1, doZebrania: [{ klucz, ilosc: 1 }] } })
    if (!brak.ok) throw new Error(brak.komunikat)
    expect(await zapiszBrak(dane.drillId, klucz, 1)).toMatchObject({ ok: true, wynik: { fixId: brak.wynik.fixId, ilosc: 1 } })
    expect(await stanObieguZk(db, orderId)).toEqual({ stan: 'OCZEKUJE', powod: POWOD_BRAKU_TOWARU_ZK })
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'ZBIERANIE', companyStatus: 'BLAD' })
    expect(await db.orderEvent.findMany({ where: { orderId, kind: BRAK_TOWARU_ZK }, select: { data: true } })).toEqual([{ data: { powod: POWOD_BRAKU_TOWARU_ZK } }])
    expect(await db.orderEvent.findMany({ where: { orderId, kind: ZDARZENIE_STATUSU_ZK, data: { path: ['na'], equals: 'BLAD' } }, select: { data: true } }))
      .toEqual([{ data: { etap: 'ZBIERANIE', z: przed, na: 'BLAD', powod: POWOD_BRAKU_TOWARU_ZK.slice(0, 300) } }])
    expect(await db.alert.findMany({ where: { ref: orderId, kind: BRAK_TOWARU_ZK }, select: { message: true } })).toEqual([{ message: POWOD_BRAKU_TOWARU_ZK }])
    const sprawy = (await sprawyObieguNaZadanie(db)).get(orderId)?.sprawy ?? []
    expect(sprawy).toContainEqual(expect.objectContaining({ rodzaj: 'res', powod: POWOD_BRAKU_TOWARU_ZK }))

    // „Spakowano” z 1 szt. (paczka częściowa): odmowa z przyczyną, nic nie zapisane, brak bez listy „Do zwrotu”
    expect(await zapiszWynik({ ...dane, zebrane: { [klucz]: 1 } })).toMatchObject({ ok: false, komunikat: expect.stringContaining('Brak towaru przy kompletacji') })
    expect(await status()).toBe('ZBIERANIE')
    expect(await db.packDrill.findUnique({ where: { id: dane.drillId } })).toMatchObject({ outcome: null })
    expect(await db.shortage.findMany({ where: { orderId }, select: { state: true, qtyBase: true } })).toEqual([{ state: 'OPEN', qtyBase: 1 }])

    // nadanie mimo braku (decyzja 21.12.2026, brak nie blokuje nadania): osobny test „nie blokuje nadania z guzika” niżej

    // przebieg Fakturowni: bez PA/FS, WZ, zwolnienia ani korekty RES (brak otwarty), „Błąd” zostaje (czeka na biuro)
    expect(await wykonaj()).toEqual(expect.objectContaining({ korektyRes: {}, bledy: [] }))
    expect(await db.fakturowniaDokument.count({ where: { orderId } })).toBe(0)
    expect(fk.faktury).toHaveLength(0)
    expect(fk.dokumenty).toMatchObject([{ id: Number(resId), kind: 'res' }])
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'AKTYWNA' })
    expect(await obieg.wydane()).toEqual([])
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'ZBIERANIE', companyStatus: 'BLAD' })

    // biuro poprawia ilość na dostępną istniejącym mechanizmem: „Przerwij zbieranie”, potem ilość pozycji 2 → 1;
    // zmniejszenie zamyka najpierw brak (CANCELLED), rezerwacja 1 szt. zostaje
    await cancelPicking(db, orderId, { actorId: `user:${userId}` })
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'DO_REALIZACJI', companyStatus: 'BLAD' })
    const linia = await db.orderLine.findFirstOrThrow({ where: { orderId, removed: false }, select: { id: true } })
    expect(await changeLineQty(db, orderId, linia.id, 1, { actorId: `user:${userId}` })).toEqual({ reserved: 0, short: 0 })
    expect(await db.shortage.findMany({ where: { orderId }, select: { state: true, qtyBase: true } })).toEqual([{ state: 'CANCELLED', qtyBase: 1 }])
    expect(await db.reservation.findMany({ where: { orderId, state: 'ACTIVE' }, select: { qtyBase: true } })).toEqual([{ qtyBase: 1 }])
    // zmiana ilości zamyka brak i nie rusza stanu fizycznego: 9 jak po „nie ma na półce”
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 9, reserved: 1, pendingDelta: -1 })

    // przed przebiegiem Fakturowni RES jest jeszcze na 2 szt.: pakowanie czeka, „Błąd” zostaje
    expect(await stanObieguZk(db, orderId)).toMatchObject({ stan: 'OCZEKUJE', powod: expect.stringMatching(/różnią się od potwierdzonego RES/) })
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'DO_REALIZACJI', companyStatus: 'BLAD' })

    // korekta RES (decyzja 21.12.2026): przebieg zwalnia stary RES na 2 szt. (DELETE) i zakłada nowy na 1 szt. z tym samym
    // numerem, „Błąd” schodzi do poprzedniego statusu, alert braku zamknięty
    expect(await wykonaj()).toMatchObject({ korektyRes: { UTWORZONA: 1 }, bledy: [] })
    const nowyRes = (await obieg.rez())!
    expect(nowyRes).toMatchObject({ stan: 'AKTYWNA', docId: expect.any(String), lastError: null, pozycje: { '101': 1 } })
    expect(nowyRes.docId).not.toBe(resId)
    identyfikatory.resId = nowyRes.docId
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
    expect(fk.dokumenty).toMatchObject([{ id: Number(nowyRes.docId), kind: 'res', number: `REZ/${orderId}`, warehouse_actions: [{ product_id: 101, quantity: 1 }] }])
    expect(await stanObieguZk(db, orderId)).toMatchObject({ stan: 'POTWIERDZONA', powod: null })
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'DO_REALIZACJI', companyStatus: przed })
    expect(await db.alert.count({ where: { ref: orderId, kind: BRAK_TOWARU_ZK, closedAt: null } })).toBe(0)
    expect((await sprawyObieguNaZadanie(db)).get(orderId)?.sprawy ?? []).not.toContainEqual(expect.objectContaining({ powod: POWOD_BRAKU_TOWARU_ZK }))

    // ponowny przebieg: bez drugiej korekty, bez przesyłki
    expect(await wykonaj()).toEqual(expect.objectContaining({ korektyRes: {}, bledy: [] }))
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toHaveLength(1)
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/warehouse_documents.json'])
    expect(await db.shipment.count({ where: { orderId } })).toBe(0)
    expect(bc.calls).toEqual([])
    await expectInvariants(db)
    zapiszWynikProby('Częściowa paczka', 'zaliczony', identyfikatory)
  }, 60_000)

  // Pełny obieg po korekcie ilości (decyzja 21.12.2026, dawne `it.todo`): brak 1 z 2 szt. → „Błąd” → biuro poprawia
  // ilość na 1 szt. → RES koryguje się sam (stary DELETE, nowy na 1 szt.) → „Błąd” schodzi → skan i „Spakowano” 1 szt.
  // → nadanie Base Courier guzikiem z drukiem → PA i WZ na 1 szt., PDF w Kompletorze, zwolnienie nowego RES przed
  // dokumentem → „Wysłane”, „completed” i numer do Woo raz, bez duplikatów.
  it('brak towaru w obiegu ZK: po korekcie ilości na 1 szt. RES koryguje się sam i pełny obieg Base Courier do „Wysłane” z PA/WZ na 1 szt. i zwolnieniem RES przed dokumentem', async () => {
    const identyfikatory: Record<string, string | null> = { externalId: WO_ID }
    onTestFailed(() => zapiszWynikProby('Częściowa paczka', 'błąd', identyfikatory))
    const { obieg, resId, przed } = await brakTowaruPoRes()
    const { orderId, status, wykonaj, paczka, fk, bc, shipx, woo } = obieg
    identyfikatory.orderId = orderId
    await poprawIlosc(orderId)

    // biuro: zwrot różnicy za 1 szt. z karty („Zwrot różnicy”), kwota z rozliczenia karty po korekcie; bez niego PA
    // powstałby z nadpłatą (kwota sprzed edycji większa od brutto dokumentu)
    const poKorekcie = rozliczenie(await db.order.findUniqueOrThrow({ where: { id: orderId } }), [])
    expect(poKorekcie.zwrotMaxGr).toBeGreaterThan(0)
    expect(poKorekcie.zaplaconoGr - poKorekcie.zwrotMaxGr).toBe(poKorekcie.zamowienieGr)
    const kwotaZwrotu = (poKorekcie.zwrotMaxGr / 100).toFixed(2)
    expect(await zapiszPlatnosc(db, { orderId, rodzaj: 'ZWROT', kwota: kwotaZwrotu, metoda: 'przelew', userId, uprawnienia: new Set(['zwroty.pieniadze']) })).toEqual({ blad: null, zmiana: true })
    expect(await db.orderPayment.findMany({ where: { orderId }, select: { kind: true, amount: true } })).toMatchObject([{ kind: 'ZWROT' }])

    // korekta RES w przebiegu Fakturowni, „Błąd” schodzi
    expect(await wykonaj()).toMatchObject({ korektyRes: { UTWORZONA: 1 }, bledy: [] })
    const nowyResId = (await obieg.rez())!.docId!
    expect(nowyResId).not.toBe(resId)
    identyfikatory.resId = nowyResId
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'DO_REALIZACJI', companyStatus: przed })
    // korekta ilości i RES nie ruszają stanu fizycznego: zostaje 9 po „nie ma na półce” (10 − 1), rezerwacja 1 szt.
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 9, reserved: 1, pendingDelta: -1 })
    expect(await obieg.wydane()).toEqual([])

    // magazyn: nowa karta, okno z 1 szt., „Spakowano” 1 szt.
    const { dane, klucz } = await otworzNaStanowisku(obieg, 1)
    identyfikatory.pakowanieId = dane.drillId
    expect(await zapiszWynik({ ...dane, zebrane: { [klucz]: 1 } })).toMatchObject({ ok: true, wynik: { wynik: 'SPAKOWANE' } })
    expect(await status()).toBe('SPAKOWANE')
    expect(await db.packDrill.findUnique({ where: { id: dane.drillId } })).toMatchObject({ orderId, outcome: 'SPAKOWANE', lines: [{ p: obieg.productId, q: 1, zebrane: 1 }] })

    // nadanie Base Courier: etykieta i zlecenie druku przy pierwszym kliknięciu, bez ostrzeżenia o braku, ponowienie bez duplikatów
    const druk = await przygotujDruk()
    const pierwsze = await nadaj(orderId, druk.id)
    expect(pierwsze).toMatchObject({ blad: null, druk: { id: expect.any(String) } })
    expect(pierwsze.info ?? '').not.toContain(OSTRZEZENIE_NADANIA_Z_BRAKIEM_ZK)
    const printId = pierwsze.druk!.id
    const przesylka = await paczka()
    Object.assign(identyfikatory, { shipmentId: przesylka.id, numerNadania: przesylka.trackingNumber, operatorPrzesylkiId: przesylka.externalRef, printId })
    expect(przesylka).toMatchObject({ state: 'UTWORZONA', adapterKey: 'basecourier.zapis.v1', trackingNumber: expect.any(String) })
    expect(await nadaj(orderId, druk.id)).toMatchObject({ blad: null, druk: { id: printId } })
    expect(bc.calls.map(c => c.endpoint)).toEqual(['createOrderV2.json', 'getWaybill.json'])
    expect((await druk.raport(printId, { wynik: 'OK', drukarka: 'Termiczna testowa' })).ok).toBe(true)

    // sprzedaż: PA i WZ na 1 szt., PDF w Kompletorze, nowy RES zwolniony przed dokumentem, „Wysłane”
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    const dokument = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    Object.assign(identyfikatory, { saleId: dokument.saleId, wzId: dokument.wzId })
    const pdf = await pdfFakturyZamowienia(db, orderId, { actorId: 'system:test', secrets, fetch: async () => { throw new Error('PDF ma być zapisany w Kompletorze') } })
    expect(Buffer.from(pdf.bytes).toString()).toMatch(/^%PDF-/)
    expect(dokument).toMatchObject({ orderId, shipmentId: przesylka.id, rezId: nowyResId, saleId: String(fk.faktury[0]?.id), wzId: String(fk.dokumenty[0]?.id), pdfSavedAt: expect.any(Date), completedAt: expect.any(Date) })
    // po zwrocie różnicy: zapłacono = brutto 1 szt., dzień wpłaty pierwotnej z kanału
    expect(fk.faktury).toMatchObject([{ number: pdf.numer, kind: 'receipt', warehouse_document_id: fk.dokumenty[0]?.id,
      paid: (poKorekcie.zamowienieGr / 100).toFixed(2), price_gross: (poKorekcie.zamowienieGr / 100).toFixed(2), status: 'paid', paid_date: dzienWystawienia(new Date(createdAt)) }])
    expect(fk.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '1' }] }])
    expect(await obieg.rez()).toMatchObject({ docId: nowyResId, stan: 'ZWOLNIONA' })
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([
      { metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` },
      { metoda: 'DELETE', sciezka: `/warehouse_documents/${nowyResId}.json` },
    ])
    const rozchody = await obieg.wydane()
    expect(rozchody).toMatchObject([{ productId: obieg.productId, deltaPhysical: -1 }])

    // zapis do Woo po dokumencie: „completed” i notatka z numerem przesyłki, raz
    let minuty = 0
    const zapisy = () => przebiegZapisuKanalow(db, { registry, secrets, fetch: obieg.transport.fetch, http, now: new Date(Date.now() + (minuty += 10) * 60_000) })
    await zapisy()
    await zapisy()
    expect(woo.zmianyStatusu.filter(s => s === 'completed')).toHaveLength(1)
    expect(woo.notatki.filter(n => n.note.includes(przesylka.trackingNumber!))).toHaveLength(1)

    // ponowiony przebieg: ta sama przesyłka, dokument, rozchód i zlecenie druku
    expect((await wykonaj()).bledy).toEqual([])
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
    expect(bc.ile('createOrderV2.json')).toBe(1)
    expect(shipx.shipments).toEqual([])
    expect(await db.fakturowniaDokument.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: dokument.id }])
    expect(await obieg.wydane()).toEqual(rozchody)
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, select: { id: true, status: true } })).toEqual([{ id: printId, status: 'OK' }])
    // 10 − 1 („nie ma na półce”, STOCK_MISSING czeka na biuro) − 1 (WZ, jeden rozchód) = 8; korekta ilości i RES bez ruchu
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 8, reserved: 0, pendingDelta: -1 })
    expect(await db.pendingMovement.findMany({ where: { orderId }, select: { type: true, delta: true, state: true } }))
      .toEqual([{ type: 'STOCK_MISSING', delta: -1, state: 'MANUAL' }])
    await expectInvariants(db)
    zapiszWynikProby('Częściowa paczka', 'zaliczony', { ...identyfikatory, stockMovementId: rozchody[0]!.id })
  }, 60_000)

  // Nadanie mimo braku (decyzja Miłosza 21.12.2026: żadnych blokad nadania, co najwyżej komunikat). W obu trybach
  // (`NADANIE_BEZ_BLOKAD` 0 i 1) przycisk tworzy przesyłkę i zlecenie druku, odpowiedź niesie ostrzeżenie o braku.
  // „Błąd” i alert braku zostają do korekty ilości; „Spakowano” częściowe dalej odrzucone (obieg ZK: dokument tylko
  // dla pełnej paczki zgodnej z RES), więc bez PA/FS, WZ i zwolnienia RES. Ponowne kliknięcie nie tworzy drugiej przesyłki.
  it.each(['0', '1'] as const)('brak towaru w obiegu ZK nie blokuje nadania z guzika (NADANIE_BEZ_BLOKAD=%s): przesyłka z ostrzeżeniem, „Błąd” i alert zostają, bez dokumentu', async (tryb) => {
    vi.stubEnv('NADANIE_BEZ_BLOKAD', tryb)
    const { obieg, resId, dane, klucz } = await brakTowaruPoRes()
    const { orderId, status, wykonaj, paczka, fk, bc } = obieg
    const druk = await przygotujDruk()
    const pierwsze = await nadaj(orderId, druk.id)
    expect(pierwsze).toMatchObject({ blad: null, info: expect.stringContaining(OSTRZEZENIE_NADANIA_Z_BRAKIEM_ZK) })
    const przesylka = await paczka()
    expect(przesylka).toMatchObject({ state: 'UTWORZONA', adapterKey: 'basecourier.zapis.v1', trackingNumber: expect.any(String) })
    expect(bc.ile('createOrderV2.json')).toBe(1)
    expect(await nadaj(orderId, druk.id)).toMatchObject({ blad: null })
    expect(bc.ile('createOrderV2.json')).toBe(1)
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])

    // informacja do korekty zostaje: „Błąd”, alert i sprawa w „Wymaga działania”; brak dalej otwarty
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({ status: 'ZBIERANIE', companyStatus: 'BLAD' })
    expect(await db.alert.count({ where: { ref: orderId, kind: BRAK_TOWARU_ZK, closedAt: null } })).toBe(1)
    expect((await sprawyObieguNaZadanie(db)).get(orderId)?.sprawy ?? []).toContainEqual(expect.objectContaining({ rodzaj: 'res', powod: POWOD_BRAKU_TOWARU_ZK }))
    expect(await db.shortage.findMany({ where: { orderId }, select: { state: true, qtyBase: true } })).toEqual([{ state: 'OPEN', qtyBase: 1 }])

    // „Spakowano” częściowe dalej odrzucone; przebieg Fakturowni bez dokumentu, WZ i zwolnienia RES
    expect(await zapiszWynik({ ...dane, zebrane: { [klucz]: 1 } })).toMatchObject({ ok: false, komunikat: expect.stringContaining('Brak towaru przy kompletacji') })
    expect(await status()).toBe('ZBIERANIE')
    expect(await wykonaj()).toEqual(expect.objectContaining({ korektyRes: {}, bledy: [] }))
    expect(await db.fakturowniaDokument.count({ where: { orderId } })).toBe(0)
    expect(fk.faktury).toHaveLength(0)
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'AKTYWNA' })
    expect(await obieg.wydane()).toEqual([])
  }, 60_000)

  // Plan 1.2 (moment sprzedaży, decyzja Miłosza z 18.12.2026): PA/FS po spakowaniu całej paczki, nadaniu i pobraniu etykiety
  // z numerem, nie po fizycznym wydruku. Agent Windows potwierdza tylko przyjęcie zlecenia, więc wynik druku (brak, BLAD,
  // WYGASLO) nie wstrzymuje sprzedaży, a problem z drukiem zostaje widoczny przy paczce po „Wysłane”.
  it.each(['OCZEKUJE', 'BLAD', 'WYGASLO'] as const)('moment sprzedaży: PA po nadaniu i pobraniu etykiety, bez czekania na wynik druku (%s)', async (wynikDruku) => {
    const identyfikatory: Record<string, string | null> = { externalId: WO_ID, wynikDruku }
    onTestFailed(() => zapiszWynikProby('Moment sprzedaży bez wyniku druku', 'błąd', identyfikatory))
    const obieg = await uruchom('Woo Base Courier PA')
    const { orderId, status, wykonaj, paczka, fk, bc } = obieg
    identyfikatory.orderId = orderId
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    // `spakuj` sprawdza też brak sprzedaży po „Spakowano”, zanim powstanie przesyłka
    identyfikatory.pakowanieId = await spakuj(obieg)
    expect(await db.fakturowniaDokument.count({ where: { orderId } })).toBe(0)

    const druk = await przygotujDruk()
    const nadanie = await nadaj(orderId, druk.id)
    expect(nadanie).toMatchObject({ blad: null, druk: { id: expect.any(String) } })
    const printId = nadanie.druk!.id
    const przesylka = await paczka()
    Object.assign(identyfikatory, { shipmentId: przesylka.id, numerNadania: przesylka.trackingNumber, operatorPrzesylkiId: przesylka.externalRef, printId })
    expect(przesylka).toMatchObject({ state: 'UTWORZONA', trackingNumber: expect.any(String), labelFormat: 'PDF', labelFetchedAt: expect.any(Date) })
    if (wynikDruku === 'BLAD') {
      // bez `rolaZapasowa`: nie powstaje zlecenie zapasowe, etykieta nie wyszła
      expect((await druk.raport(printId, { wynik: 'BLAD', komunikat: 'Brak papieru w drukarce termicznej' })).ok).toBe(true)
    }
    if (wynikDruku === 'WYGASLO') expect(await oznaczWygasle(db, new Date(Date.now() + WAZNOSC_MS + 60_000), druk.id)).toBe(1)
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, select: { id: true, status: true } })).toEqual([{ id: printId, status: wynikDruku }])

    // sprzedaż w pierwszym przebiegu po nadaniu: PA, WZ, PDF w Kompletorze i „Wysłane”, wynik druku bez znaczenia
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    const dokument = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    Object.assign(identyfikatory, { saleId: dokument.saleId, wzId: dokument.wzId })
    expect(dokument).toMatchObject({ shipmentId: przesylka.id, rezId: resId, pdfSavedAt: expect.any(Date), completedAt: expect.any(Date) })
    expect(fk.faktury).toMatchObject([{ kind: 'receipt' }])
    expect(fk.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '2' }] }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    const rozchody = await obieg.wydane()
    expect(rozchody).toMatchObject([{ productId: obieg.productId, deltaPhysical: -2 }])

    // problem z drukiem widoczny przy paczce po „Wysłane” (pasek „Wydruk etykiety” i droga paczki czytają `drukPaczki`)
    expect(await drukPaczki(db, przesylka.id, orderId)).toMatchObject({ id: printId, status: wynikDruku, decyzja: null })
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, select: { id: true, status: true } })).toEqual([{ id: printId, status: wynikDruku }])

    if (wynikDruku !== 'OCZEKUJE') {
      // ponowny wydruk po „Wysłane”: ta sama etykieta i przesyłka, bez nowego nadania i bez drugiej sprzedaży
      expect(await ponowDrukPaczki({ orderId, shipmentId: przesylka.id, stationId: druk.id, sprawdzono: true, klucz: randomUUID() })).toBeNull()
      const zlecenia = await zleceniaDruku(orderId)
      expect(zlecenia).toHaveLength(2)
      const ponowione = zlecenia[1]!
      expect(ponowione.idempotencyKey).toMatch(new RegExp(`^${prefiksRecznejEtykiety(przesylka.id)}[a-f0-9-]{36}$`))
      expect(await druk.plik(ponowione.id)).toBe(BC_ETYKIETA)
      expect((await druk.raport(ponowione.id, { wynik: 'OK', drukarka: 'Termiczna testowa' })).ok).toBe(true)
      expect(await drukPaczki(db, przesylka.id, orderId)).toMatchObject({ id: ponowione.id, status: 'OK' })
    }

    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
    expect(bc.ile('createOrderV2.json')).toBe(1)
    expect(bc.ile('getWaybill.json')).toBe(1)
    expect(await db.fakturowniaDokument.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: dokument.id }])
    expect(await obieg.wydane()).toEqual(rozchody)
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 8, reserved: 0 })
    await expectInvariants(db)
    zapiszWynikProby('Moment sprzedaży bez wyniku druku', 'zaliczony', { ...identyfikatory, stockMovementId: rozchody[0]!.id })
  }, 60_000)

  // Plan 1.2 (decyzja Miłosza z 18.12.2026, 20:57): „Odłóż paczkę do wyjaśnienia” wstrzymuje sprzedaż (PA/FS, WZ, PDF,
  // „Wysłane”) i numer przesyłki dla sklepu, dopóki paczka jest odłożona. „Wznów paczkę” puszcza obieg dalej bez duplikatów.
  it('odłożona paczka: bez PA/FS, WZ, PDF, „Wysłane” i numeru w sklepie; po „Wznów paczkę” jedna sprzedaż i numer wysłany raz', async () => {
    const identyfikatory: Record<string, string | null> = { externalId: WO_ID }
    onTestFailed(() => zapiszWynikProby('Odłożona paczka wstrzymuje sprzedaż', 'błąd', identyfikatory))
    const obieg = await uruchom('Woo Base Courier PA')
    const { orderId, status, wykonaj, paczka, fk, bc, woo } = obieg
    identyfikatory.orderId = orderId
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    identyfikatory.pakowanieId = await spakuj(obieg)

    const druk = await przygotujDruk()
    const nadanie = await nadaj(orderId, druk.id)
    expect(nadanie).toMatchObject({ blad: null, druk: { id: expect.any(String) } })
    const printId = nadanie.druk!.id
    const przesylka = await paczka()
    Object.assign(identyfikatory, { shipmentId: przesylka.id, numerNadania: przesylka.trackingNumber, printId })
    expect(przesylka).toMatchObject({ state: 'UTWORZONA', trackingNumber: expect.any(String), labelFetchedAt: expect.any(Date) })
    // wynik OK z Windows nie zdejmuje odłożenia: wstrzymanie to decyzja osoby, nie stan druku
    expect((await druk.raport(printId, { wynik: 'OK', drukarka: 'Termiczna testowa' })).ok).toBe(true)
    expect(await zapiszDecyzjeDruku(orderId, przesylka.id, 'odloz')).toBe(true)
    expect(await drukPaczki(db, przesylka.id, orderId)).toMatchObject({ id: printId, status: 'OK', decyzja: ETYKIETA_ODLOZONA })

    // odłożony zapis numeru wraca po `retryAfterMs`: każdy przebieg kanałów dalej w czasie, żeby wiersz był należny
    let minuty = 0
    const zapisy = () => przebiegZapisuKanalow(db, { registry, secrets, fetch: obieg.transport.fetch, http, now: new Date(Date.now() + (minuty += 10) * 60_000) })
    const numerWSklepie = () => woo.notatki.filter(n => n.note.includes(przesylka.trackingNumber!)).length
    for (let i = 0; i < 2; i++) {
      const w = await wykonaj()
      expect(w.bledy).toEqual([])
      expect(w.dokumenty).toMatchObject({ wystawione: 0, wstrzymane: 1 })
      await zapisy()
    }
    // brak sprzedaży i dokumentów, bez „Błąd” i bez lastError: odłożenie to decyzja, nie awaria
    expect(await status()).toBe('SPAKOWANE')
    expect((await db.order.findUniqueOrThrow({ where: { id: orderId } })).companyStatus).not.toBe('BLAD')
    expect(await db.fakturowniaDokument.count({ where: { orderId } })).toBe(0)
    expect(fk.faktury).toEqual([])
    expect(fk.dokumenty).toMatchObject([{ id: Number(resId), kind: 'res' }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'AKTYWNA', lastError: null })
    expect(await obieg.wydane()).toEqual([])
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 10, reserved: 2 })
    // numer przesyłki nie poszedł do sklepu
    expect(numerWSklepie()).toBe(0)
    expect(woo.zmianyStatusu).not.toContain('completed')
    // powód widoczny w „Wymaga działania” jako sprawa druku, bez mylącej sprawy „brak PA/FS”
    const sprawy = (await sprawyObieguNaZadanie(db)).get(orderId)?.sprawy ?? []
    expect(sprawy).toContainEqual(expect.objectContaining({ rodzaj: 'druk', powod: POWOD_WSTRZYMANIA_ODLOZONEJ }))
    expect(sprawy.some(s => s.rodzaj === 'sprzedaz')).toBe(false)

    // „Wznów paczkę” (stanowisko albo karta): jeden wpis, powtórzone kliknięcie niczego nie dopisuje
    expect(await zapiszDecyzjeDruku(orderId, przesylka.id, 'wznow')).toBe(true)
    expect(await zapiszDecyzjeDruku(orderId, przesylka.id, 'wznow')).toBe(true)
    expect(await db.orderEvent.count({ where: { orderId, kind: ETYKIETA_WZNOWIONA } })).toBe(1)
    expect(await drukPaczki(db, przesylka.id, orderId)).toMatchObject({ id: printId, status: 'OK', decyzja: ETYKIETA_WZNOWIONA })

    // obieg rusza w pierwszym przebiegu: PA, WZ, PDF i „Wysłane”, potem numer w sklepie
    const poWznowieniu = await wykonaj()
    expect(poWznowieniu.bledy).toEqual([])
    expect(poWznowieniu.dokumenty?.wstrzymane).toBeUndefined()
    expect(await status()).toBe('WYSLANE')
    const dokument = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    Object.assign(identyfikatory, { saleId: dokument.saleId, wzId: dokument.wzId })
    expect(dokument).toMatchObject({ shipmentId: przesylka.id, rezId: resId, pdfSavedAt: expect.any(Date), completedAt: expect.any(Date) })
    expect(fk.faktury).toMatchObject([{ kind: 'receipt' }])
    await zapisy()
    await zapisy()
    expect(numerWSklepie()).toBe(1)
    expect(woo.zmianyStatusu.filter(s => s === 'completed')).toHaveLength(1)

    // bez duplikatów po kolejnych przebiegach
    expect((await wykonaj()).bledy).toEqual([])
    await zapisy()
    expect(numerWSklepie()).toBe(1)
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    expect(await db.fakturowniaDokument.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: dokument.id }])
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
    expect(bc.ile('createOrderV2.json')).toBe(1)
    expect(await zleceniaDruku(orderId)).toHaveLength(1)
    const rozchody = await obieg.wydane()
    expect(rozchody).toMatchObject([{ productId: obieg.productId, deltaPhysical: -2 }])
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 8, reserved: 0 })
    expect((await sprawyObieguNaZadanie(db)).get(orderId)?.sprawy.some(s => s.powod === POWOD_WSTRZYMANIA_ODLOZONEJ) ?? false).toBe(false)
    await expectInvariants(db)
    zapiszWynikProby('Odłożona paczka wstrzymuje sprzedaż', 'zaliczony', { ...identyfikatory, stockMovementId: rozchody[0]!.id })
  }, 60_000)

  // Plan 1.1 (awaria drukarki w obiegu Allegro) i decyzja Miłosza z 18.12.2026: PA po nadaniu Wysyłam z Allegro i pobraniu
  // etykiety, bez czekania na fizyczny wydruk. Numer przesyłki do Allegro dopiero po dokumencie („Wysłane”). Błąd lub
  // wygaśnięcie zlecenia druku zostaje widoczne (pasek i „Wymaga działania”) także po „Wysłane”. Ponowny wydruk po
  // naprawie drukarki używa tej samej etykiety: bez drugiego nadania, drugiego pobrania etykiety i drugiego dokumentu.
  it.each(['BLAD', 'WYGASLO'] as const)('Allegro PA – awaria drukarki (%s): sprzedaż i „Wysłane” bez wydruku, numer po dokumencie, ponowny wydruk bez duplikatów', async (wynikDruku) => {
    const identyfikatory: Record<string, string | null> = { externalId: AL_ID, wynikDruku }
    onTestFailed(() => zapiszWynikProby('Allegro PA – awaria drukarki', 'błąd', identyfikatory))
    const obieg = await uruchom('Allegro PA – awaria drukarki')
    const { orderId, status, wykonaj, paczka, fk, al } = obieg
    identyfikatory.orderId = orderId
    // numer nadania do Allegro w trybie pracy (w pozostałych przebiegach Allegro konto ma numery w podglądzie)
    await db.channelConfig.updateMany({ where: ACC.ALLEGRO, data: { trackingMode: 'PRACA' } })
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    identyfikatory.pakowanieId = await spakuj(obieg)

    // nadanie Wysyłam z Allegro: przesyłka z numerem, etykieta pobrana, zlecenie druku przy pierwszym kliknięciu
    const druk = await przygotujDruk()
    const nadanie = await nadaj(orderId, druk.id)
    expect(nadanie).toMatchObject({ blad: null, druk: { id: expect.any(String) } })
    const printId = nadanie.druk!.id
    const przesylka = await paczka()
    Object.assign(identyfikatory, { shipmentId: przesylka.id, numerNadania: przesylka.trackingNumber, operatorPrzesylkiId: przesylka.externalRef, printId })
    expect(przesylka).toMatchObject({ state: 'UTWORZONA', trackingNumber: expect.any(String), externalRef: expect.any(String), labelFormat: 'PDF', labelFetchedAt: expect.any(Date) })
    expect(al.created).toEqual([przesylka.externalRef])
    expect(await zleceniaDruku(orderId)).toEqual([{ id: printId, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
    const pobraniaEtykiety = () => al.requests.filter(r => r.endsWith(' /shipment-management/label')).length
    const nadaniaWAllegro = () => al.requests.filter(r => r === 'POST /shipment-management/shipments/create-commands').length
    expect(pobraniaEtykiety()).toBe(1)
    const etykieta = await druk.plik(printId)
    expect(etykieta).toBe('%PDF-1.4 atrapa etykiety')
    // Allegro samo dopisuje numer Wysyłam z Allegro do zamówienia (Kompletor tylko to sprawdza, nie dopisuje drugi raz)
    al.orderShipments.set(AL_ID, [{ id: 'sh-wza', waybill: przesylka.trackingNumber!, carrierId: 'ALLEGRO' }])

    // awaria drukarki albo agenta Windows: błąd bez drukarki zapasowej albo wygaśnięcie zlecenia
    if (wynikDruku === 'BLAD') expect((await druk.raport(printId, { wynik: 'BLAD', komunikat: 'Drukarka termiczna offline' })).ok).toBe(true)
    else expect(await oznaczWygasle(db, new Date(Date.now() + WAZNOSC_MS + 60_000), druk.id)).toBe(1)
    expect(await zleceniaDruku(orderId)).toHaveLength(1)
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, select: { id: true, status: true } })).toEqual([{ id: printId, status: wynikDruku }])
    expect(await druk.kolejka()).toEqual({ zlecenia: [] })
    // ponowne kliknięcie nadania nie tworzy drugiej przesyłki ani drugiego zlecenia (zwraca to samo zlecenie)
    expect(await nadaj(orderId, druk.id)).toMatchObject({ blad: null, druk: { id: printId } })
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
    expect(nadaniaWAllegro()).toBe(1)
    expect(pobraniaEtykiety()).toBe(1)

    // problem z drukiem widoczny przed sprzedażą: pasek „Wydruk etykiety” i sprawa druku w „Wymaga działania”
    expect(await drukPaczki(db, przesylka.id, orderId)).toMatchObject({ id: printId, status: wynikDruku, decyzja: null })
    const sprawaDruku = expect.objectContaining({ rodzaj: 'druk', powod: stanDrukuEtykiety(wynikDruku) })
    expect((await sprawyObieguNaZadanie(db)).get(orderId)?.sprawy ?? []).toContainEqual(sprawaDruku)

    // numer do Allegro czeka na dokument: przebieg zapisów kanału odkłada go bez pytania Allegro
    let minuty = 0
    const zapisy = () => przebiegZapisuKanalow(db, { registry, secrets, fetch: obieg.transport.fetch, http, now: new Date(Date.now() + (minuty += 3) * 60_000) })
    const zapisyNumeru = () => db.channelWrite.findMany({ where: { orderId, kind: 'NADANIE' }, select: { key: true, state: true, lastError: true, result: true } })
    const odczytyNumerow = () => al.requests.filter(r => r === `GET /order/checkout-forms/${AL_ID}/shipments`).length
    const dopisaneNumery = () => al.requests.filter(r => r === `POST /order/checkout-forms/${AL_ID}/shipments`).length
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(true)
    await zapisy()
    expect(await zapisyNumeru()).toEqual([{ key: przesylka.trackingNumber, state: 'OCZEKUJE', lastError: NADANIE_CZEKA_NA_DOKUMENT, result: null }])
    expect(odczytyNumerow()).toBe(0)

    // sprzedaż bez wyniku druku: PA i WZ w pierwszym przebiegu po nadaniu (atrapa gubi odpowiedź po zapisaniu linku do PA),
    // numer dalej czeka, bo dokument nie jest zamknięty
    expect((await wykonaj()).bledy.length).toBeGreaterThan(0)
    expect(await status()).toBe('SPAKOWANE')
    expect(fk.faktury).toMatchObject([{ kind: 'receipt' }])
    expect(fk.linki).toHaveLength(1)
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(true)
    await zapisy()
    expect(await zapisyNumeru()).toEqual([{ key: przesylka.trackingNumber, state: 'OCZEKUJE', lastError: NADANIE_CZEKA_NA_DOKUMENT, result: null }])
    expect(odczytyNumerow()).toBe(0)

    // ponowienie przekazania linku: dokument zamknięty, PDF w Kompletorze, „Wysłane”
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    const dokument = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    Object.assign(identyfikatory, { saleId: dokument.saleId, wzId: dokument.wzId, allegroDocumentId: dokument.allegroDocumentId })
    expect(dokument).toMatchObject({ orderId, shipmentId: przesylka.id, rezId: resId, saleId: String(fk.faktury[0]?.id), wzId: String(fk.dokumenty[0]?.id), allegroDocumentId: 'pa', pdfSavedAt: expect.any(Date), completedAt: expect.any(Date) })
    const pdf = await pdfFakturyZamowienia(db, orderId, { actorId: 'system:test', secrets, fetch: async () => { throw new Error('PDF ma być zapisany w Kompletorze') } })
    expect(Buffer.from(pdf.bytes).toString()).toMatch(/^%PDF-/)
    expect(fk.faktury).toMatchObject([{ number: pdf.numer, kind: 'receipt', warehouse_document_id: fk.dokumenty[0]?.id, paid: '20.00' }])
    expect(fk.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '2' }] }])
    expect(fk.linki).toEqual([{ id: 'pa', url: `${FAKTUROWNIA}/invoice/testowy.pdf` }])
    expect(fk.dokumentyAllegro).toEqual([])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    const rozchody = await obieg.wydane()
    expect(rozchody).toMatchObject([{ productId: obieg.productId, deltaPhysical: -2 }])

    // po „Wysłane” numer wychodzi raz: Allegro już go ma, więc bez dopisywania drugiego wpisu
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(false)
    await zapisy()
    await zapisy()
    expect(await zapisyNumeru()).toEqual([{ key: przesylka.trackingNumber, state: 'WYSLANE', lastError: null, result: 'JUZ_USTAWIONE' }])
    expect(odczytyNumerow()).toBe(1)
    expect(dopisaneNumery()).toBe(0)

    // problem z drukiem dalej widoczny po „Wysłane”
    expect(await drukPaczki(db, przesylka.id, orderId)).toMatchObject({ id: printId, status: wynikDruku, decyzja: null })
    expect((await sprawyObieguNaZadanie(db)).get(orderId)?.sprawy ?? []).toContainEqual(sprawaDruku)

    // naprawa drukarki: „Ponów wydruk tej etykiety” po sprawdzeniu kolejki, ta sama etykieta bez pobierania u Allegro
    expect(await ponowDrukPaczki({ orderId, shipmentId: przesylka.id, stationId: druk.id, sprawdzono: true, klucz: randomUUID() })).toBeNull()
    const zlecenia = await zleceniaDruku(orderId)
    expect(zlecenia).toHaveLength(2)
    const ponowione = zlecenia[1]!
    identyfikatory.ponowioneId = ponowione.id
    expect(ponowione).toMatchObject({ stationId: druk.id, idempotencyKey: expect.stringMatching(new RegExp(`^${prefiksRecznejEtykiety(przesylka.id)}[a-f0-9-]{36}$`)) })
    expect(await druk.kolejka()).toMatchObject({ zlecenia: [{ id: ponowione.id }] })
    expect(await druk.plik(ponowione.id)).toBe(etykieta)
    expect((await druk.raport(ponowione.id, { wynik: 'OK', drukarka: 'Termiczna testowa' })).ok).toBe(true)
    expect(await drukPaczki(db, przesylka.id, orderId)).toMatchObject({ id: ponowione.id, status: 'OK' })
    expect(((await sprawyObieguNaZadanie(db)).get(orderId)?.sprawy ?? []).some(s => s.rodzaj === 'druk')).toBe(false)

    // bez duplikatów po kolejnych przebiegach: jedno nadanie, jedno pobranie etykiety, jeden dokument, RES zwolniony raz
    expect((await wykonaj()).bledy).toEqual([])
    await zapisy()
    expect(await status()).toBe('WYSLANE')
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
    expect(al.created).toEqual([przesylka.externalRef])
    expect(nadaniaWAllegro()).toBe(1)
    expect(pobraniaEtykiety()).toBe(1)
    expect(dopisaneNumery()).toBe(0)
    expect(await zapisyNumeru()).toHaveLength(1)
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
    expect(fk.faktury).toHaveLength(1)
    expect(fk.linki).toHaveLength(1)
    expect(fk.wysylki).toBe(1)
    expect(await db.fakturowniaDokument.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: dokument.id }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(await obieg.wydane()).toEqual(rozchody)
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, orderBy: { createdAt: 'asc' }, select: { id: true, status: true } }))
      .toEqual([{ id: printId, status: wynikDruku }, { id: ponowione.id, status: 'OK' }])
    expect(await druk.kolejka()).toEqual({ zlecenia: [] })
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 8, reserved: 0 })
    await expectInvariants(db)
    zapiszWynikProby('Allegro PA – awaria drukarki', 'zaliczony', { ...identyfikatory, stockMovementId: rozchody[0]!.id })
  }, 60_000)

  // Plan 1.1 (luka nr 1): Allegro InPost przez konto ShipX ze stawkami Allegro (ścieżka pilotażowa; Allegro DPD idzie przez
  // Wysyłam z Allegro, Woo przez Base Courier). Jedno zamówienie od importu przez ZK, RES, stanowisko, nadanie ShipX z drukiem
  // przy pierwszym kliknięciu, PA, WZ i PDF do „Wysłane”. Numer przesyłki trafia do Allegro (carrierId INPOST) dopiero po
  // zamkniętym dokumencie. Bez zapytań do Wysyłam z Allegro i Base Courier, bez duplikatów po ponownych etapach.
  it('Allegro InPost ShipX PA: nadanie ShipX ze stanowiska, druk po pierwszym kliknięciu, PA, WZ, PDF, „Wysłane”, numer do Allegro po dokumencie', async () => {
    const identyfikatory: Record<string, string | null> = { externalId: AL_ID }
    onTestFailed(() => zapiszWynikProby('Allegro InPost ShipX PA', 'błąd', identyfikatory))
    const obieg = await uruchom('Allegro InPost ShipX PA')
    const { orderId, status, wykonaj, paczka, fk, al, shipx, bc } = obieg
    identyfikatory.orderId = orderId
    // numer nadania do Allegro w trybie pracy (jak w „Allegro PA – awaria drukarki”)
    await db.channelConfig.updateMany({ where: ACC.ALLEGRO, data: { trackingMode: 'PRACA' } })
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    identyfikatory.pakowanieId = await spakuj(obieg)

    // liczniki zapytań: ShipX (nadanie, etykieta), Wysyłam z Allegro (żadnych), numery w zamówieniu Allegro
    const nadaniaShipx = () => shipx.calls.filter(c => c.method === 'POST' && c.path === `/v1/organizations/${INPOST_ORG}/shipments`).length
    const pobraniaEtykiety = () => shipx.calls.filter(c => c.method === 'GET' && /^\/v1\/shipments\/[^/]+\/label$/.test(c.path)).length
    const zapytaniaWysylamZAllegro = () => al.requests.filter(r => r.includes(' /shipment-management/'))
    const odczytyNumerow = () => al.requests.filter(r => r === `GET /order/checkout-forms/${AL_ID}/shipments`).length
    const dopisaneNumery = () => al.requests.filter(r => r === `POST /order/checkout-forms/${AL_ID}/shipments`).length

    // nadanie ShipX ze stanowiska: przesyłka z numerem, etykieta pobrana, zlecenie druku przy pierwszym kliknięciu
    const druk = await przygotujDruk()
    const nadanie = await nadaj(orderId, druk.id)
    expect(nadanie).toMatchObject({ blad: null, druk: { id: expect.any(String) } })
    const printId = nadanie.druk!.id
    const przesylka = await paczka()
    Object.assign(identyfikatory, { shipmentId: przesylka.id, numerNadania: przesylka.trackingNumber, operatorPrzesylkiId: przesylka.externalRef, printId })
    expect(przesylka).toMatchObject({ state: 'UTWORZONA', carrier: 'PACZKOMATY', adapterKey: 'inpost.shipx.zapis.v1', trackingNumber: expect.any(String), externalRef: expect.any(String), labelFormat: 'PDF', labelFetchedAt: expect.any(Date), labelError: null })
    // usługa ShipX ze stawkami Allegro, maskowany e-mail transakcji i paczkomat z formularza Allegro, bez pobrania
    expect(shipx.shipments).toMatchObject([{ id: Number(przesylka.externalRef), body: { service: 'inpost_locker_allegro', receiver: { email: EMAIL_ALLEGRO_SHIPX }, custom_attributes: { target_point: PUNKT_ALLEGRO_SHIPX } } }])
    expect(shipx.shipments[0]!.body).not.toHaveProperty('cod')
    expect(await zleceniaDruku(orderId)).toEqual([{ id: printId, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
    expect(nadaniaShipx()).toBe(1)
    expect(pobraniaEtykiety()).toBe(1)
    // kolejne kliknięcia: ta sama przesyłka i to samo zlecenie, bez drugiego nadania i pobrania etykiety
    expect(await nadaj(orderId, druk.id)).toMatchObject({ blad: null, druk: { id: printId } })
    expect((await nadaj(orderId, druk.id)).druk?.id).toBe(printId)
    expect(await zleceniaDruku(orderId)).toEqual([{ id: printId, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
    expect(nadaniaShipx()).toBe(1)
    expect(pobraniaEtykiety()).toBe(1)
    // ani Wysyłam z Allegro, ani Base Courier
    expect(zapytaniaWysylamZAllegro()).toEqual([])
    expect(al.created).toEqual([])
    expect(bc.calls).toEqual([])
    expect(await druk.kolejka()).toMatchObject({ zlecenia: [{ id: printId }] })
    expect(await druk.plik(printId)).toBe('%PDF-1.4 etykieta fikcyjna')
    expect((await druk.raport(printId, { wynik: 'OK', drukarka: 'Termiczna testowa' })).ok).toBe(true)

    // numer do Allegro czeka na dokument: przebieg zapisów kanału odkłada go bez pytania Allegro
    let minuty = 0
    const zapisy = () => przebiegZapisuKanalow(db, { registry, secrets, fetch: obieg.transport.fetch, http, now: new Date(Date.now() + (minuty += 3) * 60_000) })
    const zapisyNumeru = () => db.channelWrite.findMany({ where: { orderId, kind: 'NADANIE' }, select: { key: true, state: true, lastError: true, result: true } })
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(true)
    await zapisy()
    expect(await zapisyNumeru()).toEqual([{ key: przesylka.trackingNumber, state: 'OCZEKUJE', lastError: NADANIE_CZEKA_NA_DOKUMENT, result: null }])
    expect(odczytyNumerow()).toBe(0)
    expect(dopisaneNumery()).toBe(0)

    // sprzedaż w pierwszym przebiegu po nadaniu: PA i WZ (atrapa gubi odpowiedź po zapisaniu linku do PA), numer dalej czeka
    expect((await wykonaj()).bledy.length).toBeGreaterThan(0)
    expect(await status()).toBe('SPAKOWANE')
    expect(fk.faktury).toMatchObject([{ kind: 'receipt' }])
    expect(fk.linki).toHaveLength(1)
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(true)
    await zapisy()
    expect(await zapisyNumeru()).toEqual([{ key: przesylka.trackingNumber, state: 'OCZEKUJE', lastError: NADANIE_CZEKA_NA_DOKUMENT, result: null }])
    expect(odczytyNumerow()).toBe(0)
    expect(dopisaneNumery()).toBe(0)

    // ponowienie przekazania linku: dokument zamknięty, PDF w Kompletorze, „Wysłane”
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    const dokument = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    Object.assign(identyfikatory, { saleId: dokument.saleId, wzId: dokument.wzId, allegroDocumentId: dokument.allegroDocumentId })
    expect(dokument).toMatchObject({ orderId, shipmentId: przesylka.id, rezId: resId, saleId: String(fk.faktury[0]?.id), wzId: String(fk.dokumenty[0]?.id), allegroDocumentId: 'pa', pdfSavedAt: expect.any(Date), completedAt: expect.any(Date) })
    const pdf = await pdfFakturyZamowienia(db, orderId, { actorId: 'system:test', secrets, fetch: async () => { throw new Error('PDF ma być zapisany w Kompletorze') } })
    expect(Buffer.from(pdf.bytes).toString()).toMatch(/^%PDF-/)
    expect(fk.faktury).toMatchObject([{ number: pdf.numer, kind: 'receipt', warehouse_document_id: fk.dokumenty[0]?.id, paid: '20.00' }])
    expect(fk.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '2' }] }])
    expect(fk.linki).toEqual([{ id: 'pa', url: `${FAKTUROWNIA}/invoice/testowy.pdf` }])
    expect(fk.dokumentyAllegro).toEqual([])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    const rozchody = await obieg.wydane()
    expect(rozchody).toMatchObject([{ productId: obieg.productId, deltaPhysical: -2 }])

    // po „Wysłane” numer ShipX trafia do zamówienia Allegro raz, jako przesyłka InPost (Allegro nie dopisuje go samo)
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(false)
    await zapisy()
    await zapisy()
    expect(await zapisyNumeru()).toEqual([{ key: przesylka.trackingNumber, state: 'WYSLANE', lastError: null, result: expect.stringMatching(/^sh-/) }])
    expect(al.orderShipments.get(AL_ID)).toEqual([{ id: expect.any(String), waybill: przesylka.trackingNumber, carrierId: 'INPOST' }])
    expect(odczytyNumerow()).toBe(1)
    expect(dopisaneNumery()).toBe(1)

    // bez duplikatów po kolejnych przebiegach: jedno nadanie ShipX, jedno pobranie etykiety, jeden dokument, RES zwolniony raz
    expect((await wykonaj()).bledy).toEqual([])
    await zapisy()
    expect(await status()).toBe('WYSLANE')
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
    expect(shipx.shipments.map(s => String(s.id))).toEqual([przesylka.externalRef])
    expect(nadaniaShipx()).toBe(1)
    expect(pobraniaEtykiety()).toBe(1)
    expect(zapytaniaWysylamZAllegro()).toEqual([])
    expect(al.created).toEqual([])
    expect(bc.calls).toEqual([])
    expect(dopisaneNumery()).toBe(1)
    expect(await zapisyNumeru()).toHaveLength(1)
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
    expect(fk.faktury).toHaveLength(1)
    expect(fk.linki).toHaveLength(1)
    expect(fk.wysylki).toBe(1)
    expect(await db.fakturowniaDokument.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: dokument.id }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(await obieg.wydane()).toEqual(rozchody)
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, select: { id: true, status: true } })).toEqual([{ id: printId, status: 'OK' }])
    expect(await druk.kolejka()).toEqual({ zlecenia: [] })
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 8, reserved: 0 })
    await expectInvariants(db)
    zapiszWynikProby('Allegro InPost ShipX PA', 'zaliczony', { ...identyfikatory, stockMovementId: rozchody[0]!.id })
  }, 60_000)

  // Plan 1.1 (luka nr 1, pobranie): Allegro „Paczkomaty InPost pobranie” (`CASH_ON_DELIVERY`, bez wpłaty, płatna dostawa) przez
  // konto ShipX ze stawkami Allegro. Ten sam obieg co „Allegro InPost ShipX PA”, ale nadanie z pobraniem: kwota = totalToPay
  // z dostawą, w PLN, po sprawdzeniu, że paczkomat przyjmuje pobranie. Pierwsze kliknięcie od razu tworzy przesyłkę i
  // zleca druk: przy profilu paczki ShipX i usłudze paczkomatowej `pobranie_punkt` ma poziom INFO
  // (lib/wysylka/podglad.ts), więc nadanie przyjmuje go bez pytania (lib/wysylka/nadanie.ts). Paczkomat sprawdza
  // adapter (`GET /v1/points/{punkt}`, `payment_available`) przed utworzeniem przesyłki (lib/adaptery/inpost-zapis.ts).
  // Tryb NADANIE_BEZ_BLOKAD nie ma tu wpływu: vitest.config.mts ustawia go na 0. PA nieopłacony (paid 0.00,
  // „Opłata za pobraniem”, bez daty wpłaty), z pozycją dostawy. Numer do Allegro raz po zamkniętym dokumencie, RES zwolniony
  // raz, bez zapytań do Wysyłam z Allegro i Base Courier, bez duplikatów.
  it('Allegro InPost ShipX COD: nadanie ShipX z pobraniem ze stanowiska, druk przy nadaniu, nieopłacony PA, WZ, PDF, „Wysłane”, numer do Allegro po dokumencie', async () => {
    const scenariusz = 'Allegro InPost ShipX COD'
    const identyfikatory: Record<string, string | null> = { externalId: AL_ID }
    onTestFailed(() => zapiszWynikProby(scenariusz, 'błąd', identyfikatory))
    const obieg = await uruchom(scenariusz)
    const { orderId, status, wykonaj, paczka, fk, al, shipx, bc } = obieg
    identyfikatory.orderId = orderId
    const pobranie = POBRANIE_ALLEGRO_COD
    // import: pobranie bez wpłaty, kwota z dostawą
    const zamowienie = await db.order.findUniqueOrThrow({ where: { id: orderId } })
    expect(zamowienie).toMatchObject({ paymentState: 'COD', currency: 'PLN', deliveryMethod: 'Allegro Paczkomaty InPost pobranie' })
    expect(Number(zamowienie.totalGross)).toBe(pobranie)
    expect(Number(zamowienie.shippingCostGross)).toBe(DOSTAWA_ALLEGRO_COD)
    await db.channelConfig.updateMany({ where: ACC.ALLEGRO, data: { trackingMode: 'PRACA' } })
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    identyfikatory.pakowanieId = await spakuj(obieg)

    const nadaniaShipx = () => shipx.calls.filter(c => c.method === 'POST' && c.path === `/v1/organizations/${INPOST_ORG}/shipments`).length
    const pobraniaEtykiety = () => shipx.calls.filter(c => c.method === 'GET' && /^\/v1\/shipments\/[^/]+\/label$/.test(c.path)).length
    const sprawdzeniaPunktu = () => shipx.calls.filter(c => c.method === 'GET' && c.path === `/v1/points/${PUNKT_ALLEGRO_SHIPX}`).length
    const zapytaniaWysylamZAllegro = () => al.requests.filter(r => r.includes(' /shipment-management/'))
    const odczytyNumerow = () => al.requests.filter(r => r === `GET /order/checkout-forms/${AL_ID}/shipments`).length
    const dopisaneNumery = () => al.requests.filter(r => r === `POST /order/checkout-forms/${AL_ID}/shipments`).length

    // jedno kliknięcie bez potwierdzeń: `pobranie_punkt` to przy profilu ShipX informacja (punkt sprawdza nadanie), nie
    // ostrzeżenie do potwierdzenia. Przesyłka ShipX z pobraniem, etykieta pobrana i zlecenie druku przy tym kliknięciu
    const druk = await przygotujDruk()
    expect(await db.shipment.count({ where: { orderId } })).toBe(0)
    expect(sprawdzeniaPunktu()).toBe(0)
    const nadanie = await utworzPrzesylkeAkcja(orderId, 'profil_test', [], druk.id)
    expect(nadanie).toMatchObject({ blad: null, druk: { id: expect.any(String) } })
    expect(nadanie.doPotwierdzenia ?? []).toEqual([])
    const printId = nadanie.druk!.id
    const przesylka = await paczka()
    Object.assign(identyfikatory, { shipmentId: przesylka.id, numerNadania: przesylka.trackingNumber, operatorPrzesylkiId: przesylka.externalRef, printId })
    expect(przesylka).toMatchObject({ state: 'UTWORZONA', carrier: 'PACZKOMATY', adapterKey: 'inpost.shipx.zapis.v1', trackingNumber: expect.any(String), externalRef: expect.any(String), labelFormat: 'PDF', labelFetchedAt: expect.any(Date), labelError: null })
    expect(Number(przesylka.codAmount)).toBe(pobranie)
    // usługa ShipX ze stawkami Allegro, maskowany e-mail, paczkomat z formularza i pobranie = totalToPay z dostawą w PLN
    expect(shipx.shipments).toMatchObject([{ id: Number(przesylka.externalRef), body: { service: 'inpost_locker_allegro', receiver: { email: EMAIL_ALLEGRO_SHIPX }, custom_attributes: { target_point: PUNKT_ALLEGRO_SHIPX }, cod: { amount: pobranie, currency: 'PLN' } } }])
    // paczkomat sprawdzony (`payment_available`) raz, przed utworzeniem przesyłki z pobraniem
    expect(sprawdzeniaPunktu()).toBe(1)
    const kolejnoscShipx = shipx.calls.map(c => `${c.method} ${c.path}`)
    expect(kolejnoscShipx.indexOf(`GET /v1/points/${PUNKT_ALLEGRO_SHIPX}`)).toBeLessThan(kolejnoscShipx.indexOf(`POST /v1/organizations/${INPOST_ORG}/shipments`))
    expect(kolejnoscShipx.indexOf(`GET /v1/points/${PUNKT_ALLEGRO_SHIPX}`)).toBeGreaterThanOrEqual(0)
    expect(await zleceniaDruku(orderId)).toEqual([{ id: printId, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
    expect(nadaniaShipx()).toBe(1)
    expect(pobraniaEtykiety()).toBe(1)
    // kolejne kliknięcia: ta sama przesyłka i to samo zlecenie, bez drugiego nadania, sprawdzenia punktu i pobrania etykiety
    expect(await nadaj(orderId, druk.id)).toMatchObject({ blad: null, druk: { id: printId } })
    expect((await nadaj(orderId, druk.id)).druk?.id).toBe(printId)
    expect(await zleceniaDruku(orderId)).toEqual([{ id: printId, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
    expect(nadaniaShipx()).toBe(1)
    expect(pobraniaEtykiety()).toBe(1)
    expect(sprawdzeniaPunktu()).toBe(1)
    expect(zapytaniaWysylamZAllegro()).toEqual([])
    expect(al.created).toEqual([])
    expect(bc.calls).toEqual([])
    expect(await druk.kolejka()).toMatchObject({ zlecenia: [{ id: printId }] })
    expect(await druk.plik(printId)).toBe('%PDF-1.4 etykieta fikcyjna')
    expect((await druk.raport(printId, { wynik: 'OK', drukarka: 'Termiczna testowa' })).ok).toBe(true)

    // numer do Allegro czeka na dokument
    let minuty = 0
    const zapisy = () => przebiegZapisuKanalow(db, { registry, secrets, fetch: obieg.transport.fetch, http, now: new Date(Date.now() + (minuty += 3) * 60_000) })
    const zapisyNumeru = () => db.channelWrite.findMany({ where: { orderId, kind: 'NADANIE' }, select: { key: true, state: true, lastError: true, result: true } })
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(true)
    await zapisy()
    expect(await zapisyNumeru()).toEqual([{ key: przesylka.trackingNumber, state: 'OCZEKUJE', lastError: NADANIE_CZEKA_NA_DOKUMENT, result: null }])
    expect(odczytyNumerow()).toBe(0)
    expect(dopisaneNumery()).toBe(0)

    // sprzedaż: PA i WZ (atrapa gubi odpowiedź po zapisaniu linku do PA), numer dalej czeka
    expect((await wykonaj()).bledy.length).toBeGreaterThan(0)
    expect(await status()).toBe('SPAKOWANE')
    expect(fk.faktury).toMatchObject([{ kind: 'receipt' }])
    expect(fk.linki).toHaveLength(1)
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(true)
    await zapisy()
    expect(await zapisyNumeru()).toEqual([{ key: przesylka.trackingNumber, state: 'OCZEKUJE', lastError: NADANIE_CZEKA_NA_DOKUMENT, result: null }])
    expect(dopisaneNumery()).toBe(0)

    // ponowienie przekazania linku: dokument zamknięty, PDF w Kompletorze, „Wysłane”
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    const dokument = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    Object.assign(identyfikatory, { saleId: dokument.saleId, wzId: dokument.wzId, allegroDocumentId: dokument.allegroDocumentId })
    expect(dokument).toMatchObject({ orderId, shipmentId: przesylka.id, rezId: resId, saleId: String(fk.faktury[0]?.id), wzId: String(fk.dokumenty[0]?.id), allegroDocumentId: 'pa', pdfSavedAt: expect.any(Date), completedAt: expect.any(Date) })
    const pdf = await pdfFakturyZamowienia(db, orderId, { actorId: 'system:test', secrets, fetch: async () => { throw new Error('PDF ma być zapisany w Kompletorze') } })
    expect(Buffer.from(pdf.bytes).toString()).toMatch(/^%PDF-/)
    // PA za pobraniem: bez wpłaty i daty wpłaty, płatność „Opłata za pobraniem”, towar i dostawa w kwocie pobrania
    expect(fk.faktury).toMatchObject([{
      number: pdf.numer, kind: 'receipt', warehouse_document_id: fk.dokumenty[0]?.id, paid: '0.00', status: 'issued',
      payment_type: 'Opłata za pobraniem', payment_to_kind: 'off', price_gross: pobranie.toFixed(2),
      positions: [{ product_id: 101, quantity: '2' }, { product_id: KARTA_DOSTAWY.id, quantity: '1', total_price_gross: DOSTAWA_ALLEGRO_COD.toFixed(2) }],
    }])
    expect(fk.faktury[0]).not.toHaveProperty('paid_date')
    expect(fk.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '2' }] }])
    expect(fk.linki).toEqual([{ id: 'pa', url: `${FAKTUROWNIA}/invoice/testowy.pdf` }])
    expect(fk.dokumentyAllegro).toEqual([])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    const rozchody = await obieg.wydane()
    expect(rozchody).toMatchObject([{ productId: obieg.productId, deltaPhysical: -2 }])

    // po „Wysłane” numer ShipX trafia do zamówienia Allegro raz, jako przesyłka InPost
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(false)
    await zapisy()
    await zapisy()
    expect(await zapisyNumeru()).toEqual([{ key: przesylka.trackingNumber, state: 'WYSLANE', lastError: null, result: expect.stringMatching(/^sh-/) }])
    expect(al.orderShipments.get(AL_ID)).toEqual([{ id: expect.any(String), waybill: przesylka.trackingNumber, carrierId: 'INPOST' }])
    expect(odczytyNumerow()).toBe(1)
    expect(dopisaneNumery()).toBe(1)

    // bez duplikatów po kolejnych przebiegach
    expect((await wykonaj()).bledy).toEqual([])
    await zapisy()
    expect(await status()).toBe('WYSLANE')
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
    expect(shipx.shipments.map(s => String(s.id))).toEqual([przesylka.externalRef])
    expect(nadaniaShipx()).toBe(1)
    expect(pobraniaEtykiety()).toBe(1)
    expect(zapytaniaWysylamZAllegro()).toEqual([])
    expect(al.created).toEqual([])
    expect(bc.calls).toEqual([])
    expect(dopisaneNumery()).toBe(1)
    expect(await zapisyNumeru()).toHaveLength(1)
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
    expect(fk.faktury).toHaveLength(1)
    expect(fk.linki).toHaveLength(1)
    expect(fk.wysylki).toBe(1)
    expect(await db.fakturowniaDokument.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: dokument.id }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(await obieg.wydane()).toEqual(rozchody)
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, select: { id: true, status: true } })).toEqual([{ id: printId, status: 'OK' }])
    expect(await druk.kolejka()).toEqual({ zlecenia: [] })
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 8, reserved: 0 })
    await expectInvariants(db)
    zapiszWynikProby(scenariusz, 'zaliczony', { ...identyfikatory, stockMovementId: rozchody[0]!.id })
  }, 60_000)

  // Plan 1.1 (pobranie Allegro przez Wysyłam z Allegro): zamówienie Allegro za pobraniem (`CASH_ON_DELIVERY`, bez wpłaty,
  // płatna dostawa) metodą spoza reguł ShipX, więc nadanie idzie przez Wysyłam z Allegro (`allegro.wysylam.zapis.v1`).
  // Pierwsze kliknięcie od razu tworzy przesyłkę i zleca druk: przy profilu paczki i module Wysyłam z Allegro
  // `pobranie_konto` ma poziom INFO (lib/wysylka/podglad.ts), a INFO nadanie przyjmuje bez pytania (lib/wysylka/nadanie.ts).
  // Kwotę, walutę, limit pobrania i rachunek sprawdza adapter na propozycji Allegro przed komendą
  // (lib/adaptery/allegro-wysylam-zapis.ts, lib/wysylka/zlecenie-allegro.ts): `cashOnDelivery` = totalToPay z dostawą w PLN,
  // IBAN z `kontoPobran`, właściciel z `wlascicielPobran`. PA nieopłacony z pozycją dostawy, WZ, PDF, „Wysłane”. Numer
  // Wysyłam z Allegro Allegro dopisuje samo: Kompletor po zamkniętym dokumencie tylko go sprawdza (raz, bez drugiego wpisu).
  // RES zwolniony raz, zero zapytań do ShipX i Base Courier, bez duplikatów.
  it('Allegro Wysyłam COD: nadanie Wysyłam z Allegro z pobraniem ze stanowiska, druk przy nadaniu, nieopłacony PA, WZ, PDF, „Wysłane”, numer po dokumencie', async () => {
    const scenariusz = 'Allegro Wysyłam COD'
    const identyfikatory: Record<string, string | null> = { externalId: AL_ID }
    onTestFailed(() => zapiszWynikProby(scenariusz, 'błąd', identyfikatory))
    const obieg = await uruchom(scenariusz)
    const { orderId, status, wykonaj, paczka, fk, al, shipx, bc } = obieg
    identyfikatory.orderId = orderId
    const pobranie = POBRANIE_ALLEGRO_COD
    // import: pobranie bez wpłaty, kwota z dostawą, przewoźnik Wysyłam z Allegro (nie ShipX)
    const zamowienie = await db.order.findUniqueOrThrow({ where: { id: orderId } })
    expect(zamowienie).toMatchObject({ paymentState: 'COD', currency: 'PLN', deliveryMethod: METODA_WYSYLAM_COD, carrier: 'ALLEGRO', shippingModule: 'WYSYLAM_Z_ALLEGRO' })
    expect(Number(zamowienie.totalGross)).toBe(pobranie)
    expect(Number(zamowienie.shippingCostGross)).toBe(DOSTAWA_ALLEGRO_COD)
    await db.channelConfig.updateMany({ where: ACC.ALLEGRO, data: { trackingMode: 'PRACA' } })
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    identyfikatory.pakowanieId = await spakuj(obieg)

    const nadaniaWAllegro = () => al.requests.filter(r => r === 'POST /shipment-management/shipments/create-commands').length
    const pobraniaEtykiety = () => al.requests.filter(r => r.endsWith(' /shipment-management/label')).length
    const odczytyNumerow = () => al.requests.filter(r => r === `GET /order/checkout-forms/${AL_ID}/shipments`).length
    const dopisaneNumery = () => al.requests.filter(r => r === `POST /order/checkout-forms/${AL_ID}/shipments`).length

    // jedno kliknięcie bez potwierdzeń: `pobranie_konto` przy profilu Wysyłam z Allegro to informacja (kwotę i rachunek
    // sprawdza adapter na propozycji Allegro), nie ostrzeżenie do potwierdzenia
    const druk = await przygotujDruk()
    expect(await db.shipment.count({ where: { orderId } })).toBe(0)
    expect(nadaniaWAllegro()).toBe(0)
    const nadanie = await utworzPrzesylkeAkcja(orderId, 'profil_test', [], druk.id)
    expect(nadanie).toMatchObject({ blad: null, druk: { id: expect.any(String) } })
    expect(nadanie.doPotwierdzenia ?? []).toEqual([])
    const printId = nadanie.druk!.id
    const przesylka = await paczka()
    Object.assign(identyfikatory, { shipmentId: przesylka.id, numerNadania: przesylka.trackingNumber, operatorPrzesylkiId: przesylka.externalRef, printId })
    expect(przesylka).toMatchObject({ state: 'UTWORZONA', carrier: 'ALLEGRO', adapterKey: 'allegro.wysylam.zapis.v1', trackingNumber: expect.any(String), externalRef: expect.any(String), labelFormat: 'PDF', labelFetchedAt: expect.any(Date), labelError: null })
    expect(Number(przesylka.codAmount)).toBe(pobranie)
    expect(al.created).toEqual([przesylka.externalRef])
    // komenda Wysyłam z Allegro: pobranie = totalToPay z dostawą w PLN, rachunek z `kontoPobran`, właściciel z
    // `wlascicielPobran` (ustawienie wygrywa z nazwą z propozycji), punkt z formularza; bez ubezpieczenia (brak limitu umowy)
    const komendy = [...al.createCommands.values()]
    expect(komendy).toHaveLength(1)
    expect(komendy[0]!.input).toMatchObject({
      cashOnDelivery: { amount: pobranie.toFixed(2), currency: 'PLN', ownerName: WLASCICIEL_POBRAN_ALLEGRO, iban: KONTO_POBRAN_ALLEGRO },
      receiver: { point: 'WAW01A' }, labelFormat: 'PDF',
    })
    expect(komendy[0]!.input).not.toHaveProperty('insurance')
    expect(nadaniaWAllegro()).toBe(1)
    expect(pobraniaEtykiety()).toBe(1)
    expect(await zleceniaDruku(orderId)).toEqual([{ id: printId, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
    // kolejne kliknięcia: ta sama przesyłka i to samo zlecenie, bez drugiej komendy i pobrania etykiety
    expect(await nadaj(orderId, druk.id)).toMatchObject({ blad: null, druk: { id: printId } })
    expect((await nadaj(orderId, druk.id)).druk?.id).toBe(printId)
    expect(await zleceniaDruku(orderId)).toEqual([{ id: printId, stationId: druk.id, idempotencyKey: kluczAutomatycznejEtykiety(przesylka.id) }])
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
    expect(nadaniaWAllegro()).toBe(1)
    expect(pobraniaEtykiety()).toBe(1)
    expect(al.created).toEqual([przesylka.externalRef])
    // ani ShipX, ani Base Courier
    expect(shipx.calls).toEqual([])
    expect(bc.calls).toEqual([])
    expect(await druk.kolejka()).toMatchObject({ zlecenia: [{ id: printId }] })
    expect(await druk.plik(printId)).toBe('%PDF-1.4 atrapa etykiety')
    expect((await druk.raport(printId, { wynik: 'OK', drukarka: 'Termiczna testowa' })).ok).toBe(true)
    // Allegro samo dopisuje numer Wysyłam z Allegro do zamówienia (jak w „Allegro PA – awaria drukarki”)
    al.orderShipments.set(AL_ID, [{ id: 'sh-wza', waybill: przesylka.trackingNumber!, carrierId: 'ALLEGRO' }])

    // numer do Allegro czeka na dokument: przebieg zapisów kanału odkłada go bez pytania Allegro
    let minuty = 0
    const zapisy = () => przebiegZapisuKanalow(db, { registry, secrets, fetch: obieg.transport.fetch, http, now: new Date(Date.now() + (minuty += 3) * 60_000) })
    const zapisyNumeru = () => db.channelWrite.findMany({ where: { orderId, kind: 'NADANIE' }, select: { key: true, state: true, lastError: true, result: true } })
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(true)
    await zapisy()
    expect(await zapisyNumeru()).toEqual([{ key: przesylka.trackingNumber, state: 'OCZEKUJE', lastError: NADANIE_CZEKA_NA_DOKUMENT, result: null }])
    expect(odczytyNumerow()).toBe(0)
    expect(dopisaneNumery()).toBe(0)

    // sprzedaż: PA i WZ (atrapa gubi odpowiedź po zapisaniu linku do PA), numer dalej czeka
    expect((await wykonaj()).bledy.length).toBeGreaterThan(0)
    expect(await status()).toBe('SPAKOWANE')
    expect(fk.faktury).toMatchObject([{ kind: 'receipt' }])
    expect(fk.linki).toHaveLength(1)
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(true)
    await zapisy()
    expect(await zapisyNumeru()).toEqual([{ key: przesylka.trackingNumber, state: 'OCZEKUJE', lastError: NADANIE_CZEKA_NA_DOKUMENT, result: null }])
    expect(odczytyNumerow()).toBe(0)
    expect(dopisaneNumery()).toBe(0)

    // ponowienie przekazania linku: dokument zamknięty, PDF w Kompletorze, „Wysłane”
    expect((await wykonaj()).bledy).toEqual([])
    expect(await status()).toBe('WYSLANE')
    const dokument = await db.fakturowniaDokument.findFirstOrThrow({ where: { orderId } })
    Object.assign(identyfikatory, { saleId: dokument.saleId, wzId: dokument.wzId, allegroDocumentId: dokument.allegroDocumentId })
    expect(dokument).toMatchObject({ orderId, shipmentId: przesylka.id, rezId: resId, saleId: String(fk.faktury[0]?.id), wzId: String(fk.dokumenty[0]?.id), allegroDocumentId: 'pa', pdfSavedAt: expect.any(Date), completedAt: expect.any(Date) })
    const pdf = await pdfFakturyZamowienia(db, orderId, { actorId: 'system:test', secrets, fetch: async () => { throw new Error('PDF ma być zapisany w Kompletorze') } })
    expect(Buffer.from(pdf.bytes).toString()).toMatch(/^%PDF-/)
    // PA za pobraniem: bez wpłaty i daty wpłaty, płatność „Opłata za pobraniem”, towar i dostawa w kwocie pobrania
    expect(fk.faktury).toMatchObject([{
      number: pdf.numer, kind: 'receipt', warehouse_document_id: fk.dokumenty[0]?.id, paid: '0.00', status: 'issued',
      payment_type: 'Opłata za pobraniem', payment_to_kind: 'off', price_gross: pobranie.toFixed(2),
      positions: [{ product_id: 101, quantity: '2' }, { product_id: KARTA_DOSTAWY.id, quantity: '1', total_price_gross: DOSTAWA_ALLEGRO_COD.toFixed(2) }],
    }])
    expect(fk.faktury[0]).not.toHaveProperty('paid_date')
    expect(fk.dokumenty).toMatchObject([{ kind: 'wz', warehouse_actions: [{ product_id: 101, quantity: '2' }] }])
    expect(fk.linki).toEqual([{ id: 'pa', url: `${FAKTUROWNIA}/invoice/testowy.pdf` }])
    expect(fk.dokumentyAllegro).toEqual([])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    const rozchody = await obieg.wydane()
    expect(rozchody).toMatchObject([{ productId: obieg.productId, deltaPhysical: -2 }])

    // po „Wysłane” numer wychodzi raz: Allegro już go ma (Wysyłam z Allegro), więc bez dopisywania drugiego wpisu
    expect(await nadanieCzekaNaDokument(db, orderId)).toBe(false)
    await zapisy()
    await zapisy()
    expect(await zapisyNumeru()).toEqual([{ key: przesylka.trackingNumber, state: 'WYSLANE', lastError: null, result: 'JUZ_USTAWIONE' }])
    expect(al.orderShipments.get(AL_ID)).toEqual([{ id: 'sh-wza', waybill: przesylka.trackingNumber, carrierId: 'ALLEGRO' }])
    expect(odczytyNumerow()).toBe(1)
    expect(dopisaneNumery()).toBe(0)

    // bez duplikatów po kolejnych przebiegach: jedna komenda, jedno pobranie etykiety, jeden dokument, RES zwolniony raz
    expect((await wykonaj()).bledy).toEqual([])
    await zapisy()
    expect(await status()).toBe('WYSLANE')
    expect(await db.shipment.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: przesylka.id }])
    expect(al.created).toEqual([przesylka.externalRef])
    expect(al.createCommands.size).toBe(1)
    expect(nadaniaWAllegro()).toBe(1)
    expect(pobraniaEtykiety()).toBe(1)
    expect(shipx.calls).toEqual([])
    expect(bc.calls).toEqual([])
    expect(odczytyNumerow()).toBe(1)
    expect(dopisaneNumery()).toBe(0)
    expect(await zapisyNumeru()).toHaveLength(1)
    expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json', '/invoices.json', '/warehouse_documents.json'])
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
    expect(fk.faktury).toHaveLength(1)
    expect(fk.linki).toHaveLength(1)
    expect(fk.wysylki).toBe(1)
    expect(await db.fakturowniaDokument.findMany({ where: { orderId }, select: { id: true } })).toEqual([{ id: dokument.id }])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(await obieg.wydane()).toEqual(rozchody)
    expect(await db.printJob.findMany({ where: { orderIds: { has: orderId } }, select: { id: true, status: true } })).toEqual([{ id: printId, status: 'OK' }])
    expect(await druk.kolejka()).toEqual({ zlecenia: [] })
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 8, reserved: 0 })
    await expectInvariants(db)
    zapiszWynikProby(scenariusz, 'zaliczony', { ...identyfikatory, stockMovementId: rozchody[0]!.id })
  }, 60_000)

  it('anulowanie z Woo przed nadaniem zwalnia ten sam RES i lokalną rezerwację', async () => {
    const identyfikatory: Record<string, string | null> = { externalId: WO_ID }
    onTestFailed(() => zapiszWynikProby('Anulowanie', 'błąd', identyfikatory))
    const obieg = await uruchom('Anulowanie')
    const { orderId, fk, woo, poll } = obieg
    identyfikatory.orderId = orderId
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    woo.order.status = 'cancelled'
    woo.order.date_modified_gmt = minutesLater(4).toISOString()
    expect(await poll(minutesLater(5))).toMatchObject({ zmiany: 1, nowe: 0 })
    expect(await obieg.status()).toBe('ANULOWANE')
    expect((await obieg.wykonaj()).bledy).toEqual([])
    expect((await obieg.wykonaj()).bledy).toEqual([])
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(await stockOf(db, obieg.productId)).toMatchObject({ physical: 10, reserved: 0 })
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
    expect(fk.dokumenty).toHaveLength(0)
    expect(fk.faktury).toHaveLength(0)
    expect(await obieg.wydane()).toEqual([])
    expect(await db.shipment.count({ where: { orderId } })).toBe(0)
    expect(await db.printJob.count({ where: { orderIds: { has: orderId } } })).toBe(0)
    await expectInvariants(db)
    zapiszWynikProby('Anulowanie', 'zaliczony', identyfikatory)
  })

  it('anulowanie Woo PA po spakowaniu, przed nadaniem zwalnia RES bez sprzedaży, druku i zapisu wysyłki', async () => {
    const scenariusz = 'Anulowanie Woo PA po spakowaniu'
    const identyfikatory: Record<string, string | null> = { externalId: WO_ID }
    onTestFailed(() => zapiszWynikProby(scenariusz, 'błąd', identyfikatory))
    await db.orderStatusDef.createMany({ data: [
      { key: 'ZK', name: 'ZK', baseStatus: 'DO_REALIZACJI' },
      { key: 'BLAD', name: 'Błąd', baseStatus: 'DO_REALIZACJI' },
      { key: 'GENEROWANIE_DOKUMENTU', name: 'Generowanie dokumentu', baseStatus: 'SPAKOWANE' },
    ] })
    const obieg = await uruchom('Woo PA')
    const { orderId, productId, fk, woo, shipx, bc, al, poll, wykonaj } = obieg
    identyfikatory.orderId = orderId
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({
      status: 'DO_REALIZACJI', companyStatus: 'ZK', paymentState: 'PAID',
    })
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({
      status: 'DO_REALIZACJI', companyStatus: 'DO_REALIZACJI',
    })
    identyfikatory.pakowanieId = await spakuj(obieg)
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'AKTYWNA' })
    expect(await stockOf(db, productId)).toMatchObject({ physical: 10, reserved: 2 })
    expect(await db.shipment.count({ where: { orderId } })).toBe(0)
    expect(await zleceniaDruku(orderId)).toEqual([])

    // Anulowanie odczytane z Woo przy następnej rewizji zamówienia, już po „Spakowano”.
    woo.order.status = 'cancelled'
    woo.order.date_modified_gmt = minutesLater(4).toISOString()
    expect(await poll(minutesLater(5))).toMatchObject({ zmiany: 1, nowe: 0, doPonowienia: 0, bledyTrwale: 0 })
    expect(await obieg.status()).toBe('ANULOWANE')
    const defs = await db.orderStatusDef.findMany()
    let minuty = 0
    const zapisy = () => przebiegZapisuKanalow(db, { registry, secrets, fetch: obieg.transport.fetch, http, now: new Date(Date.now() + (minuty += 10) * 60_000) })

    // Te same asercje po zwolnieniu RES i po ponownym przebiegu obu zadań workera.
    for (const ponowienie of [false, true]) {
      if (ponowienie) {
        expect(await poll(minutesLater(6))).toMatchObject({ zmiany: 0, nowe: 0, doPonowienia: 0, bledyTrwale: 0 })
      }
      const wynik = await wykonaj()
      expect(wynik.bledy).toEqual([])
      expect(wynik.zwolnienia).toEqual(ponowienie ? {} : { ZWOLNIONA: 1 })
      const zapis = await zapisy()
      expect(zapis).toMatchObject({ nadania: 0, bledy: 0, ponowienia: 0, niejednoznaczne: 0 })
      if (ponowienie) expect(zapis).toMatchObject({ statusy: 0, wyslane: 0, pominiete: 0 })
      const anulowane = await db.order.findUniqueOrThrow({ where: { id: orderId } })
      expect(anulowane).toMatchObject({ status: 'ANULOWANE', cancelReason: 'CANCELLED', pendingAction: null })
      expect(wybierzStatusFirmy(defs, anulowane)?.key).toBe('ANULOWANE')
      expect(await db.orderEvent.count({ where: { orderId, kind: 'ANULOWANE' } })).toBe(1)
      expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA', lastError: null })
      expect(await stockOf(db, productId)).toMatchObject({ physical: 10, reserved: 0 })
      expect(await obieg.wydane()).toEqual([])
      expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
      expect(fk.zadania.filter(x => x.metoda === 'POST').map(x => x.sciezka)).toEqual(['/warehouse_documents.json'])
      expect(fk.zadania.filter(x => /\.pdf(?:\?|$)/.test(x.sciezka))).toEqual([])
      expect(fk.dokumenty).toEqual([])
      expect(fk.faktury).toEqual([])
      expect(await db.fakturowniaDokument.count({ where: { orderId } })).toBe(0)
      expect(await db.invoiceAttempt.count({ where: { orderId } })).toBe(0)
      expect(await db.shipment.count({ where: { orderId } })).toBe(0)
      expect(await zleceniaDruku(orderId)).toEqual([])
      expect(shipx.calls).toEqual([])
      expect(bc.calls).toEqual([])
      expect(al.created).toEqual([])
      expect(await db.channelWrite.count({ where: { orderId, OR: [{ kind: 'NADANIE' }, { channelStatus: 'completed' }] } })).toBe(0)
      expect(woo.notatki).toEqual([])
      expect(woo.zmianyStatusu).toEqual([])
      expect(woo.order.status).toBe('cancelled')
      await expectInvariants(db)
    }
    zapiszWynikProby(scenariusz, 'zaliczony', identyfikatory)
  }, 60_000)

  it.each([
    { etap: 'przed pakowaniem', pakowanie: false },
    { etap: 'po spakowaniu, przed nadaniem', pakowanie: true },
  ])('anulowanie Allegro PA $etap zwalnia RES bez sprzedaży i nadania', async ({ etap, pakowanie }) => {
    const identyfikatory: Record<string, string | null> = { externalId: AL_ID, etap }
    onTestFailed(() => zapiszWynikProby('Anulowanie Allegro PA', 'błąd', identyfikatory))
    // Preset testowy ma status przewoźnika DO_REALIZACJI_ALLEGRO, ale nie statusy obiegu ZK.
    await db.orderStatusDef.createMany({ data: [
      { key: 'ZK', name: 'ZK', baseStatus: 'DO_REALIZACJI' },
      { key: 'BLAD', name: 'Błąd', baseStatus: 'DO_REALIZACJI' },
      { key: 'GENEROWANIE_DOKUMENTU', name: 'Generowanie dokumentu', baseStatus: 'SPAKOWANE' },
    ] })
    const obieg = await uruchom('Allegro PA')
    const { orderId, externalId, productId, al, fk, poll, wykonaj } = obieg
    identyfikatory.orderId = orderId
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({
      status: 'DO_REALIZACJI', companyStatus: 'ZK',
    })
    const resId = await potwierdzRezerwacje(obieg)
    identyfikatory.resId = resId
    // Po poprawnej rezerwacji workflow ustawia status kuriera; w tym presecie
    // jest to ogólne DO_REALIZACJI, nie DO_REALIZACJI_ALLEGRO.
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({
      status: 'DO_REALIZACJI', companyStatus: 'DO_REALIZACJI',
    })
    if (pakowanie) identyfikatory.pakowanieId = await spakuj(obieg)
    expect(await obieg.status()).toBe(pakowanie ? 'SPAKOWANE' : 'DO_REALIZACJI')
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'AKTYWNA' })
    expect(await stockOf(db, productId)).toMatchObject({ physical: 10, reserved: 2 })

    const updatedAt = minutesLater(4).toISOString()
    const form = al.base.forms.get(externalId)!
    al.base.forms.set(externalId, { ...form, status: 'CANCELLED', updatedAt })
    al.base.addEvent(externalId, 'BUYER_CANCELLED', updatedAt)
    expect(await poll(minutesLater(5))).toMatchObject({ zmiany: 1, nowe: 0, doPonowienia: 0, bledyTrwale: 0 })
    expect(await obieg.status()).toBe('ANULOWANE')
    expect((await wykonaj()).bledy).toEqual([])
    expect((await wykonaj()).bledy).toEqual([])

    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({
      status: 'ANULOWANE', cancelReason: 'CANCELLED', pendingAction: null,
    })
    expect(await obieg.rez()).toMatchObject({ docId: resId, stan: 'ZWOLNIONA' })
    expect(fk.zadania.filter(x => x.metoda === 'DELETE')).toEqual([{ metoda: 'DELETE', sciezka: `/warehouse_documents/${resId}.json` }])
    expect(await stockOf(db, productId)).toMatchObject({ physical: 10, reserved: 0 })
    expect(await db.shipment.count({ where: { orderId } })).toBe(0)
    expect(await zleceniaDruku(orderId)).toEqual([])
    expect(await db.fakturowniaDokument.count({ where: { orderId } })).toBe(0)
    expect(await obieg.wydane()).toEqual([])
    expect(fk.dokumenty).toHaveLength(0)
    expect(fk.faktury).toHaveLength(0)
    expect(fk.dokumentyAllegro).toEqual([])
    expect(fk.linki).toEqual([])
    expect(fk.wysylki).toBe(0)
    expect(al.created).toEqual([])
    await expectInvariants(db)
    zapiszWynikProby('Anulowanie Allegro PA', 'zaliczony', identyfikatory)
  }, 60_000)
})
