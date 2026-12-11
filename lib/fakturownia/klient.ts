// Klient API Fakturowni (https://github.com/fakturownia/API): `https://<subdomena>.fakturownia.pl`, token w nagłówku
// `Authorization: Bearer`. Jeden odstęp między żądaniami na klienta, ponowienie 429 i 5xx z `Retry-After`, bez
// przekierowań (token nie wycieknie na inny host). Zapis (POST, PUT, DELETE) ponawia tylko 429: Fakturownia odrzuca
// wtedy żądanie przed przetworzeniem. 5xx przy zapisie zostaje niejasne (dokument mógł powstać) i idzie do wołającego,
// który odszukuje dokument po `oid` albo numerze, zanim spróbuje drugi raz.
// Token ani treść żądania nie trafiają do komunikatów błędów.
import { createHash } from 'node:crypto'
import { type FetchLike, fetchWithTimeout, SourceError, sleep, Throttle } from '../zrodla/http'

/** Subdomena konta: litery, cyfry i myślnik (np. `firma` z `firma.fakturownia.pl`). */
export const SUBDOMENA_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/** Subdomena z wpisu użytkownika: przyjmuje też pełny adres `https://firma.fakturownia.pl/`. null = niepoprawna. */
export function normalizujSubdomene(wpis: string): string | null {
  const s = wpis.trim().toLowerCase()
  const nazwa = /^(?:https:\/\/)?([a-z0-9-]+)\.fakturownia\.pl\/?$/.exec(s)?.[1] ?? s
  return SUBDOMENA_RE.test(nazwa) ? nazwa : null
}

export class BladFakturowni extends SourceError {
  constructor(
    message: string,
    retryable: boolean,
    httpStatus?: number,
    /** Zalecana przerwa z `Retry-After` (ms). */
    readonly retryAfterMs?: number,
  ) {
    super(message, retryable, httpStatus)
    this.name = 'BladFakturowni'
  }
}

export interface OpcjeKlienta {
  subdomena: string
  token: string
  fetch?: FetchLike
  /** Odstęp między żądaniami (ms). Domyślnie 1000 jak produkcja (limit API Fakturowni). */
  minIntervalMs?: number
  /** Liczba prób żądania (odczyt: 429/5xx/sieć; zapis: tylko 429). */
  proby?: number
  /** Najkrótsza przerwa przed ponowieniem (ms), rośnie ×2. */
  przerwaMs?: number
  timeoutMs?: number
}

export function kluczKontaFakturowni(api: KlientFakturowni): string {
  return createHash('sha256').update(`fakturownia.v1:${api.origin}`).digest('hex')
}

type Parametry = Record<string, string | number | undefined>

const ROZMIAR_STRONY = 100
const MAKS_STRON = 10_000
const MAKS_PRZERWY_MS = 120_000

/** `Retry-After` w sekundach albo jako data HTTP; brak lub śmieci = undefined. */
export function retryAfterMs(naglowek: string | null, now = Date.now()): number | undefined {
  if (!naglowek) return undefined
  const s = Number(naglowek)
  if (Number.isFinite(s) && s >= 0) return Math.min(s * 1000, MAKS_PRZERWY_MS)
  const t = Date.parse(naglowek)
  return Number.isNaN(t) ? undefined : Math.min(Math.max(0, t - now), MAKS_PRZERWY_MS)
}

export class KlientFakturowni {
  readonly origin: string
  private readonly throttle: Throttle
  private readonly fetchImpl: FetchLike
  private readonly proby: number
  private readonly przerwaMs: number
  private readonly timeoutMs: number

  constructor(private readonly o: OpcjeKlienta) {
    const sub = normalizujSubdomene(o.subdomena)
    if (!sub) throw new BladFakturowni('Niepoprawna subdomena Fakturowni', false)
    if (!o.token.trim()) throw new BladFakturowni('Brak tokenu API Fakturowni', false)
    this.origin = `https://${sub}.fakturownia.pl`
    this.throttle = new Throttle(o.minIntervalMs ?? 1000)
    this.fetchImpl = o.fetch ?? ((url, init) => fetch(url, init))
    this.proby = Math.max(1, o.proby ?? 3)
    this.przerwaMs = o.przerwaMs ?? 2000
    this.timeoutMs = o.timeoutMs ?? 30_000
  }

  private url(sciezka: string, p?: Parametry): string {
    const u = new URL(sciezka, this.origin)
    if (u.origin !== this.origin) throw new BladFakturowni('Fakturownia: adres spoza konta', false)
    for (const [k, v] of Object.entries(p ?? {})) if (v !== undefined) u.searchParams.set(k, String(v))
    return u.toString()
  }

  /**
   * Jedno żądanie z ponowieniami. `brakJakoNull` = 404 zwraca null (odczyt dokumentu, który mógł zostać usunięty).
   * Zwraca surową odpowiedź (JSON albo PDF czyta wołający).
   */
  async zadanie(metoda: 'GET' | 'POST' | 'PUT' | 'DELETE', sciezka: string, opcje: { parametry?: Parametry; json?: unknown; brakJakoNull?: boolean; jednokrotnie?: boolean } = {}): Promise<Response | null> {
    const zapis = metoda !== 'GET'
    const proby = opcje.jednokrotnie ? 1 : this.proby
    const url = this.url(sciezka, opcje.parametry)
    let ostatni: unknown
    for (let i = 0; i < proby; i++) {
      await this.throttle.wait()
      let res: Response
      try {
        res = await fetchWithTimeout(
          this.fetchImpl,
          url,
          {
            method: metoda,
            redirect: 'error',
            headers: { Authorization: `Bearer ${this.o.token}`, Accept: 'application/json', ...(opcje.json !== undefined ? { 'Content-Type': 'application/json' } : {}) },
            ...(opcje.json !== undefined ? { body: JSON.stringify(opcje.json) } : {}),
          },
          this.timeoutMs,
        )
      } catch {
        // sieć albo timeout: odczyt ponawiamy, zapis jest niejasny (mógł dojść)
        ostatni = new BladFakturowni(`Fakturownia ${metoda} ${sciezka}: błąd połączenia`, true)
        if (zapis || i === proby - 1) throw ostatni
        await sleep(this.przerwaMs * 2 ** i)
        continue
      }
      if (opcje.brakJakoNull && res.status === 404) return null
      if (res.ok) return res
      const czekaj = retryAfterMs(res.headers.get('retry-after'))
      const przejsciowy = res.status === 429 || res.status >= 500
      await res.body?.cancel().catch(() => undefined)
      ostatni = new BladFakturowni(`Fakturownia ${metoda} ${sciezka}: HTTP ${res.status}`, przejsciowy, res.status, czekaj)
      const ponow = res.status === 429 || (!zapis && res.status >= 500)
      if (!ponow || i === proby - 1) throw ostatni
      await sleep(Math.max(czekaj ?? 0, this.przerwaMs * 2 ** i))
    }
    throw ostatni
  }

  async json<T = unknown>(metoda: 'GET' | 'POST' | 'PUT' | 'DELETE', sciezka: string, opcje: { parametry?: Parametry; json?: unknown; jednokrotnie?: boolean } = {}): Promise<T> {
    const res = (await this.zadanie(metoda, sciezka, opcje))!
    try {
      return (await res.json()) as T
    } catch {
      throw new BladFakturowni(`Fakturownia ${metoda} ${sciezka}: odpowiedź nie jest JSON`, metoda === 'GET')
    }
  }

  /** Odczyt obiektu; 404 = null. */
  async odczyt<T = Record<string, unknown>>(sciezka: string, parametry?: Parametry): Promise<T | null> {
    const res = await this.zadanie('GET', sciezka, { ...(parametry ? { parametry } : {}), brakJakoNull: true })
    if (!res) return null
    try {
      return (await res.json()) as T
    } catch {
      throw new BladFakturowni(`Fakturownia GET ${sciezka}: odpowiedź nie jest JSON`, true)
    }
  }

  /**
   * Wszystkie strony listy (`page`, `per_page`). Koniec = pusta strona. Strona z id już widzianym = błąd
   * (Fakturownia zignorowała `page`), żeby pętla nie kręciła się bez końca ani nie liczyła pozycji podwójnie.
   */
  async *strony(sciezka: string, filtry: Parametry = {}): AsyncGenerator<Record<string, unknown>[]> {
    const widziane = new Set<string>()
    for (let page = 1; page <= MAKS_STRON; page++) {
      const rows = await this.json<unknown>('GET', sciezka, { parametry: { ...filtry, page, per_page: ROZMIAR_STRONY } })
      if (!Array.isArray(rows) || !rows.every((r) => r && typeof r === 'object')) throw new BladFakturowni(`Fakturownia GET ${sciezka}: lista w złym formacie`, true)
      if (!rows.length) return
      const ids = rows.map((r) => String((r as Record<string, unknown>)['id'] ?? ''))
      if (ids.some((id) => !id || widziane.has(id)) || new Set(ids).size !== ids.length) throw new BladFakturowni(`Fakturownia GET ${sciezka}: strony się powtarzają`, true)
      ids.forEach((id) => widziane.add(id))
      yield rows as Record<string, unknown>[]
    }
    throw new BladFakturowni(`Fakturownia GET ${sciezka}: przekroczony limit stron`, false)
  }

  async wszystkie(sciezka: string, filtry: Parametry = {}): Promise<Record<string, unknown>[]> {
    const out: Record<string, unknown>[] = []
    for await (const s of this.strony(sciezka, filtry)) out.push(...s)
    return out
  }
}
