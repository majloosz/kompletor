// Ustawienia Fakturowni firmy: `Organization.settings.fakturownia` (czysty parser, bez bazy). Subdomena konta i token
// API są sekretami firmy (IntegrationSecret bez konta kanału, szyfrowane), nie siedzą w ustawieniach.
// Każda funkcja ma własny przełącznik, domyślnie wyłączony, a `suchyPrzebieg` (domyślnie włączony) każe tylko
// policzyć plan i zapisać go w logu bez zapisu w Kompletorze ani w Fakturowni.
import type { Prisma } from '@prisma/client'
import { obiekt } from '../pomocniki/json'

/** Klucz adaptera Fakturowni w rejestrze i wartość `settings.faktury.program`. */
export const FAKTUROWNIA_KEY = 'fakturownia.v1'

export const SEKRET_DOMENA = 'FAKTUROWNIA_DOMENA'
export const SEKRET_TOKEN = 'FAKTUROWNIA_TOKEN'
export const SEKRETY_FAKTUROWNI = [SEKRET_DOMENA, SEKRET_TOKEN] as const

export interface UstawieniaFakturowni {
  /** Magazyn w Fakturowni (stany, rezerwacje, rozchód dokumentem). null = nieskonfigurowane: nic nie działa. */
  magazynId: number | null
  /** Cennik w Fakturowni (brutto, PLN). null = bez synchronizacji cen. */
  cennikId: number | null
  /** Klucz cennika Kompletora, do którego trafiają ceny z Fakturowni. */
  cennikKlucz: string | null
  /** Klient w Fakturowni wpisywany na dokumentach rezerwacji (jak `client_id` produkcji). null = bez klienta. */
  klientRezerwacjiId: number | null
  /** Podzbiór produktów (SKU Kompletora = `code` w Fakturowni), którym Fakturownia daje stan i cenę. */
  produkty: string[]
  stany: boolean
  ceny: boolean
  rezerwacje: boolean
  dokumenty: boolean
  suchyPrzebieg: boolean
  /** Chwila ostatniego przebiegu katalogu (ISO), żeby zadanie co 2 min czytało katalog rzadziej. */
  ostatniKatalog: string | null
}

/** Odstęp między przebiegami katalogu (stany i ceny); produkcja: 10 min. */
export const ODSTEP_KATALOGU_MS = 10 * 60_000

const id = (v: unknown): number | null => (typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : typeof v === 'string' && /^[1-9]\d{0,15}$/.test(v) ? Number(v) : null)

/** SKU w postaci porównania (jak produkcja: bez spacji na brzegach, bez wielkości liter). */
export const normalizujSku = (v: unknown): string => (typeof v === 'string' ? v.trim().toLocaleLowerCase('pl') : '')

export function parseUstawieniaFakturowni(settings: Prisma.JsonValue | null | undefined): UstawieniaFakturowni {
  const f = obiekt(obiekt(settings)['fakturownia'])
  const produkty = Array.isArray(f['produkty']) ? [...new Set(f['produkty'].map(normalizujSku).filter(Boolean))] : []
  const klucz = typeof f['cennikKlucz'] === 'string' && f['cennikKlucz'].trim() ? f['cennikKlucz'].trim() : null
  const ostatni = typeof f['ostatniKatalog'] === 'string' && !Number.isNaN(Date.parse(f['ostatniKatalog'])) ? f['ostatniKatalog'] : null
  return {
    magazynId: id(f['magazynId']),
    cennikId: id(f['cennikId']),
    cennikKlucz: klucz,
    klientRezerwacjiId: id(f['klientRezerwacjiId']),
    produkty,
    stany: f['stany'] === true,
    ceny: f['ceny'] === true,
    rezerwacje: f['rezerwacje'] === true,
    dokumenty: f['dokumenty'] === true,
    suchyPrzebieg: f['suchyPrzebieg'] !== false,
    ostatniKatalog: ostatni,
  }
}

/** Czy katalog (stany albo ceny) ma dziś przebieg: włączony i minął odstęp od ostatniego. */
export function katalogNalezny(u: UstawieniaFakturowni, now: Date): boolean {
  if (!u.magazynId || !(u.stany || (u.ceny && u.cennikId && u.cennikKlucz))) return false
  return !u.ostatniKatalog || now.getTime() - Date.parse(u.ostatniKatalog) >= ODSTEP_KATALOGU_MS
}
