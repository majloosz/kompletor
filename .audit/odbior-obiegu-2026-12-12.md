# Odbiór obiegu zamówień, 12.12.2026

Wersja robocza na bazie 7187851. Próby lokalne na oddzielnych bazach PostgreSQL 16 z kontrolowanymi odpowiedziami usług. Wszystkie numery w raporcie pochodzą z danych testowych.

| Próba | Wynik |
|---|---|
| Obieg, dokumenty, pakowanie, druk, nadania, sprawy, uprawnienia i publikacja ofert | 146/146 testów integracyjnych |
| Panel w Brave, wyłączenie sieci po skanie | Zablokowano zamknięcie paczki, po wznowieniu 1 z 1 |
| Utrata odpowiedzi po zapisie i ponowne otwarcie | Jedna zapisana sztuka, bez powielenia |
| Spójność migracji, typy, build panelu | Zaliczone |
| Kontrole dostępu po buildzie | 30/30 |
| GitHub Actions | Nie uruchomiono |
| Windows, czytelność kodu i zgodność numerów z kartonem | Niesprawdzone |
| RES, PA lub FS i WZ na koncie Fakturowni | Niesprawdzone |
| Widoczność faktury lub linku do paragonu na koncie Allegro | Niesprawdzone |
| Koszty i możliwość zmiany gabarytu dla każdej usługi w sandboxach | Niesprawdzone |

## Identyfikatory pięciu prób

- `{"scenariusz":"Woo PA","wersja":"7187851 (kopia robocza)","data":"2026-12-12T08:37:52.607Z","wynik":"zaliczony","externalId":"48213","orderId":"cmxk5wjem000pu90ars2zrkly","resId":"1000","pakowanieId":"cmxk5wjuc0012u90aozma8e81","shipmentId":"cmxk5wk3t001cu90aczno5abr","numerNadania":"6200000900001","operatorPrzesylkiId":"900001","printId":"cmxk5wk8m001gu90abqirgvbr","zapasId":"cmxk5wk9n001iu90aqlodl7j6","saleId":"1001","wzId":"1002","allegroDocumentId":null,"stockMovementId":"cmxk5wnn2001ou90aq3wi5bhd"}`
- `{"scenariusz":"Allegro FS","wersja":"7187851 (kopia robocza)","data":"2026-12-12T08:38:03.226Z","wynik":"zaliczony","externalId":"29a8e3c0-7f1b-11ef-9d6f-0d1c5b7a1e01","orderId":"cmxk5wnzr002mu90avxlozahm","resId":"1000","pakowanieId":"cmxk5wo9j002zu90a51v86udj","shipmentId":"cmxk5wohl0039u90a1wf2xwcn","numerNadania":"AL000111222PL","operatorPrzesylkiId":"00000000-0000-4000-9000-000000000001","printId":"cmxk5ws2v003du90alacewgep","saleId":"1001","wzId":"1002","allegroDocumentId":"fv","stockMovementId":"cmxk5wvw9003mu90alqit3n7b"}`
- `{"scenariusz":"Allegro PA","wersja":"7187851 (kopia robocza)","data":"2026-12-12T08:38:13.536Z","wynik":"zaliczony","externalId":"29a8e3c0-7f1b-11ef-9d6f-0d1c5b7a1e01","orderId":"cmxk5ww8u004gu90aqeeogok6","resId":"1000","pakowanieId":"cmxk5wwka004tu90at35frn0j","shipmentId":"cmxk5wwtb0053u90azr018s42","numerNadania":"AL000111222PL","operatorPrzesylkiId":"00000000-0000-4000-9000-000000000001","printId":"cmxk5x0ei0057u90ahtnapy3f","saleId":"1001","wzId":"1002","allegroDocumentId":"pa","stockMovementId":"cmxk5x3vj005eu90ampwexh27"}`
- `{"scenariusz":"Woo COD","wersja":"7187851 (kopia robocza)","data":"2026-12-12T08:38:18.897Z","wynik":"zaliczony","externalId":"48213","orderId":"cmxk5x44g0068u90aasfemkq9","resId":"1000","pakowanieId":"cmxk5x4eb006lu90avtibo309","shipmentId":"cmxk5x4mu006xu90aidzoqqj5","numerNadania":"6200000900001","operatorPrzesylkiId":"900001","printId":"cmxk5x4ol0071u90a0rxzbmys","saleId":"1001","wzId":"1002","allegroDocumentId":null,"stockMovementId":"cmxk5x80h0077u90a2xa75rej"}`
- `{"scenariusz":"Anulowanie","wersja":"7187851 (kopia robocza)","data":"2026-12-12T08:38:19.272Z","wynik":"zaliczony","externalId":"48213","orderId":"cmxk5x8650084u90a4n9apcjl","resId":"1000"}`

## Regresja lokalna

- Testy jednostkowe obejmowały 398 plików. Zaliczone 5367, pominięty 1.
- Zwykła integracja obejmowała 293 pliki. W czterech częściach na Node 22 przeszło 289 plików. Pozostałe cztery przeszły na lokalnej kopii z Node 24, po poprawieniu akcji druku, z kompletem źródeł agenta i SQL oraz połączeniem wymagającym hasła do bazy. Łącznie 3576 zaliczonych i 6 pominiętych. Osobna symulacja grudnia poza przebiegiem.
- Build zwrócił trzy ostrzeżenia dotyczące dynamicznych ścieżek w lib/import/nadpisania.ts.
- Automatyczne nadanie jest domyślnie wyłączone. Korektę gabarytu rozpatruje operator. Edycja istniejących ofert Allegro obejmuje tytuł i opis.
