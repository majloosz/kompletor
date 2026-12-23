# Instrukcje dla agentów (Kompletor)

Najważniejsze zasady pracy nad tym repozytorium. Przed rozpoczęciem zadania przeczytaj [vision.md](vision.md).

## Co to za projekt

- Nasza wewnętrzna, minimalistyczna kopia BaseLinkera (system OMS).
- Główny obieg: zamówienia z **WooCommerce** i **Allegro** -> magazyn i dokumenty w **Fakturowni** (stany, ceny, faktury/paragony, PDF) -> szybkie nadawanie paczek u kurierów bez zbędnych ostrzeżeń i blokad.
- Projekt bazuje na `KamilMatysikAI/kompletor`, ale jest naszym forkiem (`majloosz/kompletor`).

## Jak pracować (najważniejsze)

- **Rób wszystko dokładnie według planu.** Nie wychodź poza zakres zadania.
- **Nie pisz niepotrzebnych funkcji ani zbędnego kodu.** Bez „na przyszłość”, bez nadmiarowych opcji, warstw i refaktorów, o które nikt nie prosił.
- **Stawiaj na minimalizm i prostotę.** Prosty kod, prosty interfejs, krótkie i jasne komunikaty.
- **Pisz prostym językiem.** Krótkie zdania, po polsku (w UI, dokumentacji i opisach zmian).
- **Nie ukrywaj błędów i nie wyłączaj testów.** Jeśli test pada, napraw przyczynę.

## Zasady kodu i bazy

- **Stan magazynu:** zmienia się wyłącznie przez rdzeń (`lib/rdzen/`), w transakcji.
- **Izolacja firm (RLS):** używaj klienta firmy (`createOrgClient` w `lib/db.ts`). Każda nowa tabela firmy musi mieć `organizationId` i politykę RLS w migracji.
- **Migracje Prisma:** twórz nowy plik (`npx prisma migrate dev --create-only --name <opis>`), sprawdź SQL przed wykonaniem, nigdy nie edytuj starych migracji.
- **Sekrety i dane prywatne:** żadnych kluczy API, danych osobowych klientów ani nazw konkretnej firmy w kodzie, testach i dokumentacji (sprawdza to `tests/publiczne-wydanie.test.ts`).
- **Dokumentacja (`docs/`):** bez długiego myślnika (`U+2014`) i z poprawnymi linkami (sprawdza to `lib/pomoc/dokumenty.test.ts`).

## Jak sprawdzać zmiany

Uruchamiaj testy dopasowane do zakresu zmiany:

```bash
npm run typecheck          # sprawdzenie typów
npm run test:unit          # testy jednostkowe (bez bazy)
npm run db:check           # przy zmianach w prisma/
npm run test:integration   # testy z bazą (wymaga: npm run db:up)
```

## Więcej informacji

- [vision.md](vision.md) – wizja projektu i docelowy obieg pracy.
- [CONTRIBUTING.md](CONTRIBUTING.md) – środowisko, migracje i szczegółowe zasady rdzenia.
- [README.md](README.md) – uruchomienie i opis architektury.
