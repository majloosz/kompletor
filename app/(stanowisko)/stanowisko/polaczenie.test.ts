// 1.3 (plan obiegu zamówień): wykrywanie braku odpowiedzi serwera przy działającym Wi-Fi. Ekran stanowiska co 5 s woła
// sprawdzPolaczenie(); 401 z /api/stanowisko/postep oznacza wygasłą sesję. Inne wyniki poza 204 albo brak
// odpowiedzi w 3,5 s oznaczają brak połączenia. W obu przypadkach pakowanie i nadawanie są wstrzymane.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { kluczOperacji, sprawdzPolaczenie, stanZapisu, WygaslaSesja } from './polaczenie'

const odpowiedz = (status: number, body: unknown = null) => new Response(status === 204 ? null : JSON.stringify(body), { status })

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('sprawdzPolaczenie', () => {
  it('204 z serwera = połączenie działa; żądanie bez pamięci podręcznej i z limitem czasu', async () => {
    const fetch = vi.fn().mockResolvedValue(odpowiedz(204))
    vi.stubGlobal('fetch', fetch)
    await expect(sprawdzPolaczenie()).resolves.toBeUndefined()
    const [url, opcje] = fetch.mock.calls[0]!
    expect(url).toBe('/api/stanowisko/postep')
    expect(opcje).toMatchObject({ cache: 'no-store' })
    expect(opcje.signal).toBeInstanceOf(AbortSignal)
  })

  it.each([200, 404, 500, 502, 503])('odpowiedź %i (np. błąd serwera, bazy) = brak połączenia', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(odpowiedz(status, {})))
    await expect(sprawdzPolaczenie()).rejects.toThrow('Brak odpowiedzi stanowiska')
  })

  it('401 = wygasła sesja', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(odpowiedz(401)))
    await expect(sprawdzPolaczenie()).rejects.toBeInstanceOf(WygaslaSesja)
  })

  it('Wi-Fi działa, ale serwer nie odpowiada (przekroczony czas) = brak połączenia', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError')))
    await expect(sprawdzPolaczenie()).rejects.toThrow()
  })

  it('brak sieci = brak połączenia', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(sprawdzPolaczenie()).rejects.toThrow()
  })
})

describe('stanZapisu', () => {
  it('zapis potwierdzony przez serwer zwraca jego stan', async () => {
    const stan = { typ: 'otwarte', postep: { wersja: 'x', ostatnia: 'x', zebrane: {}, limity: {} } }
    const fetch = vi.fn().mockResolvedValue(odpowiedz(200, stan))
    vi.stubGlobal('fetch', fetch)
    await expect(stanZapisu('d1', { typ: 'odczytaj' })).resolves.toEqual(stan)
    expect(JSON.parse(fetch.mock.calls[0]![1].body)).toEqual({ drillId: 'd1', typ: 'odczytaj' })
  })

  it('401 podczas zapisu = wygasła sesja', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(odpowiedz(401)))
    await expect(stanZapisu('d1', { typ: 'odczytaj' })).rejects.toBeInstanceOf(WygaslaSesja)
  })

  it.each([404, 500])('%i podczas zapisu = brak potwierdzenia', async (status) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(odpowiedz(status)))
    await expect(stanZapisu('d1', { typ: 'odczytaj' })).rejects.toThrow('Brak potwierdzenia zapisu')
  })

  it('błąd serwera albo brak odpowiedzi = zapis niepotwierdzony (ekran przechodzi w tryb „Brak połączenia”)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(odpowiedz(500, {})))
    await expect(stanZapisu('d1', { typ: 'odczytaj' })).rejects.toThrow('Brak potwierdzenia zapisu')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    await expect(stanZapisu('d1', { typ: 'odczytaj' })).rejects.toThrow()
  })
})

describe('kluczOperacji', () => {
  it('każda operacja ma własny klucz UUID v4 (trasa postępu przyjmuje tylko UUID)', () => {
    const a = kluczOperacji()
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(kluczOperacji()).not.toBe(a)
  })
})
