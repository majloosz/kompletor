# Checklista odbioru stanowiska pakowania (Windows + drukarki)

Odbiór jednego stanowiska na pilotażowym koncie Allegro i sklepie WooCommerce. Źródła: [plan magazynu i druku](plan-magazyn-druk.md) (P2-3),
[agent druku](../agent-druku/README.md), [druk](druk.md), [obieg zamówień](plan-obiegu-zamowien.md).

Oznaczenia:
- **💰 PŁATNE**: krok tworzy prawdziwą przesyłkę u przewoźnika (koszt etykiety). Wykonuj **tylko na rzeczywistym zamówieniu, które i tak
  dziś wychodzi**, albo na koncie testowym (sandbox) przewoźnika. Nie twórz płatnych nadań „na próbę”.
- **🆓**: bez kosztu i bez zmian u przewoźnika.

Protokół: data, wersja agenta, nazwa stanowiska, model drukarek, wynik każdego wiersza. **Nie wpisuj do protokołu kodu instalacyjnego (`kmi_…`).**

Data: ________ Osoba: ________ Wersja agenta: ________ Stanowisko (kod): ________

---

## 0. Przed wyjazdem do magazynu (biuro)

- [ ] Paczka `Kompletor-Druk-<wersja>-win-x64.zip` jest do pobrania z panelu (Ustawienia → Wysyłka i druk → Druk → „Pobierz program (Windows)”).
      Gdy przycisk jest wyszarzony: zabierz ZIP na pendrive i zapisz SHA-256 do porównania (0.2.0: `fadebaefc6bd225fede878cffb0da35c1eeaf1e135c0a7a16215f8e7a7cc919a`).
      To **ZIP z `Zainstaluj.cmd`**, nie pojedynczy plik exe.
- [ ] Ustawienia → Wysyłka i druk → Przewoźnicy: są reguły w tej kolejności i z włączonym zapisem (Konta przewoźników → „Nadawanie z Kompletora”, środowisko produkcyjne albo świadomie sandbox):
  - [ ] Allegro + InPost (paczkomat, kurier) → **InPost ShipX** (token i ID organizacji ShipX, pełny maskowany e-mail transakcji, stawki Allegro)
  - [ ] Allegro DPD (nazwa zawiera „Allegro”, bez „InPost”) → **Wysyłam z Allegro**
  - [ ] Woo paczkomat / kurier InPost → **Base Courier**
- [ ] **Tryb nadania bez blokad (pilotaż, decyzja Miłosza 2026-12-18, do wyłączenia później).** Domyślnie włączony: przycisk gabarytu / „Utwórz przesyłkę” tworzy przesyłkę i etykietę także dla zamówienia
      w **ZK**, bez RES w Fakturowni, bez dokumentu i bez faktury, a tryb konta („Tylko podgląd”) i `EKRANY_PRACA` nie blokują nadania. Status zamówienia, dokumenty, stany i zapis do Woo/Allegro
      działają jak dotąd (zamówienie w ZK zostaje w ZK). Zostaje tylko ochrona przed drugą paczką (ponowne kliknięcie po sukcesie pokazuje istniejącą przesyłkę; po błędzie przewoźnika ponowienie działa)
      i ustawienia przewoźnika niżej. **Uwaga:** na koncie w „Tylko podgląd” BaseLinker może nadać tę samą paczkę drugi raz — tam klikaj świadomie.
      Wyłączenie: `NADANIE_BEZ_BLOKAD=0` w env web **i** worker + restart; włączenie z powrotem: usuń zmienną albo `NADANIE_BEZ_BLOKAD=1`. Szczegóły: [przesyłki](przesylki.md), „Tryb nadania bez blokad”.
- [ ] Konto Allegro pilotażowe i konto Woo są w trybie **„Praca”**, a na serwerze włączona praca (`EKRANY_PRACA=1` w web i worker przy przejściu z BaseLinkera). Bez tego (przy `NADANIE_BEZ_BLOKAD=0`) przycisk nadania pokaże
      „Tylko podgląd” albo „praca nie jest jeszcze włączona”; w trybie bez blokad nadanie działa, ale zmiany statusów, maile i zapis do sklepu dalej wymagają trybu „Praca”. Drugie konto Allegro zostaje w „Tylko podgląd”. W Base wyłączone te same operacje tylko dla przejmowanych kont. **Stany magazynowe nadal prowadzi BaseLinker** (do Woo i Allegro) — konto pilotażowe w trybie „Aktywny bez stanów”; przełączenie stanów na Kompletor dopiero po udanym pilotażu.
- [ ] Na koncie pilotażowym Allegro sprawdzone „Nadawanie Wysyłam z Allegro” i „Status i numer nadania”. Na obu przejmowanych kontach sprawdzony osobny „Zapis do sklepu” i mapa statusów.
- [ ] Base Courier ma poprawny e-mail, klucz API i płatność. Woo ma osobny klucz zapisu. W podglądzie paczkomatu jest kod punktu, u kuriera adres bez punktu.
- [ ] Przyciski paczek (Przewoźnicy → Przyciski paczek) zgodne z tabelą z P2-2, bez duplikatów. Dla Woo w polu „Pokaż dla modułu” wybierz „Wszystkie obsługiwane moduły” albo „Base Courier (BL Paczka)”.
- [ ] Wybrane zamówienia do prób (wpisz numery): Allegro DPD ______ · Allegro paczkomat ______ · Allegro kurier InPost ______ · Woo paczkomat ______ · Woo kurier InPost ______

## 1. Komputer i drukarki (Windows) 🆓

- [ ] Windows 10/11 x64, internet, konto użytkownika, które będzie zalogowane cały dzień pracy.
- [ ] Termiczna: sterownik producenta, ustawiony **rzeczywisty rozmiar etykiety** (zwykle 100×150 mm). Strona testowa Windows wychodzi.
- [ ] A4: strona testowa Windows wychodzi.
- [ ] Zapisz: model / nazwa kolejki Windows / nośnik — termiczna: ______________ · A4: ______________
- [ ] Wyłącz „Zezwalaj systemowi Windows na zarządzanie drukarką domyślną” (Bluetooth i urządzenia → Drukarki i skanery).

## 2. Instalacja agenta druku 🆓

- [ ] W panelu: Ustawienia → Wysyłka i druk → Druk. Istniejące stanowisko albo **Nowe stanowisko** (jeden komputer = jedno stanowisko, kod bez polskich znaków, np. `magazyn-1`).
- [ ] „Utwórz token i kod instalacyjny” → „Kopiuj kod instalacyjny” (kod widać raz; nie wysyłaj mailem ani czatem).
- [ ] Rozpakuj ZIP (prawy przycisk → Wyodrębnij wszystkie), dwuklik **`Zainstaluj.cmd`**. Pierwszy start do 2 min.
      Gdy strona się nie otworzy: `Zainstaluj.cmd /konsola`.
- [ ] Strona „Kompletor Druk (ustawienia)” → „Podłącz do Kompletora” → wklej kod → **„Sprawdź i podłącz”**.
- [ ] Program jest w `C:\Kompletor\agent-druku`, skrót „Kompletor Druk (ustawienia)” na pulpicie.

## 3. Role drukarek 🆓

- [ ] W ramce „Drukarki”: termiczna → **Etykiety**, **Główna** (rola `TERMICZNA_1`); Brother/A4 → **Kartki A4**, **Główna** (rola `A4`); reszta → **Nie używaj**.
- [ ] Druga termiczna (jeśli jest) → Etykiety, **Zapasowa** (`TERMICZNA_2`).
- [ ] Przy każdej: **„Wydruk próbny”** — kartka z numerem pozycji wychodzi na właściwej drukarce.
- [ ] **„Zapisz”** → na górze „Połączono z Kompletorem.”
- [ ] Panel → Druk: stanowisko zgłosiło drukarki (role widoczne, stan „dostępna”).

## 4. Połączenie ze stanowiskiem pakowania 🆓

- [ ] Panel → Druk → przy każdej drukarce **„Wydruk testowy”**. Termiczna: ramka cała, nic nie obcięte, polskie znaki `zażółć gęślą jaźń`. A4: ramka, polskie znaki.
- [ ] Karta stanowiska → **„Co na jakiej drukarce”**: etykiety → termiczna tego komputera; karty, lista, spis → A4. **„Zapisz przypisanie”**.
- [ ] Na komputerze pakowania, w przeglądarce: ekran **Pakowanie** / **Stanowisko** → wybierz to stanowisko. Nagłówek pokazuje stan drukarek.
- [ ] Wyloguj się i zaloguj do Windows: agent startuje sam, w nagłówku pakowania stan drukarek wraca w ≤ 2 min, działa **jedna** kopia (brak komunikatu „Agent druku już działa”).
- [ ] Harmonogram zadań → „Kompletor - agent druku” → Właściwości → Ustawienia: **„Zatrzymaj zadanie, jeśli działa dłużej niż” odznaczone**.
- [ ] Zaznacz 1 zamówienie → **Drukuj karty**: karta wychodzi na A4, w panelu „wydrukowano”.
- [ ] Szczegóły zamówienia → „Przygotuj przesyłkę” → **„Drukuj etykietę próbną”**: etykieta „PRÓBA: NIE NADAWAĆ” wychodzi na termicznej, bez okna PDF.
- [ ] Nie włączaj dodatkowej reguły druku ani „nadania po pakowaniu”, dopóki sekcje 5–6 nie przejdą.

## 5. Guziki kartonów (widoczność) 🆓

Samo otwarcie podglądu przesyłki nic nie kupuje. **Kliknięcie guzika = nadanie = 💰.**

| Ścieżka | Zamówienie | Guziki widoczne? | Uwagi |
|---|---|:---:|---|
| Allegro DPD → Wysyłam z Allegro | | ☐ | wszystkie przyciski z operatorem pustym albo „Wysyłam z Allegro” |
| Allegro paczkomat → ShipX | | ☐ | tylko przyciski mieszczące się w skrytce A/B/C |
| Allegro kurier InPost → ShipX | | ☐ | |
| Woo paczkomat / kurier InPost → Base Courier | | ☐ | przyciski z operatorem „ShipX” się nie pokażą |

- [ ] Dla każdej ścieżki gabaryt/guzik z podglądu zgadza się z faktycznym kartonem (wymiary, waga, skrytka).

## 6. Nadanie i druk etykiety — test na rzeczywistych zamówieniach 💰

Każdy wiersz: jedno kliknięcie guzika właściwego kartonu, na zamówieniu, które dziś wychodzi. Ostrzeżeń o kosztach i brakach danych nie pomijaj.

| # | Ścieżka | Nr zam. | Guzik | 1 numer nadania | 1 etykieta, bez okna PDF | Skan = nr w zamówieniu | Czas klik→wydruk | Wynik |
|---|---|---|---|:---:|:---:|:---:|---|---|
| 1 | Allegro DPD → Wysyłam z Allegro 💰 | | | ☐ | ☐ | ☐ | | |
| 2 | Allegro paczkomat → ShipX (stawki Allegro) 💰 | | | ☐ | ☐ | ☐ | | |
| 3 | Allegro kurier InPost → ShipX 💰 | | | ☐ | ☐ | ☐ | | |
| 4 | Woo paczkomat/kurier InPost → Base Courier 💰 | | | ☐ | ☐ | ☐ | | |

Przy każdym wierszu dodatkowo:
- [ ] Ponowne kliknięcie / odświeżenie ekranu **nie** tworzy drugiej przesyłki (pokazuje istniejącą).
- [ ] (tryb bez blokad) Co najmniej jedno zamówienie w **ZK** (bez RES/dokumentu): guzik aktywny, przesyłka i etykieta powstają, etykieta wychodzi na drukarce tego stanowiska, status zamówienia zostaje ZK.
- [ ] Gdy guzik dalej jest nieaktywny albo zwraca błąd: przeczytaj powód. „Nadawanie przez … jest wyłączone” = Konta przewoźników → „Nadawanie z Kompletora” przy regule; „tylko liczy przesyłkę” = moduł z tworzeniem przesyłek w regule; Wysyłam z Allegro HTTP 403 = brak funkcji „Nadawanie Wysyłam z Allegro” (zakres `shipments:write`) w autoryzacji konta Allegro; „zaznacz, że sprawdziłeś” = ostrzeżenie do potwierdzenia na karcie zamówienia.
- [ ] Usługa na etykiecie zgodna z umową (Wysyłam z Allegro: DPD; ShipX: paczkomat/kurier z cennikiem Allegro; Base Courier: właściwy kurier).
- [ ] Numer przesyłki widoczny w zamówieniu; Woo: sprawdź numer w prywatnej notatce (lub polu wtyczki), a po „Wysłane” osobno status sklepu zgodny z mapą; Allegro: numer w zamówieniu Allegro.
- [ ] Osobno: jedno zlecenie kończone w tle (opóźniona etykieta) — etykieta wychodzi sama, raz.

Test sześciu kartonów (tabela P2-2): klikaj każdy karton **tylko wtedy, gdy realne zamówienie do niego pasuje** albo na sandboxie ShipX.
Nie wymuszaj sześciu płatnych nadań w jeden dzień. Odhacz w tabeli P2-2, które przeszły.

## 7. Awaria drukarki 🆓 (wydruk testowy, nie etykieta kurierska)

- [ ] Odłącz termiczną (USB/zasilanie) → nagłówek pakowania: „offline” w ≤ 1–2 min. (Niektóre sterowniki USB nie zgłaszają offline — wtedy dopiero po zapchaniu kolejki.)
- [ ] „Wydruk testowy” na odłączoną: przy jednoznacznej awarii wychodzi **jeden** wydruk na zapasie (`TERMICZNA_2` albo A4 jako PDF).
- [ ] Podłącz z powrotem: **nie** wychodzi druga kopia. Kolejka Windows pusta.
- [ ] Przy komunikacie „Nie wiadomo, czy wydruk wyszedł”: najpierw kolejka Windows i papier, dopiero potem ponowienie.

## 8. Co zrobić przy błędach

**Zasada: problem z drukiem ≠ powód do nowego nadania. Nigdy nie klikaj drugi raz guzika kartonu / „Utwórz przesyłkę”, gdy zamówienie ma już numer.**

### Brak wydruku etykiety
1. [ ] Odłóż paczkę na bok (nie pakuj następnej na tę samą etykietę).
2. [ ] Nagłówek pakowania: stan drukarki. Strona „Kompletor Druk (ustawienia)”: stan jednym zdaniem + „Ostatnie zdarzenia”. Kolejka Windows drukarki.
3. [ ] Na ekranie pakowania, pod spakowaną paczką, pasek **„Wydruk etykiety”** pokazuje stan zlecenia tej przesyłki: brak automatycznego zlecenia / oczekuje / przyjęte przez kolejkę Windows / błąd lub nieznany wynik / wygasło, oraz komputer, drukarkę i czy program druku odpowiada. „Przyjęte przez kolejkę Windows” **nie** znaczy, że etykieta wyszła — sprawdź ją na drukarce. Ten sam stan widać w Panel → Druk → „Ostatnie zlecenia”.
   - [ ] **Wstrzymanie po nadaniu.** Gdy paczka ma przesyłkę, stanowisko nie otwiera następnego zamówienia: nie ma „Następne zamówienie”, a skan następnej karty kończy się komunikatem „Sprawdź etykietę przy zamkniętej paczce…”. Wybierz jedno: **„Sprawdź kolejkę druku”** (odświeża stan), **„Etykieta jest na paczce”** (gdy etykieta jest naklejona), **„Odłóż paczkę do wyjaśnienia”** albo ponowny druk (krok 4). Dopiero potwierdzenie, odłożenie albo wznowienie zwalnia następną paczkę.
   - [ ] To samo po **przycisku automatycznej akcji** pod spakowaną paczką (np. „Gabaryt A”), który tworzy przesyłkę albo drukuje etykietę: następna paczka czeka, a etykieta idzie na drukarkę stanowiska wybranego na **tym** komputerze (nie na pierwsze stanowisko firmy). Gdy przycisk pokaże błąd (np. odmowa przewoźnika), ponowne kliknięcie naprawdę ponawia nadanie; „zrobione” pojawia się tylko po udanym wykonaniu.
   - [ ] Przy błędzie, wygaśnięciu albo przyjęciu przez Windows ponowienie jest nieaktywne, dopóki nie zaznaczysz „Sprawdziłem wydruk i kolejkę Windows”. Najpierw sprawdź, czy etykieta już wyszła.
   - [ ] **Odłożona paczka wstrzymuje sprzedaż i numer przesyłki** (decyzja 18.12.2026). Po „Odłóż paczkę do wyjaśnienia” nie powstaje PA/FS, WZ ani PDF, zamówienie nie przechodzi do „Wysłane”, a Kompletor nie wysyła numeru przesyłki do sklepu ani do Allegro (przesyłkę z „Wysyłam z Allegro” Allegro zna już od nadania). Pasek i karta zamówienia (blok „Przesyłki”) pokazują „Paczka odłożona do wyjaśnienia. PA lub FS, WZ, „Wysłane” i numer przesyłki dla sklepu czekają na wznowienie.”, a zamówienie jest w „Wymaga działania” z tym powodem.
   - [ ] **Wznowienie.** Po wyjaśnieniu kliknij **„Wznów paczkę”**: na pasku „Wydruk etykiety” (zeskanuj kartę spakowanej paczki) albo na karcie zamówienia w bloku „Przesyłki”. Wstrzymanie zdejmuje też „Etykieta jest na paczce” i nowe zlecenie druku tej etykiety („Ponów wydruk tej etykiety”, „Drukuj zapasowo”, „Drukuj etykietę” na karcie). W ciągu kilku minut powstaje jeden dokument sprzedaży, zamówienie przechodzi do „Wysłane”, a numer przesyłki idzie do sklepu raz.
   - [ ] Odłożona paczka zostaje w „Wymaga działania” także po zmianie statusu na „Wysłane”, aż ktoś ją wznowi, potwierdzi etykietę albo nowe zlecenie druku skończy się wynikiem OK. Gdy przed odłożeniem dokument sprzedaży był już w drodze w Fakturowni, sprzedaż się kończy, ale PDF, „Wysłane” i numer czekają na wznowienie.
4. [ ] Gdy **na pewno** nic nie wyszło: **„Ponów wydruk tej etykiety”** / **„Drukuj zapasowo”** na pasku „Wydruk etykiety” (ta sama etykieta, to samo nadanie) albo **„Pobierz PDF”** i druk ręczny.
5. [ ] Agent nie działa („brak stanu od N min”): „Uruchom ponownie program” na stronie ustawień → wyloguj/zaloguj Windows → `logi\start.log`.
      „Błędna konfiguracja”/„kodem 2” → `Zainstaluj.cmd /nowy`. „Agent druku już działa” bez stanu → usuń `dane\agent.lock`, `Zainstaluj.cmd`.
      401/403 w logu → w panelu „Nowy token”, potem `Zainstaluj.cmd /nowy`.

### Duplikat etykiety
- [ ] **Dwie identyczne etykiety (ten sam numer)**: jedna na karton, drugą zniszcz. Zgłoś (czas, zamówienie) — to błąd idempotencji druku.
- [ ] **Dwie różne etykiety (dwa numery nadania)**: STOP. Nie nadawaj więcej.
  - [ ] Ustal w panelu przewoźnika (Allegro „Wysyłam z Allegro” / InPost Manager Paczek / Base Courier), który numer jest w zamówieniu w Kompletorze.
  - [ ] Drugą przesyłkę anuluj u przewoźnika (przed przekazaniem kurierowi), zapisz numer i koszt.
  - [ ] Wstrzymaj automatyczny druk, przywróć poprzednie przypisanie w „Co na jakiej drukarce”. Dalej tylko ręcznie. („Nadanie po pakowaniu” jest wyłączone w kodzie od 19.12.2026: przesyłkę tworzy tylko przycisk, więc nie trzeba go wstrzymywać.)
- [ ] **Etykieta na złej drukarce / zły numer na etykiecie**: wstrzymaj automatyczny druk, przywróć przypisanie, porównaj skan z numerem w zamówieniu przed naklejeniem.

### Utrata połączenia podczas pakowania
Ekran sam sprawdza serwer co 5 s, także przy działającym Wi-Fi. Gdy serwer nie odpowiada, pokazuje czerwony pasek **„Brak połączenia z serwerem. Pakowanie i nadawanie wstrzymane.”**.
1. [ ] Nie skanuj i nie odhaczaj dalej. Pole skanu, liczniki, „Nie ma w koszyku”, „Nie spakowano”, „Spakowano” i nadanie są wtedy wyłączone. Skany z czytnika w tym czasie **nie są zapamiętywane** ani wysyłane później.
   - Działają tylko **„Cofnij”** i **„Wyczyść”** (od 19.12.2026). Zmianę od razu widać na ekranie, a pasek pokazuje **„NIEZAPISANE: „Cofnij”…”**. Zapisze się sama, gdy wróci połączenie (raz, także gdy „Sprawdź połączenie” klikniesz kilka razy). Nie zamykaj tej karty przeglądarki; odświeżenie (F5) jej nie gubi. Gdy przerwa zaczęła się w trakcie „Spakowano”, „Nie spakowano” albo nadania, oba przyciski zostają wyłączone, bo wynik tamtej operacji jest nieznany.
2. [ ] Odczytaj z paska ostatnią potwierdzoną pozycję i liczbę jej sztuk („Potwierdzono … (2 szt.). Łącznie potwierdzonych pozycji: …”) oraz łączną potwierdzoną ilość (sztuki i gramy osobno). Tylko to zapisał serwer. Paczki nie rozpakowuj.
3. [ ] Sprawdź Wi-Fi albo kabel. Gdy sieć wróci, kliknij **„Sprawdź połączenie”** (ekran sprawdza też sam co 5 s). Odświeżenie strony (F5) jest bezpieczne, bo przerwana operacja zostaje zapamiętana w tej karcie.
4. [ ] Po powrocie liczniki pokazują stan potwierdzony przez serwer. Gdy pojawi się pasek **„Sprawdź zawartość paczki: …”**, przelicz w paczce wymienione pozycje i popraw liczniki. Niepotwierdzonego skanu ekran nie dolicza sam.
5. [ ] „Serwer potwierdził spakowanie” oznacza, że zapis „Spakowano” doszedł. Nie klikaj go drugi raz. Po przerwie w trakcie nadania ekran zostaje przy paczce z komunikatem „Sprawdź stan przesyłki i etykiety przed kolejnym nadaniem.”. Najpierw sprawdź numer przesyłki i kolejkę druku (patrz „Brak wydruku etykiety”), **nie klikaj nadania ponownie w ciemno**.
6. [ ] „Przejęte przez … z tego okna nic się już nie zapisze”: zamówienie pakuje teraz inna osoba. Zamknij okno i oddaj jej koszyk. Stara karta niczego już nie zapisze, także „Cofnij”/„Wyczyść” z czasu przerwy. Wtedy pasek mówi **„Zmiany z czasu przerwy (…) nie zostały zapisane. Sprawdź: …”**: przekaż tej osobie wymienione pozycje do sprawdzenia w paczce.
7. [ ] Gdy pasek pokazuje „Sesja wygasła. Zaloguj się ponownie. Pakowanie i nadawanie wstrzymane.”, zaloguj się ponownie **tym samym kontem**. Kliknij „Sprawdź połączenie” albo po odświeżeniu strony otwórz zamówienie z listy. „Cofnij”/„Wyczyść” z czasu przerwy zapiszą się tylko na koncie, które otworzyło okno; po zalogowaniu innym kontem ekran pokaże „Sesja pakowania jest już niedostępna.” i „nie zostały zapisane”. Gdy pasek „Brak połączenia” nie znika mimo działającej sieci, odśwież stronę.
8. [ ] Po zapisie zmian z czasu przerwy pasek pokazuje **„Zapisano zmiany z czasu przerwy: …”**. Liczniki i braki na ekranie są wtedy już z serwera.
- [ ] **Test odbioru 🆓** (konto w „Tylko podgląd”): wyłącz Wi-Fi przed skanem, po kliknięciu licznika i po „Spakowano”. Za każdym razem włącz je z powrotem i odśwież ekran. Każda sztuka liczy się raz. Na drugim komputerze przejmij to samo zamówienie w czasie przerwy: stara karta pokazuje „przejęte przez…” i nie pakuje dalej.
- [ ] **Test odbioru 🆓 „Cofnij”/„Wyczyść” bez sieci** (konto w „Tylko podgląd”): odhacz pozycje i zgłoś „Na półce nie było”, wyłącz Wi-Fi, poczekaj na pasek „Brak połączenia”. Kliknij „Cofnij”, potem „Wyczyść”: ekran zmienia się od razu i pokazuje „NIEZAPISANE”. Włącz Wi-Fi i kliknij „Sprawdź połączenie” dwa razy. Zamknij i otwórz zamówienie z listy: liczniki są wyzerowane, brak zniknął z listy „Do poprawy w wFirmie” i nie ma podwójnych wpisów. Powtórz z wyłączeniem Wi-Fi w chwili kliknięcia „Cofnij”.

### Nadanie odrzucone przez przewoźnika
- [ ] Przeczytaj komunikat (brak punktu, kod kuriera, wymiary, termin podjazdu). Popraw dane i dopiero wtedy jedno ponowienie.
- [ ] Wynik niejednoznaczny (timeout): **najpierw sprawdź u przewoźnika**, czy przesyłka powstała. Nie powtarzaj nadania w ciemno.

## 9. Znane luki na dzień odbioru

- **Woo DPD nie testujemy**. Sklep nie oferuje tej metody. Brak reguły w presecie i obsługi guzików kartonów dla Woo DPD przez Base Courier to znana luka odłożona do czasu wprowadzenia metody.
- **„Cofnij”/„Wyczyść” bez sieci czekają tylko w tej karcie przeglądarki**. Zamknięcie karty (nie odświeżenie) albo inny komputer przed powrotem połączenia gubi niezapisaną zmianę; wtedy po powrocie zrób „Cofnij”/„Wyczyść” jeszcze raz. Na koncie w PRACY „Cofnij” i „Wyczyść” braku nie cofają (tak jak przy działającej sieci), brak cofa „Jednak jest”, które bez sieci jest wyłączone.
- **Woo „Kurier”**. Preset rozpoznaje też „Kurier” i „Kurier za pobraniem” jako InPost. Sprawdź nazwy przed dodaniem innego przewoźnika.

## 10. Odbiór

- [ ] Sekcje 1–7 przeszły; wyjątki wpisane do protokołu z numerami zamówień.
- [ ] Status „przyjęte przez Windows” nie jest dowodem wydruku — fizyczne wyjście etykiety potwierdził operator.
- [ ] Decyzja: automatyczny druk po nadaniu włączony ☐ / tylko ręcznie ☐. Podpis operatora: ________


## Weryfikacja obiegu ZK z Fakturownią

- [ ] Zastosuj układ statusów i zapisz. W menu jest jedna pozycja „Błąd” oraz „Generowanie dokumentu”.
- [ ] Przy częściowym lub zerowym przydziale towaru zamówienie przechodzi do „Błąd”, a karta pokazuje przyczynę. Po uzupełnieniu towaru worker ponawia RES i ustawia status kuriera (nieopłacony przelew wraca do ZK).
- [ ] W trybie `NADANIE_BEZ_BLOKAD` nadanie w ZK nie zmienia statusu wyłącznie z powodu braku RES i nie uruchamia dokumentu przed spakowaniem.
- [ ] Po spakowaniu, nadaniu i pobraniu etykiety widać „Generowanie dokumentu”. Awaria PDF powoduje „Błąd”. Po ponowieniu jest „Wysłane”, PDF zapisany, bez drugiego dokumentu i przesyłki.
- [ ] Licznik i filtr „Błąd” obejmują zamówienia z obu etapów.
