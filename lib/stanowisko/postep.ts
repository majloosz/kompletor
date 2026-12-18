export interface IlosciPakowania {
  zebrane: Record<string, number>
  limity: Record<string, number>
}

export interface PostepPakowania extends IlosciPakowania {
  wersja: string | null
  ostatnia: string | null
  ostatniKlucz?: string | null
}

export const PUSTY_POSTEP: PostepPakowania = { wersja: null, ostatnia: null, zebrane: {}, limity: {} }

export function odczytajPostep(wartosc: unknown): PostepPakowania {
  if (!wartosc || typeof wartosc !== 'object' || !('wersja' in wartosc)) return PUSTY_POSTEP
  return wartosc as PostepPakowania
}

export function odtworzIlosci(postep: IlosciPakowania, limity: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(limity).flatMap(([klucz, limit]) => {
    const zebrane = postep.zebrane[klucz] ?? 0
    return zebrane > 0 && postep.limity[klucz] === limit && zebrane <= limit ? [[klucz, zebrane]] : []
  }))
}

export function zmienioneIlosci(przed: Record<string, number>, po: Record<string, number>): string[] {
  return [...new Set([...Object.keys(przed), ...Object.keys(po)])].filter((klucz) => (przed[klucz] ?? 0) !== (po[klucz] ?? 0))
}

export function czyDoZebraniaZmienione(a: Record<string, number>, b: Record<string, number>): boolean {
  return Object.keys(a).length !== Object.keys(b).length || Object.entries(a).some(([klucz, limit]) => b[klucz] !== limit)
}

export function limityPakowania(pozycje: { klucz: string; ilosc: number }[], braki: Record<string, { ilosc: number }>): Record<string, number> {
  return Object.fromEntries(pozycje.map((p) => [p.klucz, Math.max(0, p.ilosc - (braki[p.klucz]?.ilosc ?? 0))]))
}

/** Operacja na postępie okna pakowania (trasa `/api/stanowisko/postep`). */
export type OperacjaPostepu =
  | { typ: 'zapisz'; id: string; wersja: string | null; zebrane: Record<string, number>; limity: Record<string, number> }
  | { typ: 'odczytaj'; po?: { id: string; wersja: string | null } }

/**
 * Postęp do zapisania po operacji albo `null`, gdy w bazie nic się nie zmienia. Liczniki są bezwzględne (ile sztuk danej
 * pozycji jest w paczce), więc powtórzony zapis nie dolicza sztuk drugi raz.
 * - `zapisz`: tylko gdy okno zna aktualną wersję i ilości do zebrania się nie zmieniły; ilości poza zakresem 1..limit odpadają.
 * - `odczytaj` z `po` (powrót sieci po zapisie bez odpowiedzi): gdy zapis `po.id` jeszcze nie dotarł, wersja przechodzi na
 *   `po.id`, więc spóźniony zapis z tą samą wersją wyjściową zostanie odrzucony (niepotwierdzony skan nie wraca sam).
 */
export function postepPoOperacji(postep: PostepPakowania, limity: Record<string, number>, operacja: OperacjaPostepu): PostepPakowania | null {
  if (operacja.typ === 'zapisz') {
    if (postep.wersja !== operacja.wersja || czyDoZebraniaZmienione(limity, operacja.limity)) return null
    const zebrane = Object.fromEntries(Object.entries(limity).flatMap(([klucz, limit]) => {
      const n = operacja.zebrane[klucz] ?? 0
      return n > 0 && n <= limit ? [[klucz, n]] : []
    }))
    const ostatniKlucz = zmienioneIlosci(postep.zebrane, zebrane).at(-1) ?? postep.ostatniKlucz ?? null
    return { wersja: operacja.id, ostatnia: operacja.id, ostatniKlucz, zebrane, limity }
  }
  if (operacja.po && postep.wersja === operacja.po.wersja && postep.ostatnia !== operacja.po.id) return { ...postep, wersja: operacja.po.id }
  return null
}

/** Przerwana operacja okna zapamiętana w karcie przeglądarki (sessionStorage), także po odświeżeniu. */
export interface PrzerwanaOperacja {
  rodzaj: 'ilosci' | 'pakowanie' | 'nadanie' | 'zmiana'
  zmienione?: string[]
  po?: { id: string; wersja: string | null }
}

/**
 * Okno po powrocie sieci (otwarte zamówienie): liczniki wyłącznie z potwierdzonego zapisu na serwerze i komunikat, co
 * sprawdzić w paczce. Do sprawdzenia: pozycje, których potwierdzonych ilości nie da się odtworzyć (zmieniła się ilość do
 * zebrania), oraz pozycje ruszone w zapisie, który nie dotarł (`po.id` różne od ostatniego zapisu na serwerze).
 */
export function poPowrocieSieci(
  postep: PostepPakowania,
  pozycje: { klucz: string; nazwa: string }[],
  limity: Record<string, number>,
  przerwana: PrzerwanaOperacja | null,
): { zebrane: Record<string, number>; doSprawdzenia: string | null } {
  const zebrane = odtworzIlosci(postep, limity)
  const ruszone = new Set(zmienioneIlosci(postep.zebrane, zebrane))
  if (przerwana?.po && przerwana.po.id !== postep.ostatnia) for (const klucz of przerwana.zmienione ?? []) ruszone.add(klucz)
  const nazwy = pozycje.filter((p) => ruszone.has(p.klucz)).map((p) => p.nazwa)
  const doSprawdzenia = ruszone.size
    ? `Sprawdź zawartość paczki${nazwy.length ? `: ${nazwy.join(', ')}` : ' (pozycje zmieniły się w zamówieniu)'}. Liczniki pokazują potwierdzony zapis.`
    : przerwana?.rodzaj === 'zmiana'
      ? 'Sprawdź zgłoszone braki i zawartość paczki po przerwanej operacji.'
      : null
  return { zebrane, doSprawdzenia }
}

/** Pasek „Brak połączenia”: ostatnia potwierdzona przez serwer pozycja, jej liczba sztuk i liczba potwierdzonych pozycji. */
export function ostatniaPotwierdzona<T extends { klucz: string }>(
  pozycje: T[],
  postep: Pick<PostepPakowania, 'zebrane' | 'ostatniKlucz'> | null | undefined,
): { pozycja: T; ilosc: number; pozycji: number } | null {
  const pozycja = pozycje.find((p) => p.klucz === postep?.ostatniKlucz)
  if (!pozycja || !postep) return null
  return { pozycja, ilosc: postep.zebrane[pozycja.klucz] ?? 0, pozycji: Object.values(postep.zebrane).filter((n) => n > 0).length }
}

/** Sumy potwierdzonych liczników aktualnych pozycji, według jednostki. */
export function laczniePotwierdzone(
  pozycje: { klucz: string; jednostka: 'szt' | 'g' }[],
  postep: Pick<PostepPakowania, 'zebrane'> | null | undefined,
): Record<'szt' | 'g', number> {
  const sumy = { szt: 0, g: 0 }
  for (const p of pozycje) {
    sumy[p.jednostka] += postep?.zebrane[p.klucz] ?? 0
  }
  return sumy
}
