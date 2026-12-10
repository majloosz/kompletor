import { describe, expect, it } from 'vitest'
import { KlientFakturowni } from './klient'
import { odczytajWskazaneWydanie, sprawdzWskazaneWydanie, type DowodWydania } from './uzgodnienie-wz'

const dowod: DowodWydania = {
  rezerwacjaId: '512', rezerwacjaWskazanaPrzezOperatora: '512', magazynId: 7, wzWskazanePrzezOperatora: '803',
  pozycjeRezerwacji: { '114': 2, '219': 1.5 }, pozycjePaczki: { '114': 2, '219': 1.5 },
}
const wz = { id: 803, kind: 'wz', warehouse_id: 7 }
const akcje = [
  { id: 1701, warehouse_document_id: 803, product_id: 114, quantity: 2 },
  { id: 1702, warehouse_document_id: 803, product_id: 219, quantity: 1.5 },
]

describe('Operator wskazuje WZ dla całej rezerwacji (KOMP-18)', () => {
  it('potwierdza tylko zgodny dokument i wszystkie pozycje paczki', () => {
    expect(sprawdzWskazaneWydanie(dowod, wz, akcje)).toBe(true)
    expect(sprawdzWskazaneWydanie({ ...dowod, rezerwacjaId: '' }, wz, akcje)).toBe(false)
    expect(sprawdzWskazaneWydanie({ ...dowod, rezerwacjaWskazanaPrzezOperatora: '513' }, wz, akcje)).toBe(false)
    expect(sprawdzWskazaneWydanie({ ...dowod, wzWskazanePrzezOperatora: '804' }, wz, akcje)).toBe(false)
    expect(sprawdzWskazaneWydanie(dowod, { ...wz, warehouse_id: 8 }, akcje)).toBe(false)
    expect(sprawdzWskazaneWydanie(dowod, { ...wz, kind: 'res' }, akcje)).toBe(false)
    expect(sprawdzWskazaneWydanie(dowod, null, akcje)).toBe(false)
    expect(sprawdzWskazaneWydanie({ ...dowod, pozycjePaczki: { '114': 1, '219': 1.5 } }, wz, akcje)).toBe(false)
    expect(sprawdzWskazaneWydanie(dowod, wz, [akcje[0]])).toBe(false)
    expect(sprawdzWskazaneWydanie(dowod, wz, [{ ...akcje[0], warehouse_document_id: 804 }, akcje[1]])).toBe(false)
    expect(sprawdzWskazaneWydanie(dowod, wz, [{ ...akcje[0], product_id: 115 }, akcje[1]])).toBe(false)
    expect(sprawdzWskazaneWydanie(dowod, wz, [{ ...akcje[0], quantity: 3 }, akcje[1]])).toBe(false)
    expect(sprawdzWskazaneWydanie(dowod, wz, [{ ...akcje[0], quantity: -2 }, akcje[1]])).toBe(false)
  })

  it('uzgadnia wyłącznie z odczytem dokumentu i jego akcji, bez zapisu', async () => {
    const zadania: string[] = []
    const api = new KlientFakturowni({
      subdomena: 'przyklad', token: 'test', minIntervalMs: 0, proby: 1,
      fetch: async (url, init) => {
        const adres = new URL(String(url))
        zadania.push(`${init?.method ?? 'GET'} ${adres.pathname}`)
        if (adres.pathname === '/warehouse_documents/803.json') return Response.json(wz)
        if (adres.pathname === '/warehouse_actions.json' && adres.searchParams.get('warehouse_document_id') === '803') return Response.json(adres.searchParams.get('page') === '1' ? akcje : [])
        return new Response(null, { status: 404 })
      },
    })
    expect(await odczytajWskazaneWydanie(api, dowod)).toBe(true)
    expect(zadania).toEqual(['GET /warehouse_documents/803.json', 'GET /warehouse_actions.json', 'GET /warehouse_actions.json'])
  })
})
