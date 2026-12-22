# Dziennik zmian

Każde publiczne wydanie Kompletora: co się zmieniło i co zrobić przy aktualizacji. Wersje mają postać RRRR.MM.DD (data wydania).

## Zmiany forka (od wydania 2026.12.05)

Zmiany tego forka, których nie ma w wydaniach upstreamu. Wydanie upstreamu 2026.12.13 scalone 2026-12-14 (PR #13). Daty to daty commitów; w nawiasie skrót commitu albo numer PR.

### Wysyłka

- **Test granic zdarzenia „numer nadania gotowy”** (2026-12-22, tylko testy i dokumentacja): nowy `lib/wysylka/zdarzenia.test.ts` sprawdza bez bazy i sieci `przewoznikDoKanalu` i `zglosNumerNadania`. Testy obejmują pierwszeństwo przewoźnika przesyłki (także przy zamówieniu ALLEGRO), „BRAK” zastępowane przewoźnikiem zamówienia i wyjątek „BRAK” przy zamówieniu ALLEGRO, pusty przewoźnik przesyłki (null, undefined, pusty tekst) i oba puste dające „BRAK”, dokładne porównanie (z rozróżnianiem wielkości liter, bez obcinania białych znaków), brak przycinania długości oraz wiersz AuditLog (entity, id przesyłki, aktor, kopia zdarzenia z kluczami czytanymi przez plan zapisów do kanału, brak zmian przekazanego obiektu, błąd zapisu przekazany dalej). Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Test granic przełącznika nadania bez blokad** (2026-12-22, tylko testy i dokumentacja): nowy `lib/wysylka/bez-blokad.test.ts` sprawdza bez bazy i sieci `nadanieBezBlokad`, czyli odczyt `NADANIE_BEZ_BLOKAD`. Testy obejmują wartości wyłączające („0”, „false”, „nie”) i włączające („1”, „true”, „tak”) w różnej wielkości liter i z białymi znakami na brzegach (także tabulator, CR, LF i twarda spacja), wartość domyślną przy braku klucza, `undefined`, pustym tekście i samych białych znakach, klucz zapisany małymi literami, odczyt `process.env` przy każdym wywołaniu oraz pierwszeństwo jawnie przekazanego obiektu przed `process.env`. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), „Przełączniki pilotażu”.
- **Test granic przygotowania przesyłki Pocztex Kurier** (2026-12-21, tylko testy i dokumentacja): nowy `lib/wysylka/pocztapolska.test.ts` sprawdza bez bazy i sieci czyste funkcje modułu Poczty Polskiej (`formatPP`, `wyliczPrzesylkePP`, `guidZReferencji`, `adresatPP`, `nadawcaPP`, `zleceniePP`). Testy obejmują progi formatów S, M, L i XL co do centymetra, 2XL przy sumie boków 250 i 251 cm oraz najdłuższym boku 120 i 121 cm, wagę 20 / 20,001 / 30 / 30,001 kg, kolejność problemów przesyłki, jeden BLAD modułu dla każdego pobrania w złotych, referencję 15 i 16 znaków dla GUID, kod pocztowy, telefon, nazwę 60 i 61 znaków i kolejność braków adresata, podział adresu nadawcy oraz blokady `addShipment` (BLAD, niepotwierdzone ostrzeżenie, format, pobranie także 0 zł, data, masa po zaokrągleniu do grama). Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Test granic klasyfikacji błędów eNadawcy** (2026-12-21, tylko testy i dokumentacja): nowy `lib/adaptery/pocztapolska-kody.test.ts` sprawdza bez bazy i sieci klasyfikację błędów Poczty Polskiej (`klasyfikujBledy`) i rozpoznanie „nie znaleziono” przy odczycie po GUID (`jestNieZnaleziono`). Testy obejmują odstęp 0, 40 i 41 znaków we wzorcach DUPLIKAT i BUFOR, kolejność wzorców (pierwszy pasujący wygrywa), wybór najgorszego błędu z listy (TRWALY, BUFOR, PRZEJSCIOWY, DUPLIKAT tylko jako jedyny, przy remisie pierwszy), numer kodu w komunikacie (0, ujemny, brak), komunikat bez opisu eNadawcy i z „bez opisu” oraz warianty opisu „nie znaleziono” i pusty domyślny zbiór numerów. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Test granic kodów zwrotnych Orlen Paczki** (2026-12-21, tylko testy i dokumentacja): nowy `lib/adaptery/orlenpaczka-kody.test.ts` sprawdza bez bazy i sieci odczyt pola `Err` (zera wiodące, najwyżej 5 cyfr, białe znaki na brzegach, znak, kropka, wykładnik i cyfry spoza ASCII odrzucone) oraz wynik kodu przy nadaniu, anulowaniu i odczycie. Testy obejmują niezmienniki klas (OK tylko 0, ostrzeżenia 6 do 8, przejściowe 211 i 999, niepewne 300, 330, 336 i 901), sąsiadów znanych kodów, „już anulowana” (201) tylko przy anulowaniu jako OK, prośbę o „Sprawdź u przewoźnika” tylko przy nadaniu, kody spoza tabeli i zastępczy kod -1 oraz treść komunikatów. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Test granic pomocniczych funkcji ZPL** (2026-12-21, tylko testy i dokumentacja): nowy `lib/druk/zpl.test.ts` sprawdza bez bazy funkcje, z których składane są etykieta odbioru osobistego, etykieta próbna i wydruk testowy stanowiska druku. Testy obejmują zapis szesnastkowy `^`, `~` i `_` w polu `^FH_` (także ciągi znaków, tekst już zapisany jako `_5E` i wstrzyknięte `^FS^XZ^XA`), zamianę CR, LF i tabulatorów na jedną spację, pusty tekst i polskie znaki. Sprawdzają też `^FB` (szerokość 0 i brak szerokości bez zawijania, wyśrodkowanie, liczba linii), miejsce `^FR` przy odwróconym tekście, nagłówek `^CI28` z rozmiarem w punktach (100 × 150, 50 × 30 i 1 × 1 mm) oraz bufor UTF-8. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.2.
- **Test granic harmonogramu odbiorów** (2026-12-21, tylko testy i dokumentacja): nowy `lib/pakowanie/harmonogram-granice.test.ts` sprawdza zapis godziny odbioru (00:00 do 23:59, pełny obieg minut doby), walidację harmonogramu (godziny 0 i 1439, obietnica równa odbiorowi, dni 1 i 7, wartości ułamkowe i NaN), dni odbioru w święta stałe i ruchome, spóźnionego kuriera do północy w Warszawie, następny odbiór po „Przyjechał” przez Boże Narodzenie i Nowy Rok, granicę obietnicy „wyślemy dziś” co do milisekundy, zaokrąglanie minut do odbioru, opisy dni (6 i 7 dni naprzód, przełom roku) oraz minutę dnia przy zmianie czasu. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.4.
- **Test granic stref magazynu** (2026-12-21, tylko testy i dokumentacja): nowy `lib/pakowanie/strefy.test.ts` sprawdza limity stref i reguł (klucz 40 znaków, nazwa 40 po przycięciu, kolejność i priorytet 0–100 000, wzorzec 300 znaków, wzorzec zły w trybie Unicode), klucz z nazwy (32 znaki, przyrostki z pominięciem zajętych, „mieszane”), pierwszeństwo reguł o równym priorytecie, filtr stref kolejki, sortowanie po polsku oraz nazwę i kolor nieznanej strefy. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.4.
- **Test granic pilnego kuriera i strony kolejki pakowania** (2026-12-21, tylko testy i dokumentacja): `lib/pakowanie/pakowanie.test.ts` sprawdza próg 60 minut do odbioru dla pilnego kuriera (60 minut: niepilny, 1 ms mniej: pilny), odliczanie od 1 ms przed odbiorem do 1 ms po nim („do odjazdu 0:00”, „po czasie 0:01”), grupy bez zamówień do spakowania i bez harmonogramu oraz granice `pageOfQueue` (rozmiar strony i o 1 więcej, pusta kolejka, numer strony 0, ujemny i za duży, granica grupy na końcu strony). Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.4.
- **Ubezpieczenie DPD: warianty usług i 0 zł** (2026-12-20, decyzje Miłosza po PR #81): granica ubezpieczenia DPD (domyślnie 1000 zł albo wpis `dpd:PLN:…` w `bezplatneUbezpieczenie`) obejmuje teraz każdy wariant usługi `dpd_…`; wcześniej wpis `dpd:PLN:…` działał tylko dla kodu `dpd`. Wpis z dokładnym kodem wariantu (np. `dpd_classic:PLN:…`) nadal ma pierwszeństwo, a wpis nieczytelny, zdublowany albo nie w PLN jest pomijany jak dotąd. Pobranie ponad 1000 zł przy DPD nadal dostaje ubezpieczenie 1000 zł (bez zmiany). Ubezpieczenie 0 zł (np. wpis `dpd:PLN:0`) nie idzie do przewoźnika: Base Courier bez pola `cover`, ShipX bez `insurance` (także przy pobraniu 0 zł), Wysyłam z Allegro bez `insurance` (kwota poniżej grosza po zaokrągleniu). DPD bezpośrednio, GLS, Orlen Paczka i Poczta Polska ubezpieczenia nie wysyłają (bez zmian). Testy: `lib/wysylka/ubezpieczenie.test.ts`, `lib/adaptery/basecourier-zapis.test.ts`, `lib/wysylka/inpost.test.ts`, `lib/wysylka/zlecenie-allegro.test.ts`. Przy aktualizacji: firmy z wpisem `dpd:PLN:…` i usługą `dpd_…` w BL Paczce dostaną ubezpieczenie przycięte do tego wpisu zamiast do 1000 zł. Opis: [Przesyłki](docs/przesylki.md), „Ubezpieczenie do wartości towaru”.
- **Test granic stanu korekty etykiety** (2026-12-20, tylko testy i dokumentacja): `lib/wysylka/korekta-etykiety.test.ts` sprawdza `stanKorektyEtykiety` (tylko ANULOWANA zmienia stan, nowa etykieta musi mieć niepusty numer inny niż stary, stara bez numeru, dokładne porównanie numerów) oraz blok „Zmień gabaryt przesyłki” w stanach CZEKA_NA_NOWA i NOWA_GOTOWA i bez zgłoszenia. Opis i pytania do decyzji: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 2.2.
- **Test granicy zawieszenia nadania** (2026-12-20, tylko testy i dokumentacja): `lib/wysylka/mozliwosci-przewoznikow.test.ts` sprawdza próg przycisku „Sprawdź u przewoźnika” dla ShipX (4 minuty) i Wysyłam z Allegro (najdłuższy czas tworzenia plus 60 sekund). W stanie TWORZENIE przycisk pojawia się dopiero 1 ms po progu. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Test granic ubezpieczenia przesyłki** (2026-12-20, bez zmiany działania): granica DPD 1000 zł co do grosza (także wariant `dpd_…` i pobranie ponad granicę), granica z wpisu `dpd:PLN:…` w `bezplatneUbezpieczenie` (dla wariantów `dpd_…` od zmiany „Ubezpieczenie DPD: warianty usług i 0 zł” wyżej), wyższa z kwot: wartości towaru albo pobrania, zaokrąglenie do grosza, tylko PLN oraz bezpłatny limit usług InPost dla Allegro. Testy bez bazy w `lib/wysylka/ubezpieczenie.test.ts`. Opis: [Przesyłki](docs/przesylki.md), „Ubezpieczenie do wartości towaru”.
- **Test druku zapasowego etykiety** (2026-12-20, bez zmiany działania): nowsze zlecenie na drukarce zapasowej ma pierwszeństwo przed wcześniejszym ręcznym wydrukiem z wynikiem OK, blokuje ponowienie podczas przygotowania i oczekiwania, a po wygaśnięciu wymaga sprawdzenia wydruku i kolejki Windows. Testy bez bazy w `lib/wysylka/druk-paczki.test.ts`. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.2.
- **Komunikaty po niejasnym nadaniu** (2026-12-19): wynik utworzenia przesyłki głównej i dodatkowej, alert oraz odmowa wydania etykiety kierują przy module bez `reference.find` do panelu przewoźnika po referencji i „Rozstrzygnij ręcznie”. Opis: [Przesyłki](docs/przesylki.md), „Rozstrzygnij ręcznie”.

- **„Sprawdź u przewoźnika” tylko u przewoźnika, który odszukuje po referencji** (2026-12-19): karta zamówienia, stanowisko i okno „Dodaj przesyłkę” pokazują przycisk przy przesyłce niejednoznacznej albo zawieszonej tylko wtedy, gdy moduł przesyłki deklaruje `reference.find` w manifeście. Dotąd przy Base Courier przycisk zawsze kończył się odmową serwera. Przy module bez tej zdolności karta podaje referencję z prośbą o sprawdzenie w panelu przewoźnika i zostawia „Rozstrzygnij ręcznie” (bez uprawnienia: wskazówka, kogo poprosić); powód w oknie dodatkowej przesyłki nie odsyła do przycisku. Nowe czyste funkcje `przewoznikOdszukuje` i `pokazSprawdzUPrzewoznika` (`lib/wysylka/nadanie.ts`), pola `moznaSprawdzic` (widok przesyłki) i `odszukanie` (okno dodatkowej przesyłki). Logika rozstrzygania na serwerze bez zmian (odmowa zostaje jako zabezpieczenie). Testy bez bazy w `lib/wysylka/mozliwosci-przewoznikow.test.ts` i `app/(panel)/_komponenty/nadanie-przesylki.test.ts`, asercje w integracyjnych `basecourier-nadanie` i `przesylka-dodatkowa`. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Licznik „Anuluj przesyłki” zgodny z serwerem** (2026-12-19): lista przesyłek liczy i oznacza jako anulowalne tylko przesyłki, których serwer nie odrzuci przed wywołaniem adaptera. Nowa czysta funkcja `anulowalnaNaLiscie` (`lib/wysylka/lista.ts`) korzysta ze wspólnej reguły `odmowaAnulowania` / `odmowaAnulowaniaPaczki` i z `przewoznikAnuluje`. Nie liczą się już paczki przekazane kurierowi, usługi Allegro (`pickupCarrierKey` `ALLEGRO`) ani główne przesyłki zamówień wysłanych lub odebranych. Zapytanie listy czyta dodatkowo `externalRef`, `handedOverAt`, `pickupCarrierKey` i status zamówienia. Powiązania z dokumentem Fakturowni lista nadal nie sprawdza (odmawia serwer). Logika anulowania na serwerze i adaptery bez zmian. Testy bez bazy w `lib/wysylka/lista.test.ts` i `lib/wysylka/mozliwosci-przewoznikow.test.ts`. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Macierz możliwości przewoźników pilotażu** (2026-12-19, bez zmiany działania): opis operacji Base Courier, InPost ShipX i Wysyłam z Allegro (tworzenie i etykieta, anulowanie, zgłoszenie gabarytu, odszukanie po referencji, rozstrzygnięcie ręczne, zamawianie kuriera, śledzenie), wymaganych pól, typowych błędów i sprawdzenia wyniku. Opis miejsc, w których panel decyduje o przyciskach, i luk do decyzji (licznik „Anuluj przesyłki” na liście, „Sprawdź u przewoźnika” przy Base Courier). Nowy test bez bazy `lib/wysylka/mozliwosci-przewoznikow.test.ts` sprawdza zgodność manifestu, metod adaptera i reguł panelu. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Odmowa anulowania przekazanej paczki lub usługi Allegro** (2026-12-19): serwer i przycisk korzystają ze wspólnej reguły `odmowaAnulowaniaPaczki`. Zapisane `handedOverAt` albo `pickupCarrierKey` równe `ALLEGRO` blokują anulowanie przed wywołaniem adaptera, również przy bezpośrednim wywołaniu akcji. Testy jednostkowe i integracyjne odmowy. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 2.2.
- **Nadanie tylko z guzika** (2026-12-19, decyzja Miłosza): żadna przesyłka nie powstaje automatycznie. Tworzy ją tylko kliknięcie operatora: przycisk gabarytu albo profilu, „Utwórz przesyłkę”, nadanie ręczne, akcja masowa albo przycisk automatycznej akcji. Wyłączone jest automatyczne nadanie po „Spakowane” dla InPost ShipX i Wysyłam z Allegro, także przy parze stanowisko–reguła zapisanej wcześniej. Stanowisko po „Spakowane” czeka na przycisk profilu. Nowej pary nie da się włączyć, a zapisane pary można usunąć z karty w Ustawienia → Przewoźnicy. Base Courier i Woo nie dostają automatu. Krok „Utwórz przesyłkę” w automatycznej akcji uruchomionej zdarzeniem albo czasem jest pomijany z powodem w historii zamówienia. W regule „Przycisk” działa jak dotąd. Wyłącznik to stała `AUTOMATYCZNE_NADANIE_WLACZONE` w `lib/wysylka/nadanie-automatyczne.ts`. Kod automatu zostaje. Ręczne nadawanie, druk, dokumenty, stany i statusy bez zmian. Nowy test bez bazy `lib/automaty/nadanie-tylko-z-guzika.test.ts`, zmienione `lib/wysylka/nadanie-po-pakowaniu.test.ts` i testy integracyjne ShipX, Wysyłam z Allegro i automatów (wynik potwierdzony w CI, PR #57). Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 2.1.
- **Weryfikacja zmiany gabarytu i wymiany etykiety** (2026-12-19, bez zmiany działania): opis stanu w kodzie dla Base Courier, InPost ShipX i Wysyłam z Allegro. Obejmuje anulowanie, nową przesyłkę, historię numerów, blokadę wydruku i sprzedaży, śledzenie w kanale i sprawy 1.5 oraz listę decyzji. Reguła odmowy anulowania po stronie serwera wydzielona do czystej funkcji `odmowaAnulowania` (`lib/wysylka/nadanie.ts`) bez zmiany działania. Nowy test bez bazy `lib/wysylka/anulowanie-przesylki.test.ts`. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 2.2.
- **Orlen Paczka zawsze w Odbiorach, nowy przewoźnik DHL** (2026-12-18): karta Ustawienia → Przewoźnicy → „Odbiory” zawsze pokazuje Orlen Paczkę (także przy nadawaniu przez Base Courier albo Wysyłam z Allegro, bez klucza i reguły Orlenu) i DHL. GLS i Poczta Polska zostają „na żądanie”. Nowy przewoźnik `DHL` (enum `Carrier`, migracja `20261218100000_przewoznik_dhl`, tylko `ALTER TYPE … ADD VALUE`): reguły przewoźnika, harmonogram odbioru, „Przyjechał DHL”, warunki automatów, filtr listy zamówień i statusy; układ statusów wiąże „Do realizacji DHL” z przewoźnikiem DHL. Bez własnego modułu nadawania DHL. Reguły, statusy i grupy odbioru Allegro (DHL BOX) bez zmian. Przy aktualizacji: `npm run db:deploy`. Opis: [Konfiguracja](docs/konfiguracja.md), „Godziny odbioru”.
- **Ubezpieczenie do wartości towaru** (2026-12-18, decyzja Miłosza): BL Paczka (Base Courier) wysyła `cover` równy wartości towaru, a przy pobraniu co najmniej kwocie pobrania. Zasada działa także dla kartonu z przycisku paczki (luka R1: wcześniej szedł tylko darmowy limit i pomijał regułę `ubezpieczenie: pobranie`) i bez pobrania. Pobranie bez kartonu dostaje teraz `cover` także przy pustym polu `ubezpieczenie`. DPD przez BL Paczkę: najwyżej 1000 zł, czyli tyle, ile DPD daje w cenie przesyłki. Wpis `dpd:PLN:…` w `bezplatneUbezpieczenie` zmienia tę granicę. Karton ShipX w usługach standardowych dostaje `insurance` do wartości towaru, a przy pobraniu do wyższej z kwot: pobrania albo wartości towaru. Bez zmian zostają: usługi InPost dla Allegro, bramki Wysyłam z Allegro, DPD bezpośrednio, GLS, Orlen i Poczta. Bez ubezpieczenia zostają: brak wartości towaru, waluta inna niż PLN i jawne pole `ubezpieczenie`, które ma pierwszeństwo. Przy aktualizacji: ubezpieczenie ponad darmowy limit może podnieść cenę przesyłek BL Paczki i ShipX. Opis: [Przesyłki](docs/przesylki.md), „Ubezpieczenie do wartości towaru”.
- **Zapis odbiorów kurierów** (2026-12-18): po zapisie godzin, dni i aktywności odbioru formularz pokazuje harmonogram odczytany z bazy. Anulowanie przywraca ostatni zapis, a błędy odbioru są widoczne przy polach. Odbiory i reguły przewoźników zapisują się w jednej transakcji.

- **Tryb nadania bez blokad (pilotaż)** (2026-12-18, decyzja Miłosza po teście stanowiska druku): przycisk gabarytu, „Utwórz przesyłkę” i akcja masowa tworzą przesyłkę i etykietę także dla zamówienia w ZK (bez RES w Fakturowni, bez dokumentu) i dla konta w „Tylko podgląd” / bez `EKRANY_PRACA`. Statusy, dokumenty, stany i zapis do kanałów bez zmian; ochrona przed drugą przesyłką zostaje. Domyślnie włączony; `NADANIE_BEZ_BLOKAD=0` (web i worker) przywraca pełne blokady. Opis: [Przesyłki](docs/przesylki.md), „Tryb nadania bez blokad”.
- **Domyślna reguła Wysyłam z Allegro z modułem nadawania** (2026-12-17, `95ec56e`, PR #16): nowa firma dostaje `allegro.wysylam.zapis.v1` zamiast podglądu `allegro.wysylam.v1`. Nadawanie dalej wymaga przełącznika „Nadawanie z Kompletora”, konta w trybie pracy i funkcji „Nadawanie Wysyłam z Allegro” w autoryzacji konta. Reguły istniejących firm bez zmian.
- **InPost dla Allegro przez ShipX** (2026-12-14, `0fdb5cc`, `730bab1`, PR #13): paczkomat, miniKurier24 i Kurier24 z Allegro idą usługami `inpost_*_allegro` z mailem kupującego z Allegro; reguły ShipX mają pierwszeństwo przed ogólną regułą Allegro, także w planie przeprowadzki z BaseLinkera. Sprawdzone na atrapie, bez potwierdzenia na sandboksie ShipX.
- **Profile kartonów i nadawanie według kartonu** (2026-12-11 – 2026-12-12, PR #9 KOMP-14, `dc5b37e`, `7b4bee7`, `ff21f25`, `e6c283d`): zapisane profile paczek dla BL Paczki, ShipX i Allegro, waga gabarytowa zaokrąglana w górę do pełnych kilogramów, podpowiedź gabarytu i kartonu z ostatniego nadania dla identycznego składu i dostawy.
- Wielopaczki kurierskie, numery zamówień na etykietach i obsługa pobrań (2026-12-12, `f040943`); ręczne nadanie paczki z wyborem usługi, wymiarów i wagi (2026-12-12, `ded0921`); sprawdzanie pobrania, ubezpieczenia i wagi paczek w Wysyłam z Allegro (2026-12-12, `87abf43`).
- Ujednolicony klucz etykiety przesyłki w druku (2026-12-09, `a8e680e`).
- **Odłożona paczka wstrzymuje sprzedaż i numer przesyłki** (2026-12-18, decyzja Miłosza): po „Odłóż paczkę do wyjaśnienia” obieg ZK nie wystawia PA/FS, WZ ani PDF i nie przenosi zamówienia do „Wysłane”, a zapis numeru przesyłki do kanału czeka (każdy obieg, bez zużywania prób). Odłożenie to decyzja, nie błąd: zamówienie nie dostaje statusu „Błąd”, a powód widać w „Wymaga działania”, na pasku „Wydruk etykiety”, w bloku „Przesyłki” karty i w historii. Nowy przycisk **„Wznów paczkę”** (pasek stanowiska i karta zamówienia, uprawnienie pakowania) zdejmuje wstrzymanie; robią to też „Etykieta jest na paczce” i nowe zlecenie druku tej etykiety. Po wznowieniu powstaje jeden dokument, a numer idzie do sklepu raz. Sprzedaż już rozpoczęta w Fakturowni kończy się, ale PDF, „Wysłane” i numer czekają.

### Fakturownia (zamiast wFirmy)

- **Brak towaru w obiegu ZK → „Błąd” i korekta ilości przez biuro** (2026-12-19, decyzja Miłosza z 17:00): brak zgłoszony na stanowisku („Na półce nie było”) przy potwierdzonym RES od razu ustawia status firmy „Błąd”. Przyczyna jest w historii (zdarzenia `BRAK_TOWARU_ZK` i `STATUS_OBIEGU_ZK`), w alercie, w „Wymaga działania” i na banerze karty. „Spakowano” odmawia, dopóki biuro nie poprawi ilości na dostępne („Przerwij zbieranie”, potem zmiana ilości pozycji). Nie ma paczki częściowej, dosyłki ani ręcznego domykania. Brak nie trafia na listę „Do zwrotu” ani do mniejszego pobrania. „Jednak jest” cofa brak, zamyka alert i przywraca poprzedni status. Testy w `tests/obieg-zamowienia.integration.test.ts` („brak cofnięty przed spakowaniem”, „brak towaru w obiegu ZK”), wynik do potwierdzenia w CI. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.1 i „Workflow docelowy”.
- **Decyzje Miłosza z 21.12.2026 (08:13–08:14) do braku towaru** (PR #60): (1) **RES koryguje się sam po zmianie ilości przez biuro.** Przebieg Fakturowni (`skorygujRezerwacjeZk` w `lib/fakturownia/rezerwacje.ts`) zwalnia stary RES (`DELETE`, ta sama kontrola dokumentu co przy anulowaniu) i istniejącym `zarezerwuj` zakłada nowy na poprawione pozycje, z tym samym numerem. „Błąd” schodzi, alert braku się zamyka, zamówienie idzie zwykłym tokiem do dokumentu i „Wysłane”. Zamówienie opłacone wymaga przed dokumentem „Zwrotu różnicy” z karty: PA/FS dostaje wtedy zapłacono = nowe brutto i dzień pierwotnej wpłaty z kanału (`dataWplatyDokumentu` przyjmuje różnicę wyjaśnioną wpisami karty). Bez zwrotu dokument nie powstaje, z czytelnym błędem o nadpłacie. Dawne `it.todo` to teraz pełny test obiegu po korekcie. (2) **Brak nie blokuje nadania z guzika** w żadnym trybie (także `NADANIE_BEZ_BLOKAD=0`). Po nadaniu operator dostaje ostrzeżenie o braku, a „Błąd” i alert zostają do korekty ilości. Odstępstwo do decyzji: „Spakowano” częściowe w obiegu ZK dalej jest odrzucane, bo dokument ZK powstaje tylko dla pełnej paczki zgodnej z RES. (3) **Zamknięte braki poza ZK nie blokują dokumentu.** Etap dokumentu (`lib/fakturownia/etap-dokumentu.ts`) liczy tylko braki otwarte (OPEN, SHIP_LATER), więc po „Jednak jest” PA/FS powstaje normalnie. To zamyka lukę opisaną przy testach pełnej paczki (PR #79). Testy w `tests/obieg-zamowienia.integration.test.ts` i `tests/fakturownia-etap-baza.integration.test.ts`, wynik do potwierdzenia w CI. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.1.
- Synchronizacja i obsługa dokumentów Fakturowni (2026-12-08, `77f125f`): szyfrowane dane dostępowe, domyślnie próba bez zapisów, stany co 10 minut i ceny brutto co 90 minut dla wybranych SKU.
- Fakturownia zastępuje wFirmę w katalogu, sprzedaży i zwrotach (2026-12-12, `cd254cb`, PR #12); obieg ZK z dokumentami Fakturowni dla WooCommerce i Allegro (2026-12-12, `0afcb41`); obsługa SKU Fakturowni (2026-12-12, `6610632`).
- Dostępność z Fakturowni bez drugiego odjęcia rezerwacji w obiegu ZK (2026-12-12, `badf2f6`).
- **Rezerwacje poza Kompletorem** (2026-12-15, `418d7be`, PR #15): przełącznik „Rezerwacje zakłada Fakturownia poza Kompletorem” wyłącza lokalne rezerwacje Kompletora, gdy firma rezerwuje towar w Fakturowni we własnym obiegu (ZK → REZ). Wymaga stanów pełnego katalogu i trybu zapisu.
- Węgierski NIP do VIES wysyłany jako 8 cyfr (2026-12-16, `b928017`).
- **Jawny program faktur i migracja bez wFirmy** (2026-12-17, `65a2cb0`, `defb9d6`, PR #19): diagnostyka tylko do odczytu, migracja na sucho lub z zapisem przez `--zapisz`. Domyślny program faktur to teraz `brak` zamiast wFirmy. Jawnie ustawione `wfirma` nadal działa. Instrukcja dla operatora w `docs/program-faktur-migracja.md`.
- WDT na Węgry z numerami VAT UE PL i HU (2026-12-17, `e2055be`, PR #20).

### Zamówienia, oferty i kanały

- **Walidacja pełnej kwoty z adresu** (2026-12-21, poprawka obserwacji z PR #100): `kwotaZAdresu` sprawdza całą wartość parametrów `kwota_od` i `kwota_do` do 64 znaków, a dłuższe odrzuca. Błędna końcówka za dawnym limitem 40 znaków przestaje być pomijana. Testy w `lib/panel/kwota-szukania-granice.test.ts` obejmują błędną końcówkę, maksymalną kwotę z walutą i spacjami przy limicie oraz przekroczenie limitu. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.5.
- **Stanowisko: potwierdzone ilości i wygasła sesja** (2026-12-18): pasek przerwy pokazuje łączną potwierdzoną ilość osobno w sztukach i gramach. Przy wygaśnięciu sesji podczas sprawdzania połączenia lub zapisu postępu prosi o ponowne zalogowanie, z wstrzymaniem pakowania i nadawania oraz przyciskiem „Sprawdź połączenie”. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.3.
- **Stanowisko: „Pakuj” wyłączony w przerwie** (2026-12-19): przycisk „Pakuj” w „Następne do spakowania” jest przy braku połączenia i wygasłej sesji wyłączony i wyszarzony jak pole skanu i „Otwórz”. Wcześniej klik był ignorowany bez komunikatu. Po powrocie połączenia znów działa. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.3.
- **Stanowisko: „Cofnij” i „Wyczyść” bez połączenia** (2026-12-19, decyzja Miłosza 4a): oba przyciski działają przy braku połączenia i przy wygasłej sesji. Zmiana jest od razu na ekranie z oznaczeniem „NIEZAPISANE”, a zapisuje się sama po powrocie połączenia (przy 401: po ponownym zalogowaniu tym samym kontem). Brak odpowiedzi w trakcie kliknięcia przełącza w tryb przerwy i zachowuje operację, zamiast kończyć się „Nie udało się cofnąć/wyczyścić.”. Ekran nie powtarza żądań. Po odczycie stanu z serwera wysyła tylko różnicę braków i liczników, więc zmiana trafia do bazy raz, także po kilku „Sprawdź połączenie”. Przy przejęciu zamówienia przez inną osobę, zalogowaniu innym kontem albo spakowanym zamówieniu nic się nie zapisuje, a pasek wskazuje pozycje do sprawdzenia. Skan, liczniki, „Nie spakowano”, „Spakowano” i nadanie są w przerwie nadal wstrzymane. Po przerwanym „Spakowano” albo nadaniu „Cofnij” i „Wyczyść” zostają wyłączone. Niezapisane zmiany czekają w karcie przeglądarki (także po F5), więc zamknięcie karty przed powrotem sieci je gubi. Bez migracji i bez zmian po stronie serwera. Nowe `lib/stanowisko/zmiany-offline.ts` z testem, testy UI w `stanowisko-ostrzezenie.test.ts` zastępują `it.todo` (wynik potwierdzony w CI, PR #59). Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.3.

- **Brak SKU zawsze w „Wymaga działania”** (2026-12-18, decyzja Miłosza): sprawa SKU (pozycja niepowiązana z produktem magazynowym) pojawia się także dla zamówień spoza obiegu ZK, bez terminu nadania Allegro i bez harmonogramu odbioru przewoźnika. Dotyczy statusów od „Do realizacji” do „Spakowane” i „Do wyjaśnienia”; nowe, anulowane i wysłane bez zmian. Sprawa znika po powiązaniu pozycji. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.5.
- **SKU znane w Fakturowni to nie sprawa** (2026-12-19, decyzja Miłosza 4b): pozycja bez produktu w Kompletorze, której SKU zna Fakturownia, nie trafia do „Wymaga działania”. Kompletor rozpoznaje to wyłącznie z danych zapisanych u siebie, bez pytania Fakturowni przy liście: zamówienie z obiegu ZK ma potwierdzoną RES (bez błędu, z zapisem potwierdzenia ZK), która rezerwuje pozycje bez produktu po SKU z kanału. Sprawa wraca, gdy RES nie ma, ma błąd, pochodzi spoza obiegu ZK albo pozycja zmieniła się w kanale po potwierdzeniu RES. Nadawanie, faktury, rezerwacje i stany bez zmian. Zamówienie spoza obiegu ZK z niepowiązaną pozycją nadal ma sprawę (Kompletor nie ma tam zapisanej wiedzy o towarach Fakturowni). Nowe reguły `skuZnaneWFakturowni` i `sprawaSku` w `lib/panel/sprawy-obiegu.ts`, testy w `lib/panel/sprawy-obiegu.test.ts` i `tests/sprawy-obiegu.integration.test.ts` (wynik potwierdzony w CI, PR #58). Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.5.
- **Miniatury ofert** (2026-12-15, `05eba97`, PR #14): pozycje bez zdjęcia produktu pokazują zdjęcie oferty Allegro/Woo także na karcie zamówienia, w kolejce pakowania i na stanowisku (wspólne `lib/produkty/zdjecia-ofert.ts`); zdjęcia Allegro z `a.allegroimg.com` bez nagłówka Referer (2026-12-12, `e197832`).
- Numeracja Kompletora i kopiowanie numerów (2026-12-12, `6610632`, `747eeae`); numer Allegro ukryty na liście wszystkich zamówień (2026-12-12, `f15904b`).
- Przyjmowanie zamówień Woo i Allegro do lokalnego ZK z dopasowaniem ofert (2026-12-12, `5954bff`); rozszerzony obieg zamówień, pakowanie i publikacja ofert Allegro (2026-12-12, `eed434a`).
- Izolacja kont kanałów od automatycznych akcji (2026-12-11, PR #8 KOMP-13); aktywacja konta Allegro z automatycznymi akcjami (2026-12-12, `b396506`).
- Logowanie do Allegro przez przeglądarkę (2026-12-11, PR #10).
- Komunikat w banerze blokady integracji pokazuje aktualny wynik (2026-12-11, `c5d5119`, PR #11).

### Dokumentacja, testy i CI

- **Aktualizacja mysql2 do 3.27.0 przez overrides (GHSA-f763-mv98-7rv9)** (2026-12-21): nowe zgłoszenie wysokie w mysql2 ≤ 3.24.6 (SQL injection przy trybie `NO_BACKSLASH_ESCAPES` serwera MySQL, poprawka od 3.25.0) zatrzymało job „Audyt zależności” w CI. mysql2 3.24.4 przypina dokładnie `prisma` 7.10.1 (nowszej stabilnej Prismy 7.x nie ma; 8.0 jest w rc), w aplikacji i w obrazie migracji, więc oba `package.json` mają `overrides: { "mysql2": "3.27.0" }`, a lockfile'y zaktualizowano. CLI Prismy ładuje mysql2 tylko w Prisma Studio przy bazie MySQL; Kompletor używa PostgreSQL i nigdzie nie importuje mysql2. Override do usunięcia, gdy Prisma zbundluje poprawione mysql2.
- **Testy granic opcji pozycji z kanału** (2026-12-22, tylko testy i dokumentacja): nowy `lib/adaptery/opcje-pozycji.test.ts` sprawdza wspólne czyszczenie opcji pozycji adapterów Woo, PrestaShop i IdoSell: encje liczbowe na granicach (U+10FFFF i U+110000, surogaty D7FF/D800/DFFF/E000, 6 i 7 cyfr szesnastkowo, 7 i 8 dziesiętnie), encje nazwane bez względu na wielkość liter, jedno przejście dekodowania, znaczniki usuwane przed encjami, twarde spacje i znaki sterujące, limity nazwy 99/100/101 i wartości 299/300/301 znaków po oczyszczeniu (przycięcie przed `trim`), liczby i typy spoza tekstu oraz limit 20 opcji (puste nie liczą się do limitu, nieskończony ciąg kończy się po limicie). Opis i dwie obserwacje bez testu: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Testy granic danych klienta zamówienia ręcznego** (2026-12-21, tylko testy i dokumentacja): nowy `lib/klienci/walidacja-granice.test.ts` sprawdza `rekordZDanych`, `daneZFormularza` i `adresDoKopii` (formularz „Wpisz dane klienta”): limity pól po przycięciu (200/201, numer domu i lokalu 20, kod 10, kraj 2, telefon 30, punkt 40, NIP 20, uwagi 1000), pierwszeństwo błędu długości, kraj domyślny PL i kod dwuliterowy, pełny adres dostawy, kod NN-NNN dla PL i zawsze dla faktury, e-mail, telefon 8/9/15/16 cyfr, NIP z „PL”, spacjami i myślnikami oraz sumą kontrolną, nazwę wymaganą przy danych do faktury i komunikaty bez wartości pola. Opis i obserwacje: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.1.
- **Testy granic rozpoznawania kodu z czytnika i wklejonego tekstu** (2026-12-21, tylko testy i dokumentacja): nowy `lib/stanowisko/kod-tekst-granice.test.ts` sprawdza `kandydaciKodu`, `trybWklejenia` i `krotkiGolyNumer`. Tryb kodu: numer zamówienia 1 i 18 cyfr (19 to identyfikator dokładny), przedrostek konta 1, 4 i 5 liter, dosyłka 1, 3 i 4 cyfry, identyfikator z kanału 3, 4, 64 i 65 znaków, numer nadania 7, 8, 40 i 41 znaków, fragmenty kodu z etykiety przy ciągu 10, 11, 48 i 49 znaków oraz limit 1200 fragmentów, kod 128 i 129 znaków po zdjęciu otoczki. Tryb tekstu: numer z kontekstem 4, 5, 18 i 19 cyfr, przedrostek wielkimi literami, kwota po numerze, data z myślnikami, ucięcie po 500 znakach, wejście 2000 i 2001 znaków, limit 20 numerów i 40 numerów nadania. Tryb wklejenia przy 64 i 65 znakach oraz 2 i 3 słowach, krótki goły numer z dosyłką. Obserwacja bez testu: w tekście „nr 48213-1000” daje też kandydata „48213”. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.3.
- **Testy granic formatowania panelu** (2026-12-21, tylko testy i dokumentacja): nowy `lib/panel/format-granice.test.ts` sprawdza `money` i `int` na progu grupowania tysięcy (999,99, 1 000, 9 999,99, 10 000, zaokrąglenie 999,999 i 9 999,999, kwota ujemna i siedmiocyfrowa, NaN, nieskończoność, waluta z samych spacji), `qty` na progu 1000 g (999, 1000, 1001, ujemne, tona, sztuki), `when` na północy czasu warszawskiego (dokładnie 00:00 i 1 ms wcześniej), skracanie numerów przy 12/13 i 24/25 znakach, przedrostek sklepu przy 1–3 literach i 3–4 słowach oraz odmianę adnotacji sprzedaży (0, 4, 5, 14, 21, 22, 112, 1000, 1002). Obserwacja bez testu: po zmianie czasu na letni między 00:00 a 01:00 „wczoraj” wskazuje przedwczoraj. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.5.
- **Testy granic wyszukiwania zamówień po kwocie i filtra kwotowego** (2026-12-21, tylko testy i dokumentacja): `lib/panel/kwota-szukania-granice.test.ts` sprawdza limit 99 999 999,99, precyzję grosza, grupowanie tysięcy, dokładne wyszukiwanie z groszami i przedział całych złotych, normalizację parametrów adresu oraz granice filtra (zero, równe i odwrócone o grosz). Opis i obserwacja: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.5.
- **Testy granic alertów nad listą zamówień** (2026-12-21, tylko testy i dokumentacja): nowy `lib/panel/alerty-listy-granice.test.ts` sprawdza limit 3 alertów (2, 3 i 4 niezerowe liczniki, schowane i pominięte), odmianę liczebników przy 1, 2, 4, 5, 11–14, 21, 22, 24, 25 i setkach (101, 102, 111, 112, 114, 122), powrót alertu schowanego przy 4 po zmianie na 3 albo 5, podpis „Ignoruj” od 1 do 9 cyfr oraz identyfikator firmy od 1 do 64 znaków (także usuwanie wpisów innych firm z kluczem spoza tej reguły). Opis i obserwacje: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.5.
- **Testy granic okna procedury „Po utworzeniu etykiety”** (2026-12-21, tylko testy i dokumentacja): nowy `lib/wysylka/po-etykiecie-okno.test.ts` sprawdza `whereKandydatow` przy przesyłce sprzed dokładnie 3 dób i 2 minut oraz 1 ms obok każdej z granic, licznik `ileDomknieAutomat` (całe okno do teraz, bez otwartych odmów i wstrzymanych) i `wstrzymanePoEtykiecie` przy wstrzymaniu 1 ms przed etykietą, w tej samej chwili i 1 ms po niej. Opis w [Planie obiegu zamówień](docs/plan-obiegu-zamowien.md). Bez zmiany działania.
- **Testy granic numeru w linku śledzenia** (2026-12-21, tylko testy i dokumentacja): `lib/wysylka/link-sledzenia.test.ts` sprawdza `numerDoAdresu`, `linkSledzenia`, `linkSledzeniaDoMaila` i `linkSledzeniaPanelu` przy numerze z 5, 6, 40 i 41 znaków (link od 6 do 40). Testy obejmują białe znaki w środku i na brzegach numeru, myślnik (dozwolony w module przewoźnika, niedozwolony w mailu), pusty numer, znaki spoza listy, wielkość liter przewoźnika w regule maila oraz link panelu przy pośredniku i przy przewoźniku `ALLEGRO`. Bez zmiany działania, trzy pytania do decyzji. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Testy granic telefonu odbiorcy przed nadaniem** (2026-12-21, tylko testy i dokumentacja): `lib/wysylka/telefon.test.ts` sprawdza `odczytajTelefon`, `ocenaTelefonu`, `wymogTelefonu` i `problemTelefonu` na granicach. Numer zagraniczny z „+” albo „00” ma od 8 do 15 cyfr (7 i 16 odpadają). Prefiks 48 zawsze oznacza numer polski z dokładnie 9 cyframi, a „0” na początku numeru krajowego odpada. 9 cyfr zaczynających się od 48 to numer krajowy. Testy obejmują też separatory (inne znaki dają błąd), pusty kraj jako PL i kod „POL” bez domyślnego +48. Sprawdzają granicę między brakiem numeru (sam „+” albo „00” z najwyżej 3 cyframi) a numerem nieczytelnym (od 4 cyfr), polski numer z „+48” przy odbiorcy za granicą w module wymagającym numeru polskiego i nazwę usługi w komunikacie. Dla DPD za granicą sprawdzają klucz modułu bez kropki i kraj zapisany małymi literami ze spacjami. Bez zmiany działania. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Testy granic wagi gabarytowej i limitów profilu paczki** (2026-12-21, tylko testy i dokumentacja): `lib/wysylka/profil-paczki.test.ts` sprawdza w `odczytajProfile` wagę gabarytową przy 3999, 4000 i 4001 cm³ oraz 8000 i 8001 cm³ (pełny kg co 4000 cm³), pierwszeństwo wagi gabarytowej przed wpisaną, limit 100 kg (101 kg odrzuca cały odczyt profili) oraz granice wpisanej wagi i wymiarów. W `gabarytProfilu` sprawdza kuriera InPost przez BL Paczkę przy sumie boków 219/220/221 cm i najdłuższym boku 119/120/121 cm, a dla ShipX brak tych limitów. Opis w [Planie obiegu zamówień](docs/plan-obiegu-zamowien.md), 2.2.
- **Test granicy liczby paczek ShipX** (2026-12-21, tylko testy i dokumentacja): `lib/wysylka/inpost.test.ts` sprawdza 98, 99 i 100 paczek łącznie z główną w zleceniu Allegro Kurier24, kolejną numerację przy dopuszczalnej liczbie oraz odmowę po przekroczeniu limitu 99. Opis w [Planie obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Test granicy przekazania paczki kurierowi w kolejce** (2026-12-21, tylko testy i dokumentacja): `lib/pakowanie/pakowanie.test.ts` sprawdza spakowanie 1 ms przed „Przyjechał”, w tej samej chwili i 1 ms później, zamówienie cofnięte do zbierania oraz widoczność zamówień i liczniki grupy przewoźnika. Opis w [Planie obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.4.
- **Testy granic wyboru terminu podjazdu** (2026-12-21, tylko testy i dokumentacja): `lib/wysylka/podjazd.test.ts` sprawdza minimum 60 minut do końca okna, zaokrąglanie początku do kwadransa, stałe przedziały, brak dostępnej daty oraz granice odczytu godzin i dat przewoźnika. Opis i pytania do decyzji w [Planie obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Testy granic domyślnych parametrów przesyłki** (2026-12-20, tylko testy i dokumentacja): `lib/wysylka/przesylka.test.ts` sprawdza `ustawieniaPrzesylki` przy granicach wymiarów 1–1000 cm i wagi do 1000 kg, ułamki, puste i błędne wartości konfiguracji. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Testy granic pobrania przy podziale zamówienia** (2026-12-20, tylko testy i dokumentacja): `lib/wysylka/pobranie-paczek.test.ts` sprawdza próg rabatu 1%, zgodność wartości przeniesionych pozycji co do grosza, dodatnią resztę pobrania paczki głównej, błędne kwoty oraz pierwszeństwo odmów. Opis i pytanie dotyczące pustej paczki dodatkowej w [Planie obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.1.
- **Testy granic podpowiedzi gabarytu na stanowisku** (2026-12-20, tylko testy i dokumentacja): nowy `lib/stanowisko/gabaryty.test.ts` sprawdza `ocenaGabarytu` i `literaZWymiarow`. Testy obejmują zapas 1 cm na karton przy każdym boku skrytki A, B i C, krótsze skrytki Orlen Paczki (60 cm), wypełnienie 80% oraz przy kilku sztukach 50% albo stos. Sprawdzają też podpowiedź z liczby rzeczy (3/4 i 8/9, waga co 250 g), przejście na nią przy błędnych wymiarach i pierwszeństwo przewoźnika z jednym gabarytem. Opis i pytanie do decyzji: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 2.2.
- **Testy granicy gabarytu C** (2026-12-20, tylko testy i dokumentacja). `lib/wysylka/profil-paczki.test.ts` sprawdza `gabarytProfilu` dla ShipX i Base Courier przy wymiarach 64×38×41 cm, obrocie kartonu i przekroczeniu każdego boku o 1 cm. Opis w [Planie obiegu zamówień](docs/plan-obiegu-zamowien.md), 2.2.
- **Testy dostępności etykiety przesyłki** (2026-12-20, tylko testy i dokumentacja): `lib/wysylka/masowo-progi.test.ts` sprawdza pierwszeństwo blokad uprawnień i wyłączonego konta, odmowę wydruku w stanach TWORZENIE, NIEJEDNOZNACZNA, BLAD i ANULOWANA mimo zapisanego pliku oraz dostępność etykiety przesyłki głównej i dodatkowej po jej pobraniu. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 2.2.
- **Test numeru przy „Rozstrzygnij ręcznie”** (2026-12-20, tylko testy i dokumentacja): `lib/wysylka/rozstrzygniecie-reczne.test.ts` sprawdza granice `identyfikatorPoprawny` i komunikaty odmowy `opisRozstrzygniecia` dla Base Courier (1–40 liter i cyfr), InPost ShipX (1–20 cyfr), DPD (6–40 wielkich liter i cyfr) i Wysyłam z Allegro. Dla Wysyłam z Allegro bramka hosta to reguła ogólna (4–60 znaków), a kształt UUID z komunikatu sprawdza dopiero moduł. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 3.1.
- **Testy granic pełnej paczki przed sprzedażą** (2026-12-20, tylko testy i dokumentacja): `lib/fakturownia/pelna-paczka.test.ts` sprawdza `pozycjePelnejPaczki`, czyli regułę, od której zależy automatyczny dokument po nadaniu przy RES spoza obiegu ZK. Paczka dodatkowa, kolejna paczka, brak magazynu i pozycji, pozycja usunięta, bez produktu albo z niepoprawną ilością oraz zduplikowane identyfikatory nie dają dokumentu. Zwolnione części RES są pomijane, a aktywne części sumowane. Nadmiar, zerowa część i rezerwacja obcej pozycji lub innego produktu blokują dokument. Pozycje tego samego towaru Fakturowni łączą się w jedną ilość. E-book nie potrzebuje RES, ale nie może jej mieć ani być jedyną pozycją. SKU jest porównywane bez wielkości liter i spacji na brzegach, a identyfikator towaru Fakturowni musi być dodatnią liczbą. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.2.
- **Test granic rozpoznawania skanu na stanowisku** (2026-12-20, tylko testy i dokumentacja): `lib/stanowisko/czytnik.test.ts` sprawdza `krokCzytnika`, czyli minimum 4 znaków, średni odstęp poniżej 60 ms i przerwę najwyżej 120 ms między znakami i przed Enterem. Sprawdza również odrzucenie szybkiego skanu przy pierwszym znaku dokładnie 120 ms od początku zegara i przyjęcie go 1 ms później. Opis i pytanie do decyzji: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.3.
- **Test granicy ilości do zebrania na stanowisku** (2026-12-20, tylko testy i dokumentacja): `lib/stanowisko/postep.test.ts` i `lib/stanowisko/zmiany-offline.test.ts` sprawdzają zapis licznika równego ilości do zebrania oraz odrzucenie licznika większego o 1 bez przycinania. Sprawdzają też „Cofnij” pełnej pozycji do zera na pasku „Brak połączenia”, odtworzenie liczników przy otwarciu okna oraz przycięcie zmian z czasu przerwy dokładnie do ilości do zebrania. Taki zapis trafia na serwer raz. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.3.
- **Test granicy terminu odbioru Allegro** (2026-12-20, tylko testy i dokumentacja): `lib/pakowanie/termin-kolejki.test.ts` sprawdza odbiór dokładnie w terminie nadania, ostrzeżenie przy odbiorze późniejszym o 1 ms i minięcie terminu 1 ms po jego upływie. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.4.
- **Testy granicy oczekiwania na nadanie i etykietę** (2026-12-20, tylko testy i dokumentacja): `lib/panel/sprawy-obiegu.test.ts` sprawdza pojawienie się sprawy po 4 minutach, natychmiast po błędzie pobrania etykiety oraz jej zniknięcie po skutecznym pobraniu. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.5.
- **Test terminu Allegro przy odbiorze innego przewoźnika** (2026-12-20, tylko testy i dokumentacja): `lib/pakowanie/termin-kolejki.test.ts` sprawdza, że przyjazd DPD nie zamyka odbioru Allegro, a ostrzeżenie i początek pilności wynikają z przyjazdu właściwego przewoźnika. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.4.
- **Test ponownej przerwy sieci podczas odzyskiwania „Wyczyść”** (2026-12-20, tylko testy i dokumentacja): `stanowisko-ostrzezenie.test.ts` sprawdza pakowanie próbne po częściowym zapisie zmian offline (brak już zdjęty, odpowiedź na zapis liczników utracona). Kolejka pozostaje do kolejnego sprawdzenia połączenia, a odzyskanie nie powtarza zdjęcia braku ani zapisanego już zerowania liczników. Lokalnie 71 testów jednostkowych przeszło. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.3.
- **Opis masowego anulowania przesyłek** (2026-12-20, tylko dokumentacja): instrukcja [Przesyłki](docs/przesylki.md) opisuje warunki liczenia przesyłek do anulowania po PR #66, różnicę między zaznaczeniem wierszy i wszystkich pasujących oraz dodatkowe sprawdzenia na serwerze.
- Diagnostyka i uzupełnianie punktu odbioru WooCommerce (2026-12-11, PR #7); instrukcja obiegu ZK w Pomocy (2026-12-12, `d9d86c1`).
- Bramka PR w CI, osobna symulacja grudnia, pomiar czasów etapów (2026-12-09, `b367152`); stabilniejsze testy SMTP i zegara bazy (2026-12-08, `d028bdc`, `f534a3d`, `526f5e3`).
- Checklista odbioru stanowiska i aktualny przepływ nadawania (2026-12-17, `c51731d`, `d4589e8`, PR #17): stany w pilotażu nadal obsługuje BaseLinker.
- Naprawa padających testów integracyjnych w CI (2026-12-17, `25d9b43`, `2691c98`, PR #18).
- **Test UI wstrzymania nadawania na stanowisku** (2026-12-19, bez zmiany działania): `stanowisko-ostrzezenie.test.ts` sprawdza zachowanie stanowiska przy braku połączenia i przy wygasłej sesji. Gabaryty, „Spakowane”, przyciski nadania, „Następne zamówienie”, pole skanu, „Wyczyść”, „Cofnij” i „Nie spakowano” są zablokowane, a automatyczne nadanie nie rusza. Po powrocie połączenia nadanie przerwane w trakcie nie jest powtarzane samo, a ręczne wychodzi raz. Znana luka „Cofnij” przy braku i „Wyczyść” zostaje jako `it.todo` do decyzji Miłosza. Lokalnie 68 testów przeszło, 1 todo. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.3.
- **Weryfikacja automatycznego nadania po „Spakowane”** (2026-12-19, bez zmiany działania): nowy test jednostkowy `lib/wysylka/nadanie-po-pakowaniu.test.ts` (bez bazy) opisuje warunki automatu. Automat obejmuje tylko InPost ShipX i Wysyłam z Allegro, nie obejmuje Base Courier ani DPD. Musi być włączona para stanowisko–reguła i działające stanowisko. Zamówienie musi być całe i spakowane na tym stanowisku: bez podziału, odrzuconych pozycji, otwartych braków ani dosyłki. Pakowanie próbne nie zmienia statusu, więc automat go nie nadaje. Gdy przewoźnik ma kilka profili albo żadnego, automat odmawia. Test sprawdza też jedno automatyczne zlecenie wydruku na przesyłkę. Nadanie przyciskiem i ponowne „Pobierz etykietę” nie drukują automatycznie, a błąd druku zapisuje zdarzenie. Luki do decyzji Miłosza: Base Courier bez automatu i brak serwerowej kontroli trybu próbnego. Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 2.1.
- **Test obiegu Allegro InPost przez ShipX** (2026-12-19, bez zmiany działania): nowy scenariusz „Allegro InPost ShipX PA” w `tests/obieg-zamowienia.integration.test.ts` prowadzi jedno zamówienie Allegro od importu przez ZK, RES, stanowisko i nadanie ShipX (`inpost_locker_allegro`, reguły `REGULY_SHIPX_ALLEGRO`) do PA, WZ, PDF i „Wysłane”, bez zapytań do Wysyłam z Allegro i Base Courier. Numer przesyłki trafia do Allegro raz, po zamkniętym dokumencie. Wynik potwierdzony w CI (PR #54). Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.1.
- **Test obiegu Allegro InPost przez ShipX z pobraniem** (2026-12-19, bez zmiany działania, tylko testy): nowy scenariusz „Allegro InPost ShipX COD” w `tests/obieg-zamowienia.integration.test.ts` prowadzi zamówienie Allegro „Paczkomaty InPost pobranie” (`CASH_ON_DELIVERY`, płatna dostawa) od importu przez ZK, RES i stanowisko do nadania ShipX z pobraniem równym kwocie zamówienia z dostawą (PLN). Przesyłka powstaje po pierwszym kliknięciu, bez kroku potwierdzenia: przy profilu paczki ShipX i usłudze paczkomatowej `pobranie_punkt` ma poziom INFO („Przed nadaniem sprawdzimy w InPost…”), a paczkomat (`payment_available`) sprawdza adapter raz, przed utworzeniem przesyłki. To zachowanie kodu sprzed tego PR; tryb `NADANIE_BEZ_BLOKAD` nie ma tu wpływu (w testach wyłączony). Pierwsza wersja testu zakładała ostrzeżenie do potwierdzenia i nie przeszła w CI, poprawiona. Etykieta drukuje się przy tym kliknięciu. PA jest nieopłacony (`paid` 0.00, „Opłata za pobraniem”, bez daty wpłaty) i ma pozycję dostawy. Potem powstają WZ i PDF, a zamówienie przechodzi do „Wysłane”. Numer trafia do Allegro raz po dokumencie, RES jest zwalniany raz. Test sprawdza zero zapytań do Wysyłam z Allegro i Base Courier oraz brak duplikatów. Wynik potwierdzony w CI (PR #63). Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.1.
- **Test obiegu Allegro z pobraniem przez Wysyłam z Allegro** (2026-12-19, bez zmiany działania, tylko testy): nowy scenariusz „Allegro Wysyłam COD” w `tests/obieg-zamowienia.integration.test.ts` prowadzi zamówienie Allegro „One Box pobranie” (`CASH_ON_DELIVERY`, płatna dostawa) od importu przez ZK, RES i stanowisko do nadania przyciskiem przez Wysyłam z Allegro. Przesyłka powstaje po pierwszym kliknięciu, bez kroku potwierdzenia: przy profilu paczki `pobranie_konto` ma poziom INFO, a kwotę, walutę i limit pobrania sprawdza adapter na propozycji Allegro. Komenda ma `cashOnDelivery` równe kwocie zamówienia z dostawą (PLN), rachunek z `kontoPobran` i właściciela z `wlascicielPobran` (Ustawienia → Wysyłka i druk → Przewoźnicy → Konta przewoźników → Wysyłam z Allegro). Etykieta drukuje się przy tym kliknięciu. PA jest nieopłacony (`paid` 0.00, „Opłata za pobraniem”, bez daty wpłaty) i ma pozycję dostawy. Potem powstają WZ i PDF, a zamówienie przechodzi do „Wysłane”. Numer Allegro dopisuje samo, Kompletor sprawdza go raz po dokumencie bez drugiego wpisu. RES jest zwalniany raz. Test sprawdza zero zapytań do ShipX i Base Courier oraz brak duplikatów. Wynik potwierdzony w CI (PR #64). Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.1.
- **Test błędu createOrderV2 do „Wysłane”** (2026-12-19, bez zmiany działania, tylko testy): przypadek „Base Courier: błąd createOrderV2” w `tests/obieg-zamowienia.integration.test.ts` po odmowie walidacji sprawdza brak PA, WZ, rozchodu i zapisu do Woo, a po ponowieniu nadania prowadzi zamówienie przez druk, PA, WZ, PDF i „Wysłane” z zapisem do Woo raz i zwolnieniem tego samego RES raz. Dodatkowy przebieg sprawdza brak duplikatów (dwa `createOrderV2`, jedno `getWaybill`, jedno zlecenie druku, jeden dokument i rozchód). `zapiszWynikProby` zapisuje teraz wynik we wszystkich testach obiegu, także przy odmowie bez rachunku zwrotu pobrań i anulowaniu Allegro PA. Wynik potwierdzony w CI (PR #55). Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.1.
- **Test obiegu Woo z kurierem InPost przez Base Courier** (2026-12-19, bez zmiany działania, tylko testy): nowy scenariusz „Woo Base Courier Kurier” w `tests/obieg-zamowienia.integration.test.ts` prowadzi zamówienie Woo „Kurier InPost” (dostawa pod adres, bez paczkomatu) od importu przez ZK, RES i stanowisko do nadania przyciskiem przez Base Courier. Reguła INPOST_KURIER ma usługę `inpost`. Etykieta drukuje się po pierwszym kliknięciu. Potem powstają PA, WZ i PDF, zamówienie przechodzi do „Wysłane”, numer trafia do Woo raz, a ten sam RES jest zwalniany raz. Test sprawdza brak duplikatów (jedno `createOrderV2`, jedno `getWaybill`, jedno zlecenie druku) i zero zapytań do ShipX oraz Allegro. Wynik potwierdzony w CI (PR #56). Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.1.
- **Test anulowania Woo PA po spakowaniu** (2026-12-19, tylko testy): nowy scenariusz w `tests/obieg-zamowienia.integration.test.ts` prowadzi opłacone zamówienie Woo przez ZK, RES, skan i „Spakowano”, po czym odczytuje anulowanie ze sklepu przed nadaniem. Sprawdza status ANULOWANE, zwolnienie tego samego RES raz, brak przesyłki, druku etykiety, PA, FS, WZ, PDF, rozchodu i zapisu wysyłki do Woo. Ponowne przebiegi Fakturowni i zapisu do kanałów sprawdzają brak duplikatów. Wynik próby zapisuje `zapiszWynikProby`. Wynik potwierdzony w CI (PR #62). Opis: [Plan obiegu zamówień](docs/plan-obiegu-zamowien.md), 1.1.

## 2026.12.13

Zmiany od wydania 2026.12.05. Link do płatności PayU z karty zamówienia, nowy kanał InPost Buy, wysyłka cen do kanałów, ostrzeżenie przed anulowaniem nieopłaconych zamówień, „Wznów teraz” dla ofert Allegro oraz API operatora i rejestracja firm dla instalacji z wieloma firmami.

### Aktualizacja

- 10 nowych migracji bazy (konto hostingu, zaproszenia i akceptacja dokumentów, rejestracja firm, ostrzeżenie o nieopłaconych, status oferty w kanale, ręczne wznowienie oferty, link do płatności, kanał InPost Buy, zapis cen). Kontener wykonuje je sam przy starcie (`prisma migrate deploy`).
- Płatności online, kanał InPost Buy, wysyłkę cen, automatyczne wznawianie ofert, API operatora i rejestrację włączasz sam. Od razu po aktualizacji działają: ostrzeżenie przed anulowaniem nieopłaconych (próg 1 dzień roboczy, 0 wyłącza), kolumna „Brakuje” na liście produktów i potwierdzenie wpłaty przy „Oznacz jako opłacone” po nieudanej płatności online.
- Nowe zmienne w `.env.example` (`OPERATOR_API_TOKEN`, `POCZTA_INSTANCJI_*`, `DOKUMENT*`, `REJESTRACJA_*`) dotyczą tylko instalacji z wieloma firmami. Na własnym serwerze jednej firmy zostaw je puste.
- Przy rotacji klucza szyfrowania: adresy aktywnych linków do płatności nie są przeszyfrowywane. Trzymaj stary klucz w env do wygaśnięcia linków sprzed rotacji (opis w README, „Rotacja klucza głównego”).

### Płatności

- **Link do płatności przez PayU** (do włączenia: Ustawienia → Integracje i agenci AI → Integracje → Płatności online (PayU), z kluczami punktu płatności; jest środowisko testowe). Z karty zamówienia tworzysz link na całą kwotę, na różnicę po domówieniu towaru albo na koszt ponownej wysyłki. Klient płaci na stronie `/zaplac/…` bez swoich danych osobowych, a wpłata sama zapisuje się na zamówieniu. Opis w [Linku do płatności](docs/link-do-platnosci.md).
- **Ponowna wysyłka zwróconej paczki** jako osobne, powiązane zamówienie na sam koszt wysyłki, z własną fakturą i przesyłką; pierwotne zamówienie zostaje bez zmian.
- Maile „Brak płatności” i „Nieudana płatność online” mają przycisk „Zapłać za zamówienie”, gdy płatności online są włączone. Nowa wiadomość startowa „Prośba o dopłatę” ze zmienną linku.
- Po pełnej wpłacie linkiem Kompletor może wysłać do sklepu WooCommerce status „W trakcie realizacji” (konto z włączonym zapisem statusów, wiersz „Opłacone linkiem do płatności”).
- **„Przywróć i oznacz jako opłacone”** na karcie: zamówienie anulowane za brak wpłaty w terminie, a opłacone później, wraca do realizacji z nową rezerwacją; przy koncie z zapisem statusów Kompletor otwiera je też w sklepie.
- **„Oznacz jako opłacone” przy nieudanej albo niepotwierdzonej płatności online** wymaga podania kwoty, daty i metody wpłaty oraz potwierdzenia, że wpłata jest na wyciągu albo w panelu płatności. Przelew tradycyjny i pobranie działają jak dotąd jednym kliknięciem.
- Okno zwrotu ostrzega, gdy „Do zwrotu” może wynikać z dopłaty zapisanej na karcie i opłacenia w sklepie liczonych razem; zwrot zapisze się dopiero po sprawdzeniu wyciągu.

### Rezerwacje i nieopłacone

- **Ostrzeżenie przed anulowaniem nieopłaconego:** blok na pulpicie i powód w „Wymaga działania” dla zamówień bez wpłaty, którym termin płatności mija w ciągu progu (domyślnie 1 dzień roboczy), oraz jedno powiadomienie dziennie dla biura. Próg: Ustawienia → Magazyn i strefy → Zasady rezerwacji, 0 wyłącza.
- **Krótsze terminy dla nieopłaconych już złożonych:** po skróceniu zasad rezerwacji blok „Nieopłacone już złożone” pokazuje stary i nowy termin każdego zamówienia i skraca je dopiero po kliknięciu, z dniem zapasu i wpisem w historii.
- Przedsprzedaż: w zestawie, któremu brakuje tylko składników z przedsprzedaży, składnik ze stanu czeka razem z nimi; przy trybie bez limitu Kompletor ponownie wysyła stan po zamówieniu z Woo, Allegro i Empiku, żeby oferta nie spadała do zera do nocnej synchronizacji.
- Anulowanie zamówienia z dosyłką: dosyłka już w zbieraniu albo pakowaniu trafia do „Do wyjaśnienia”. Zamówienie z rabatem na całość liczonym na fakturze nie jest dzielone.

### Kanały sprzedaży

- **Nowy kanał InPost Buy** (do podłączenia: Ustawienia → Sprzedaż i kanały → Kanały sprzedaży → „Dodaj sklep” → „InPost Buy”, z kluczami aplikacji z Portalu Sprzedawcy): odczyt zamówień z łączeniem linii po sztuce w pozycje, odbiorca z punktem paczkomatu, oferty i punkt cięcia „zamówienia od”. Zapis stanów ofert stoi za wyłącznikiem konta i jest domyślnie wyłączony. Sprawdzone tylko na symulowanym koncie. Opis w [InPost Buy](docs/integracje/inpost-buy.md).
- **Wysyłka cen do kanałów** (do włączenia na koncie: „Zapis do sklepu” → „Wysyłaj ceny z Kompletora”, domyślnie wyłączone): cena regularna do Allegro, Empiku i WooCommerce, z podglądem, progiem zmiany, dolną granicą obniżki i potwierdzaniem dużych zmian; promocji nie zmienia. Niesprawdzone jeszcze na prawdziwych kontach. Opis w [Cenach](docs/ceny.md).
- **Allegro: automatyczne wznawianie** ofert zakończonych z braku stanu ustawisz teraz w panelu dla konta i dla pojedynczej oferty (karta produktu → Powiązania), z dobowym limitem. Nowa lista „Zakończone w sklepie, choć mają stan” z przyciskiem **„Wznów teraz”**, także dla ofert zakończonych ręcznie.
- Allegro: oferta, której Allegro już nie zna, jest od razu odstawiona z instrukcją, a „Odłącz” zdejmuje jej zaległy zapis stanu. E-mail z karty na adres zastępczy Allegro odmawia przed wysyłką i kieruje do wiadomości Allegro.
- Empik: odmowa zmiany statusu bez kodu błędu rozstrzyga odczyt stanu zamówienia (już wysłane = w porządku).

### Produkty i karta zamówienia

- **Kolumna „Brakuje”** na liście Produkty: ile sztuk trzeba dorobić albo dokupić do czekających zamówień, z sortowaniem i zakładką „Brakuje”.
- Karta zamówienia pokazuje powód nieudanej poprzedniej próby z godziną.
- Automat zamawiania kuriera DPD odróżnia limit zapytań po stronie Kompletora od odmowy DPD: czeka i ponawia, a po 5 próbach staje z alertem.

### Instalacje z wieloma firmami (hosting)

Dotyczy tylko `APP_MODE=hosted`. Na własnym serwerze jednej firmy nic z tego się nie pojawia.

- **API operatora** `/api/operator/v1/` (włącza je `OPERATOR_API_TOKEN`): lista firm, zużycie za okres, moduły firmy, konto hostingu (okres próbny, zaległa płatność, zawieszenie, zamknięcie), założenie firmy z zaproszeniem pierwszego właściciela. Odpowiedzi nie zawierają danych klientów sklepu. Opis w [API operatora](docs/api-operatora.md).
- **Zawieszone konto działa w trybie tylko do odczytu:** zamówienia dalej wpadają, stany dalej idą do sklepów, a zmiany, druk i etykiety czekają do odwieszenia. Baner stanu konta w panelu i na stanowisku pakowania.
- **Rejestracja firmy przez formularz** `/rejestracja` z miesiącem próbnym (włącza ją `REJESTRACJA_OTWARTA=1`, wymaga poczty instalacji i akceptacji dokumentów): potwierdzenie mailem, hasło ustawiane po kliknięciu linku, okres próbny raz na NIP. Opis w [Okresie próbnym](docs/okres-probny.md).
- Akceptacja regulaminu i umowy powierzenia przez właściciela firmy przy wejściu do panelu i przy nowej wersji (z datą wejścia w życie jako pasek). Ekran Ustawienia → Dokumenty i faktury → Rozliczenia z pakietem, zużyciem i zaakceptowanymi dokumentami.
- Worker raz na dobę sprząta wygasłe sesje, zaproszenia i linki resetu hasła, w hostingu także niepotwierdzone rejestracje starsze niż 30 dni.

## 2026.12.05

Zmiany od wydania 2026.12.03. Przedsprzedaż z dzieleniem zamówienia, produkty cyfrowe z linkiem do pobrania, automatyczne wznawianie ofert Allegro i faktury Kompletora dla osób prywatnych poza KSeF.

### Aktualizacja

- 5 nowych migracji bazy (faktury z zamrożoną treścią, wznawianie ofert, treść cyfrowa, przedsprzedaż, przedsprzedaż bez limitu). Kontener wykonuje je sam przy starcie (`prisma migrate deploy`).
- Domyślnie nic się nie zmienia: przedsprzedaż, produkty cyfrowe, znak wodny i tryb dzielenia zamówienia włączasz sam w ustawieniach.
- Przy `MAGAZYN_PLIKOW=s3` i plikach produktów do 100 MB ustaw na serwerze przed panelem limit 101 MB dla `/api/wgraj/produkt-plik-cyfrowy` (przykład Caddy i Traefika w [Instalacji](docs/instalacja.md)). Przy magazynie w bazie (domyślnie) limit pliku to 40 MB i nic nie trzeba zmieniać.

### Przedsprzedaż

- **Przedsprzedaż na karcie produktu** w dwóch trybach: jednorazowa pula (sklepy widzą wolny stan plus pulę minus sztuki już zamówione, przedsprzedaż kończy się sama po dostawie) albo bez limitu (sklepy widzą wolny stan plus stałą liczbę sztuk). Pula liczy się też do dostępności zestawów, a kończąca się pula daje alert.
- **Zamówienie z brakiem z przedsprzedaży nie idzie do zbierania ani pakowania**, dopóki towar nie wejdzie na stan. Stanowisko pakowania i kolejka pakowania je pomijają, lista „Czeka na towar” pokazuje je osobno, a plakietka „Przedsprzedaż” z datą wysyłki jest na liście i karcie zamówienia. Braki z przedsprzedaży nie wliczają się do „Braki towaru” do decyzji.
- **Tryb „Wyślij od razu to, co jest”** (Ustawienia → Magazyn i strefy → Zasady rezerwacji, albo dla jednego zamówienia na jego karcie): dostępne pozycje wychodzą od razu, a przedsprzedaż dośle się osobną paczką (dosyłka z dopiskiem „#dosle-2”), którą Kompletor wydziela sam po przyjęciu albo opłaceniu zamówienia. Karta zamówienia mówi, dlaczego zamówienie nie zostało podzielone (pobranie, nieopłacone, już w pakowaniu i inne). Domyślny tryb to „Czeka całe zamówienie”.
- Numer nadania dosyłki trafia do kanału sprzedaży jako kolejny numer przesyłki zamówienia. Anulowanie zamówienia głównego anuluje też jego dosyłki. Mail „Druga paczka w drodze” jest gotowy, domyślnie wyłączony.

### Produkty cyfrowe

- **Pliki i linki dla klienta przy produkcie bez stanu** (e-book, paczka materiałów): po opłaceniu klient dostaje mail z linkiem do pobrania z terminem ważności i limitem pobrań. Na karcie zamówienia widać stan linku z „Wyślij ponownie” i „Przedłuż”, a niedostarczony plik daje alert.
- **Znak wodny na PDF-ach** (domyślnie wyłączony): przy pobraniu z linku PDF dostaje stopkę z adresem kupującego i numerem zamówienia.
- Ustawienia: Komunikacja i poczta → Produkty cyfrowe. Limit pliku 40 MB przy magazynie w bazie, 100 MB przy S3.

### Allegro

- **Automatyczne wznawianie ofert Allegro** zakończonych z braku stanu, gdy towar wróci na stan. Odłożone wznowienie nie liczy się jako awaria kanału.

### Faktury i raporty

- **Faktury Kompletora + KSeF** (dawniej „KSeF bezpośrednio”): osobom prywatnym bez NIP-u Kompletor wystawia fakturę imienną poza KSeF, z tej samej serii. Nowy moment wystawienia „po opłaceniu (od razu)” dla przedsprzedaży i produktów cyfrowych. Mail „Faktura” z PDF, przyciski faktury na kartach, filtr stanu na liście faktur, PDF za filtr i CSV dla księgowej.
- Faktura także dla zamówień opłaconych z formą płatności „przelew” przy domyślnej metodzie „Opłacone”.
- **Raporty: nowe źródło zamówień nie wyłącza porównania.** Zmiany w procentach liczą się z kont, które mają pełne dane za okres porównania, z dopiskiem, które konto pominięto. Sumy obejmują wszystkie konta.
- Karta zamówienia: numer nadania pod przyciskiem „Wysłane”.

## 2026.12.03

Zmiany od wydania 2026.12.01. Dwa dni pracy z magazynem: wybory klienta przy pozycji zamówienia, kilka miejsc, w których panel niepotrzebnie zatrzymywał pakowanie, i poprawki przy przewoźnikach.

### Aktualizacja

- 1 nowa migracja bazy (opcje pozycji z kanału sprzedaży). Kontener wykonuje ją sam przy starcie (`prisma migrate deploy`).
- Po aktualizacji warto raz uzupełnić opcje w otwartych zamówieniach: `kompletor uzupelnij-opcje-pozycji --firma <firma>` pokazuje, ilu zamówień to dotyczy, a z `--zapisz` odczytuje je ze sklepu i zapisuje. Nowe zamówienia dostają opcje same.

### Opcje pozycji z kanału sprzedaży

- **Kompletor czyta wybory klienta przy pozycji** i pokazuje je magazynowi: wariant, rozmiar, pola z wtyczek sklepu (sposób mielenia, grawer, dedykacja). Nie trzeba niczego konfigurować, panel bierze to, co sklep pokazał klientowi przy pozycji.
- Skąd przychodzą: WooCommerce, PrestaShop (od wersji 1.7.7) i IdoSell. Shoper, Allegro i Empik na razie ich nie podają.
- Gdzie je widać: karta zamówienia, kolejka pakowania, stanowisko pakowania (wyróżnione pod nazwą pozycji), wydruk karty, karta informacyjna i lista zbierania. Na liście zbierania ten sam produkt z innym wyborem to osobny wiersz.
- API obsługi zwraca je przy pozycji jako `opcje: [{nazwa, wartosc}]`.
- Opcje są opisowe: panel niczego na nich nie liczy (stany, ceny, mapowanie bez zmian). Usunięcie danych klienta czyści je razem z resztą zamówienia, bo może w nich być tekst wpisany przez kupującego.
- Odczyt z PrestaShop i IdoSell powstał na podstawie dokumentacji i kodu tych platform, bez próby na działającym sklepie. Jeśli coś u Ciebie wygląda inaczej, zgłoś to z przykładem pozycji.

### Zamówienia i pakowanie

- **Zmiana zamówienia po wydruku karty nie blokuje już pakowania.** Stanowisko pokazuje ostrzeżenie o zmianie i pozwala pakować dalej. To samo przy starszej karcie.
- **Podgląd zablokowanego zamówienia** z listy pakowania, tylko do odczytu. Po pominiętych zamówieniach stanowisko pokazuje pasek z informacją, co zostało pominięte i dlaczego.
- Skan przy otwartym podglądzie otwiera zamówienie, zamiast kończyć się komunikatem o trwającym zapisie.
- **„Zamień produkt” na karcie:** zamiennik wybrany w oknie dochodzi do zapisu, formularz bez zamiennika się nie wysyła, a zamiana nie jest oferowana po spakowaniu ani przy rozliczonym braku. Wyszukiwarki na karcie szukają po słowach w nazwie, a produkty nadające się na zamiennik są na górze.
- Numer zamówienia ze sklepu jest na etykiecie, liście braków i przy zwrotach.

### Przewoźnicy

- **Stan przesyłki w API obsługi** bierze się z osi zdarzeń przesyłki, z osobnym stanem „w punkcie odbioru”. Zamówienie przechodzi na „Odebrane” dopiero po doręczeniu wszystkich jego przesyłek.
- **DPD:** stan liczony ze zdarzeń, także przy zdarzeniach o tym samym czasie.
- **Base Courier:** odmowa z powodu braku ubezpieczenia przy pobraniu jest pokazana jako pewna odmowa ze wskazówką, gdzie ustawić ubezpieczenie. „Rozstrzygnij ręcznie” przy przesyłce do sprawdzenia jest rozwinięte od razu.
- **Karta konta przewoźnika:** zapis sprawdza tylko zmienione pola i pokazuje błąd przy polu, a pole nie jest nadpisywane wartością pierwszej reguły.

### Testy i narzędzia

- Osłona limitu tempa w testach nie liczy realnego zegara przed pierwszym czekaniem.

## 2026.12.01

Zmiany od wydania 2026.11.30.2. Dzień pracy na produkcji po poprzednim wydaniu: wgrywanie plików osobną trasą, kilka poprawek kolejki zadań i parę rzeczy, o które prosił magazyn.

### Aktualizacja

- 1 nowa migracja bazy (numer karty zamówienia). Kontener wykonuje ją sam przy starcie (`prisma migrate deploy`).
- **Limity wielkości żądań zmieniły się.** Pliki (zdjęcia produktów, CSV, logo, zdjęcie zwrotu) idą teraz osobną trasą `/api/wgraj/` z limitem 64 MB, a reszta panelu przyjmuje najwyżej 2 MB. Jeśli masz własny serwer przed panelem, przenieś limity z przykładu w `docs/instalacja.md` (Caddy, nginx, Traefik). Przy starym ustawieniu „64 MB dla wszystkiego” panel działa dalej, tylko za duże żądania odrzuca dopiero sam.
- **Traefik 3 i duże pliki z wolnego łącza:** domyślny czas odczytu żądania to 60 s na całość razem z treścią, po czym połączenie jest zrywane bez odpowiedzi. Na łączu 2 Mb/s to ok. 15 MB. Jeśli wgrywasz większe pliki, dopisz `--entrypoints.https.transport.respondingTimeouts.readTimeout=300s` w konfiguracji Traefika. Ustawienie dotyczy wszystkich aplikacji za tym Traefikiem. Opis w `docs/instalacja.md`.
- Zależności: `cross-spawn` 7.1.2 (zgłoszenie GHSA-ghv9-86vm-4v8m), w aplikacji i w obrazie migracji.

### Wgrywanie plików

- Trasa `/api/wgraj/` sprawdza sesję, zanim zacznie czytać plik. Przyjmuje najwyżej dwa duże wgrywania (ponad 2 MB) naraz i jedno na firmę, małe pliki nie czekają w kolejce.
- Cały odczyt treści ma limit 290 s, więc komplet 64 MB przechodzi także przy 2 Mb/s.
- Tryb hostowany: formularz z plikiem wysyłany dalej przez `fetch` szedł bez granicy części i sklep po drugiej stronie odpowiadał błędem 415. Naprawione, a test pilnuje, żeby żadne nowe wgrywanie nie ominęło wspólnej drogi.

### Kolejka zadań

- **Import katalogu** nie bierze już firmy na wyłączność na czas czytania źródeł. Wyłączność trwa tylko przez zapis katalogu (sekundy), więc faktury i stany idą w tym czasie normalnie. Wcześniej długi import potrafił zatrzymać kolejkę firmy na kilkanaście minut.
- Okres importu liczy się od ostatniego udanego importu w bazie, więc restart workera nie zaczyna importu od nowa.
- Zadanie okresowe porzucone przez wykonawcę wraca po 5 minutach. Klucz na zakończonym wierszu nie blokuje już kolejnego planu.
- Wstrzymanie po błędzie trwałym: po naprawie zadanie wznawia się samo, nowa sprawa daje nowy alert, a seria tych samych błędów nie zalewa listy alertów.
- `kompletor --help` nie uruchamia już pracy, a nieznana opcja kończy się odmową. Import katalogu ma `--na-sucho`, a raport przebiegu podaje treść problemów pobierania.

### Zamówienia i pakowanie

- **Lista zamówień: szukanie po kwocie i filtr „Kwota od – do”.** Wpisanie kwoty w wyszukiwarkę (np. `169,50`) znajduje zamówienia o tej wartości. Pola zakresu zatwierdza Enter albo wyjście z pary pól.
- **Karta zamówienia bez numeru z kanału:** kod na karcie bierze się z numeru karty Kompletora, a na wydruku zostaje numer z kanału sprzedaży. Dotyczy zamówień z kanałów, które nie mają numeru z poprzedniego systemu.
- **Koszt dostawy** zmienia się na karcie tą samą drogą co cena pozycji. Dostawa i kwota do zapłaty są w spisie pozycji.
- **Pytanie przed ponownym wydrukiem karty**, żeby to samo zamówienie nie trafiło do pakowania dwa razy.
- **Paczkomaty:** kod z czterema literami przed cyframi jest rozpoznawany jako kod paczkomatu.

### Allegro

- **Odbiór przesyłek:** gdy przewoźnik odmawia odbioru z powodu zaległości po swojej stronie, automat wyłącza go do końca dnia po pierwszej odmowie i zgłasza to jednym alertem. Pozostałe paczki idą bez zmian.
- **Zwroty:** zapytania z nagłówkiem wersji beta, którego wymaga Allegro. Błąd trwały wstrzymuje zadanie zamiast ponawiać je w kółko.

### Raporty

- Porównanie z wcześniejszym okresem pomija okres niepełny także wtedy, gdy są w nim tylko zamówienia dodane ręcznie.

### Testy

- Testy faktur KSeF biorą miesiąc listy z bieżącej daty. Poprzednio miały listopad na sztywno i od 1 grudnia były czerwone.
- Testy nie mają już limitu 5 s na przypadek, który pod obciążeniem dawał fałszywe czerwone.

## 2026.11.30.2

Zmiany od wydania 2026.11.30. To wydanie zbiera poprawki po niezależnym przeglądzie kodu i po uwagach z komentarzy pod poprzednim wydaniem. Zalecam aktualizację.

### Historia repozytorium została przepisana

W poprzednich commitach tego repozytorium był test, który pilnuje, żeby do publicznego kodu nie trafiły nazwy z mojej firmy. Żeby to sprawdzać, test trzymał pełną listę tych nazw: nazwy sklepów, imiona i nazwiska oraz numery kont. Lista nie powinna była być publiczna. Od tego wydania leży poza repozytorium, a test dostaje ją tylko w moim środowisku.

Samo usunięcie pliku nie wystarczy, bo lista zostałaby w starych commitach. Dlatego przepisałem historię: gałąź `main` zaczyna się od nowa od tego wydania, stare tagi i wydania zniknęły, a poprzednie wersje opisuje dalej ten dziennik zmian. Kod wydań 2026.11.25 i 2026.11.30 jest w całości zawarty w tym wydaniu.

Jeśli masz klon albo fork sprzed przepisania:

- najprościej zrób nowy klon,
- albo w istniejącym klonie: `git fetch origin` i `git reset --hard origin/main` (lokalne zmiany zapisz wcześniej w osobnej gałęzi). Starych tagów nie da się pobrać na nowo; usuń je u siebie poleceniem `git tag -d v2026.11.25 v2026.11.30`.

Jeśli w forku masz własne zmiany na starej historii, przenieś je na nową poleceniem `git rebase --onto origin/main <stary-commit-wydania> <twoja-gałąź>` albo zgłoś się przez Issues, pomogę.

### Aktualizacja

- 3 nowe migracje bazy (waluta zamówienia, magazyn plików, konto kupującego w kanale). Kontener wykonuje je sam przy starcie (`prisma migrate deploy`).
- Po aktualizacji sprawdź walutę zamówień przyjętych w trakcie restartu: `docker compose exec web kompletor uzupelnij-walute --wszystkie-firmy` pokazuje listę, z `--zapisz` poprawia. Szczegóły w `docs/instalacja.md`.
- Nowa zmienna `TRUST_PROXY`: liczba serwerów przed panelem, które dopisują adres klienta do `X-Forwarded-For`. Puste oznacza 1 (Traefik albo Caddy z instalacji). Ustaw `0`, gdy panel stoi bez serwera przed nim, i `2`, gdy przed Traefikiem jest np. Cloudflare.
- Jeśli aktualizujesz z wydania 2026.11.30: po aktualizacji sprawdź, że kolejka zadań pracuje (w panelu albo w logu workera). Worker z tamtego wydania mógł przy zatrzymaniu przechwycić import katalogu i zatrzymać kolejkę firmy nawet na godzinę; nowy worker już tego nie robi.
- Worker potrzebuje teraz co najmniej 60 s na zatrzymanie. `compose.yaml` ma `stop_grace_period: 60s`; przy instalacji poza compose daj kontenerowi workera co najmniej 60 s (przy samym Dockerze `docker stop -t 60`, na innych platformach odpowiednie ustawienie aplikacji).
- Nowe, opcjonalne zmienne: `MAGAZYN_PLIKOW` i `S3_*` (zdjęcia produktów w zasobniku S3 zamiast w bazie, domyślnie dalej baza), `WORKER_CONCURRENCY`, `WORKER_HEARTBEAT_S`, `WORKER_STALE_MIN`, `WORKER_STOP_LIMIT_S`, `JOB_RETENCJA_DNI`, `DB_ORG_CLIENTS_MAX`, `DB_ORG_CLIENT_IDLE_MS`. Opis w `.env.example` i `docs/instalacja.md`.
- Nowa migracja bazy w Twoim forku: `CONTRIBUTING.md` opisuje teraz, jak ją dodać bezpiecznie (`--create-only`, przegląd pliku, blok RLS dla nowej tabeli).

### Poprawki po przeglądzie kodu

- **Korekty KSeF ze stawką 0%** miały zaniżone netto, bo kwoty były czytane z gotowego XML-a wyrażeniem, które nie łapało pól tej stawki. Kwoty biorą się teraz wprost z sum dokumentu.
- **Wysyłka stanów do sklepów**: wzrosty stanu czekające na nowszy odczyt zamówień nie blokują już partii, więc spadek do zera wychodzi od razu.
- **Stany przy kilku magazynach**: każde zapytanie o stan podaje magazyn jawnie, a test pilnuje, żeby nowe zapytanie bez magazynu nie przeszło.
- **Flagi zamówienia** zapisują się pod blokadą zamówienia (koniec ryzyka zakleszczenia i nadpisania). Dwa zwroty do tej samej faktury nie kończą się już oba błędem, drugi czeka w kolejce.
- **Adres sklepu w hostingu** jest przypięty do połączenia, więc druga odpowiedź DNS nie przekieruje żądania do sieci wewnętrznej.
- **Odpowiedzi przewoźników (SOAP)** czyta jeden parser XML zamiast kilku ręcznych, z obsługą encji i sekcji CDATA. Feed produktowy i dokumenty PrestaShop korzystają z tego samego modułu.
- **Poczta**: odbicia dekodują polskie znaki poprawnie, a szukanie nieprzeczytanych idzie oknami zamiast pobierania całej listy.
- **Limit czasu zapytań HTTP** obejmuje teraz czytanie treści odpowiedzi; treść ma górny limit rozmiaru (domyślnie 32 MB).
- **Nadanie GLS i Poczty Polskiej** dzieje się w tle zamiast w żądaniu panelu.
- **Obraz Dockera**: etap migracji instaluje zależności z zamrożonego drzewa, bez skryptów instalacyjnych. CI ma audyt zależności produkcyjnych.
- **Agent druku na Windows**: instalacja przerywa się, gdy nie da się zawęzić uprawnień do katalogu; pomocnik druku kompiluje się raz, nie przy każdej etykiecie.
- **Zdjęcia produktów i logo firmy** znów korzystają z pamięci podręcznej przeglądarki: nagłówek trasy nie jest już nadpisywany przez `no-store` z konfiguracji.
- Arkusz XLSX zachowuje poprawny XML przy nietypowych znakach w nazwach. Ustawienia firmy zapisują się pod blokadą i są sprawdzane schematem.

### Wydajność i hosting wielu firm

- **Worker** wykonuje kilka zadań naraz, z torami na firmę i sprawiedliwą kolejką; długi import jednej firmy nie zatrzymuje faktur i stanów pozostałych. Zadania mają sygnał życia, a stare wpisy kolejki są sprzątane.
- **Zatrzymanie workera**: po sygnale zatrzymania worker nie pobiera już nowych zadań, na zadania w toku czeka najwyżej `WORKER_STOP_LIMIT_S` (domyślnie 45 s) i oddaje je kolejce, więc nowy worker bierze je od razu. Zadanie wykonawcy, który przestał dawać sygnał życia, blokuje kolejkę firmy najwyżej 3 minuty. Import katalogu i zdjęcia z feedu startują 5 minut po uruchomieniu workera, żeby przy wdrożeniu nie wziął ich kontener, który właśnie odchodzi.
- **Połączenia z bazą**: proces trzyma ograniczoną liczbę klientów firm i zamyka nieaktywnych.
- **Magazyn plików**: zdjęcia produktów w bazie albo w zasobniku S3, z limitem miejsca na firmę w hostingu.
- **Waluta zamówienia** jest kolumną zamówienia, a nie wartością wyliczaną przy każdym raporcie.
- Import katalogu, pobieranie ofert, reguły automatów i ścieżki kategorii robią odczyty i zapisy zbiorczo zamiast zapytania na wiersz.

### Nowe

- **README: tabela stanu integracji**, która mówi wprost, co pracuje na produkcji, a co sprawdziłem tylko na atrapach. Test pilnuje, żeby tabela obejmowała każdą integrację. Statusy i numery nadania do Allegro i Empiku są w kolumnie „na produkcji”.
- **Przesyłka nadana poza Kompletorem**: numer nadania zapisuje się jako przesyłka zamówienia i trafia do kanału sprzedaży; mail do klienta linkuje do wybranego przewoźnika.
- **Klienci Allegro**: szukanie zamówień po loginie kupującego i link „zamówienia tego kupującego” na karcie.
- **DPD za granicę**: nadanie do krajów Unii pod adres, z kontrolą terytoriów poza obszarem celnym i telefonu bez prefiksu kraju.
- **Wysyłam z Allegro**: pobranie w walucie zamówienia i czytelna treść odmowy.
- **Płatności WooCommerce**: zamówienie „Wstrzymane” z płatnością online bez wpłaty po 2 godzinach liczy się jako nieudana płatność (zwalnia towar, przypomnienie dla klienta).
- Dosyłka i paczka z podziału: wybór przewoźnika przy tworzeniu.

## 2026.11.30

Zmiany od wydania 2026.11.25. Wydanie zawiera poprawki bezpieczeństwa zgłoszone w zewnętrznym przeglądzie kodu, zalecamy aktualizację.

### Aktualizacja

- 4 nowe migracje bazy. Kontener wykonuje je sam przy starcie (`prisma migrate deploy`), bez ręcznych kroków.
- Nowa zmienna `KOMPLETOR_TRUST_X_REAL_IP` (domyślnie pusta). Ustaw `1` tylko wtedy, gdy serwer przed panelem podaje adres klienta w `X-Real-IP`, a nie w `X-Forwarded-For`. Bez tego panel nie ufa już nagłówkowi `X-Real-IP`.
- Panel wystawiony po HTTPS: ustaw `KOMPLETOR_COOKIE_SECURE=true`. Bez tego ciasteczko sesji nie ma atrybutu `Secure`; panel wypisuje teraz ostrzeżenie w logu, gdy to wykryje.
- Zalecany limit rozmiaru żądań na serwerze przed panelem: 64 KB dla stron logowania, zaproszenia, resetu hasła i pierwszego uruchomienia, 64 MB dla reszty. Przykłady dla Caddy, nginx i Traefika są w `docs/instalacja.md`.

### Bezpieczeństwo

- **Blokada konta nie odcina właściciela.** Dotąd każdy, kto znał adres e-mail użytkownika, mógł złymi hasłami utrzymywać jego konto zablokowane. Teraz w czasie blokady adres, z którego nie padło złe hasło, ma jedną próbę i z poprawnym hasłem się loguje. Liczba haseł, które można sprawdzić na jednym koncie, ma górną granicę niezależną od liczby adresów.
- **Limit treści żądań na stronach publicznych.** Formularze logowania, zaproszenia, resetu hasła i pierwszego uruchomienia odrzucają treść powyżej 64 KB. Hasło dłuższe niż 1024 znaki nie trafia do liczenia skrótu, a kolejka liczenia skrótów ma limit długości.
- **Klucz API nie szerszy niż uprawnienia twórcy.** Klucz z danym zakresem założy tylko osoba, która ma w panelu uprawnienia do tych samych danych (np. raport sprzedaży, dodawanie zamówień, dane klienta). Lista kluczy pokazuje, kto utworzył klucz. Istniejące klucze działają bez zmian.
- **Cena zakupu na karcie produktu** jest widoczna tylko dla osób z uprawnieniem do edycji produktów albo do raportów sprzedaży, razem z jej historią zmian.
- **Zapis do sklepu**: „Wypchnij teraz”, „Wyślij stany ponownie” i przełączenie konta na wersję z zapisem wymagają także uprawnienia do zmiany trybu kanału.
- **Token stanowiska druku** założy tylko osoba z uprawnieniem do stanowiska pakowania.
- Zdjęcie zwrotu nie zostaje w pamięci przeglądarki. Eksport CSV zamówień lepiej chroni przed formułami arkusza. Nazwa pliku faktury z polskimi znakami pobiera się poprawnie.

### Nowe

- **Ceny w kanałach**: cenniki, źródło ceny dla konta sprzedaży, cena ręczna dla oferty i raport różnic między ceną w Kompletorze a ceną w sklepie.
- **Wiadomość do klienta z karty zamówienia**: e-mail z szablonu albo z własną treścią, szablony z polami, które same się uzupełniają (m.in. telefon, braki), oraz wiadomość Allegro do kupującego, także z karty paczki dodatkowej i dosyłki.
- **Zmiana statusu do przodu z całą ścieżką**: jedno kliknięcie wykonuje kroki pośrednie (spakowanie, faktura, zdjęcie ze stanu). Na karcie i jako akcja masowa, z osobnym uprawnieniem i ustawieniem firmy.
- **Po utworzeniu etykiety**: ustawienie firmy, które domyka pakowanie po wydrukowaniu etykiety, z listą zamówień do dokończenia.
- **Pakowanie**: „Przejmij zamówienie”, które pakuje inna osoba (osobne uprawnienie), uwagi klienta i biura w oknie pakowania, błąd zamówienia kuriera i terminy przewoźnika do wyboru w oknie.
- **Braki**: przycisk „Towar uzupełniony” na karcie, na stanowisku i na liście Braki. Faktura paczki z brakiem obejmuje tylko to, co wyszło. Lista „Do zwrotu” ma sumę na zamówienie, „Zwrócone” dla całego zamówienia i „Wyszedł komplet” po fakturze. Wydruk zamówienia z brakami pokazuje całe zamówienie.
- **Raporty**: podpowiedzi sprzedażowe rok do roku (ekran Raporty, API v1 i MCP), kafle sprzedaży na Pulpicie z porównaniem okresów, okres porównania zaznaczony na wykresie.
- **Klienci**: szukanie po imieniu, nazwisku i firmie na listach zamówień i faktur. Lista faktur ma filtry, strony i szukanie nabywcy po NIP-ie.
- **Automat kuriera dla Wysyłam z Allegro**: okno zbierania, godzina graniczna, start dnia, limit zamówień, ponowienia po błędzie przejściowym. „Przewoźnik odbioru” przyjmuje listę przewoźników albo wszystkich.
- **Płatności**: krótka rezerwacja towaru dla nieukończonej płatności online, wpłata po terminie nie ginie przy automacie wygaszania.
- **Karta zamówienia**: druk i pobranie etykiety przesyłki dodatkowej, „Pobierz etykietę od przewoźnika”, „Powiąż z produktem” dla pozycji bez produktu.
- Liczniki menu odświeżają się w otwartej karcie bez przeładowania strony.

### Poprawki

- Telefon wymagany przez przewoźnika jest sprawdzany przed nadaniem, z czytelnym komunikatem zamiast ogólnej odmowy walidacji.
- Wysyłam z Allegro: punkt odbioru tylko do odczytu, odmowa z nazwą pola i limity długości pól odbiorcy, czytelny opis odmowy przy niedostępnym punkcie.
- Zmiana sposobu wysyłki: punkt tej samej sieci przechodzi bez ponownego wyboru.
- Odbiór kuriera nie liczy paczek, które przewoźnik już ma; paczki z problemem doręczenia bez przekazania zostają w odbiorze.
- Pakowanie: „Spakowano” odmawia, gdy zamówienie zmieniło się w trakcie pakowania.
- „Oznacz jako opłacone” po dopłacie z karty nie dubluje dopłaty. „Wymaga działania” nie pokazuje nieopłaconych zamówień czekających na wpłatę.
- Raport sprzedaży: rozbicie walut bez pustych wierszy, braki po spakowaniu odejmowane tak jak na fakturze. Podgląd KSeF pokazuje fakturę z numerem także przy obcej walucie. Waluta w mailach i na wydrukach.

## 2026.11.25

Zmiany od pierwszego publicznego wydania (2026.11.20).

### Aktualizacja

- 6 nowych migracji bazy. Kontener wykonuje je sam przy starcie (`prisma migrate deploy`), bez ręcznych kroków.
- Bez nowych zmiennych środowiskowych i bez zmian w `compose.yaml`.
- Next.js 16.4.3 → 16.4.5 (poprawki bezpieczeństwa).

### Nowe

- **Zamów kuriera** w Pakowaniu: okno z dniem, godzinami, liczbą paczek i wagą. Działa dla DPD (bezpośrednio i przez Base Courier) oraz Wysyłam z Allegro, z numerem zlecenia przy pasku przewoźnika. Opcjonalny automat zamawia podjazd sam, liczy tylko paczki czekające na odbiór i zatrzymuje się z alertem, gdy czegoś nie jest pewien.
- **Wysyłam z Allegro**: osobne odbiory dla przesyłek, których Allegro nie łączy (podział, wynik częściowy, ponowienie nieudanej części), śledzenie przesyłek i link do Allegro przy numerze nadania, wymiary paczki dopasowane do limitu metody dostawy, wyłącznik nadawania na karcie konta.
- **Śledzenie paczek DPD** bezpośrednio z DPD, także dla paczek nadanych przez Base Courier.
- **Raporty**: wybór okresu porównania (rok do roku, miesiąc, tydzień, własny albo bez porównania). Do raportu sprzedaży można zaimportować archiwum zamówień ze sklepu WooCommerce i z faktur BaseLinkera (`npm run archiwum`, opis w `docs/raporty.md`).
- **Obce waluty**: sumy sprzedaży liczą złotówki osobno, a obce waluty przeliczają średnim kursem NBP (odświeżanym co 6 godzin). Waluta jest widoczna na karcie, na liście i w Pakowaniu. Wyłącznik firmy pozwala wystawiać faktury w wFirmie w walucie zamówienia.
- **Kategorie produktów**: drzewo kategorii, ekran Kategorie, pole na karcie i na liście, kolumna w CSV, filtr w API v1 i w MCP.
- **Produkty**: wyłączanie i włączanie produktu (przycisk na karcie, akcja masowa, kolumna „Aktywny” w CSV) oraz sortowanie listy kliknięciem w nagłówek kolumny.
- **API obsługi klienta** (zakres `obsluga:odczyt`): zamówienia klienta po e-mailu albo telefonie, zamówienie po numerze ze stanem przesyłek, dziennik podglądów.
- **Asystent AI adresu**: „Podpowiedz podział adresu” dla niejednoznacznej linii adresu, na karcie i na stanowisku.
- **Karta zamówienia**: zmiana płatności na pobranie i z powrotem, etykieta odbioru osobistego do naklejenia na paczkę, „Odśwież z kanału”, gdy brakuje sposobu dostawy.
- **Empik**: punkt odbioru, odbiorca i dane do faktury przy dostawie do paczkomatu i salonu.
- **Allegro**: stan 0 kończy ofertę, a stan dodatni wznawia ofertę zakończoną przez Kompletor.
- **BaseLinker**: status „Kompletor” dla zamówień wysłanych w Kompletorze.
- **Konto tylko przez API** (bez sklepu do odczytu stanów): praca bez testu połączenia, Pulpit włącza pracę bez stanów.

### Poprawki

- DPD: czytelny powód odmowy (pole, kod, opis) zamiast samego kodu HTTP, bez danych odbiorcy w powodzie. Środowisko konta (demo albo produkcja) do wyboru w panelu. Waga paczki zaokrąglana w górę do 10 g.
- Punkt odbioru (paczkomat, punkt DPD) nie wymaga adresu domowego.
- Faktura opłaconego zamówienia trafia do wFirmy jako opłacona.
- Ceny pozycji aktualizują się po zmianie w sklepie. Zamówienie już wysłane nie wraca do „Do wyjaśnienia”.
- Konta przewoźników: ustawienia zapisują się bez reguły, a po zapisie pola pokazują zapisane wartości. Przeniesienie reguły nie gubi wymiarów.
- Pakowanie: zwijane sekcje kurierów i zaznaczanie per kurier. Lista zamówień ma numer z kanału i kolumnę Klient.
- Menu statusów bez licznika przy „Wszystkie”. Blok Przesyłka nie pokazuje mylących komunikatów przed nadaniem.
- Limit tempa zapytań: zapis z panelu czeka krótko na wolne miejsce, a odczyty w tle zostawiają rezerwę konta.
