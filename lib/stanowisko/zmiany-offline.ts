// Decyzja Miłosza 19.12.2026 (4a, plan obiegu zamówień 1.3): „Cofnij” i „Wyczyść” na stanowisku działają także przy przerwie
// połączenia. Zmiana jest od razu na ekranie, a do zapisu czeka jako STAN DOCELOWY dotkniętych pozycji (liczniki bezwzględne,
// braki jako ilość albo `null` = brak zdjęty), nie jako lista żądań do powtórzenia. Po powrocie sieci ekran najpierw odczytuje
// stan z serwera (ten odczyt sprawdza też właściciela okna), a wysyła tylko różnicę: ponowne sprawdzenie połączenia albo zapis
// przerwany w połowie nie zapisze niczego drugi raz.
import { zmienioneIlosci, type PostepPakowania } from './postep'

export interface ZmianyOffline {
  drillId: string
  /** Kolejne niezapisane czynności, do komunikatu („Cofnij”, „Wyczyść”). */
  operacje: ('Cofnij' | 'Wyczyść')[]
  /** Docelowe liczniki dotkniętych pozycji (0 = pozycja wyzerowana). */
  zebrane: Record<string, number>
  /** Pakowanie próbne (CIEN): docelowy brak „na półce nie było” dotkniętej pozycji; `null` = brak zdjęty. */
  braki: Record<string, number | null>
}

/** Dokłada czynność do zmian czekających na zapis tego okna; zmiany innego okna nie są łączone. */
export function dopiszZmiane(
  q: ZmianyOffline | null,
  drillId: string,
  operacja: ZmianyOffline['operacje'][number],
  zebrane: Record<string, number>,
  braki: Record<string, number | null> = {},
): ZmianyOffline {
  const baza = q?.drillId === drillId ? q : { drillId, operacje: [], zebrane: {}, braki: {} }
  return { drillId, operacje: [...baza.operacje, operacja], zebrane: { ...baza.zebrane, ...zebrane }, braki: { ...baza.braki, ...braki } }
}

export type ZapisBraku = { typ: 'usun'; klucz: string; fixId: string } | { typ: 'zapisz'; klucz: string; ilosc: number }

/** Zapisy braków potrzebne, żeby serwer miał docelowy stan dotkniętych pozycji; to, co już się zgadza, pomija. */
export function brakiDoWyslania(q: ZmianyOffline, naSerwerze: Record<string, { fixId: string; ilosc: number }>): ZapisBraku[] {
  return Object.entries(q.braki).flatMap(([klucz, ilosc]): ZapisBraku[] => {
    const jest = naSerwerze[klucz]
    if (ilosc === null) return jest ? [{ typ: 'usun', klucz, fixId: jest.fixId }] : []
    return jest?.ilosc === ilosc ? [] : [{ typ: 'zapisz', klucz, ilosc }]
  })
}

/**
 * Liczniki do zapisania po powrocie sieci: potwierdzone na serwerze z nadpisanymi dotkniętymi pozycjami (przycięte do ilości
 * do zebrania). `null` = serwer ma już ten stan, nic nie wysyłamy. Pozycje, których nie dotknięto, zostają jak na serwerze.
 */
export function zebraneDoZapisu(q: ZmianyOffline, postep: Pick<PostepPakowania, 'zebrane'>, limity: Record<string, number>): Record<string, number> | null {
  const cel = { ...postep.zebrane }
  for (const [klucz, n] of Object.entries(q.zebrane)) {
    const v = Math.min(n, limity[klucz] ?? 0)
    if (v > 0) cel[klucz] = v
    else delete cel[klucz]
  }
  return zmienioneIlosci(postep.zebrane, cel).length ? cel : null
}

/** „„Cofnij” ×2, „Wyczyść”” — do pasków o zmianach czekających na zapis albo niezapisanych. */
export function opisZmian(q: Pick<ZmianyOffline, 'operacje'>): string {
  const ile = new Map<string, number>()
  for (const o of q.operacje) ile.set(o, (ile.get(o) ?? 0) + 1)
  return [...ile].map(([o, n]) => `„${o}”${n > 1 ? ` ×${n}` : ''}`).join(', ')
}

/** Klucze pozycji dotkniętych zmianami z czasu przerwy (do komunikatu „sprawdź”). */
export const dotkniete = (q: ZmianyOffline) => new Set([...Object.keys(q.zebrane), ...Object.keys(q.braki)])
