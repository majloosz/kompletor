// Wynik kliknięcia przycisku reguły na stanowisku (czysta funkcja, bez Reacta). Po błędzie przycisk dostaje nowy
// klucz kliknięcia: ponowne kliknięcie naprawdę ponawia kroki (np. nadanie po błędzie przewoźnika). Po sukcesie klucz
// zostaje: kolejne kliknięcie tym samym kluczem to powtórka, której silnik nie wykona drugi raz (bez dubla przesyłki).

export interface WynikKliknieciaReguly {
  ok: boolean
  tekst: string
  /** true = wylosuj nowy klucz dla tego przycisku */
  nowyKlucz: boolean
}

export function wynikKliknieciaReguly(etykieta: string, w: { blad: string | null }): WynikKliknieciaReguly {
  if (w.blad) return { ok: false, tekst: `${etykieta}: ${w.blad}`, nowyKlucz: true }
  return { ok: true, tekst: `${etykieta}: zrobione.`, nowyKlucz: false }
}
