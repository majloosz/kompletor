// Nadanie tylko z guzika (decyzja Miłosza 2026-12-19): żadna przesyłka nie powstaje automatycznie. Przesyłkę tworzy
// wyłącznie świadome kliknięcie operatora: przycisk gabarytu albo profilu, „Utwórz przesyłkę”, nadanie ręczne, akcja
// masowa z listy, przycisk automatycznej akcji (reguła „Przycisk”). Wyłączone są dwie ścieżki automatyczne:
//   - nadanie po „Spakowane” dla pary stanowisko–reguła (lib/wysylka/nadanie-po-pakowaniu.ts, InPost ShipX
//     i Wysyłam z Allegro): bramka odmawia także przy parze zapisanej wcześniej w ustawieniach firmy;
//   - krok „Utwórz przesyłkę” w regule automatycznych akcji uruchomionej zdarzeniem albo czasem
//     (lib/automaty/wykonanie.ts): krok pominięty z powodem; z przycisku reguły działa jak dotąd.
// Kod automatu zostaje: powrót wymaga decyzji Miłosza i zmiany tej stałej (nie zmiennej środowiska, żeby nie dało się
// go włączyć samą konfiguracją).
export const AUTOMATYCZNE_NADANIE_WLACZONE: boolean = false

export const POWOD_NADANIE_TYLKO_Z_GUZIKA = 'Automatyczne nadanie jest wyłączone: przesyłkę tworzy operator przyciskiem.'
