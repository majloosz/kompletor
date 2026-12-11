import { createHash, randomBytes } from 'node:crypto'
import { isIP } from 'node:net'
import type { Prisma, PrismaClient } from '@prisma/client'
import { ALLEGRO_DEFINITION, ALLEGRO_SECRETS as S } from '../adaptery/allegro'
import { accountInputs, defaultAccountFetch, loadChannelAccounts } from '../adaptery/konta'
import { validateAccountConfig } from '../adaptery/rejestr'
import { podBlokadaSekretow, writeAccountSecrets } from '../adaptery/rotacja-sekretow'
import { listSecrets, type SecretSource } from '../sekrety'
import { ALLEGRO_AUTH_URL, AllegroOAuthError, exchangeAllegroAuthorizationCode, type AllegroOAuthClient, type AllegroTokenSet, pollAllegroDeviceToken, requestAllegroDeviceCode } from '../zrodla/allegro'
import { allegroZakresy, czyFunkcjaAllegro, type FunkcjaAllegro, funkcjeZZakresu } from '../zrodla/allegro-zakresy'
import type { FetchLike } from '../zrodla/http'
import { KontoError, type KontoRef } from './konta'
import { etykietaPola } from './platformy'
import { uniewaznijKonto } from './rejestr-synchronizacji'
import { zlecTestPoNaprawie } from './zadania'
import { wznowOdczytZwrotow } from '../zwroty/z-kanalu'

export interface AutoryzacjaDeps {
  src: SecretSource
  actorId: string
  /** Testy: atrapa Allegro. Domyślnie fetch konta (w hostingu z osłoną adresów). */
  fetch?: FetchLike
  now?: () => Date
}

/** Trwająca autoryzacja (zaszyfrowany JSON w sekrecie konta). */
interface WspolnaAutoryzacja {
  wazneDo: string
  zakres: string
  rozpoczal: string
}
interface AutoryzacjaDevice extends WspolnaAutoryzacja {
  typ: 'device'
  deviceCode: string
  userCode: string
  link: string
  linkBezKodu: string
  odstepSek: number
  nastepneOdpytanie: string
}
interface AutoryzacjaPrzegladarka extends WspolnaAutoryzacja {
  typ: 'przegladarka'
  state: string
  verifier: string
  redirectUri: string
  authUrl: string
  clientId: string
  link: string
}
type Trwajaca = AutoryzacjaDevice | AutoryzacjaPrzegladarka
type ZapisanaAutoryzacja = Trwajaca | (Omit<AutoryzacjaDevice, 'typ'> & { typ?: undefined })

export const ALLEGRO_CALLBACK_PATH = '/api/kanaly/allegro/callback'
const WAZNOSC_PRZEGLADARKA_MS = 15 * 60_000

export function adresCallbackAllegro(env: SecretSource['env']): { ok: true; url: string } | { ok: false; powod: string } {
  const raw = (env['APP_PUBLIC_URL'] || env['PANEL_URL'] || '').trim()
  try {
    const u = new URL(raw)
    if (isIP(u.hostname.replace(/^\[|\]$/g, ''))) return { ok: false, powod: 'Adres przekierowania Allegro musi mieć nazwę domeny, a nie adres IP. Ustaw publiczny adres HTTPS panelu w APP_PUBLIC_URL albo PANEL_URL.' }
    if (u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash && (u.pathname === '/' || u.pathname === ''))
      return { ok: true, url: `${u.origin}${ALLEGRO_CALLBACK_PATH}` }
  } catch {}
  return { ok: false, powod: 'Połączenie w przeglądarce wymaga publicznego adresu HTTPS panelu w APP_PUBLIC_URL albo PANEL_URL. Poproś administratora o jego ustawienie.' }
}

export function kontoZeStateAllegro(state: string): KontoRef | null {
  const m = /^a1\.([A-Za-z0-9_-]{1,64})\.([A-Za-z0-9_-]{43})$/.exec(state)
  return m ? { channel: 'ALLEGRO', channelAccountId: m[1]! } : null
}

export interface StanAllegro {
  /** Client ID i Client Secret zapisane (bez nich nie ma czego autoryzować). */
  maKlucze: boolean
  /** Para tokenów zapisana. */
  polaczone: boolean
  /** Allegro odrzuciło refresh token: potrzebne ponowne połączenie. */
  odrzucone: boolean
  /** Koniec ważności access tokenu (adapter odnawia go sam przed końcem). */
  tokenWaznyDo: Date | null
  /** Kiedy zapisano ostatnią parę (autoryzacja albo odnowienie). */
  odnowionoAt: Date | null
  /** Funkcje pokryte zakresem ostatniej autoryzacji; null = zakres nieznany (autoryzacja). */
  funkcje: FunkcjaAllegro[] | null
  przegladarka: ReturnType<typeof adresCallbackAllegro>
  trwa: ({ typ: 'device'; link: string; linkBezKodu: string; kod: string } | { typ: 'przegladarka'; link: string }) & { wazneDo: Date; funkcje: FunkcjaAllegro[] } | null
}

const LINK_ALLEGRO_RE = /^https:\/\/allegro\.pl(\.allegrosandbox\.pl)?(\/\S*)?$/

const scopeOf = (ref: KontoRef) => ({ channel: ref.channel, channelAccountId: ref.channelAccountId })

function czytajTrwajaca(raw: string | undefined): Trwajaca | null {
  if (!raw) return null
  try {
    const t = JSON.parse(raw) as ZapisanaAutoryzacja
    if (!t || typeof t.wazneDo !== 'string' || !Number.isFinite(Date.parse(t.wazneDo)) || typeof t.zakres !== 'string' || typeof t.rozpoczal !== 'string' || typeof t.link !== 'string') return null
    if (t.typ === 'przegladarka') return typeof t.state === 'string' && !!kontoZeStateAllegro(t.state) && typeof t.verifier === 'string' && /^[A-Za-z0-9_-]{43,128}$/.test(t.verifier) && typeof t.redirectUri === 'string' && typeof t.authUrl === 'string' && typeof t.clientId === 'string' ? t : null
    return typeof t.deviceCode === 'string' && typeof t.nastepneOdpytanie === 'string' ? { ...t, typ: 'device' } : null
  } catch {
    return null
  }
}

async function kontoAllegro(db: PrismaClient, ref: KontoRef) {
  if (ref.channel !== 'ALLEGRO') throw new KontoError('To nie jest konto Allegro')
  const acc = (await loadChannelAccounts(db, { activeOnly: false })).find((a) => a.channel === 'ALLEGRO' && a.channelAccountId === ref.channelAccountId)
  if (!acc) throw new KontoError('Nie ma takiego konta')
  return acc
}

/** Klient OAuth konta: Client ID i Secret z sekretów konta (albo env w self-hoście), adres tylko allegro.pl/sandbox. */
async function klientOAuth(db: PrismaClient, ref: KontoRef, deps: AutoryzacjaDeps): Promise<AllegroOAuthClient> {
  const acc = await kontoAllegro(db, ref)
  const manifest = ALLEGRO_DEFINITION.manifest
  const inputs = await accountInputs(db, acc, manifest, deps.src)
  const cfg = validateAccountConfig(manifest, inputs.rawConfig)
  // nazwy pól po ludzku (etykiety z kreatora), nie klucze manifestu
  if (cfg.problems.length) throw new KontoError(`Popraw ustawienia konta: ${cfg.problems.map((p) => poLudzku(p, manifest.config.map((f) => f.key))).join('; ')}`.slice(0, 300))
  const clientId = inputs.rawSecrets[S.clientId]
  const clientSecret = inputs.rawSecrets[S.clientSecret]
  if (!clientId || !clientSecret) throw new KontoError('Najpierw zapisz Client ID i Client Secret aplikacji Allegro (pola niżej, „Klucze”).')
  return {
    authUrl: String(cfg.config['authUrl'] ?? ALLEGRO_AUTH_URL),
    clientId,
    clientSecret,
    userAgent: String(cfg.config['userAgent']),
    fetch: deps.fetch ?? defaultAccountFetch(deps.src.env),
    ...(deps.now ? { now: deps.now } : {}),
  }
}

async function audit(db: PrismaClient, ref: KontoRef, actorId: string, after: Record<string, unknown>): Promise<void> {
  await db.auditLog.create({ data: { entity: 'ChannelConfig', entityId: `${ref.channel}/${ref.channelAccountId}`, actorId, after: after as Prisma.InputJsonValue } })
}

/** Kod OAuth bez treści odpowiedzi (AllegroOAuthError niesie tylko kod i status). */
function kodBledu(e: unknown): string {
  return e instanceof AllegroOAuthError ? `${e.code}, HTTP ${e.status}` : 'błąd połączenia'
}

/** Stan połączenia konta Allegro dla ekranu konta: tylko daty, zakresy i link trwającej autoryzacji, bez wartości tokenów. */
export async function stanAllegro(db: PrismaClient, ref: KontoRef, src: SecretSource, now = new Date()): Promise<StanAllegro> {
  const acc = await kontoAllegro(db, ref)
  const saved = new Map((await listSecrets(db)).filter((s) => s.channel === ref.channel && s.channelAccountId === ref.channelAccountId).map((s) => [s.name, s.updatedAt]))
  const inputs = await accountInputs(db, acc, ALLEGRO_DEFINITION.manifest, src)
  const sec = inputs.rawSecrets
  const trw = czytajTrwajaca(sec[S.autoryzacja])
  const przegladarka = adresCallbackAllegro(src.env)
  const pasuje = trw?.typ !== 'przegladarka' || (przegladarka.ok && trw.redirectUri === przegladarka.url && trw.clientId === sec[S.clientId] && trw.authUrl === String(inputs.rawConfig['authUrl'] ?? ALLEGRO_AUTH_URL))
  const wazne = sec[S.expiresAt] ? new Date(sec[S.expiresAt]!) : null
  return {
    maKlucze: !!sec[S.clientId] && !!sec[S.clientSecret],
    polaczone: !!sec[S.access] && !!sec[S.refresh],
    odrzucone: !!sec[S.rejected],
    tokenWaznyDo: wazne && !Number.isNaN(wazne.getTime()) ? wazne : null,
    odnowionoAt: saved.get(S.refresh) ?? null,
    funkcje: sec[S.scope] ? funkcjeZZakresu(sec[S.scope]) : null,
    przegladarka,
    trwa:
      trw && pasuje && new Date(trw.wazneDo) > now
        ? { ...(trw.typ === 'przegladarka' ? { typ: trw.typ, link: trw.link } : { typ: trw.typ, link: trw.link, linkBezKodu: trw.linkBezKodu, kod: trw.userCode }), wazneDo: new Date(trw.wazneDo), funkcje: funkcjeZZakresu(trw.zakres) }
        : null,
  }
}

/** Funkcje z formularza (pola `funkcja`), tylko znane; odczyt zamówień zawsze. */
export function funkcjeZFormularza(wartosci: readonly unknown[]): FunkcjaAllegro[] {
  return [...new Set<FunkcjaAllegro>(['zamowienia', ...wartosci.filter(czyFunkcjaAllegro)])]
}

/**
 * Początek autoryzacji: kod urządzenia z Allegro, zapis trwającej autoryzacji (zastępuje poprzednią, niedokończoną).
 * Dotychczasowa para tokenów zostaje i działa, dopóki właściciel nie zatwierdzi nowej.
 */
export async function rozpocznijAutoryzacje(db: PrismaClient, ref: KontoRef, funkcje: readonly FunkcjaAllegro[], deps: AutoryzacjaDeps): Promise<{ link: string; kod: string; wazneDo: Date }> {
  const oauth = await klientOAuth(db, ref, deps)
  const zakres = allegroZakresy(funkcje)
  let code
  try {
    code = await requestAllegroDeviceCode(oauth, zakres)
  } catch (e) {
    throw new KontoError(
      e instanceof AllegroOAuthError && e.code === 'unauthorized_client'
        ? 'Ta aplikacja Allegro nie pozwala na połączenie kodem urządzenia. Dla aplikacji z dostępem do przeglądarki użyj przycisku „Połącz w przeglądarce”.'
        : e instanceof AllegroOAuthError && e.code === 'invalid_client'
          ? 'Allegro nie przyjęło Client ID albo Client Secret. Sprawdź klucze aplikacji.'
          : `Nie udało się rozpocząć połączenia z Allegro (${kodBledu(e)}). Spróbuj za chwilę.`,
    )
  }
  // link pokazujemy jako href: tylko https na allegro.pl/sandboxie (odpowiedź przychodzi z allegro.pl, ale bez wyjątków)
  if (!LINK_ALLEGRO_RE.test(code.verificationUriComplete) || (code.verificationUri && !LINK_ALLEGRO_RE.test(code.verificationUri)))
    throw new KontoError('Allegro zwróciło nieoczekiwany link autoryzacji. Spróbuj za chwilę.')
  const now = (deps.now ?? (() => new Date()))()
  const t: AutoryzacjaDevice = {
    typ: 'device',
    deviceCode: code.deviceCode,
    userCode: code.userCode,
    link: code.verificationUriComplete,
    linkBezKodu: code.verificationUri || code.verificationUriComplete,
    wazneDo: new Date(now.getTime() + code.expiresInSec * 1000).toISOString(),
    odstepSek: code.intervalSec,
    nastepneOdpytanie: new Date(now.getTime() + code.intervalSec * 1000).toISOString(),
    zakres,
    rozpoczal: deps.actorId,
  }
  await writeAccountSecrets(db, scopeOf(ref), { [S.autoryzacja]: JSON.stringify(t) }, deps.src.env)
  await audit(db, ref, deps.actorId, { allegroAutoryzacja: 'rozpoczeta', zakres })
  return { link: t.link, kod: t.userCode, wazneDo: new Date(t.wazneDo) }
}

export type WynikSprawdzenia =
  | { stan: 'czeka'; zaSek: number }
  | { stan: 'gotowe'; komunikat: string }
  | { stan: 'odmowa' | 'wygasla' | 'blad' | 'brak'; komunikat: string }

type CallbackAllegro = { state: string; code?: string; error?: string }

export async function rozpocznijAutoryzacjeWPrzegladarce(db: PrismaClient, ref: KontoRef, funkcje: readonly FunkcjaAllegro[], deps: AutoryzacjaDeps): Promise<string> {
  const adres = adresCallbackAllegro(deps.src.env)
  if (!adres.ok) throw new KontoError(adres.powod)
  const oauth = await klientOAuth(db, ref, deps)
  const state = `a1.${ref.channelAccountId}.${randomBytes(32).toString('base64url')}`
  if (!kontoZeStateAllegro(state)) throw new KontoError('Niepoprawny identyfikator konta Allegro')
  const verifier = randomBytes(32).toString('base64url')
  const zakres = allegroZakresy(funkcje)
  const link = new URL('/auth/oauth/authorize', oauth.authUrl)
  link.search = new URLSearchParams({ response_type: 'code', client_id: oauth.clientId, redirect_uri: adres.url, state, scope: zakres, prompt: 'confirm', code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') }).toString()
  const t: AutoryzacjaPrzegladarka = { typ: 'przegladarka', state, verifier, redirectUri: adres.url, authUrl: oauth.authUrl, clientId: oauth.clientId, link: link.toString(), zakres, rozpoczal: deps.actorId, wazneDo: new Date((deps.now?.() ?? new Date()).getTime() + WAZNOSC_PRZEGLADARKA_MS).toISOString() }
  await writeAccountSecrets(db, scopeOf(ref), { [S.autoryzacja]: JSON.stringify(t) }, deps.src.env)
  await audit(db, ref, deps.actorId, { allegroAutoryzacja: 'rozpoczeta', sposob: 'przegladarka', zakres })
  return t.link
}

/**
 * Jedno odpytanie Allegro o token (albo nic, gdy za wcześnie). Pod blokadą wiersza ALLEGRO_AUTORYZACJA: równoległe
 * wywołanie czeka i widzi już wynik pierwszego. Przejściowy błąd sieci = „czeka” (kolejna próba za odstęp).
 *
 * Blokada obejmuje wywołanie HTTP (timeout 30 s, transakcja do 90 s), jak w `rotateAccountSecrets`: równoległe
 * odpytanie i „Anuluj” (`anulujAutoryzacje`) czekają wtedy do 30 s; odczyt ekranu (`stanAllegro`) nie czeka, bo czyta
 * bez `FOR UPDATE`. Zapis nowej pary blokuje ALLEGRO_AUTORYZACJA, a rotacja w adapterze
 * ALLEGRO_REFRESH_TOKEN; kolejność rozstrzygają blokady wierszy przy `UPDATE`: rotacja po zapisie panelu widzi inną
 * parę i jej nie nadpisuje, a panel po rotacji nadpisuje ją nowszą autoryzacją, więc nowsza para nie ginie.
 */
export async function sprawdzAutoryzacje(db: PrismaClient, ref: KontoRef, deps: AutoryzacjaDeps): Promise<WynikSprawdzenia> {
  return wykonajAutoryzacje(db, ref, deps)
}

export async function zakonczAutoryzacjeWPrzegladarce(db: PrismaClient, ref: KontoRef, callback: CallbackAllegro, deps: AutoryzacjaDeps): Promise<WynikSprawdzenia> {
  return wykonajAutoryzacje(db, ref, deps, callback)
}

const BRAK: WynikSprawdzenia = { stan: 'brak', komunikat: 'Nie ma pasującego połączenia. Wróć do konta Allegro i rozpocznij je ponownie.' }

async function wykonajAutoryzacje(db: PrismaClient, ref: KontoRef, deps: AutoryzacjaDeps, callback?: CallbackAllegro): Promise<WynikSprawdzenia> {
  const oauth = await klientOAuth(db, ref, deps)
  const now = (deps.now ?? (() => new Date()))()
  const names = [S.autoryzacja, S.access, S.refresh, S.expiresAt, S.scope, S.rejected]
  const wynik = await podBlokadaSekretow<WynikSprawdzenia>(db, scopeOf(ref), S.autoryzacja, names, deps.src.env, async (cur, zapisz) => {
    const t = czytajTrwajaca(cur[S.autoryzacja])
    if (!t) return BRAK
    if (callback) {
      const adres = adresCallbackAllegro(deps.src.env)
      if (t.typ !== 'przegladarka' || t.state !== callback.state || t.rozpoczal !== deps.actorId || kontoZeStateAllegro(callback.state)?.channelAccountId !== ref.channelAccountId || !adres.ok || t.redirectUri !== adres.url || t.authUrl !== oauth.authUrl || t.clientId !== oauth.clientId) return BRAK
    } else if (t.typ !== 'device') return BRAK
    if (new Date(t.wazneDo) <= now) {
      await zapisz({}, [S.autoryzacja])
      return { stan: 'wygasla', komunikat: 'Link połączenia wygasł. Rozpocznij połączenie z Allegro ponownie.' }
    }
    if (callback?.error) {
      await zapisz({}, [S.autoryzacja])
      return callback.error === 'access_denied'
        ? { stan: 'odmowa', komunikat: 'W Allegro odmówiono dostępu. Dotychczasowe połączenie działa dalej.' }
        : { stan: 'blad', komunikat: 'Allegro nie zatwierdziło dostępu. Rozpocznij połączenie ponownie.' }
    }
    if (t.typ === 'przegladarka' && (!callback?.code || callback.code.length > 2048)) return BRAK
    if (t.typ === 'device') {
      const za = Math.ceil((new Date(t.nastepneOdpytanie).getTime() - now.getTime()) / 1000)
      if (za > 0) return { stan: 'czeka', zaSek: za }
    }
    const dalej = async (odstep: number): Promise<WynikSprawdzenia> => {
      await zapisz({ [S.autoryzacja]: JSON.stringify({ ...t, odstepSek: odstep, nastepneOdpytanie: new Date(now.getTime() + odstep * 1000).toISOString() }) })
      return { stan: 'czeka', zaSek: odstep }
    }
    let tokens: AllegroTokenSet
    try {
      tokens = t.typ === 'device' ? await pollAllegroDeviceToken(oauth, t.deviceCode) : await exchangeAllegroAuthorizationCode(oauth, callback!.code!, t.redirectUri, t.verifier)
    } catch (e) {
      if (t.typ === 'device') {
        if (!(e instanceof AllegroOAuthError) || e.code === 'authorization_pending') return dalej(t.odstepSek)
        if (e.code === 'slow_down') return dalej(t.odstepSek + 5)
        if (e.retryable) return dalej(t.odstepSek)
      }
      await zapisz({}, [S.autoryzacja])
      if (e instanceof AllegroOAuthError && e.code === 'access_denied') return { stan: 'odmowa', komunikat: 'W Allegro odmówiono dostępu. Dotychczasowe połączenie działa dalej.' }
      if (e instanceof AllegroOAuthError && (e.code === 'expired_token' || e.code === 'invalid_grant')) return { stan: 'wygasla', komunikat: 'Kod połączenia wygasł albo jest nieważny. Rozpocznij połączenie z Allegro ponownie.' }
      return { stan: 'blad', komunikat: `Połączenie przerwane (${kodBledu(e)}). Rozpocznij połączenie z Allegro ponownie.` }
    }
    await zapisz({ [S.access]: tokens.accessToken, [S.refresh]: tokens.refreshToken, [S.expiresAt]: tokens.expiresAt.toISOString(), [S.scope]: tokens.scope ?? t.zakres }, [S.autoryzacja, S.rejected])
    await uniewaznijKonto(db, ref).catch(() => console.warn('[allegro-autoryzacja] nie unieważniono skrótów po połączeniu'))
    return { stan: 'gotowe', komunikat: 'Połączono z Allegro. Sprawdzam połączenie.' }
  })
  if (!wynik) return BRAK
  if (wynik.stan === 'gotowe') {
    await audit(db, ref, deps.actorId, { allegroAutoryzacja: 'zapisana' })
    await wznowOdczytZwrotow(db, ref, now).catch(() => console.warn('[allegro-autoryzacja] nie wznowiono odczytu zwrotów'))
    await zlecTestPoNaprawie(db, ref, now).catch(() => undefined)
  } else if (wynik.stan !== 'czeka' && wynik.stan !== 'brak') {
    await audit(db, ref, deps.actorId, { allegroAutoryzacja: wynik.stan })
  }
  return wynik
}

/**
 * Przerwanie trwającej autoryzacji (przycisk „Anuluj”). Dotychczasowa para tokenów zostaje. Pod tą samą blokadą co
 * odpytanie: gdy odpytanie zdążyło zapisać nową parę, zwraca 'ZAPISANE' zamiast udawać przerwanie.
 */
export async function anulujAutoryzacje(db: PrismaClient, ref: KontoRef, actorId: string, env: SecretSource['env'] = process.env): Promise<'ANULOWANE' | 'ZAPISANE' | 'BRAK'> {
  await kontoAllegro(db, ref)
  const w = await podBlokadaSekretow(db, scopeOf(ref), S.autoryzacja, [S.autoryzacja], env, async (cur, zapisz) => {
    if (!czytajTrwajaca(cur[S.autoryzacja])) return 'BRAK' as const
    await zapisz({}, [S.autoryzacja])
    return 'ANULOWANE' as const
  })
  if (w === 'ANULOWANE') {
    await audit(db, ref, actorId, { allegroAutoryzacja: 'anulowana' })
    return w
  }
  // wiersza już nie ma: albo odpytanie właśnie zapisało parę (jest świeży refresh), albo nic nie trwało
  const para = await db.integrationSecret.findFirst({ where: { name: S.refresh, ...scopeOf(ref) }, select: { updatedAt: true } })
  return para && Date.now() - para.updatedAt.getTime() < 5 * 60_000 ? 'ZAPISANE' : 'BRAK'
}

/** Klucz pola manifestu w komunikacie walidacji → etykieta pola z kreatora (bez nazw technicznych w toaście). */
function poLudzku(problem: string, klucze: readonly string[]): string {
  let out = problem
  for (const k of klucze) out = out.replace(new RegExp(`\\b${k}\\b`, 'g'), `„${etykietaPola(k)}”`)
  return out
}
