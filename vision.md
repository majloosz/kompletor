# Wizja projektu Kompletor

Kompletor to nasza wewnętrzna kopia BaseLinkera (Base.com) – minimalistyczny, przyjazny dla użytkownika system OMS (Order Management System), który w jednym miejscu obsługuje zamówienia, magazyn, dokumenty księgowe i wysyłki. Powstaje po to, aby codzienną pracę właściciela, biura i magazynu prowadzić w lekkim, czytelnym i przewidywalnym narzędziu dopasowanym dokładnie do naszego obiegu, bez przeładowanego interfejsu, ograniczeń i kosztów zewnętrznego OMS-u.

Projekt bazuje na [KamilMatysikAI/kompletor](https://github.com/KamilMatysikAI/kompletor), ale jest rozwijany jako nasz własny fork – główne repozytorium projektu to [majloosz/kompletor](https://github.com/majloosz/kompletor).

## Jak działa cały obieg

1. **Zamówienia z WooCommerce i Allegro w jednym miejscu**
   Kompletor zbiera zamówienia z naszego sklepu WooCommerce oraz z kont Allegro na jedną listę i do jednej kolejki pakowania. Od chwili złożenia zamówienia rezerwuje towar, pilnuje braków i synchronizuje stany oraz numery nadania z powrotem do kanałów sprzedaży.
2. **Fakturownia jako spoiwo magazynu i dokumentów księgowych**
   Całość wpina się w magazyn i księgowość w Fakturowni. Fakturownia przekazuje do Kompletora stany magazynowe, ceny z cenników oraz dokumenty sprzedaży (faktury, paragony, korekty i PDF-y). Kompletor z kolei pilnuje rezerwacji, kompletacji i po nadaniu paczki domyka obieg dokumentów (w tym przekazanie PDF-a do Allegro i do klienta).
3. **Łatwe nadawanie paczek przez integracje kurierów – bez ostrzeżeń i blokad**
   Magazyn i biuro mają nadawać przesyłki szybko, jednym kliknięciem z karty zamówienia, z listy albo ze stanowiska pakowania (z automatycznym drukiem etykiet przez Kompletor Druk). Nadawanie przez zintegrowanych kurierów (InPost, DPD, Wysyłam z Allegro, Base Courier, Orlen Paczka, GLS, Poczta Polska) ma działać płynnie, bez zbędnych ostrzeżeń, wyskakujących potwierdzeń i blokad obiegu zatrzymujących pakowanie. Zostają wyłącznie twarde bezpieczniki techniczne (np. ochrona przed zdublowaniem tej samej etykiety i poprawność danych paczki).

## Zasady, których się trzymamy

- **Minimalizm i przyjazność dla użytkownika:** interfejs ma być czysty, intuicyjny i bez zbędnych opcji na wierzchu – każda osoba w biurze i na magazynie ma od razu wiedzieć, co kliknąć, bez przeklikiwania się przez dziesiątki zakładek.
- **Jeden prosty obieg od zamówienia do etykiety i faktury:** WooCommerce / Allegro -> rezerwacja i kompletacja w Kompletorze -> nadanie paczki i wydruk etykiety -> dokument sprzedaży w Fakturowni i zamknięcie zamówienia.
- **Zero tarcia na stanowisku pakowania:** magazyn nie powinien walczyć z ostrzeżeniami ani ręcznie klikać potwierdzeń przy każdej paczce. System ma przyspieszać pakowanie, a wyjątki (braki, błędy API) odkładać na bok do wyjaśnienia przez biuro, zamiast blokować resztę wysyłek.
- **Spójne dane między Fakturownią a kanałami:** stany, ceny i dokumenty mają jedno źródło prawdy, dzięki czemu nie sprzedajemy towaru, którego nie ma, a dokumenty trafiają do klienta i księgowości automatycznie.
- **Bezpieczeństwo bez przeszkadzania w pracy:** zapis na zewnątrz (kanały, przewoźnicy, Fakturownia) włącza się świadomie na poziomie konta, a dane klientów i klucze integracji są szyfrowane.

## Jak korzystać z tego pliku

- **Dla właściciela i zespołu:** to punkt odniesienia, co jest sednem projektu i jak mają ze sobą współpracować WooCommerce, Allegro, Fakturownia i kurierzy.
- **Dla programistów i agentów AI:** przeczytaj ten plik przed projektowaniem nowych funkcji lub zmian w obiegu. Każda zmiana powinna przybliżać system do prostego, bezproblemowego obiegu (WooCommerce + Allegro + Fakturownia + szybkie nadawanie paczek bez zbędnych blokad i ostrzeżeń).

## Gdzie szukać szczegółów

| Temat | Dokument |
|---|---|
| Uruchomienie, instalacja i opis techniczny repozytorium | [README.md](README.md) |
| Pierwsze zamówienie krok po kroku | [docs/pierwsze-kroki.md](docs/pierwsze-kroki.md) |
| Konfiguracja sklepów, przewoźników i zespołu | [docs/konfiguracja.md](docs/konfiguracja.md) |
| Fakturownia: stany, ceny, rezerwacje, faktury i korekty | [docs/integracje/fakturownia.md](docs/integracje/fakturownia.md) |
| Obieg ZK i dokumenty sprzedaży z Fakturowni | [docs/plan-obiegu-zamowien.md](docs/plan-obiegu-zamowien.md) |
| Integracja z WooCommerce | [docs/integracje/woocommerce.md](docs/integracje/woocommerce.md) |
| Integracja z Allegro i Wysyłam z Allegro | [docs/integracje/allegro.md](docs/integracje/allegro.md) |
| Przesyłki, nadawanie bez blokad i etykiety kurierów | [docs/przesylki.md](docs/przesylki.md) |
| Pakowanie, stanowisko i kolejka po kurierach | [docs/pakowanie.md](docs/pakowanie.md) |
| Stan magazynu i dokumenty sprzedaży | [docs/dokumenty-sprzedazy.md](docs/dokumenty-sprzedazy.md) |
| Co działa dziś, a co wymaga włączenia | [docs/co-jeszcze-nie-dziala.md](docs/co-jeszcze-nie-dziala.md) |
| Zasady pracy nad kodem i testami | [CONTRIBUTING.md](CONTRIBUTING.md) |
