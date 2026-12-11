import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('@/lib/stanowisko/sesja-api', () => ({ requirePermissionApi: vi.fn() }))
vi.mock('@/lib/kanaly/allegro-autoryzacja', async (original) => ({ ...await original<typeof import('@/lib/kanaly/allegro-autoryzacja')>(), zakonczAutoryzacjeWPrzegladarce: vi.fn() }))
import { requirePermissionApi } from '@/lib/stanowisko/sesja-api'
import { adresCallbackAllegro, kontoZeStateAllegro, zakonczAutoryzacjeWPrzegladarce } from '@/lib/kanaly/allegro-autoryzacja'
import { GET } from './route'

const state = `a1.konto-test.${'a'.repeat(43)}`
const req = (q: Record<string, string>) => new Request(`https://panel.example/api/kanaly/allegro/callback?${new URLSearchParams(q)}`)
beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(requirePermissionApi).mockResolvedValue({ db: {}, user: { id: 'operator' } } as never)
  vi.mocked(zakonczAutoryzacjeWPrzegladarce).mockResolvedValue({ stan: 'gotowe', komunikat: 'gotowe' })
})

describe('callback Allegro', () => {
  it('wymaga sesji i uprawnienia ustawienia, również odmowy bez cache i referrera', async () => {
    for (const status of [401, 403, 404]) {
      vi.mocked(requirePermissionApi).mockResolvedValueOnce(Response.json({ error: 'brak' }, { status }))
      const r = await GET(req({ state, code: 'TAJNY-KOD' }))
      expect(r.status).toBe(status)
      expect(r.headers.get('cache-control')).toBe('no-store')
      expect(r.headers.get('referrer-policy')).toBe('no-referrer')
    }
    expect(requirePermissionApi).toHaveBeenCalledWith('ustawienia')
    expect(zakonczAutoryzacjeWPrzegladarce).not.toHaveBeenCalled()
  })
  it('przekazuje kod tylko do serwera; przekierowanie zawiera własny wynik bez callback query', async () => {
    const r = await GET(req({ state, code: 'TAJNY-KOD', error_description: 'TAJNY-OPIS' }))
    expect(r.status).toBe(303)
    expect(zakonczAutoryzacjeWPrzegladarce).toHaveBeenCalledWith({}, { channel: 'ALLEGRO', channelAccountId: 'konto-test' }, { state, code: 'TAJNY-KOD' }, expect.objectContaining({ actorId: 'operator' }))
    expect(r.headers.get('location')).toBe('/ustawienia/kanaly/ALLEGRO.konto-test?zapisano=allegro-gotowe#allegro')
    expect([...r.headers].join(' ')).not.toMatch(/TAJNY|a1\./)
  })
  it('odmowa, niepoprawny stan i błędy: wyłącznie nasze komunikaty, bez odbicia treści Allegro', async () => {
    vi.mocked(zakonczAutoryzacjeWPrzegladarce).mockResolvedValueOnce({ stan: 'odmowa', komunikat: 'TAJNY-OPIS' })
    const odmowa = await GET(req({ state, error: 'access_denied', error_description: 'TAJNY-OPIS' }))
    expect(odmowa.status).toBe(303)
    expect(decodeURIComponent(odmowa.headers.get('location')!)).toContain('odmówiono')
    expect(odmowa.headers.get('location')).not.toContain('TAJNY')
    vi.mocked(zakonczAutoryzacjeWPrzegladarce).mockClear()
    for (const q of [{ state: 'x', code: 'kod' }, { state }, { state, code: 'kod', error: 'blad' }] as Record<string, string>[]) expect((await GET(req(q))).status).toBe(400)
    expect(zakonczAutoryzacjeWPrzegladarce).not.toHaveBeenCalled()
    vi.mocked(zakonczAutoryzacjeWPrzegladarce).mockRejectedValueOnce(new Error('TAJNY'))
    expect((await GET(req({ state, code: 'kod' }))).headers.get('location')).not.toContain('TAJNY')
  })
  it('adres tylko z konfiguracji HTTPS; ścisły i ograniczony state', () => {
    expect(adresCallbackAllegro({ APP_PUBLIC_URL: 'https://pierwszy.example/', PANEL_URL: 'https://drugi.example' })).toEqual({ ok: true, url: 'https://pierwszy.example/api/kanaly/allegro/callback' })
    expect(adresCallbackAllegro({ PANEL_URL: 'https://drugi.example' }).ok).toBe(true)
    for (const url of ['', 'http://panel.example', 'https://user:pass@panel.example', 'https://panel.example?x=1', 'https://panel.example#x', 'https://panel.example/sciezka', 'https://127.0.0.1', 'https://[::1]' ]) expect(adresCallbackAllegro({ APP_PUBLIC_URL: url }).ok).toBe(false)
    expect(kontoZeStateAllegro(state)).toEqual({ channel: 'ALLEGRO', channelAccountId: 'konto-test' })
    for (const value of ['x'.repeat(10000), `${state}.x`, `a1.konto.test.${'a'.repeat(43)}`]) expect(kontoZeStateAllegro(value)).toBeNull()
  })
})
