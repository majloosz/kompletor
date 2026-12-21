// TRYB TESTOWY / PILOTAŻOWY „nadanie bez blokad” — decyzja Miłosza z 2026-12-18 (test stanowiska druku na
// produkcji: drukarka działała, ale przycisk gabarytu nie tworzył przesyłki, bo zamówienie było w ZK).
// „Zrób tak, żeby szło generować przyciskiem etykiety, bez żadnych blokad na razie.”
//
// Gdy tryb jest włączony, `bramkaNadania` i rezerwacja przesyłki w `utworzPrzesylke` (lib/wysylka/nadanie.ts)
// NIE sprawdzają:
//   - obiegu ZK (`powodNadaniaZk`: „Zamówienie czeka w ZK…”, „Czeka na potwierdzenie pełnej rezerwacji RES…”,
//     „ZK: przed nadaniem spakuj zamówienie.”, „Rozpoczęty obieg ZK został wstrzymany…”),
//   - trybu konta sprzedaży (`bramkaTrybu`: konto w podglądzie / CIEN, brak EKRANY_PRACA na instancji, zła wartość
//     EKRANY_PRACA, zamówienie bez konta sprzedaży).
// Dotyczy każdego nadania przez host przesyłek: przyciski reguł (stanowisko pakowania i karta), „Utwórz przesyłkę”
// na karcie, nadanie masowe. Nie zmienia statusów, dokumentów, stanów magazynu ani wysyłki statusu do kanału:
// zamówienie w ZK dostaje przesyłkę i etykietę, a status zostaje (jak dotąd po nadaniu w ZK).
//
// Brak towaru w obiegu ZK („Błąd”, `POWOD_BRAKU_TOWARU_ZK`) nie blokuje nadania w żadnym trybie, także przy
// NADANIE_BEZ_BLOKAD=0 (decyzja Miłosza 21.12.2026: „zawsze można nadać”); po nadaniu operator dostaje ostrzeżenie.
//
// Zostaje (to nie są blokady obiegu): idempotencja (jedna aktywna przesyłka paczki, ta sama referencja po błędzie),
// wyłącznik nadawania przewoźnika `zapisWlaczony` (pilnuje go też sam adapter), konto przewoźnika wyłączone, reguła
// przewoźnika z modułem zapisu, status nadania (anulowane / nieopłacone NOWE / wysłane), walidacja danych paczki.
//
// Wyłączenie (powrót do pełnych blokad): ustaw NADANIE_BEZ_BLOKAD=0 w env instancji i zrestartuj aplikację oraz
// worker, albo zmień `NADANIE_BEZ_BLOKAD_DOMYSLNIE` na false. Opis: docs/przesylki.md („Tryb nadania bez blokad”),
// docs/checklista-odbioru-stanowiska.md.
//
// Testy: vitest.config.mts ustawia NADANIE_BEZ_BLOKAD=0, żeby dotychczasowe testy bramek sprawdzały pełne blokady;
// testy trybu bez blokad włączają go przez `vi.stubEnv('NADANIE_BEZ_BLOKAD', '1')`.

/** Domyślnie włączony (pilotaż 2026-12-18): produkcja nie potrzebuje żadnego ustawienia, żeby przycisk nadawał. */
export const NADANIE_BEZ_BLOKAD_DOMYSLNIE = true

/**
 * Czy instancja nadaje bez blokad obiegu (ZK, tryb konta). Ustawienie instancji, czytane zawsze z `process.env`
 * (nie z `deps.env` nadania), żeby panel, stanowisko i worker zawsze widziały tę samą wartość.
 */
export function nadanieBezBlokad(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  const v = env['NADANIE_BEZ_BLOKAD']?.trim().toLowerCase()
  if (v === '0' || v === 'false' || v === 'nie') return false
  if (v === '1' || v === 'true' || v === 'tak') return true
  return NADANIE_BEZ_BLOKAD_DOMYSLNIE
}
