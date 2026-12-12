# Korekta gabarytu i wymiana etykiety

Na karcie zamówienia otwórz **Przesyłki → Zmień gabaryt przesyłki**, porównaj dotychczasowy gabaryt i wagę z nowym profilem, a następnie zgłoś zmianę. Zgłoszenie jest widoczne w **Zamówienia → Wymaga działania**.

| Moduł | Zmiana istniejącej przesyłki | Anulowanie |
|---|---|---|
| InPost ShipX | Dopuszczalne przed opłaceniem przesyłki, w statusach `created`, `offers_prepared` i `offer_selected`. Etykieta dostępna od `confirmed`. | API pozwala anulować przed opłaceniem. Adapter Kompletora kieruje do ręcznego uzgodnienia z InPost. |
| Wysyłam z Allegro | Publiczne API nie udostępnia edycji istniejącego gabarytu. | Komenda anulowania zależy od usługi i stanu przekazania. API wyklucza metodę z `carrierId=ALLEGRO` oraz paczki już przekazane kurierowi lub nadane w automacie. |

[InPost ShipX – aktualizacja](https://dokumentacja-inpost.atlassian.net/wiki/spaces/PL/pages/11731067), [InPost ShipX – anulowanie](https://dokumentacja-inpost.atlassian.net/wiki/spaces/PL/pages/11731070), [Allegro REST API – przesyłki](https://developer.allegro.pl/tutorials/jak-zarzadzac-przesylkami-przez-wysylam-z-allegro-LRVjK7K21sY)

1. Sprawdź z przewoźnikiem możliwość korekty i opłatę dla konkretnej usługi, umowy i rozmiaru. Odczyt stanu przesyłki w Allegro potwierdza anulowanie dopiero wtedy, gdy zawiera datę anulowania. Sukces przyjęcia komendy oznacza wynik obsługi zlecenia. [Pomoc Allegro – opłata za dostawę](https://help.allegro.com/pl/sell/a/do-formularza-wysylam-z-allegro-dodalismy-sekcje-obliczona-oplata-za-dostawe-d2G79ElnDHR)
2. Przy odmowie zakończ sprawę przyciskiem **Zostaje dotychczasowa etykieta**. Przy nieznanym wyniku pozostaw zgłoszenie otwarte i sprawdź stan u przewoźnika. Wysyłam z Allegro pozwala ponowić odczyt anulowania po tym samym identyfikatorze komendy.
3. Po potwierdzonym anulowaniu przygotuj i nadaj nową przesyłkę z zatwierdzonym profilem zwykłą akcją nadania. Stara etykieta przestaje być dostępna do druku w Kompletorze. Usuń wcześniejszy wydruk z kartonu. Jeżeli utworzenie nowej paczki nie powiedzie się, zgłoszenie pozostanie otwarte.
4. Sprawdź nową etykietę i numer nadania w kanale. Kompletor zachowuje oba numery w historii. W przypadku ręcznego uzgodnienia w ShipX zapisz wynik w panelu przewoźnika i przekaż sprawę do obsługi, jeżeli Kompletor nadal pokazuje stary numer jako aktywny. Powiązanie przesyłki z dokumentem Fakturowni blokuje anulowanie w Kompletorze.

## Kontrakt adaptera

OpenLinker optuje do operacji przez zdolności adaptera i pomija możliwości, których dostawca nie obsługuje. Kompletor używa istniejącego rejestru manifestów i strażników `hasShipmentCreator`, `hasShipmentCanceller` oraz `hasReferenceFinder`. W panelu obowiązują uprawnienia pakowania oraz stan przesyłki. [OpenLinker – poradnik autorów rozszerzeń](https://github.com/openlinker-project/openlinker/blob/b909147a5861b7f7d2f4cef2f3d9e9fdf03bb3bc/docs/plugin-author-guide.md)

- `shipment.create` przyjmuje dane zamówienia, usługę, profil lub gabaryt, wymiary, wagę, adres, punkt odbioru i pobranie odpowiednie dla reguły. Wynik niejednoznaczny wymaga odczytu po referencji przed kolejną próbą zakupu.
- `shipment.cancel` jest dostępne w rejestrze dla modułu Wysyłam z Allegro. Wejście stanowią identyfikator przesyłki i identyfikator komendy wyprowadzony z referencji. Zapis anulowania w Kompletorze wymaga potwierdzenia na odczycie szczegółów przesyłki. Odmowa i brak potwierdzenia zachowują starą etykietę.
- Zgłoszenie korekty wymaga identyfikatora istniejącej przesyłki oraz dostępnego profilu dla modułu. Ręczne rozpatrzenie zachowuje dotychczasowy numer lub zamyka sprawę po potwierdzonym anulowaniu i zapisaniu nowego numeru z etykietą.
- Zachowanie poszczególnych usług, koszt i aktualizacja śledzenia wymagają prób na kontach testowych. Do czasu tych prób wymiana pozostaje ścieżką nadzorowaną ręcznie.
