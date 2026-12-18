// Wynik kliknięcia przycisku reguły, które nic nie wykonało (czysta funkcja): ten sam klucz kliknięcia drugi raz
// (podwójne kliknięcie) albo reguła nie doszła do kroków. Ekran dostaje wynik wcześniejszego wykonania z tym kluczem,
// nigdy „zrobione” bez kroków — inaczej po błędzie przewoźnika ponowne kliknięcie pokazywało „zrobione” bez przesyłki.
import type { WynikKroku } from './wykonanie'

export function wynikPowtorki(run: { result: string; steps: unknown } | null): { blad: string | null; kroki: WynikKroku[] } {
  if (!run) return { blad: 'Akcja się nie wykonała: odśwież stronę i kliknij ponownie.', kroki: [] }
  const kroki = Array.isArray(run.steps) ? (run.steps as WynikKroku[]) : []
  if (run.result === 'W_TOKU') return { blad: 'Ta akcja jeszcze trwa: poczekaj chwilę i sprawdź wynik na karcie zamówienia.', kroki }
  if (run.result === 'WYKONANA') return { blad: null, kroki }
  const pom = kroki.find((k) => k.wynik !== 'WYKONANY')
  return { blad: pom?.opis ?? 'Akcja się nie wykonała: sprawdź historię na karcie zamówienia.', kroki }
}
