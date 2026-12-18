# Pilotaż obiegu zamówień w Kompletorze

Jak przejąć zamówienia z WooCommerce i Allegro, zarezerwować towar w Fakturowni i wystawić dokument po nadaniu paczki.

## TODO projektu przed zastąpieniem BaseLinkera

Stan po wdrożeniu na Mikrusie 12.12.2026. Automatyczny obieg ZK jest wyłączony.

- [ ] **WooCommerce** działa w trybie „Praca”. Sprawdzić na zamówieniu, czy sklep otrzymuje właściwy status i numer przesyłki.
- [ ] **Allegro** działa w trybie „Cień”. Porównać import z Base, sprawdzić uprawnienia do zapisu i przełączyć tylko konto pilotażowe na „Pracę”. Drugie pozostawić w „Tylko podgląd”.
- [ ] **Wysyłam z Allegro** obsługuje Allegro DPD. Sprawdzić nadanie, numer przesyłki i wydruk etykiety.
- [ ] **InPost ShipX** obsługuje Allegro InPost na stawkach Allegro. Sprawdzić token, ID organizacji, reguły i usługę na etykiecie.
- [ ] **Base Courier** obsługuje Woo InPost (paczkomat i kurier). Sprawdzić [reguły i przyciski](przesylki.md). Sklep nie oferuje DPD.
- [ ] **Fakturownia** wymaga podłączenia konta. Ustawić domenę i token, przenieść ustawienia z Base i sprawdzić rezerwacje, paragony oraz faktury.
- [ ] **Profile paczek** trzeba utworzyć. Przypisać przyciskom usługi, wymiary, wagę i drukarkę dla trzech sposobów nadawania.
- [ ] **Instalator Kompletor Druk**. Wyjaśnić błąd testu wykrywania procesu, uruchomić testy na Windows i udostępnić instalator do pobrania z panelu na Mikrusie.
- [ ] **Stanowisko Windows**. Zainstalować program na komputerze magazynowym, połączyć go z Kompletorem, przypisać drukarkę termiczną do etykiet i wykonać wydruk próbny.
- [ ] **Automatyczny wydruk po nadaniu**. Sprawdzić osobno Base Courier, ShipX i Wysyłam z Allegro. Po kliknięciu przycisku nadania na właściwej drukarce powinna wyjść dokładnie jedna czytelna etykieta, bez otwierania PDF i dodatkowych kliknięć.
- [ ] **Przełączenie z Base** przeprowadzić po próbach z listy kontrolnej operatora. Przed pierwszym rzeczywistym zapisem w Kompletorze wyłączyć w Base te same operacje dla zamówień pilotażowych. Pozostałe zamówienia nadal obsługiwać w Base.

## Plan wdrożenia rozwiązań z OpenLinkera

Cel dla magazynu to jedno nadanie, właściwa etykieta na kartonie i jeden dokument sprzedaży. Poniższe zadania rozszerzają TODO powyżej. To plan prac, a nie opis dostępnych funkcji. Pomijamy punkt E, czyli konfigurowalne kroki pakowania. Obecne potwierdzanie uwag klienta zostaje.

Wzorcem jest [OpenLinker z 11.12.2026](https://github.com/openlinker-project/openlinker/tree/b909147a5861b7f7d2f4cef2f3d9e9fdf03bb3bc). Zachowujemy aplikację, bazę, agenta Windows i integracje Kompletora. Każdy etap ma osobny test odbioru.

### Etap 1. Przed wyłączeniem Base

Zacząć od testów 1.1. Równolegle przygotować stanowisko Windows z TODO. Pozycje 1.2–1.4 można realizować niezależnie. Widok 1.5 zbiera ich wyniki. Na koniec powtórzyć test 1.1 na gotowym stanowisku.

#### 1.1. Test całego zamówienia

- [ ] Rozszerzyć scenariusze z `tests/fakturownia-obieg.integration.test.ts` i testy nadań o przejście przez panel magazyniera. Dwa podstawowe przypadki to WooCommerce InPost z Base Courier i paragonem oraz Allegro z Wysyłam z Allegro i fakturą. Dodać Allegro z paragonem oraz pobranie.
- [ ] W każdym przebiegu śledzić to samo zamówienie od importu przez ZK, RES, skanowanie, spakowanie i nadanie do wydruku, PA lub FS, WZ, PDF i statusu „Wysłane”. Dla Allegro sprawdzić przyjęcie faktury lub linku do paragonu. Osobno sprawdzić anulowanie przed nadaniem i zwolnienie RES.
- [ ] W CI użyć izolowanej bazy i kontrolowanych odpowiedzi dostawców. Przerwać proces przy braku SKU, częściowej paczce, opóźnionej etykiecie, awarii drukarki, utracie odpowiedzi Fakturowni i odrzuceniu PDF. Po wznowieniu sprawdzić identyfikatory oraz liczbę przesyłek, dokumentów, rozchodów i zleceń druku.
- [ ] Zgodnie z [testem całego procesu OpenLinkera](https://github.com/openlinker-project/openlinker/tree/b909147a5861b7f7d2f4cef2f3d9e9fdf03bb3bc/apps/e2e/tests/golden-path/full-flow) oddzielić wynik automatyczny od potwierdzeń operatora. Zapisać wersję, datę, wynik i identyfikatory prób. Brak potwierdzenia oznaczyć jako „niesprawdzone”.

**Odbiór.** Przed aktualizacją przechodzi część automatyczna bez rzeczywistych zakupów etykiet. Przed przełączeniem konta operator dodatkowo potwierdza czytelność kodu na wydruku, zgodność numerów, stan w Fakturowni i dokument widoczny w Allegro.

#### 1.2. A. Kontrola wydruku przy zamykaniu paczki

- [x] Na stanowisku pokazać wynik zlecenia dla konkretnej przesyłki. Użyć `lib/wysylka/stan-druku-etykiety.ts`, `lib/druk/klucz-etykiety.ts` i stanu agenta. Rozróżnić brak zlecenia, oczekiwanie, przyjęcie przez Windows, błąd i wygaśnięcie. Zrobione: pasek „Wydruk etykiety” w `app/(stanowisko)/stanowisko/druk-paczki.tsx` (dane z `drukPaczki()` w `lib/wysylka/druk-paczki.ts`), testy jednostkowe w `lib/wysylka/druk-paczki.test.ts`.
- [x] Na wzór [ekranu zamkniętej paczki](https://github.com/openlinker-project/openlinker/blob/b909147a5861b7f7d2f4cef2f3d9e9fdf03bb3bc/apps/web/src/features/bench/components/bench-closed.tsx) wstrzymać automatyczne otwieranie następnej paczki przy problemie z drukiem. Dać wybór sprawdzenia kolejki, ponownego wydruku tej samej etykiety, drukarki zapasowej lub odłożenia paczki do wyjaśnienia. Przy nieznanym wyniku najpierw sprawdzić, czy etykieta już wyszła. Zrobione: `drukBlokada` w `app/(stanowisko)/stanowisko/stanowisko.tsx` ukrywa „Następne zamówienie” i blokuje skan następnej karty po nadaniu. Blokadę zdejmuje tylko decyzja operatora („Etykieta jest na paczce” albo „Odłóż paczkę do wyjaśnienia”). Wstrzymanie obejmuje każdą paczkę z przesyłką, nie tylko te z problemem z drukiem. Pasek w `druk-paczki.tsx` ma też „Sprawdź kolejkę druku”, „Ponów wydruk tej etykiety” i „Drukuj zapasowo”. Ponowienie w `ponowDrukPaczki` (`akcje-druku.ts`) używa istniejącej etykiety (`etykietaPrzesylkiPoId`). Gdy zlecenie już istnieje, serwer i UI wymagają zaznaczenia „Sprawdziłem wydruk i kolejkę Windows”. Reguły są w `mozliwePonowienieDruku` i `drukarkiZapasowe` (`lib/wysylka/druk-paczki.ts`). Testy: `lib/wysylka/druk-paczki.test.ts`, `stanowisko-ostrzezenie.test.ts` (błąd druku → odłożenie; wygaśnięcie → sprawdzenie → potwierdzenie), `tests/etykieta-wspolny-druk.integration.test.ts`.
- [ ] Zachować ustalony moment sprzedaży. Dla całego spakowanego zamówienia wystarczą gotowa etykieta i numer przesyłki. Problem z drukiem pozostaje widoczny również po zmianie statusu na „Wysłane”. Widoczność po „Wysłane” jest zrobiona: `sprawaDruku` (`lib/panel/sprawy-obiegu.ts`, `sprawy-obiegu-dane.ts`) nie zależy od statusu zamówienia, a pomija tylko zamówienia ANULOWANE. Sprawa znika po potwierdzeniu etykiety albo wyniku OK nowego zlecenia (`tests/sprawy-obiegu.integration.test.ts`, „zachowuje stan … po zmianie statusu”). Stan widać też w drodze paczki na karcie zamówienia (`app/(panel)/zamowienia/[id]/droga-paczki.tsx`). Moment sprzedaży (PA/FS) nie był weryfikowany w tym zadaniu, więc pozycja pozostaje otwarta.

**Odbiór.** Odłączyć drukarkę, wznowić pracę i sprawdzić wydruk zapasowy. Ponowienie korzysta z istniejącej etykiety. Nie powstaje nowa przesyłka ani sprzedaż. Przyjęcie do kolejki Windows nie potwierdza fizycznego wydruku.

#### 1.3. C. Utrata połączenia podczas skanowania

- [x] Sprawdzić, kiedy `lib/stanowisko` i ekran pakowania zapisują liczniki. Rozróżnić skany lokalne i potwierdzone. Jeżeli serwer zapisuje dopiero całą paczkę, najpierw dodać zapis postępu sesji. Zrobione: ekran zapisuje liczniki po każdej zmianie, nie dopiero przy całej paczce (`zapiszIlosci` w `app/(stanowisko)/stanowisko/stanowisko.tsx` → `POST /api/stanowisko/postep` → `postepCwiczenia` w `lib/stanowisko/cwiczenie.ts`, pole `PackDrill.progress`). Liczniki są bezwzględne i mają wersję, więc powtórzony albo spóźniony zapis nie dolicza sztuk. Okno rozróżnia liczniki lokalne (`zebrane`) od potwierdzonych przez serwer (`potwierdzone`). „Spakowano” odmawia, gdy wersja postępu jest nieaktualna (`NieaktualnyPostep`). Reguła zapisu jest w `postepPoOperacji` (`lib/stanowisko/postep.ts`). Testy: `lib/stanowisko/postep.test.ts`, `tests/pakowanie-przejecie-a424.integration.test.ts`.
- [ ] Wzorując się na [kontroli dostępności stanowiska](https://github.com/openlinker-project/openlinker/blob/b909147a5861b7f7d2f4cef2f3d9e9fdf03bb3bc/apps/web/src/features/bench/hooks/use-bench-reachability.ts), wykrywać też brak odpowiedzi serwera przy działającym Wi-Fi. Wstrzymać skanowanie, zamknięcie i nadanie. Pokazać ostatnią potwierdzoną pozycję i liczbę sztuk. Zrobione: ekran co 5 s i po zdarzeniu `online` woła `GET /api/stanowisko/postep`, które sprawdza też bazę (`sprawdzPolaczenie` w `polaczenie.ts`, limit 3,5 s). Każda odpowiedź inna niż 204, przekroczony czas albo brak odpowiedzi na zapis włącza tryb „Brak połączenia z serwerem. Pakowanie i nadawanie wstrzymane.”. W tym trybie pole skanu, liczniki, „Spakowano”, nadanie, druk paczki i okienka są wyłączone. Pasek pokazuje ostatnią potwierdzoną pozycję z liczbą jej sztuk oraz liczbę potwierdzonych pozycji (`ostatniaPotwierdzona`). Testy: `polaczenie.test.ts`, `postep.test.ts` i `stanowisko-ostrzezenie.test.ts` („serwer nie odpowiada przy działającym Wi-Fi…”). Otwarte: pasek nie pokazuje łącznej liczby potwierdzonych sztuk, a wstrzymanie nadania jest sprawdzone w kodzie, bez testu UI. Wygasła sesja (401) też wygląda jak „Brak połączenia”.
- [ ] Po powrocie sieci pobrać stan zamówienia, właściciela sesji i wynik ostatniej operacji. Wskazać, które sztuki wymagają sprawdzenia. Nie odtwarzać automatycznie niepotwierdzonych skanów ani nadań. Zrobione: przerwana operacja zostaje w `sessionStorage` (także po odświeżeniu). Po powrocie ekran tylko odczytuje stan (`typ: 'odczytaj'` z kluczem przerwanego zapisu). Serwer unieważnia zapis, który nie dotarł, więc spóźnione żądanie i spóźnione „Spakowano” nic nie zapiszą. Serwer zwraca też potwierdzony wynik („spakowane” albo „Nie spakowano”) albo blokadę po przejęciu przez inną osobę („przejęte przez … z tego okna nic się już nie zapisze”). Liczniki wracają z potwierdzonego zapisu, a pasek wskazuje z nazwy pozycje do sprawdzenia w paczce (`poPowrocieSieci`). Po przerwanym nadaniu ekran zostaje przy paczce z „Sprawdź stan przesyłki i etykiety przed kolejnym nadaniem.”. Nic nie jest wysyłane ponownie. Testy: `postep.test.ts`, `stanowisko-ostrzezenie.test.ts` (utrata odpowiedzi, odświeżenie, przejęcie w czasie przerwy), `tests/pakowanie-przejecie-a424.integration.test.ts`. Otwarte: „Cofnij” przy braku i „Wyczyść” nie zapamiętują przerwanej operacji i nie przełączają w tryb „Brak połączenia”, więc po przerwie ekran nie wskaże braków do sprawdzenia.

**Odbiór.** Przerwać sieć przed skanem, po zapisie bez odpowiedzi i podczas nadania. Odświeżyć ekran. Każda sztuka liczy się raz, a po przejęciu zamówienia przez inną osobę stara sesja nie wznawia pracy.

#### 1.4. B. Kolejka według terminu wysyłki

- [x] Sprawdzić import terminu nadania Allegro i jego odświeżanie. W `lib/pakowanie/harmonogram.ts` i `kolejka.ts` połączyć go z ostatnim możliwym odbiorem kuriera przed terminem. Odróżnić godzinę odbioru od granicznej godziny składania zamówień. Przy braku godziny pokazać sam dzień. Zrobione: import czyta `delivery.time.dispatch.to` (`allegroOrderFromApi` w `lib/adaptery/allegro.ts`). Zapisuje chwilę w UTC albo sam dzień RRRR-MM-DD, a zły zapis pomija (`lib/adaptery/allegro.test.ts`). Termin trafia do `Order.channelDispatchDue` przy przyjęciu i zmianie rewizji (`lib/rdzen/zamowienia.ts`). Odświeża się też przy odczycie „bez zmian” (`handleChannelOrder` w `lib/cien/odczyt-zamowien.ts`). Zapis terminu przy przyjęciu sprawdza `tests/sprawy-obiegu.integration.test.ts`. `lastPickupBy` (`harmonogram.ts`) szuka ostatniego odbioru przed terminem. Pomija weekendy, święta (z Wigilią) i dni zamknięte przez „Przyjechał”, a godzinę liczy w czasie warszawskim. `terminKolejki` (`kolejka.ts`) sortuje według tego odbioru. Ostrzega „Brak dostępnego odbioru przed terminem Allegro”, „Minął termin nadania Allegro” i „Brak harmonogramu odbiorów”. Pomija nieopłacone zamówienia i konta w podglądzie (`czekaNaWysylke`, `bezTerminuWCieniu`). Godzina „wyślemy dziś do” przydziela odbiór tylko zamówieniom spoza Allegro (`planowanyDzien`). Odliczanie i „Odbiór …” zawsze używają godziny odbioru. Termin bez godziny ekran pakowania pokazuje jako sam dzień (`TerminZamowienia` w `app/(panel)/pakowanie/page.tsx`). Testy: `lib/pakowanie/termin-kolejki.test.ts` (letnia i zimowa zmiana czasu, weekend, święto z terminem bez godziny, wcześniejszy przyjazd kuriera, termin przed kolejnym odbiorem, minięty termin, brak harmonogramu, płatność i podgląd). Otwarte: ekran pakowania nie pokazuje godziny „wyślemy dziś do”, widać ją tylko w Ustawienia → Wysyłka i druk → Przewoźnicy. Czy pokazywać ją magazynierowi, decyzja Miłosza. Odświeżenie przy „bez zmian” zapisuje termin tylko wtedy, gdy rewizja zamówienia w rdzeniu odpowiada rewizji z kanału. Ta ścieżka nie ma jeszcze testu integracyjnego: zmiana `dispatch.to` przy tej samej rewizji powinna nadpisać `channelDispatchDue`.
- [x] Dodać [odliczanie czasu](https://github.com/openlinker-project/openlinker/blob/b909147a5861b7f7d2f4cef2f3d9e9fdf03bb3bc/apps/web/src/features/bench/lib/bench-queue-deadline.ts) i widok „Najpilniejsze” obok grupowania według kuriera. Pozwolić ręcznie przypiąć zamówienie na początku i cofnąć przypięcie bez zmiany terminu. Zrobione: przy zamówieniu z terminem ekran pakowania pokazuje odliczanie „do odbioru …”, „do nadania …” albo „po czasie …” (`Odliczanie` w `app/(panel)/pakowanie/odliczanie.tsx`, zegar odświeżany co 15 s, tekst z `opisOdliczania` w `lib/pakowanie/odliczanie.ts`). Odliczanie liczy do godziny odbioru, a bez niej do chwili nadania Allegro (`TerminZamowienia` w `page.tsx`). Nad kolejką są zakładki „Według kuriera” i „Najpilniejsze” (`?kolejnosc=pilne`). „Najpilniejsze” to jedna lista niespakowanych zamówień ze wszystkich kurierów (`najpilniejsze` w `lib/pakowanie/kolejka.ts`, wołane z `packingQueue` w `dane.ts`). Kolejność ustala `porownajPilnosc`: najpierw przypięte (ostatnio przypięte na górze), potem z ostrzeżeniem terminowym, potem według odbioru albo terminu, a na końcu bez terminu, od najstarszego. „Przypnij” i „Odepnij” w wierszu (`przypnijDoKolejki` w `app/(panel)/pakowanie/akcje.ts`) zapisują tylko `Order.packingPinnedAt`. Termin (`channelDispatchDue`) się nie zmienia, a spakowanego zamówienia nie da się przypiąć ani odpiąć. Testy: `lib/pakowanie/termin-kolejki.test.ts` (dwa przypięte, przypięte przed ostrzeżeniem, odpięcie wraca do kolejności terminowej, przypięcie nie zmienia terminu, łączenie kurierów bez spakowanych), `lib/pakowanie/odliczanie.test.ts`, `tests/sprawy-obiegu.integration.test.ts` (przypięcie i odpięcie w „Najpilniejsze” bez zmiany terminu, odmowa dla SPAKOWANE). Otwarte, do decyzji Miłosza:
  - Przypięcie działa tylko w „Najpilniejsze”. W „Według kuriera” przycisk „Przypnij” jest widoczny, ale nie zmienia kolejności w grupie kuriera (tam od najstarszego). Ukryć przycisk w tym widoku czy sortować grupę z przypiętymi na górze?
  - Przypięcie nie jest czyszczone po spakowaniu. Gdy zamówienie wróci ze SPAKOWANE do pakowania, wróci przypięte na górę „Najpilniejsze”, a po spakowaniu nie da się go odpiąć. Czyścić `packingPinnedAt` przy „Spakowano”?
  - W „Najpilniejsze” nie ma pasków kurierów („Przyjechał”, „Zamów kuriera”, liczniki), a zamówienia nie mają oznaczenia przewoźnika poza terminem. Dodać kuriera w wierszu albo skrót paska?
  - Termin Allegro bez godziny (sam dzień) nie ma odliczania, gdy brakuje harmonogramu albo odbioru przed terminem. Widać wtedy tylko dzień. Odliczać do końca dnia jak przy sortowaniu, czy zostawić sam dzień?
  - Przypięty wiersz nie ma oznaczenia poza przyciskiem „Odepnij”. Dodać odznakę „przypięte”?

**Odbiór.** Sprawdzić święto, weekend, zmianę czasu, brak harmonogramu, wcześniejszy odbiór i termin Allegro wcześniejszy niż kolejny odbiór. Gdy nie ma już pasującego odbioru, pokazać ostrzeżenie. Zachować obecne reguły płatności i trybu podglądu.

#### 1.5. Jeden widok spraw do wyjaśnienia

- [ ] Rozszerzyć istniejące „Wymaga działania” o brak SKU lub RES, zagrożony termin, problem z drukiem, brak PA lub FS, brak PDF i odrzucenie dokumentu przez Allegro. Awarię wspólnej drukarki pokazać raz z listą dotkniętych paczek.
- [ ] Przy każdej sprawie pokazać przyczynę, czas oczekiwania, ostatni potwierdzony etap i właściwą akcję. Przy niepewnym wyniku zapisu najpierw sprawdzić stan u dostawcy. Oddzielić zwykłe oczekiwanie na KSeF od błędu wymagającego działania.

**Odbiór.** Wywołać każdy problem z 1.1. Operator znajduje zamówienie także po zmianie statusu. Po naprawie znika wyłącznie rozwiązany problem. Magazynier widzi tylko dostępne mu dane i czynności.

### Etap 2. Usprawnienia nadawania po pilotażu

#### 2.1. Automatyczne nadanie po zamknięciu kartonu

- [ ] Prześledzić istniejące akcje i profile w `lib/wysylka`. Uzupełnić brakujące warunki w jednym mechanizmie nadania. Włączyć opcjonalnie dla wybranego stanowiska i reguły. Pozostawić dotychczasowe przyciski.
- [ ] Po zapisaniu „Spakowane” automatycznie nadać wyłącznie kompletne zamówienie z jednoznacznym profilem, prawidłową usługą, wagą, wymiarami i pobraniem. Przy kilku profilach poprosić o wybór. Przy istniejącej przesyłce pokazać jej wynik. Utworzenie etykiety nie może ponownie uruchomić nadania.

**Odbiór.** Dla Base Courier, ShipX i Wysyłam z Allegro sprawdzić podwójne kliknięcie, ponowne otwarcie ekranu, opóźniony numer i nadanie przyciskiem. Powstaje jedna przesyłka i jedno automatyczne zlecenie wydruku. Pakowanie próbne nie kupuje etykiety.

#### 2.2. D. Zmiana gabarytu i wymiana etykiety

- [ ] Dla każdej usługi Base Courier, ShipX i Wysyłam z Allegro sprawdzić w aktualnej dokumentacji i środowisku testowym możliwość zmiany wymiarów, anulowania, koszt, dopuszczalne statusy oraz aktualizację śledzenia w kanale. Bez potwierdzenia pozostawić ręczne wyjaśnienie.
- [ ] Wzorując się na [wymianie etykiety](https://github.com/openlinker-project/openlinker/blob/b909147a5861b7f7d2f4cef2f3d9e9fdf03bb3bc/apps/web/src/features/bench/lib/bench-label-replace.ts), pokazać stary i nowy profil oraz skutki przed zatwierdzeniem. Preferować zmianę istniejącej przesyłki. Przy konieczności anulowania czekać na potwierdzenie przewoźnika. W razie odmowy zachować dotychczasową etykietę.
- [ ] Zachować historię obu numerów, uniemożliwić wydruk unieważnionej etykiety i zaktualizować śledzenie. Przy błędzie po anulowaniu skierować paczkę do 1.5. Zachować blokadę anulowania po rozpoczęciu sprzedaży do czasu osobnej weryfikacji takiej korekty.

**Odbiór.** Sprawdzić zmianę A na B, odmowę, utratę odpowiedzi i nieudane ponowne nadanie. Tylko jedna etykieta może być aktywna. Wymiana nie uruchamia kolejnej sprzedaży, rezerwacji ani WZ.

### Etap 3. Rozszerzenia i oferty

- [ ] **3.1. Rozszerzenia.** Porównać istniejące adaptery Kompletora z [zasadami rozszerzeń OpenLinkera](https://github.com/openlinker-project/openlinker/blob/b909147a5861b7f7d2f4cef2f3d9e9fdf03bb3bc/docs/plugin-author-guide.md). Opisać obsługiwane operacje, wymagane pola, błędy i sposób sprawdzenia wyniku. Zacząć od możliwości wymiany etykiety z 2.2. Wspólny test dla obu przewoźników ma potwierdzić, że panel pokazuje tylko dostępne działania. Zachować aktualny sposób uruchamiania aplikacji.
- [ ] **3.2. Oferty Allegro.** Rozszerzyć „Przygotuj oferty” o zapis kategorii i parametrów, podgląd zmian, [wynik każdej pozycji w partii](https://github.com/openlinker-project/openlinker/blob/b909147a5861b7f7d2f4cef2f3d9e9fdf03bb3bc/apps/web/src/features/listings/components/bulk/bulk-batch-progress-table.tsx) i publikację zaznaczonych ofert po zatwierdzeniu. Następnie dodać edycję już wystawionych ofert z podglądem różnic. Sprawdzić partię z poprawnym produktem, brakiem parametru i utratą odpowiedzi. Wznowienie nie może opublikować duplikatu ani zmienić ofert na innym koncie.

### Kolejność uruchamiania i wycofanie

Najpierw próby na izolowanych danych, następnie jedno stanowisko Windows i wydzielone zamówienia z obu kanałów. Przed próbą rzeczywistą uzgodnić zakres wyłączonych automatów Base zgodnie z TODO. Zapisać oddzielnie wyniki CI, prób na kontach i fizycznego wydruku. Etapy 2 i 3 nie blokują przejścia z Base.

Przy błędach wyłączyć nowe automatyczne nadawanie, pozostawić ręczne przyciski dla nowych paczek i uzgodnić rozpoczęte operacje z przewoźnikiem oraz Fakturownią. Dla zamówień o nieznanym wyniku nie powtarzać nadania. Pełne cofnięcie opisuje sekcja „Cofnięcie pilotażu”.

## Przebieg zamówienia

1. Zaimportuj zamówienie z WooCommerce albo Allegro i sprawdź pozycje, płatność oraz dane dostawy. Pilotaż obejmuje te dwa kanały. Do obiegu trafiają zamówienia przyjęte od daty włączenia rezerwacji na kontach w trybie „Praca”.
2. Przyjmij zamówienie do logicznego ZK w Kompletorze. Powiąż wszystkie pozycje magazynowe z towarami Fakturowni po SKU. Zbieranie wymaga pełnej rezerwacji lokalnej w jednym magazynie i potwierdzonego RES w Fakturowni. Po anulowaniu sprawdź zwolnienie RES. Przy brakującym lub niejednoznacznym SKU popraw powiązanie i poczekaj na ponowienie.
3. Spakuj całe zamówienie do jednej paczki. Dobierz zapisany profil do reguły Base Courier, ShipX albo Wysyłam z Allegro. Utwórz przesyłkę główną i pobierz etykietę z potwierdzonym numerem przesyłki. Automat wymaga statusu „Spakowane”. Podziały, braki i odrzucone pozycje blokują automatyczną sprzedaż.
4. Po pobraniu etykiety i numeru przesyłki Kompletor zwalnia RES i wystawia PA albo FS w Fakturowni. Potwierdza WZ powiązane ze sprzedażą, a gdy dokument ma trafić do KSeF, czeka na status przyjęcia i identyfikator KSeF. Zapisuje zaszyfrowany PDF lokalnie przy zamówieniu.
5. Przy zamówieniu z Allegro Kompletor przekazuje FS jako PDF w formularzu multipart z numerem faktury i czeka na akceptację pliku. PA przekazuje jako link do PDF Fakturowni. Allegro musi zaakceptować domenę linku, a dokument musi być widoczny na liście dokumentów zamówienia. Dopiero po zapisie lokalnego PDF i potwierdzeniu przekazania w Allegro, jeśli dotyczy, Kompletor zmienia status na „Wysłane”. Na stanowisku osobno sprawdź fizyczny wydruk i przekazanie paczki przewoźnikowi.
6. Reguła „Wysłane” (decyzja z 18.12.2026): zamówienie trafia do „Wysłane” dopiero, gdy dokument sprzedaży poprawnie się wystawił (PA albo FS i WZ, przy KSeF po przyjęciu), PDF jest zapisany w Kompletorze i, przy Allegro, przekazanie jest potwierdzone. Pilnuje tego bramka rdzenia (`blokadaWysylkiZk` w `lib/rdzen/przejscia.ts`) na każdej drodze: przebieg Fakturowni (`lib/fakturownia/finalizacja.ts`), „Przyjechał kurier” i przycisk na karcie. Gdy wystawienie dokumentu albo przeniesienie PDF się nie uda, zamówienie zostaje „Spakowane” i od razu trafia do Błędu: sprawa obiegu (sprzedaż, PDF albo Allegro, `lib/panel/sprawy-obiegu.ts`) w widoku „Wymaga działania” z powodem przy dokumencie. Przebieg ponawia próbę co 2 minuty bez drugiej sprzedaży i WZ; po udanej próbie sprawa znika, a zamówienie przechodzi do „Wysłane”. Zwykłe oczekiwanie na KSeF i na weryfikację PDF w Allegro nie jest Błędem i nie jest pokazywane na liście spraw. Firmy poza obiegiem ZK (program faktur „brak”, wFirma, Faktury Kompletora) działają jak dotąd: bramki ZK nie ma, a „Dokument przed wysyłką” wymaga tylko wystawionej faktury, bez przenoszenia PDF.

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
- [ ] Nadaj paczkę przez Base Courier, ShipX i Wysyłam z Allegro. Porównaj numer na etykiecie z numerem w zamówieniu, wydrukuj etykietę i sprawdź, że ponowne kliknięcie nie tworzy drugiej przesyłki.
- [ ] Sprawdź PA i FS, także FS oczekującą na przyjęcie przez KSeF. Porównaj klienta, dane nabywcy, kwoty i VAT. Potwierdź powiązanie sprzedaży z właściwym WZ, pojedynczy rozchód i dostępność PDF przy zamówieniu.
- [ ] Odczytaj w Allegro zaakceptowany PDF FS i zaakceptowany link PA. Przy błędzie domeny, odrzuceniu pliku lub oczekiwaniu na weryfikację sprawdź, że zamówienie pozostaje „Spakowane”.
- [ ] Po błędzie lub przerwaniu sprawdź komunikat i stan u dostawcy przed ręczną próbą. Potwierdź brak drugiej sprzedaży, WZ i przekazania dokumentu. W razie niejednoznacznego wyniku sprawdź, czy poprzedni zapis dotarł. Potwierdź „Wysłane” dopiero po zakończeniu całej ścieżki.
- [ ] Przed rozszerzeniem pilotażu wykonaj testy jednostkowe, integracyjne na izolowanej bazie i kompilację. Zapisz wyniki prób na kontach oraz wydruku na fizycznej drukarce.

## Cofnięcie pilotażu

Wstrzymaj przyjmowanie nowych zamówień do obiegu na koncie pilotażowym. Uzgodnij paczki w toku, numery przesyłek, otwarte RES, PA lub FS, WZ, KSeF i dokumenty przekazane do Allegro. Rozlicz otwarte rezerwacje przed zmianą trybu Fakturowni lub wyłączeniem obiegu. Przywróć poprzednie ustawienia i automaty Base tylko dla uzgodnionych operacji. Zachowaj historię i PDF. Przełączaj po jednym koncie i sprawdź, czy rozpoczęte operacje nie zostały powtórzone.
