// Ustawienia Fakturowni firmy: `Organization.settings.fakturownia` (czysty parser, bez bazy). Subdomena konta i token
// API są sekretami firmy (IntegrationSecret bez konta kanału, szyfrowane), nie siedzą w ustawieniach.
// Każda funkcja ma własny przełącznik, domyślnie wyłączony, a `suchyPrzebieg` (domyślnie włączony) każe tylko
// policzyć plan i zapisać go w logu bez zapisu w Kompletorze ani w Fakturowni.
import type { Prisma } from '@prisma/client'
import { obiekt } from '../pomocniki/json'

/** Klucz adaptera Fakturowni w rejestrze i wartość `settings.faktury.program`. */
export const FAKTUROWNIA_KEY = 'fakturownia.v1'
export const FAKTUROWNIA_JOB = 'fakturownia'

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
  /** Chwila włączenia rezerwacji (ISO): rezerwację dostają tylko zamówienia przyjęte po niej, bez zaległości. */
  rezerwacjeOd: string | null
}

/** Odstęp między przebiegami katalogu (stany i ceny); produkcja: 10 min. */
export const ODSTEP_KATALOGU_MS = 10 * 60_000

export function identyfikatorFakturowni(v: unknown): number | null {
  const n = typeof v === 'string' && /^[1-9]\d*$/.test(v) ? Number(v) : v
  return typeof n === 'number' && Number.isSafeInteger(n) && n > 0 ? n : null
}

/** SKU w postaci porównania (jak produkcja: bez spacji na brzegach, bez wielkości liter). */
export const normalizujSku = (v: unknown): string => (typeof v === 'string' ? v.trim().toLocaleLowerCase('pl') : '')

export function parseUstawieniaFakturowni(settings: Prisma.JsonValue | null | undefined): UstawieniaFakturowni {
  const f = obiekt(obiekt(settings)['fakturownia'])
  const produkty = Array.isArray(f['produkty']) ? [...new Set(f['produkty'].map(normalizujSku).filter(Boolean))] : []
  const klucz = typeof f['cennikKlucz'] === 'string' && f['cennikKlucz'].trim() ? f['cennikKlucz'].trim() : null
  const od = typeof f['rezerwacjeOd'] === 'string' && !Number.isNaN(Date.parse(f['rezerwacjeOd'])) ? f['rezerwacjeOd'] : null
  return {
    magazynId: identyfikatorFakturowni(f['magazynId']),
    cennikId: identyfikatorFakturowni(f['cennikId']),
    cennikKlucz: klucz,
    klientRezerwacjiId: identyfikatorFakturowni(f['klientRezerwacjiId']),
    produkty,
    stany: f['stany'] === true,
    ceny: f['ceny'] === true,
    rezerwacje: f['rezerwacje'] === true,
    dokumenty: f['dokumenty'] === true,
    suchyPrzebieg: f['suchyPrzebieg'] !== false,
    rezerwacjeOd: f['rezerwacje'] === true ? od : null,
  }
}

/** Czy katalog (stany albo ceny) ma przebieg: włączony i minął odstęp od ostatniego przebiegu w tym procesie. */
export function katalogNalezny(u: UstawieniaFakturowni, ostatni: Date | undefined, now: Date): boolean {
  if (!u.magazynId || !u.produkty.length || !(u.stany || (u.ceny && u.cennikId && u.cennikKlucz))) return false
  return !ostatni || now.getTime() - ostatni.getTime() >= ODSTEP_KATALOGU_MS
}
