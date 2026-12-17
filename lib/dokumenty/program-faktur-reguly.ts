// Migracja zapisuje wyłącznie „brak”. Ślady wFirmy służą tylko diagnostyce.
// Wynik zawiera tylko nazwy śladów i liczby — żadnych wartości ustawień ani sekretów.
import type { Prisma } from '@prisma/client'
import { obiekt } from '../pomocniki/json'
import { FAKTUROWNIA_KEY, SEKRETY_FAKTUROWNI } from '../fakturownia/ustawienia'
import { programFaktur, programZWartosci, type ProgramDokumentow } from './ustawienia'

/** Nazwy sekretów wFirmy (te same co WFIRMA_KEYS w lib/konfiguracja.ts; tu bez importu klientów źródeł). */
export const SEKRETY_WFIRMY = ['WFIRMA_ACCESS_KEY', 'WFIRMA_SECRET_KEY', 'WFIRMA_APP_KEY', 'WFIRMA_COMPANY_ID'] as const

export interface DaneFirmyProgramu {
  settings: Prisma.JsonValue | null | undefined
  /** źródło stanu magazynu głównego (zrodloZMagazynu) */
  zrodloStanu: 'WFIRMA' | 'KOMPLETOR'
  /** nazwy sekretów firmy (IntegrationSecret.name), bez wartości */
  sekrety: readonly string[]
  /** self-host: klucze wFirmy w env kontenera (zmienne ustawione, wartości nieczytane) */
  envWfirmy?: boolean
  /** liczba towarów z kartoteki wFirmy (WfirmaGood) */
  towaryWfirmy?: number
  /** liczba dokumentów Fakturowni (FakturowniaDokument) */
  dokumentyFakturowni?: number
}

export type OcenaProgramu =
  | { stan: 'jawny'; program: ProgramDokumentow }
  | ({
      dzis: ProgramDokumentow
      powod: string
      /** pole `program` jest, ale z nieprawidłową wartością (traktowane jak brak pola) */
      nieprawidlowaWartosc: boolean
      sladyWfirmy: string[]
      sladyFakturowni: string[]
    } & (
      | { stan: 'zapis'; propozycja: 'brak' }
      | { stan: 'decyzja'; propozycja: typeof FAKTUROWNIA_KEY | null }
    ))

const niepuste = (v: unknown): boolean => Object.keys(obiekt(v)).length > 0

/** Ślady wFirmy: nazwy (bez wartości). */
export function sladyWfirmy(d: DaneFirmyProgramu): string[] {
  const f = obiekt(obiekt(d.settings)['faktury'])
  const s: string[] = []
  if (d.zrodloStanu === 'WFIRMA') s.push('magazyn: lustro wFirmy')
  const sek = SEKRETY_WFIRMY.filter((n) => d.sekrety.includes(n))
  if (sek.length) s.push(`sekrety: ${sek.join(', ')}`)
  if (d.envWfirmy) s.push('env: klucze wFirmy')
  if (typeof f['seriaId'] === 'string' && f['seriaId'].trim()) s.push('ustawienia: faktury.seriaId')
  if (niepuste(f['kodyVat'])) s.push('ustawienia: faktury.kodyVat')
  if (f['walutaZamowienia'] === true) s.push('ustawienia: faktury.walutaZamowienia')
  if (f['wzBezFaktury'] === true) s.push('ustawienia: faktury.wzBezFaktury')
  if (d.towaryWfirmy) s.push(`towary wFirmy: ${d.towaryWfirmy}`)
  return s
}

/** Ślady Fakturowni: nazwy (bez wartości). */
export function sladyFakturowni(d: DaneFirmyProgramu): string[] {
  const s: string[] = []
  const sek = SEKRETY_FAKTUROWNI.filter((n) => d.sekrety.includes(n))
  if (sek.length) s.push(`sekrety: ${sek.join(', ')}`)
  const fw = obiekt(obiekt(d.settings)['fakturownia'])
  if (niepuste(fw)) s.push(`ustawienia: fakturownia (${Object.keys(fw).sort().join(', ')})`)
  if (d.dokumentyFakturowni) s.push(`dokumenty Fakturowni: ${d.dokumentyFakturowni}`)
  return s
}

/** Linie raportu firmy (diagnostyka i migracja): same nazwy śladów, liczby i programy, bez wartości ustawień. */
export function opisOceny(slug: string, o: OcenaProgramu): string[] {
  if (o.stan === 'jawny') return [`firma ${slug}: program jawny „${o.program}” — bez zmian`]
  return [
    `firma ${slug}: ${o.nieprawidlowaWartosc ? 'NIEPRAWIDŁOWA wartość faktury.program' : 'brak jawnego faktury.program'}, dziś działa jako „${o.dzis}”`,
    `  ślady wFirmy: ${o.sladyWfirmy.length ? o.sladyWfirmy.join('; ') : 'brak'}`,
    `  ślady Fakturowni: ${o.sladyFakturowni.length ? o.sladyFakturowni.join('; ') : 'brak'}`,
    `  migracja: ${o.stan === 'zapis' ? `ZAPISZE „${o.propozycja}”` : `DO DECYZJI (propozycja reguły: ${o.propozycja ?? '—'})`} — ${o.powod}`,
  ]
}

/** Ocena jednej firmy: jawny program albo propozycja i czy wolno ją zapisać automatem. */
export function ocenProgramFirmy(d: DaneFirmyProgramu): OcenaProgramu {
  const surowy = obiekt(obiekt(d.settings)['faktury'])['program']
  const jawny = programZWartosci(surowy)
  if (jawny) return { stan: 'jawny', program: jawny }
  // null = jak brak pola; inna wartość spoza listy = zła wartość (mogła być literówką programu, więc bez automatu)
  const nieprawidlowaWartosc = surowy !== undefined && surowy !== null
  const dane = {
    dzis: programFaktur(d.settings),
    nieprawidlowaWartosc,
    sladyWfirmy: sladyWfirmy(d),
    sladyFakturowni: sladyFakturowni(d),
  }
  if (nieprawidlowaWartosc)
    return { ...dane, stan: 'decyzja', propozycja: null, powod: 'popraw wartość faktury.program w panelu Dokumenty sprzedaży' }
  if (dane.sladyFakturowni.length)
    return { ...dane, stan: 'decyzja', propozycja: FAKTUROWNIA_KEY, powod: 'ślady Fakturowni — włączenie integracji wymaga sprawdzeń w panelu Dokumenty sprzedaży' }
  return { ...dane, stan: 'zapis', propozycja: 'brak', powod: 'brak śladów Fakturowni' }
}
