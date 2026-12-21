import { describe, expect, it } from 'vitest'
import { KlientFakturowni } from './klient'
import { dataWplatyDokumentu, metodaFakturowni, nabywcaFaktury } from './sprzedaz-dane'

function konto(karty: object[]) {
  const wyslane: unknown[] = []
  const api = new KlientFakturowni({ subdomena: 'test', token: 'test', minIntervalMs: 0, fetch: async (url, init) => {
    const adres = new URL(url)
    if (init?.method === 'PUT') {
      wyslane.push([adres.pathname, JSON.parse(String(init.body))])
      return Response.json({})
    }
    wyslane.push(adres.searchParams.get('tax_no') ?? adres.searchParams.get('email'))
    return Response.json(adres.searchParams.get('page') === '1' ? karty : [])
  } })
  return { api, wyslane }
}

const invoice = { kind: 'vat', buyer_name: 'Klient testowy', buyer_street: 'Testowa 1', buyer_country: 'PL', buyer_company: false }

describe('Nabywca sprzedaży Fakturowni', () => {
  it('firma po NIP, poprawia wyłącznie wymagane pola, przekazuje sam identyfikator', async () => {
    const { api, wyslane } = konto([{ id: 8, tax_no: '123-456-78-90', company: true, name: 'Stara nazwa' }])
    const body = await nabywcaFaktury(api, { ...invoice, buyer_tax_no: 'PL1234567890', buyer_company: true }, 'x@test.invalid')
    expect(body).toEqual({ kind: 'vat', client_id: 8 })
    expect(wyslane).toEqual(['1234567890', '1234567890', ['/clients/8.json', { client: { name: 'Klient testowy', street: 'Testowa 1', country: 'PL', company: true } }]])
  })
  it('dla osoby prywatnej pomija firmę o takim samym adresie e-mail', async () => {
    const { api, wyslane } = konto([{ id: 1, email: 'a@test.invalid', company: true }, { id: 2, email: 'A@test.invalid', name: 'Klient  testowy', street: 'Testowa 1' }])
    expect(await nabywcaFaktury(api, invoice, 'A@test.invalid')).toEqual({ kind: 'vat', client_id: 2 })
    expect(wyslane).toEqual(['a@test.invalid', 'a@test.invalid'])
  })
  it('blokuje duplikat klienta przed zapisem', async () => {
    const { api, wyslane } = konto([1, 2].map(id => ({ id, email: 'a@test.invalid' })))
    await expect(nabywcaFaktury(api, invoice, 'a@test.invalid')).rejects.toThrow('Kilku kontrahentów')
    expect(wyslane).toHaveLength(2)
  })
  it('nie wyszukuje klienta dla paragonu', async () => {
    const { api, wyslane } = konto([])
    await nabywcaFaktury(api, { ...invoice, kind: 'receipt' }, 'a@test.invalid')
    expect(wyslane).toEqual([])
  })
  it.each([['BLIK', 'tpay'], ['Przelewy24', 'Płatność mobilna'], ['ONLINE (AF)', 'Allegro Finance'], ['przelew', 'Przelew'], ['gotówka', 'cash']])('metoda %s', (metoda, cel) => {
    expect(metodaFakturowni(metoda, false)).toBe(cel)
  })
})

describe('Potwierdzenie płatności', () => {
  const data = '2026-10-13T23:15:00Z'
  it('wyznacza dzień warszawski z wpłaty kanału albo wpisu na karcie', () => {
    expect(dataWplatyDokumentu({ data, kwota: '20.00', waluta: 'PLN' }, [], 2000, 'PLN')).toBe('2026-10-14')
    expect(dataWplatyDokumentu(undefined, [{ kind: 'WPLATA', amount: 20, paidAt: new Date(data) }], 2000, 'PLN')).toBe('2026-10-14')
    expect(dataWplatyDokumentu(undefined, [], 0, 'PLN')).toBeUndefined()
  })
  it('wymaga zgodnej kwoty, waluty i rzeczywistej daty', () => {
    expect(() => dataWplatyDokumentu(undefined, [], 2000, 'PLN')).toThrow('daty wpłaty')
    expect(() => dataWplatyDokumentu({ data, kwota: '20.01' }, [], 2000, 'PLN')).toThrow('Kwota wpłaty')
    expect(() => dataWplatyDokumentu({ data, waluta: 'EUR' }, [], 2000, 'PLN')).toThrow('waluta')
    expect(() => dataWplatyDokumentu({ data }, [{ kind: 'DOPLATA', amount: 1, paidAt: new Date(data) }], 2000, 'PLN')).toThrow('Kilka wpłat')
  })
  it('zwrot różnicy po korekcie ilości: kwota kanału − zwrot = zapłacono, dzień pierwotnej wpłaty z kanału', () => {
    const zwrot = { kind: 'ZWROT', amount: '10.00', paidAt: new Date('2026-12-21T12:00:00Z') }
    expect(dataWplatyDokumentu({ data, kwota: '20.00', waluta: 'PLN' }, [zwrot], 1000, 'PLN')).toBe('2026-10-14')
  })
  it('dopłata z karty: kwota kanału + dopłata = zapłacono; bez daty kanału dzień najwcześniejszej wpłaty z karty', () => {
    const doplata = { kind: 'DOPLATA', amount: 5, paidAt: new Date('2026-12-20T12:00:00Z') }
    expect(dataWplatyDokumentu({ data, kwota: '20.00' }, [doplata], 2500, 'PLN')).toBe('2026-10-14')
    expect(dataWplatyDokumentu({ kwota: '20.00' }, [doplata], 2500, 'PLN')).toBe('2026-12-20')
  })
  it('niewyjaśniona różnica, brak zwrotu nadpłaty i pełny zwrot dalej wymagają sprawdzenia', () => {
    const zwrot = (amount: string) => ({ kind: 'ZWROT', amount, paidAt: new Date(data) })
    expect(() => dataWplatyDokumentu({ data, kwota: '20.00' }, [zwrot('5.00')], 1000, 'PLN')).toThrow('Kwota wpłaty')
    expect(() => dataWplatyDokumentu({ data, kwota: '20.00' }, [], 1000, 'PLN')).toThrow('Kwota wpłaty')
    expect(() => dataWplatyDokumentu({ data, kwota: '20.00' }, [zwrot('20.00')], 0, 'PLN')).toThrow('Kilka wpłat')
    expect(() => dataWplatyDokumentu({ kwota: '20.00' }, [zwrot('10.00')], 1000, 'PLN')).toThrow('daty wpłaty')
  })
})
