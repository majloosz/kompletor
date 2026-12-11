import { describe, expect, it, vi } from 'vitest'
import { AllegroOAuthError, exchangeAllegroAuthorizationCode, refreshAllegroToken } from './allegro'

const now = new Date('2026-12-11T10:00:00Z')
const klient = (fetch: typeof globalThis.fetch) => ({ authUrl: 'https://allegro.pl.allegrosandbox.pl', clientId: 'test-client', clientSecret: 'test-secret', userAgent: 'Kompletor/1.0 (+https://example.invalid)', fetch, now: () => now })
const body = { access_token: 'fikcyjny-access', refresh_token: 'fikcyjny-refresh', expires_in: 3600, scope: 'allegro:api:orders:read' }

describe('Authorization Code Allegro z PKCE', () => {
  it('POST na właściwy host, formularz PKCE z client_id bez Basic; wspólny parser tokenów i refresh z Basic', async () => {
    const fetch = vi.fn(async () => Response.json(body))
    const tokens = await exchangeAllegroAuthorizationCode(klient(fetch), 'kod+/=', 'https://panel.example/callback', 'verifier-test')
    const [url, init] = fetch.mock.calls[0]! as unknown as [string, RequestInit]
    expect(url).toBe('https://allegro.pl.allegrosandbox.pl/auth/oauth/token')
    expect(init.method).toBe('POST')
    expect(Object.fromEntries(new URLSearchParams(String(init.body)))).toEqual({ grant_type: 'authorization_code', client_id: 'test-client', code: 'kod+/=', redirect_uri: 'https://panel.example/callback', code_verifier: 'verifier-test' })
    expect(new Headers(init.headers).get('authorization')).toBeNull()
    expect(String(init.body)).not.toContain('test-secret')
    expect(tokens).toEqual({ accessToken: 'fikcyjny-access', refreshToken: 'fikcyjny-refresh', expiresAt: new Date('2026-12-11T11:00:00Z'), scope: body.scope })
    await refreshAllegroToken(klient(fetch), 'refresh')
    expect(new Headers((fetch.mock.calls[1]! as unknown as [string, RequestInit])[1].headers).get('authorization')).toBe(`Basic ${Buffer.from('test-client:test-secret').toString('base64')}`)
  })
  it('odrzuca obcy host przed HTTP i nie przenosi treści odpowiedzi do błędu', async () => {
    const fetch = vi.fn(async () => Response.json({ error: 'invalid_grant', error_description: 'TAJNY-KOD' }, { status: 400 }))
    await expect(exchangeAllegroAuthorizationCode({ ...klient(fetch), authUrl: 'https://obcy.example' }, 'kod', 'https://panel.example/callback', 'verifier')).rejects.toThrow(/spoza listy/)
    expect(fetch).not.toHaveBeenCalled()
    await expect(exchangeAllegroAuthorizationCode(klient(fetch), 'kod', 'https://panel.example/callback', 'verifier')).rejects.toEqual(new AllegroOAuthError('invalid_grant', 400, false))
  })
})
