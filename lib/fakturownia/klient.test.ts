// Klient Fakturowni na atrapie fetch: adres i nagłówek, ponowienia 429/5xx z Retry-After, zapis bez ponowienia 5xx,
// strony z wykrywaniem powtórzeń, 404 jako null.
import { describe, expect, it } from 'vitest'
import { BladFakturowni, KlientFakturowni, normalizujSubdomene, retryAfterMs } from './klient'

type Odp = (url: string, init?: RequestInit) => Response
function atrapa(...odp: Odp[]) {
  const zadania: { url: string; init?: RequestInit }[] = []
  let i = 0
  const fetchImpl = async (url: string, init?: RequestInit) => {
    zadania.push({ url, ...(init ? { init } : {}) })
    const f = odp[Math.min(i++, odp.length - 1)]!
    return f(url, init)
  }
  return { zadania, fetchImpl }
}
const json = (v: unknown, status = 200, headers: Record<string, string> = {}) => () => new Response(JSON.stringify(v), { status, headers })
const klient = (fetchImpl: (url: string, init?: RequestInit) => Promise<Response>) => new KlientFakturowni({ subdomena: 'firma', token: 'tajny', fetch: fetchImpl, minIntervalMs: 0, przerwaMs: 1 })

describe('normalizujSubdomene', () => {
  it.each([
    ['firma', 'firma'],
    ['https://Firma.fakturownia.pl/', 'firma'],
    ['moja-firma.fakturownia.pl', 'moja-firma'],
  ])('%s → %s', (w, o) => expect(normalizujSubdomene(w)).toBe(o))
  it.each(['', 'evil.com/x', 'https://firma/inne', 'http://firma.fakturownia.pl', 'a_b', '-x', 'x.y'])('odrzuca %s', (w) => expect(normalizujSubdomene(w)).toBeNull())
})

describe('retryAfterMs', () => {
  it('sekundy, data, śmieci', () => {
    expect(retryAfterMs('3')).toBe(3000)
    expect(retryAfterMs(new Date(10_000).toUTCString(), 4000)).toBe(6000)
    expect(retryAfterMs('x')).toBeUndefined()
    expect(retryAfterMs(null)).toBeUndefined()
  })
})

describe('KlientFakturowni', () => {
  it('adres konta, Bearer, bez przekierowań', async () => {
    const a = atrapa(json({ id: 1 }))
    await klient(a.fetchImpl).odczyt('/products/1.json', { warehouse_id: 5 })
    expect(a.zadania[0]!.url).toBe('https://firma.fakturownia.pl/products/1.json?warehouse_id=5')
    expect((a.zadania[0]!.init!.headers as Record<string, string>)['Authorization']).toBe('Bearer tajny')
    expect(a.zadania[0]!.init!.redirect).toBe('error')
  })

  it('odczyt ponawia 429 i 5xx, potem sukces', async () => {
    const a = atrapa(json({}, 429, { 'retry-after': '0' }), json({}, 503), json({ id: 7 }))
    expect(await klient(a.fetchImpl).odczyt('/x.json')).toEqual({ id: 7 })
    expect(a.zadania).toHaveLength(3)
  })

  it('zapis nie ponawia 5xx (dokument mógł powstać), ponawia 429', async () => {
    const a = atrapa(json({}, 500))
    await expect(klient(a.fetchImpl).json('POST', '/invoices.json', { json: {} })).rejects.toMatchObject({ httpStatus: 500, retryable: true })
    expect(a.zadania).toHaveLength(1)
    const b = atrapa(json({}, 429), json({ id: 2 }))
    expect(await klient(b.fetchImpl).json('POST', '/invoices.json', { json: {} })).toEqual({ id: 2 })
  })

  it('4xx bez ponowienia, komunikat bez tokenu', async () => {
    const a = atrapa(json({ message: 'zła treść, tajny' }, 422))
    const e = await klient(a.fetchImpl).json('POST', '/invoices.json', { json: {} }).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(BladFakturowni)
    expect((e as BladFakturowni).retryable).toBe(false)
    expect(String((e as Error).message)).not.toContain('tajny')
  })

  it('zachowuje token na skonfigurowanym koncie, nawet przy adresie zamiast ścieżki', async () => {
    const a = atrapa(json({ id: 1 }))
    await expect(klient(a.fetchImpl).odczyt('https://inne.fakturownia.pl/products/1.json')).rejects.toThrow('adres spoza konta')
    expect(a.zadania).toHaveLength(0)
  })

  it('404 jako null przy odczycie', async () => {
    const a = atrapa(json({}, 404))
    expect(await klient(a.fetchImpl).odczyt('/warehouse_documents/9.json')).toBeNull()
  })

  it('KOMP-11: krótka strona magazynu nie oznacza zera dla towaru z następnej strony', async () => {
    const bombki = { id: 101, code: 'BOMBKA-1', warehouse_quantity: '7' }
    const szyszki = { id: 105, code: 'SZYSZKI-KG', warehouse_quantity: '2.5' }
    const a = atrapa(json([bombki]), json([szyszki]), json([]))
    expect(await klient(a.fetchImpl).wszystkie('/products.json', { warehouse_id: 30115 })).toEqual([bombki, szyszki])
    expect(a.zadania.map(({ url }) => new URL(url).searchParams.get('page'))).toEqual(['1', '2', '3'])
  })

  it('powtarzająca się strona nie daje kompletnej listy', async () => {
    const b = atrapa(json([{ id: 101, code: 'BOMBKA-1' }]))
    await expect(klient(b.fetchImpl).wszystkie('/products.json')).rejects.toThrow('strony się powtarzają')
  })
})
