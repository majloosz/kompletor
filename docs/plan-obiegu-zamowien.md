# Pilotaż obiegu zamówień w Kompletorze

Jak przejąć zamówienia z WooCommerce i Allegro, zarezerwować towar w Fakturowni i wystawić dokument po nadaniu paczki.

## Przebieg zamówienia

1. Zaimportuj zamówienie z WooCommerce albo Allegro i sprawdź pozycje, płatność oraz dane dostawy. Pilotaż obejmuje te dwa kanały. Do obiegu trafiają zamówienia przyjęte od daty włączenia rezerwacji na kontach w trybie „Praca”.
2. Przyjmij zamówienie do logicznego ZK w Kompletorze. Powiąż wszystkie pozycje magazynowe z towarami Fakturowni po SKU. Zbieranie wymaga pełnej rezerwacji lokalnej w jednym magazynie i potwierdzonego RES w Fakturowni. Po anulowaniu sprawdź zwolnienie RES. Przy brakującym lub niejednoznacznym SKU popraw powiązanie i poczekaj na ponowienie.
3. Spakuj całe zamówienie do jednej paczki. Dobierz zapisany profil do reguły ShipX albo Wysyłam z Allegro. Utwórz przesyłkę główną i pobierz etykietę z potwierdzonym numerem przesyłki. Automat wymaga statusu „Spakowane”. Podziały, braki i odrzucone pozycje blokują automatyczną sprzedaż.
4. Po pobraniu etykiety i numeru przesyłki Kompletor zwalnia RES i wystawia PA albo FS w Fakturowni. Potwierdza WZ powiązane ze sprzedażą, a gdy dokument ma trafić do KSeF, czeka na status przyjęcia i identyfikator KSeF. Zapisuje zaszyfrowany PDF lokalnie przy zamówieniu.
5. Przy zamówieniu z Allegro Kompletor przekazuje FS jako PDF w formularzu multipart z numerem faktury i czeka na akceptację pliku. PA przekazuje jako link do PDF Fakturowni. Allegro musi zaakceptować domenę linku, a dokument musi być widoczny na liście dokumentów zamówienia. Dopiero po zapisie lokalnego PDF i potwierdzeniu przekazania w Allegro, jeśli dotyczy, Kompletor zmienia status na „Wysłane”. Na stanowisku osobno sprawdź fizyczny wydruk i przekazanie paczki przewoźnikowi.

## Przełączniki pilotażu

- W ustawieniach dokumentów wybierz Fakturownię, skonfiguruj konto i magazyn. Uzgodnij dział i wyjątki VAT dla SKU używanych w pilotażu. Synchronizacja stanów i cen ma osobne przełączniki i może pozostać wyłączona.
- Zacznij od podglądu importu i trybu „Suchy przebieg” Fakturowni. Suchy przebieg służy do sprawdzenia planu. Próby zapisu RES, sprzedaży i przekazania dokumentu wykonaj osobno w środowisku testowym.
- Do próby zapisów włącz „Zakładaj i zwalniaj rezerwacje”, „Obieg ZK i automatyczna sprzedaż po nadaniu” oraz tryb „Zapis w Kompletorze i Fakturowni”. Przełącznik obiegu uruchamia też automat dokumentów. Ustaw tryb „Praca” na jednym koncie pilotażowym. Dla Allegro sprawdź adapter z włączonym zapisem i uprawnienia do zapisu zamówień. Base pozostaje poza operacjami obsługiwanymi przez Kompletor na tym koncie.
- Sprawdź zapisany profil paczki, wagę, wymiary, usługę i pobranie oraz format etykiety i drukarkę. Dla Allegro potwierdź akceptację domeny PDF PA na koncie pilotażowym.

## Przeniesienie ustawień z Base

- Z aplikacji rezerwacji przenieś numer magazynu, dział, miejsce wystawienia, klienta rezerwacji i numer karty usługi dostawy. Przy płatnej wysyłce sprawdź też stawkę VAT dostawy. Brak lub błędna karta usługi wstrzymuje sprzedaż.
- W pliku `app/documents.py` poprzedniej aplikacji lista `CARD_VAT_SKUS` odpowiada polu „SKU ze stawką VAT z karty Fakturowni”. Listę `RECEIPT_VAT8_SKUS` przenieś do pola „SKU ze zmianą VAT z 23% na 8% na paragonie” tylko przy włączonym wcześniej `ORDERS_RECEIPT_VAT8`.
- Worker sprawdza zamówienia co dwie minuty. Przy przedpłacie wymaga rzeczywistej daty i zgodnej kwoty. Pobranie pozostaje nierozliczone. Wystawienie PA w Fakturowni nie uruchamia fiskalizacji w Kompletorze.
- Włączenie obiegu ustala nową datę graniczną. Dotyczy wszystkich kont WooCommerce i Allegro w trybie „Praca”. Przed przełączeniem sprawdź listę tych kont. Wcześniejsze zamówienia dokończ w poprzednim systemie. Przy anulowaniu po rozpoczęciu sprzedaży sprawdź w Fakturowni potrzebę korekty.

## Lista kontrolna operatora

- [ ] Zaimportuj po zamówieniu z WooCommerce i Allegro. Porównaj z Base pozycje, ilości, płatności, sposób dostawy i numer przesyłki. Sprawdź, że ponowny import nie tworzy duplikatu.
- [ ] Sprawdź pełną rezerwację przed zbieraniem i zwolnienie po anulowaniu. Sprawdź blokadę przy brakującym SKU, ponowienie po poprawce oraz brak automatycznej sprzedaży dla niepełnej paczki.
- [ ] Nadaj paczkę przez ShipX i przez Wysyłam z Allegro. Porównaj numer na etykiecie z numerem w zamówieniu, wydrukuj etykietę i sprawdź, że ponowne kliknięcie nie tworzy drugiej przesyłki.
- [ ] Sprawdź PA i FS, także FS oczekującą na przyjęcie przez KSeF. Porównaj klienta, dane nabywcy, kwoty i VAT. Potwierdź powiązanie sprzedaży z właściwym WZ, pojedynczy rozchód i dostępność PDF przy zamówieniu.
- [ ] Odczytaj w Allegro zaakceptowany PDF FS i zaakceptowany link PA. Przy błędzie domeny, odrzuceniu pliku lub oczekiwaniu na weryfikację sprawdź, że zamówienie pozostaje „Spakowane”.
- [ ] Po błędzie lub przerwaniu sprawdź komunikat i stan u dostawcy przed ręczną próbą. Potwierdź brak drugiej sprzedaży, WZ i przekazania dokumentu. W razie niejednoznacznego wyniku sprawdź, czy poprzedni zapis dotarł. Potwierdź „Wysłane” dopiero po zakończeniu całej ścieżki.
- [ ] Przed rozszerzeniem pilotażu wykonaj testy jednostkowe, integracyjne na izolowanej bazie i kompilację. Zapisz wyniki prób na kontach oraz wydruku na fizycznej drukarce.

## Cofnięcie pilotażu

Wstrzymaj przyjmowanie nowych zamówień do obiegu na koncie pilotażowym. Uzgodnij paczki w toku, numery przesyłek, otwarte RES, PA lub FS, WZ, KSeF i dokumenty przekazane do Allegro. Rozlicz otwarte rezerwacje przed zmianą trybu Fakturowni lub wyłączeniem obiegu. Przywróć poprzednie ustawienia i automaty Base tylko dla uzgodnionych operacji. Zachowaj historię i PDF. Przełączaj po jednym koncie i sprawdź, czy rozpoczęte operacje nie zostały powtórzone.
