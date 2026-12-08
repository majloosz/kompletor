# Fakturownia

Fakturownia to program do dokumentów sprzedaży zamiast wFirmy. Kompletor nadal prowadzi swój magazyn i może aktualizować stan oraz ceny wskazanych produktów z Fakturowni. Na pozostałych produktach synchronizacja nic nie zmienia.

## Ustawienia firmy

1. Otwórz **Ustawienia → Dokumenty i faktury → Dokumenty sprzedaży**. Przy stanie prowadzonym w wFirmie rozlicz dokumenty w toku, zwroty i ruchy do potwierdzenia. Wybierz **Kompletor prowadzi stan sam** i program **Fakturownia**.
2. Rozwiń **Ustawienia Fakturowni**. Wpisz subdomenę konta, token API, numer magazynu i kody SKU (po jednym w wierszu). Do cen wybierz cennik Fakturowni w PLN z cenami brutto oraz istniejący cennik Kompletora ze źródłem **Kompletor** w PLN. Numer klienta na rezerwacji jest opcjonalny. Token i subdomena są szyfrowane po stronie serwera. Puste pola tych dwóch wartości nie usuwają zapisanych sekretów.
3. Włącz potrzebne funkcje osobno: stany, ceny, rezerwacje lub **Wystawiaj faktury z Kompletora**. Zostaw **Suchy przebieg (bez zapisów)** i zapisz. Żadna funkcja nie jest domyślnie włączona. W trybie suchym worker zapisuje w logu podsumowanie, ale nie zmienia stanów ani cen, nie zakłada ani nie zwalnia rezerwacji i nie wystawia dokumentów.

## Co robi worker

- Zadanie `fakturownia` budzi się co 2 minuty. Odczyt katalogu odbywa się co 10 minut od ostatniego udanego przebiegu danego procesu. Zmiana konfiguracji lub restart może uruchomić odczyt wcześniej. Produkt jest dopasowany po SKU Kompletora i kodzie Fakturowni. Jeśli towar jest w kartotece, ale nie ma go na liście magazynu, jego stan wynosi zero. Niejednoznaczny kod, nieczytelny stan albo nierozliczona rezerwacja to pominięcie, nie nadpisanie. Stan zmienia się korektą rdzenia, więc przy niezależnie włączonym zapisie do kanału może trafić do sklepu.
- Rezerwacje `REZ/<id>` dotyczą nowych zamówień z aktywnych kont i tylko wybranych produktów. Przed usunięciem Kompletor sprawdza numer, rodzaj i magazyn dokumentu oraz brak powiązania z fakturą lub WZ. Jeżeli połączenie zostało przerwane, najpierw szuka rezerwacji po numerze. Dokumenty wymagające sprawdzenia trafiają do alertów magazynu.
- Przy włączonym wystawianiu Kompletor pobiera dane zamówienia z aktywnego konta i wystawia fakturę lub paragon bez fiskalizacji. Fakturę zleca do KSeF tylko z polskim NIP-em lub numerem VAT UE potwierdzonym w VIES. PDF jest dostępny z karty zamówienia i listy faktur dla osób z uprawnieniami do faktur i danych klientów. Niejasny wynik zapisu worker rozstrzyga po referencji `oid`. Przełączenie z trybu suchego na zapis nie wznawia zaległych rezerwacji ani dokumentów sprzed przełączenia.
- Automaty nie wysyłają korekt do Fakturowni. Wystaw je ręcznie w programie, który wystawił dokument. Zamówienia w walutach innych niż PLN pozostają do ręcznego wystawienia.

## Sprawdzenie przed uruchomieniem

1. Na odizolowanym koncie z danymi testowymi sprawdź, czy token odczytuje magazyny, pozycje wybranego magazynu, cennik i PDF istniejącego dokumentu. Porównaj stan i cenę znanego SKU z panelem Fakturowni. Potwierdź sposób liczenia stanu dostępnego i fizycznego oraz zachowanie pustych stron i duplikatów.
2. Przed zezwoleniem na zapis odizoluj pojedyncze konto kanału i wyłącz dla niego równoległe wystawianie oraz rezerwowanie w poprzednim systemie. Po osobnej akceptacji sprawdź na koncie testowym: rezerwację i anulowanie, fakturę i paragon, rozchód, ponowienie po niejasnym wyniku i PDF. Zweryfikuj ustawienia testowego KSeF; nie próbuj wysyłki do produkcyjnego KSeF ani fiskalizacji w ramach testu. Sprawdź z księgowością reguły VAT i ręcznej korekty.
3. Przed wdrożeniem przejdź pełne CI i sprawdź kopię bazy oraz dostępność poprzedniego obrazu. Zbuduj jeden obraz dla ról `web` i `worker` zgodnie z [instrukcją instalacji i kopii zapasowych](../instalacja.md). Role muszą używać tej samej konfiguracji kluczy szyfrujących firmę. Po migracji sprawdź `/api/health`, aktywność kolejki i wynik przebiegu z wyłączonymi zapisami. W razie problemu wstrzymaj zapisy, zachowaj dane prób i porównaj dokumenty w obu systemach przed ponowieniem. Cofnięcie obrazu nie cofa dokumentów w Fakturowni.
