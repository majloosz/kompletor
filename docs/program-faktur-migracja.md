# Jawny program do faktur

Bez poprawnej wartości `settings.faktury.program` Kompletor przyjmuje `brak`, również przy lustrze magazynu wFirmy. Zmiana działa od wdrożenia kodu, jeszcze przed uruchomieniem migracji. Jawna wartość `wfirma` pozostaje w ustawieniach historycznych do czasu zmiany programu w panelu.

## Reguły migracji

| Ustawienia firmy | Wynik |
|---|---|
| Poprawny jawny program | Bez zmian, niezależnie od śladów |
| Brak pola lub `null`, są ślady Fakturowni | Do decyzji w panelu, także przy śladach obu programów |
| Brak pola lub `null`, brak śladów Fakturowni | Zapis `brak`, także dla lustra wFirmy |
| Nieprawidłowa wartość inna niż `null` | Do ręcznej poprawy w panelu |

Migracja zapisuje wyłącznie `brak`. Wystarczy jeden ślad Fakturowni, aby pozostawić wybór właścicielowi. Może to być sekret firmy `FAKTUROWNIA_DOMENA` lub `FAKTUROWNIA_TOKEN`, niepusty obiekt `settings.fakturownia` albo dokument Fakturowni. Ślady wFirmy służą wyłącznie diagnostyce. Raport pokazuje nazwy śladów i liczby, bez wartości ustawień i sekretów.

Aby włączyć Fakturownię, wybierz ją w **Ustawienia → Dokumenty i faktury → Dokumenty sprzedaży**. Panel sprawdza klucze, magazyn i dokumenty w toku. Do czasu zapisu firma bez jawnego programu działa z `brak`.

## Instalacja bez wFirmy

1. W **Ustawienia → Dokumenty i faktury → Dokumenty sprzedaży** zapisz **Fakturownię**, jeżeli Kompletor ma obsługiwać dokumenty przez Fakturownię, lub **Brak**, jeżeli dokumenty są obsługiwane poza Kompletorem.
2. W sekcji **Kto prowadzi stan magazynu** sprawdź, czy widnieje **Kompletor**. Technicznie jest to `Warehouse.stockSource = KOMPLETOR`. Przy pustej wartości stare powiązanie `wfirmaWarehouseId` nadal oznacza lustro. Jeśli panel pokazuje **Lustro magazynu wFirmy**, rozlicz otwarte ruchy, dokumenty i zwroty, zaznacz **Przełącz prowadzenie stanu na Kompletor** i zapisz razem z nowym programem. Jeśli zapis jest zablokowany, przekaż komunikat administratorowi przed zmianą źródła. [Archiwum wFirmy i zmiana programu](dokumenty-sprzedazy.md#archiwum-wfirmy-i-zmiana-programu).
3. Jeśli w pilotażu to BaseLinker publikuje stany do Woo i Allegro, utrzymaj konta Kompletora w trybie **Aktywny bez stanów**. Ustawienie **Kompletor** w poprzednim kroku dotyczy wewnętrznego obiegu magazynu. Osobno sprawdź źródło stanu używane w imporcie katalogu. Przy programie **Fakturownia** i wskazanym magazynie Fakturowni import dobiera stany startowe z Fakturowni. W pozostałych konfiguracjach pobiera je z BaseLinkera. [Checklista pilotażu](checklista-odbioru-stanowiska.md).
4. Na tym wydaniu wystarczą ustawienia firmy. Worker pomija dawne zadania `rdzen-wfirma`, `cien-wz-wfirmy` i `wfirma-towar-odczyt`, a panel blokuje ponowny wybór wFirmy. Dla zgodności ze starszym kodem lub czystym upstreamem sprawdź, czy `WFIRMA_ACCESS_KEY`, `WFIRMA_SECRET_KEY`, `WFIRMA_APP_KEY` i `WFIRMA_COMPANY_ID` są nieobecne w środowisku aplikacji i workera oraz w sekretach firmy. Nazwy zapisanych sekretów sprawdzisz przez `docker compose exec web kompletor sekret --firma <slug> --lista`. W razie potrzeby usuń wyłącznie wpisy tych czterech kluczy poleceniem `docker compose exec web kompletor sekret --firma <slug> --usun <NAZWA>`. Po zmianie środowiska odtwórz kontenery z nową konfiguracją. Dokumenty i identyfikatory historyczne pozostają w bazie.

W upstreamie `8480c74` (`2026.12.13`) `CIEN_LUSTRO_WFIRMY=0` w środowisku workera wyłącza kolejkę lustra i odczyt WZ w cieniu. Upstream może nadal użyć kompletu kluczy do importu katalogu lub odczytu WZ przy fakturach z BaseLinkera. Dlatego brak kluczy jest osobnym krokiem. Sprawdź osobno automaty w BaseLinkerze, jeśli wcześniej sam łączył się z wFirmą.

## Uruchomienie na produkcji (Mikrus)

Na serwerze w katalogu instalacji, przy działającym kontenerze `web`:

```
# 1. Diagnostyka (tylko odczyt, sesja bazy w trybie read-only)
docker compose exec web kompletor program-faktur-diagnostyka --wszystkie-firmy

# 2. Migracja na sucho (to samo co diagnostyka plus podsumowanie „do zapisu”)
docker compose exec web kompletor program-faktur-migracja --wszystkie-firmy

# 3. Zapis (po przejrzeniu planu)
docker compose exec web kompletor program-faktur-migracja --wszystkie-firmy --zapisz

# 4. Kontrola: każda firma „program jawny” albo świadomie zostawiona „do decyzji”
docker compose exec web kompletor program-faktur-diagnostyka --wszystkie-firmy
```

Jedną firmę wskazuje `--firma <slug>`. Bez tej opcji skrypt bierze firmę z `SELFHOST_ORG_SLUG` albo jedyną aktywną. Polecenia są w obrazie od wersji z tą zmianą. Na starszym obrazie trzeba najpierw zaktualizować instalację. W repo z bazą deweloperską: `npm run program-faktur:diagnostyka -- --wszystkie-firmy` i `npm run program-faktur:migracja -- --wszystkie-firmy [--zapisz]`.

Zapis zmienia jedno pole: `settings.faktury.program`. Każda firma idzie w osobnej transakcji z blokadą wiersza firmy i ponowną oceną. Gdy ocena się zmieniła, skrypt pomija firmę. Zapis zostawia wpis w historii ustawień (`AuditLog`, encja `Organization.faktury`, aktor `cli:program-faktur-migracja`). Powtórka niczego już nie zmienia, bo program jest jawny. Błąd jednej firmy daje kod wyjścia 1, a pozostałe firmy idą dalej. Przed zapisem warto zrobić kopię bazy (`docs/instalacja.md`).
