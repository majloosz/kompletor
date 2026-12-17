# Jawny program do faktur

Bez poprawnej wartości `settings.faktury.program` Kompletor przyjmuje `brak`, również przy lustrze magazynu wFirmy. Zmiana działa od wdrożenia kodu, jeszcze przed uruchomieniem migracji. Jawnie wybrana `wfirma` zachowuje dotychczasowe działanie.

## Reguły migracji

| Ustawienia firmy | Wynik |
|---|---|
| Poprawny jawny program | Bez zmian, niezależnie od śladów |
| Brak pola lub `null`, są ślady Fakturowni | Do decyzji w panelu, także przy śladach obu programów |
| Brak pola lub `null`, brak śladów Fakturowni | Zapis `brak`, także dla lustra wFirmy |
| Nieprawidłowa wartość inna niż `null` | Do ręcznej poprawy w panelu |

Migracja zapisuje wyłącznie `brak`. Wystarczy jeden ślad Fakturowni, aby pozostawić wybór właścicielowi. Może to być sekret firmy `FAKTUROWNIA_DOMENA` lub `FAKTUROWNIA_TOKEN`, niepusty obiekt `settings.fakturownia` albo dokument Fakturowni. Ślady wFirmy służą wyłącznie diagnostyce. Raport pokazuje nazwy śladów i liczby, bez wartości ustawień i sekretów.

Aby włączyć Fakturownię, wybierz ją w **Ustawienia → Dokumenty i faktury → Dokumenty sprzedaży**. Panel sprawdza klucze, magazyn i dokumenty w toku. Do czasu zapisu firma bez jawnego programu działa z `brak`.

**Lustro wFirmy wymaga osobnej uwagi.** Migracja nie zmienia źródła stanu. Przy lustrze wydanie nadal wymaga dokumentu lub ręcznej obsługi wysyłki bez faktury. Przed aktualizacją rozlicz otwarte ruchy, dokumenty i zwroty. W panelu przy wyborze nowego programu zaznacz też [przełączenie prowadzenia stanu na Kompletor](dokumenty-sprzedazy.md#archiwum-wfirmy-i-zmiana-programu).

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
