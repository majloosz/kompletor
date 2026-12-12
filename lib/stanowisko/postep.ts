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
