# Jawny program do faktur (przed zmianą domyślnej wartości)

Firma bez pola `settings.faktury.program` dostaje dziś program z kodu (`programFaktur`, `lib/dokumenty/ustawienia.ts`): `wfirma`, gdy magazyn jest lustrem wFirmy, inaczej zwykle `brak` (część miejsc bez wiedzy o magazynie widzi wtedy `wfirma`). Domyślna wartość ma się zmienić na `brak`. Wcześniej każda firma musi mieć program zapisany jawnie, żeby ta zmiana niczego jej nie przełączyła. Domyślna nie może przejść na Fakturownię: włączyłaby integrację firmom bez tokenu i magazynu.

Kolejność: **diagnostyka → migracja → osobny PR ze zmianą domyślnej wartości na `brak`.**

## Reguła

Propozycja: ślady wFirmy dają `wfirma`, ślady Fakturowni dają `fakturownia.v1`, a brak śladów daje `brak`. Migracja zapisuje propozycję **tylko wtedy, gdy firma i tak dziś z nią działa**. Pozostałe firmy oznacza jako „do decyzji” i ich nie zmienia.

| Firma bez jawnego programu | Dziś działa jako | Migracja |
|---|---|---|
| magazyn = lustro wFirmy | `wfirma` | zapisze `wfirma` (inny program przy tym magazynie jest niedozwolony) |
| bez śladów | `brak` | zapisze `brak` |
| ślady wFirmy, magazyn nie jest lustrem wFirmy | `brak` | do decyzji (zapis włączyłby wFirmę, której panel już nie pozwala wybrać) |
| ślady Fakturowni | `brak` | do decyzji (zapis uruchomiłby integrację bez sprawdzeń panelu: klucze, magazyn, dokumenty w toku) |
| ślady obu programów | `brak` | do decyzji |
| pole `program` z nieprawidłową wartością | wg kodu | do decyzji (popraw ręcznie) |

Ślady wFirmy: magazyn jest lustrem wFirmy, w firmie są sekrety `WFIRMA_*`, a w self-hoście klucze `WFIRMA_*` w env (liczone każdej firmie instalacji). Śladem są też ustawienia `faktury.seriaId`, `faktury.kodyVat`, `faktury.walutaZamowienia`, `faktury.wzBezFaktury` i towary z kartoteki wFirmy. Ślady Fakturowni to sekrety `FAKTUROWNIA_DOMENA` i `FAKTUROWNIA_TOKEN`, niepusty obiekt `settings.fakturownia` i dokumenty Fakturowni. Wyjście pokazuje tylko nazwy śladów i liczby. Nie pokazuje wartości ustawień ani sekretów.

Firmę „do decyzji” właściciel ustawia w panelu: **Ustawienia → Dokumenty i faktury → Dokumenty sprzedaży**. Zapis tego ekranu zawsze wpisuje program jawnie. Przy Fakturowni panel sprawdza klucze i dokumenty w toku.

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

## Potem: osobny PR ze zmianą domyślnej wartości

Gdy diagnostyka nie pokazuje już firm „migracja zapisze”, a firmy „do decyzji” mają program ustawiony w panelu albo świadomie zostają przy `brak`, osobny PR zmienia `programFaktur` tak, żeby bez jawnej wartości zwracał `brak`. Ten PR poprawia też komentarz w `lib/dokumenty/ustawienia.ts` i testy wołające `programFaktur` bez opcji. Ten krok nie wchodzi w migrację.
