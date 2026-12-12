import { afterAll, beforeEach, expect, it } from 'vitest'
import { ALLEGRO_SECRETS as S } from '@/lib/adaptery/allegro'
import { defaultRegistry } from '@/lib/adaptery/domyslne'
import { writeAccountSecrets } from '@/lib/adaptery/rotacja-sekretow'
import { atrapaAllegro, EAN_POZA_KATALOGIEM, EAN_W_KATALOGU, KAT_KUBKI, KAT_PRZYPRAWA } from '@/lib/oferty/allegro-atrapa'
import { podgladEdycjiAllegro, sprawdzEdycjeAllegro, zapiszEdycjeAllegro } from '@/lib/oferty/edycja-allegro'
import { przebiegOfert, przebiegPrzygotowania, zlecPrzygotowanieOfert } from '@/lib/oferty/masowo'
import { kluczWiersza, odczytajPublikacje, ponowSprawdzeniePublikacji, publikujZaznaczoneAllegro, zlecPublikacje } from '@/lib/oferty/publikacja-masowa'
import { zaleznosciPrzebieguOfert } from '@/lib/oferty/publikacja-serwer'
import { zapiszWyborAllegro } from '@/lib/oferty/wybor-allegro'
import { obiekt } from '@/lib/pomocniki/json'
import { setSecret } from '@/lib/sekrety'
import { API, AUTH, FAKE_CLIENT_ID, FAKE_CLIENT_SECRET, UA } from './allegro-atrapa'
import { testDb, truncateAll } from './db'
import { product, seedBase } from './rdzen-fixtures'

const db = testDb()
const src = { env: { APP_ENCRYPTION_KEY: 'ae'.repeat(32) }, envFallback: false }
const K1 = 'ALLEGRO.allegro'
const K2 = 'ALLEGRO.inne'
const OPERACJA = 'b1c2d3e4-0000-4000-8000-000000000001'
const oferta = '/sale/product-offers'
const SCOPY = 'allegro:api:sale:offers:read allegro:api:sale:offers:write'

afterAll(() => db.$disconnect())
beforeEach(async () => {
  await truncateAll()
  await seedBase(db)
  for (const id of ['allegro', 'inne']) {
    const konto = { channel: 'ALLEGRO' as const, channelAccountId: id }
    const data = { adapterKey: 'allegro.zapis.v1', config: { apiUrl: API, authUrl: AUTH, userAgent: UA, wystawianieOfertWlaczone: true, cennikDostawId: 'cennik-test' } }
    if (id === 'allegro') await db.channelConfig.updateMany({ where: konto, data })
    else await db.channelConfig.create({ data: { ...konto, name: 'Drugie konto', ...data } })
    await setSecret(db, S.clientId, FAKE_CLIENT_ID, src.env, konto)
    await setSecret(db, S.clientSecret, FAKE_CLIENT_SECRET, src.env, konto)
    await writeAccountSecrets(db, konto, { [S.access]: id, [S.refresh]: `refresh-${id}`, [S.expiresAt]: new Date(Date.now() + 3_600_000).toISOString(), [S.scope]: SCOPY }, src.env)
  }
})

async function produkt(sku: string, ean = EAN_W_KATALOGU) {
  const id = await product(db, sku, 5, { priceGross: 12.5 })
  await db.product.update({ where: { id }, data: { ean, title: 'Kurkuma mielona testowa 100 g', description: '<p>Opis produktu z karty. Kurkuma do przyprawiania dań.</p>' } })
  await db.productImage.create({ data: { productId: id, position: 0, width: 900, height: 900, bytes: 1000, sourceUrl: `https://example.test/zdjecie-${sku}.jpg`, actorId: 'test' } })
  return id
}

function serwerAllegro() {
  const odczyt = atrapaAllegro().get
  const konta = { allegro: new Map<string, Record<string, unknown>>(), inne: new Map<string, Record<string, unknown>>() }
  const zapisy: { konto: string; metoda: string; sciezka: string; body: Record<string, unknown> }[] = []
  let dostepnePoAwarii = false
  let zakonczonoEdycje = false
  const fetch = async (url: string, init?: RequestInit): Promise<Response> => {
    const u = new URL(url)
    const metoda = init?.method ?? 'GET'
    const token = new Headers(init?.headers).get('authorization')?.replace(/^Bearer /, '')
    if (u.origin !== API || (token !== 'allegro' && token !== 'inne')) throw new Error('Zły host lub token testowy')
    const stan = konta[token]
    const sciezka = u.pathname
    if (sciezka === '/sale/offers' && metoda === 'GET') return Response.json({ offers: [...stan.values()].filter(w => (obiekt(w.external).id !== 'UTRATA' || dostepnePoAwarii) && obiekt(w.external).id === u.searchParams.get('external.id')) })
    if (sciezka === oferta && metoda === 'POST') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      zapisy.push({ konto: token, metoda, sciezka, body })
      const sku = obiekt(body.external).id
      const id = sku === 'UTRATA' ? '1002' : '1001'
      stan.set(id, { ...structuredClone(body), id })
      if (sku === 'UTRATA') throw new TypeError('Utrata odpowiedzi po zapisaniu')
      return Response.json({ id }, { status: 201 })
    }
    if (sciezka === `${oferta}/1001/operations/${OPERACJA}` && metoda === 'GET')
      return zakonczonoEdycje ? new Response(null, { status: 303, headers: { Location: `${API}${oferta}/1001` } }) : new Response(null, { status: 202 })
    const id = sciezka.startsWith(`${oferta}/`) ? sciezka.slice(oferta.length + 1) : null
    if (id && metoda === 'GET') return stan.has(id) ? Response.json(stan.get(id)) : new Response(null, { status: 404 })
    if (id && stan.has(id) && metoda === 'PATCH') {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      zapisy.push({ konto: token, metoda, sciezka, body })
      Object.assign(stan.get(id)!, body)
      return new Response(null, { status: 202, headers: { Location: `${API}${oferta}/${id}/operations/${OPERACJA}` } })
    }
    if (metoda !== 'GET') throw new Error(`Nieoczekiwany zapis ${metoda} ${sciezka}`)
    const r = await odczyt(sciezka, [...u.searchParams.entries()])
    return Response.json(r.body, { status: r.status })
  }
  return { konta, zapisy, fetch, pokazPoAwarii: () => { dostepnePoAwarii = true }, zakonczEdycje: () => { zakonczonoEdycje = true } }
}

it('zapisuje wybór kategorii i parametrów per konto oraz publikuje wyłącznie zatwierdzone pozycje, z bezpiecznym wznowieniem', async () => {
  const api = serwerAllegro()
  const deps = { registry: defaultRegistry(), src, fetch: api.fetch, http: { minIntervalMs: 0, retry: { attempts: 1, baseDelayMs: 0 } }, zakresOfertAllegro: async () => true }
  const poprawny = await produkt('GOTOWY')
  const utrata = await produkt('UTRATA')
  const brak = await produkt('BRAK', EAN_POZA_KATALOGIEM)
  expect(await zapiszWyborAllegro(db, brak, K1, { kategoriaId: KAT_KUBKI, parametry: { 220677: '350' } })).toBe(true)
  expect(await zapiszWyborAllegro(db, brak, K2, { kategoriaId: KAT_PRZYPRAWA, parametry: {} })).toBe(true)
  const przebieg = await zlecPrzygotowanieOfert(db, [poprawny, utrata, brak], 'test')
  await przebiegPrzygotowania(db, { przebieg }, zaleznosciPrzebieguOfert(db, deps))
  const raport = (await przebiegOfert(db, przebieg))?.raport
  const brakParametru = raport?.lista.find(w => w.productId === brak && w.klucz === K1)
  expect(brakParametru?.problemy.join(' ')).toContain('Materiał')
  expect(brakParametru?.problemy.join(' ')).not.toContain('Pojemność')
  const wybrane = raport?.gotoweAllegro?.filter(w => w.klucz === K1) ?? []
  expect(wybrane.map(w => w.productId)).toEqual([poprawny, utrata])
  expect(api.zapisy).toEqual([])
  await expect(zlecPublikacje(db, przebieg, [`${brak}|${K1}`], 'test')).rejects.toThrow('spoza tego podglądu')
  await zlecPublikacje(db, przebieg, wybrane.map(kluczWiersza), 'test')
  await publikujZaznaczoneAllegro(db, { przebieg }, deps)
  expect((await odczytajPublikacje(db, przebieg))?.pozycje).toMatchObject([{ statusPublikacji: 'OPUBLIKOWANA' }, { statusPublikacji: 'SPRAWDZ' }])
  expect(api.zapisy.map(w => [w.konto, w.metoda, obiekt(w.body.external).id])).toEqual([['allegro', 'POST', 'GOTOWY'], ['allegro', 'POST', 'UTRATA']])
  const przypisania = () => db.channelOffer.findMany({ where: { channel: 'ALLEGRO' }, orderBy: { externalId: 'asc' }, select: { channelAccountId: true, productId: true, externalId: true } })
  expect(await przypisania()).toEqual([{ channelAccountId: 'allegro', productId: poprawny, externalId: '1001' }])
  api.pokazPoAwarii()
  const zapisanaOferta = api.konta.allegro.get('1002')!
  api.konta.allegro.set('1003', { ...zapisanaOferta, id: '1003' })
  await ponowSprawdzeniePublikacji(db, przebieg)
  await publikujZaznaczoneAllegro(db, { przebieg }, deps)
  expect((await odczytajPublikacje(db, przebieg))?.pozycje[1]).toMatchObject({ statusPublikacji: 'SPRAWDZ', komunikat: expect.stringContaining('Kilka ofert') })
  api.konta.allegro.delete('1003')
  api.konta.allegro.set('1002', { ...zapisanaOferta, sellingMode: { price: { amount: '99.00', currency: 'PLN' } } })
  await publikujZaznaczoneAllegro(db, { przebieg }, deps)
  expect((await odczytajPublikacje(db, przebieg))?.pozycje[1]).toMatchObject({ statusPublikacji: 'SPRAWDZ', komunikat: expect.stringContaining('inny stan lub dane') })
  api.konta.allegro.set('1002', { ...zapisanaOferta, parameters: [{ id: '11323', valuesIds: ['11323_2'] }] })
  await publikujZaznaczoneAllegro(db, { przebieg }, deps)
  expect(await przypisania()).toHaveLength(1)
  api.konta.allegro.set('1002', zapisanaOferta)
  await publikujZaznaczoneAllegro(db, { przebieg }, deps)
  expect((await odczytajPublikacje(db, przebieg))?.pozycje).toMatchObject([{ statusPublikacji: 'OPUBLIKOWANA' }, { statusPublikacji: 'OPUBLIKOWANA', offerId: '1002' }])
  expect(api.zapisy).toHaveLength(2)
  expect(api.konta.inne.size).toBe(0)

  await db.product.update({ where: { id: poprawny }, data: { title: 'Kurkuma mielona testowa 100 g nowa nazwa' } })
  await expect(podgladEdycjiAllegro(db, poprawny, K2, '1001', deps)).rejects.toThrow('nie jest powiązana')
  const p = await podgladEdycjiAllegro(db, poprawny, K1, '1001', deps)
  expect(p.roznice).toEqual([
    { pole: 'Tytuł', teraz: 'Kurkuma mielona testowa 100 g', poZmianie: 'Kurkuma mielona testowa 100 g nowa nazwa' },
    { pole: 'Opis', teraz: expect.stringMatching(/Kurkuma mielona testowa 100 g\n/), poZmianie: expect.stringContaining('Kurkuma mielona testowa 100 g nowa nazwa') },
  ])
  await expect(zapiszEdycjeAllegro(db, poprawny, K1, '1001', 'stara-wersja', deps)).rejects.toThrow('zmieniła się od podglądu')
  const w = await zapiszEdycjeAllegro(db, poprawny, K1, '1001', p.potwierdzenie, deps)
  expect(w.operacja).toBe(`${oferta}/1001/operations/${OPERACJA}`)
  expect(await sprawdzEdycjeAllegro(db, poprawny, K1, '1001', w.operacja!, deps)).toMatchObject({ ok: false })
  api.zakonczEdycje()
  expect(await sprawdzEdycjeAllegro(db, poprawny, K1, '1001', w.operacja!, deps)).toMatchObject({ ok: true })
  expect(api.zapisy.at(-1)).toMatchObject({ konto: 'allegro', metoda: 'PATCH', sciezka: `${oferta}/1001`, body: { name: p.roznice[0]!.poZmianie, description: expect.any(Object) } })
  expect(api.konta.allegro.get('1001')?.description).toEqual(api.zapisy.at(-1)?.body.description)
  expect((await podgladEdycjiAllegro(db, poprawny, K1, '1001', deps)).roznice).toEqual([])
  expect(api.konta.inne.size).toBe(0)
}, 60_000)
