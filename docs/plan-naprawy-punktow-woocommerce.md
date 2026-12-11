# Plan naprawy odczytu paczkomatów z WooCommerce

Celem jest zapisanie wybranego w WooCommerce punktu w danych odbiorcy Kompletora i użycie tego samego kodu do przygotowania przesyłki.

## Potwierdzony przypadek

Kontrolny odczyt z workera zwrócił kod i nazwę punktu przez API WooCommerce. Przy pierwszym imporcie Kompletor nie utworzył zadania `KLIENT_ZAPIS`, ponieważ zapis danych odbiorcy był wyłączony. Po włączeniu zapisu ponowne pobranie danych zamówienia uzupełniło kod i nazwę punktu. Konfiguracja zapisu obejmuje cały rekord odbiorcy, w tym adres i dane kontaktowe. [Ustawienia zapisu danych klienta](dane-klienta.md)

Jeśli karta pokazuje punkt, a podgląd przesyłki jest niedostępny, sprawdź moduł wysyłki przypisany w regule przewoźnika. W potwierdzonym przypadku reguła pasowała do metody „Paczkomaty InPost”, lecz nie miała przypisanego modułu.

## Potwierdzony format

- Paczkomaty InPost 4.7.4 z Flexible Shipping 6.12.1 zwracają w szczegółach zamówienia `fs_shipping_lines[].delivery_point_id` i `delivery_point_name`. W sprawdzonym zamówieniu to samo ID było w `fs_shipping_lines[]._paczkomat_id`. Główne `meta_data` zamówienia i `shipping_lines[].meta_data` nie zawierały kodu.
- Adapter WooCommerce pobiera szczegóły zamówienia bez ograniczania pól. Sprawdza skonfigurowany klucz w głównym `meta_data`, a przy braku wartości czyta `fs_shipping_lines`. Odtworzenie struktury odpowiedzi w lokalnym adapterze zwróciło prawidłowy punkt przy pustym mapowaniu i przy kluczu `_paczkomat_id`, którego nie było w głównym `meta_data`.
- Test połączenia pokazuje klucze z głównego `meta_data`. Pusta propozycja pola punktu jest spodziewana przy tym formacie. [Adapter](../lib/adaptery/woo.ts#L392) · [Odczyt odbiorcy](../lib/adaptery/woo.ts#L721) · [Test połączenia](../lib/adaptery/woo.ts#L614)

## 1. Ustalić, gdzie wdrożona instancja gubi punkt

- [ ] Sprawdzić wersję panelu i workera. Porównać commit obrazu z wersją zawierającą `punktFlexibleShipping`. W bieżącej historii repozytorium obsługa jest obecna od tagu `v2026.11.30.2`.
- [ ] Z wdrożonej instancji odczytać `GET /wp-json/wc/v3/orders/<id>` kluczem konta użytym przy imporcie. Porównać z odpowiedzią kontrolera REST w WooCommerce. Wystarczą wynik HTTP, informacja o obecności pól i zgodności kodu. Nie utrwalać pełnej odpowiedzi ani klucza API.
- [ ] Sprawdzić na tym koncie `pickupPointMetaKey`, wynik zadania `KLIENT_ZAPIS`, powiązany odczyt odbiorcy i źródło zapisanego rekordu. Przy odmowie sprawdzić flagę `DANE_KLIENTA_ZAPIS`, dostępność kluczy szyfrowania oraz tryb konta i ustawienie zapisu danych w podglądzie. Jeśli karta ma już kod, sprawdzić regułę przesyłki dla metody „Paczkomaty InPost” i czy przygotowanie nadania dostaje ten kod. [Odczyt odbiorcy](../lib/odbiorca/pobierz.ts#L109) · [Wyliczenie przesyłki](../lib/wysylka/podglad.ts#L173)

## 2. Usunąć potwierdzoną przyczynę

| Wynik diagnozy | Działanie |
|---|---|
| Stary panel lub worker nie obsługuje `fs_shipping_lines`. | Zaktualizować do zweryfikowanej wersji zawierającej obsługę pola. Sprawdzić zdrowie obu usług. |
| Pole jest w odpowiedzi otrzymanej przez Kompletor, ale odczyt jest odrzucony lub konfiguracja podstawia inną wartość. | Poprawić konkretne ustawienie konta lub zapisu odbiorcy. Dla tej integracji pozostawić puste mapowanie punktu, jeżeli konto nie używa prawidłowego klucza w głównym `meta_data` dla innej metody. |
| Pole jest w WooCommerce dziś, lecz nie ma go w odpowiedzi dla konta Kompletora lub przy pierwszym odczycie po zakupie. | Sprawdzić rzeczywiste żądanie z instancji i moment utworzenia rekordu Flexible Shipping. Jeżeli WooCommerce pomija punkt już przy zapisie zamówienia, poprawić źródło. Jeżeli punkt pojawia się później i odczyt to potwierdzi, zaplanować ponowny odczyt danych odbiorcy dla zamówienia z metodą paczkomatową bez kodu. |
| Wdrożony adapter nadal zwraca pusty punkt mimo prawidłowej odpowiedzi i konfiguracji. | Przygotować jeden PR z testem odtwarzającym rzeczywisty format odpowiedzi i poprawką w miejscu utraty pola. Użyć istniejącego `punktOdbioru` z kodem i dostępną nazwą. Dla potwierdzonego błędu parsowania zakres to `lib/adaptery/woo.ts` i `lib/adaptery/odbiorca.test.ts`. |

## 3. Uzupełnić istniejący rekord i odebrać import

- [ ] Po zatwierdzeniu zapisu ponownie pobrać dane zgłoszonego zamówienia przez „Odśwież z kanału” w sekcji „Klient i dostawa”. Przed użyciem sprawdzić, czy konto operatora ma uprawnienie do edycji pozycji. Z nim ten sam przycisk może też odświeżyć opisy i otwarte kwoty. Gdy te pola wymagają zachowania, użyć zatwierdzonej operacji ograniczonej do danych odbiorcy. Zapis z kanału respektuje dane wpisane ręcznie i usunięte. [Akcja na karcie](../app/(panel)/zamowienia/%5Bid%5D/akcje-klient.ts#L25) · [Zapis rekordu klienta](../lib/klienci/zapis.ts#L51)
- [ ] Porównać kod z WooCommerce, kartą zamówienia i przygotowaniem przesyłki. Sprawdzić pozostałe otwarte zamówienia tego konta, które mają metodę paczkomatową i pusty punkt. Zakwalifikować do uzupełnienia tylko rekordy z potwierdzonym kodem źródłowym i bez ręcznej korekty.
- [ ] Na stagingu z tymi samymi wtyczkami przejść przez checkout z paczkomatem oraz z kurierem. Przy paczkomacie kod ma pojawić się automatycznie po pierwszym skutecznym zapisie odbiorcy i być dostępny w podglądzie przesyłki. Przy kurierze punkt ma pozostać pusty. Ponowny odczyt ma zachować ten sam kod bez duplikatu zamówienia. Sprawdzenie kończy się na podglądzie przesyłki.
- [ ] Gdy powstanie PR, uruchomić testy odbiorcy i test normalnego importu na stagingu. Porównać z bieżącą wersją liczbę wywołań WooCommerce dla zwykłego zamówienia i zamówienia z od razu dostępnym punktem. Dodatkowe wywołanie w tych przypadkach oznacza regresję.
