// 1.3 (plan obiegu zamówień): utrata połączenia podczas skanowania — czyste reguły postępu okna pakowania, bez bazy.
// Serwer: postepCwiczenia (lib/stanowisko/cwiczenie.ts, test z bazą: tests/pakowanie-przejecie-a424.integration.test.ts);
// ekran: przywrocSesje i pasek „Brak połączenia” w app/(stanowisko)/stanowisko/stanowisko.tsx.
import { describe, expect, it } from 'vitest'
import {
  laczniePotwierdzone,
  odtworzIlosci,
  ostatniaPotwierdzona,
  poPowrocieSieci,
  postepPoOperacji,
  PUSTY_POSTEP,
  type OperacjaPostepu,
  type PostepPakowania,
} from './postep'

const limity = { a: 3, b: 2 }
const zapisz = (id: string, wersja: string | null, zebrane: Record<string, number>, l: Record<string, number> = limity): OperacjaPostepu => ({ typ: 'zapisz', id, wersja, zebrane, limity: l })
const pozycje = [
  { klucz: 'a', nazwa: 'Balon złoty', jednostka: 'szt' as const },
  { klucz: 'b', nazwa: 'Konfetti', jednostka: 'g' as const },
]

describe('postepPoOperacji: zapis liczników na serwerze', () => {
  it('pierwszy zapis: nowa wersja, ostatnia operacja i ostatnio zmieniona pozycja', () => {
    expect(postepPoOperacji(PUSTY_POSTEP, limity, zapisz('op1', null, { a: 1 }))).toEqual({ wersja: 'op1', ostatnia: 'op1', ostatniKlucz: 'a', zebrane: { a: 1 }, limity })
  })

  it('każda sztuka liczy się raz: licznik jest bezwzględny, a powtórzony zapis tej samej operacji jest odrzucany', () => {
    const po1 = postepPoOperacji(PUSTY_POSTEP, limity, zapisz('op1', null, { a: 2 }))!
    // ponowne wysłanie tego samego żądania (np. po utracie odpowiedzi) ma już nieaktualną wersję wyjściową
    expect(postepPoOperacji(po1, limity, zapisz('op1', null, { a: 2 }))).toBeNull()
    // kolejny zapis podaje stan paczki, nie przyrost: 2 → 3 to 3 sztuki, nie 5
    expect(postepPoOperacji(po1, limity, zapisz('op2', 'op1', { a: 3 }))?.zebrane).toEqual({ a: 3 })
  })

  it('odrzuca zapis z nieaktualną wersją (inna karta albo spóźnione żądanie)', () => {
    const teraz: PostepPakowania = { wersja: 'op2', ostatnia: 'op2', ostatniKlucz: 'a', zebrane: { a: 2 }, limity }
    expect(postepPoOperacji(teraz, limity, zapisz('op3', 'op1', { a: 3 }))).toBeNull()
  })

  it('odrzuca zapis, gdy ilość do zebrania zmieniła się w zamówieniu', () => {
    expect(postepPoOperacji(PUSTY_POSTEP, limity, zapisz('op1', null, { a: 1 }, { a: 4, b: 2 }))).toBeNull()
    expect(postepPoOperacji(PUSTY_POSTEP, limity, zapisz('op1', null, { a: 1 }, { a: 3 }))).toBeNull()
  })

  it('pomija ilości zerowe, ponad limit i pozycje spoza zamówienia', () => {
    expect(postepPoOperacji(PUSTY_POSTEP, limity, zapisz('op1', null, { a: 4, b: 0, x: 1 }))?.zebrane).toEqual({})
  })

  it('zapis bez zmian zostawia poprzednią ostatnią pozycję', () => {
    const teraz: PostepPakowania = { wersja: 'op1', ostatnia: 'op1', ostatniKlucz: 'b', zebrane: { a: 1, b: 1 }, limity }
    expect(postepPoOperacji(teraz, limity, zapisz('op2', 'op1', { a: 1, b: 1 }))?.ostatniKlucz).toBe('b')
  })
})

describe('postepPoOperacji i odtworzIlosci: granica ilości do zebrania', () => {
  it('licznik równy ilości do zebrania jest zapisywany, o 1 większy odpada w całości (bez przycinania), reszta zostaje', () => {
    expect(postepPoOperacji(PUSTY_POSTEP, limity, zapisz('op1', null, { a: 3, b: 2 }))?.zebrane).toEqual({ a: 3, b: 2 })
    const w = postepPoOperacji(PUSTY_POSTEP, limity, zapisz('op1', null, { a: 3, b: 3 }))
    expect(w?.zebrane).toEqual({ a: 3 })
    expect(w?.ostatniKlucz).toBe('a')
    expect(postepPoOperacji(PUSTY_POSTEP, limity, zapisz('op1', null, { a: 1, b: 1 }))?.zebrane).toEqual({ a: 1, b: 1 })
  })

  it('odrzuca zapis, gdy okno zna dodatkową pozycję do zebrania', () => {
    expect(postepPoOperacji(PUSTY_POSTEP, limity, zapisz('op1', null, { a: 1 }, { a: 3, b: 2, c: 1 }))).toBeNull()
  })

  it('„Cofnij” pełnej pozycji do zera: pozycja znika z zapisu, pasek pokazuje ją z 0 sztuk, sumy bez niej', () => {
    const pelna: PostepPakowania = { wersja: 'op1', ostatnia: 'op1', ostatniKlucz: 'b', zebrane: { a: 3, b: 2 }, limity }
    const po = postepPoOperacji(pelna, limity, zapisz('op2', 'op1', { a: 3, b: 0 }))!
    expect(po).toEqual({ wersja: 'op2', ostatnia: 'op2', ostatniKlucz: 'b', zebrane: { a: 3 }, limity })
    expect(ostatniaPotwierdzona(pozycje, po)).toEqual({ pozycja: pozycje[1], ilosc: 0, pozycji: 1 })
    expect(laczniePotwierdzone(pozycje, po)).toEqual({ szt: 3, g: 0 })
  })

  it('odtworzenie przy otwarciu: licznik równy ilości do zebrania wraca, większy (niespójny zapis) nie; zmiana ilości jednej pozycji nie rusza drugiej', () => {
    const zapis = { zebrane: { a: 3, b: 3 }, limity }
    expect(odtworzIlosci(zapis, limity)).toEqual({ a: 3 })
    expect(odtworzIlosci({ zebrane: { a: 3, b: 2 }, limity }, limity)).toEqual({ a: 3, b: 2 })
    expect(odtworzIlosci({ zebrane: { a: 3, b: 2 }, limity }, { a: 3, b: 1 })).toEqual({ a: 3 })
    expect(odtworzIlosci({ zebrane: { a: 3, b: 2 }, limity }, { a: 3, b: 3 })).toEqual({ a: 3 })
  })
})

describe('postepPoOperacji: odczyt po powrocie sieci', () => {
  const potwierdzony: PostepPakowania = { wersja: 'op1', ostatnia: 'op1', ostatniKlucz: 'a', zebrane: { a: 1 }, limity }

  it('zapis bez odpowiedzi nie dotarł: unieważnia go, więc spóźnione żądanie niczego już nie zapisze', () => {
    const po = postepPoOperacji(potwierdzony, limity, { typ: 'odczytaj', po: { id: 'op2', wersja: 'op1' } })
    expect(po).toEqual({ ...potwierdzony, wersja: 'op2' })
    // liczniki zostają z ostatniego potwierdzonego zapisu, nie z niepotwierdzonego skanu
    expect(po?.zebrane).toEqual({ a: 1 })
    expect(po?.ostatnia).toBe('op1')
    expect(postepPoOperacji(po!, limity, zapisz('op2', 'op1', { a: 2 }))).toBeNull()
  })

  it('zapis bez odpowiedzi jednak dotarł: odczyt nic nie zmienia', () => {
    const dotarl = postepPoOperacji(potwierdzony, limity, zapisz('op2', 'op1', { a: 2 }))!
    expect(postepPoOperacji(dotarl, limity, { typ: 'odczytaj', po: { id: 'op2', wersja: 'op1' } })).toBeNull()
  })

  it('zwykły odczyt i odczyt po cudzym zapisie niczego nie unieważniają', () => {
    expect(postepPoOperacji(potwierdzony, limity, { typ: 'odczytaj' })).toBeNull()
    expect(postepPoOperacji(potwierdzony, limity, { typ: 'odczytaj', po: { id: 'op9', wersja: 'op0' } })).toBeNull()
  })
})

describe('poPowrocieSieci: co sprawdzić w paczce', () => {
  const postep: PostepPakowania = { wersja: 'op1', ostatnia: 'op1', ostatniKlucz: 'a', zebrane: { a: 1 }, limity }

  it('przerwany zapis ilości nie dotarł: liczniki z potwierdzonego zapisu, pozycja ruszona w przerwanym zapisie do sprawdzenia', () => {
    const w = poPowrocieSieci({ ...postep, wersja: 'op2' }, pozycje, limity, { rodzaj: 'ilosci', zmienione: ['b'], po: { id: 'op2', wersja: 'op1' } })
    expect(w.zebrane).toEqual({ a: 1 })
    expect(w.doSprawdzenia).toBe('Sprawdź zawartość paczki: Konfetti. Liczniki pokazują potwierdzony zapis.')
  })

  it('przerwany zapis dotarł: bez komunikatu, liczniki z serwera', () => {
    const dotarl: PostepPakowania = { wersja: 'op2', ostatnia: 'op2', ostatniKlucz: 'b', zebrane: { a: 1, b: 1 }, limity }
    expect(poPowrocieSieci(dotarl, pozycje, limity, { rodzaj: 'ilosci', zmienione: ['b'], po: { id: 'op2', wersja: 'op1' } })).toEqual({ zebrane: { a: 1, b: 1 }, doSprawdzenia: null })
  })

  it('ilość do zebrania zmieniła się: licznik pozycji od zera i pozycja do sprawdzenia', () => {
    const w = poPowrocieSieci(postep, pozycje, { a: 5, b: 2 }, null)
    expect(w.zebrane).toEqual({})
    expect(w.doSprawdzenia).toBe('Sprawdź zawartość paczki: Balon złoty. Liczniki pokazują potwierdzony zapis.')
  })

  it('ruszona pozycja zniknęła z zamówienia: komunikat bez nazwy', () => {
    const w = poPowrocieSieci(postep, pozycje, limity, { rodzaj: 'ilosci', zmienione: ['x'], po: { id: 'op2', wersja: 'op1' } })
    expect(w.doSprawdzenia).toBe('Sprawdź zawartość paczki (pozycje zmieniły się w zamówieniu). Liczniki pokazują potwierdzony zapis.')
  })

  it('przerwane zgłoszenie braku: prośba o sprawdzenie braków; po odświeżeniu bez przerwanej operacji nic', () => {
    expect(poPowrocieSieci(postep, pozycje, limity, { rodzaj: 'zmiana' }).doSprawdzenia).toBe('Sprawdź zgłoszone braki i zawartość paczki po przerwanej operacji.')
    expect(poPowrocieSieci(postep, pozycje, limity, null)).toEqual({ zebrane: { a: 1 }, doSprawdzenia: null })
  })

  it('zgodne z odtworzeniem liczników przy otwarciu okna', () => {
    expect(poPowrocieSieci(postep, pozycje, limity, null).zebrane).toEqual(odtworzIlosci(postep, limity))
  })
})

describe('ostatniaPotwierdzona: pasek „Brak połączenia”', () => {
  it('ostatnia potwierdzona pozycja, jej liczba sztuk i liczba potwierdzonych pozycji', () => {
    const w = ostatniaPotwierdzona(pozycje, { ostatniKlucz: 'a', zebrane: { a: 2, b: 0 } })
    expect(w).toEqual({ pozycja: pozycje[0], ilosc: 2, pozycji: 1 })
  })

  it('brak potwierdzonego zapisu albo pozycja usunięta z zamówienia: null („Brak potwierdzonej pozycji”)', () => {
    expect(ostatniaPotwierdzona(pozycje, undefined)).toBeNull()
    expect(ostatniaPotwierdzona(pozycje, PUSTY_POSTEP)).toBeNull()
    expect(ostatniaPotwierdzona(pozycje, { ostatniKlucz: 'x', zebrane: { x: 1 } })).toBeNull()
  })

  it('pozycja cofnięta do zera pokazuje 0 sztuk', () => {
    expect(ostatniaPotwierdzona(pozycje, { ostatniKlucz: 'b', zebrane: { a: 1 } })).toEqual({ pozycja: pozycje[1], ilosc: 0, pozycji: 1 })
  })
})

describe('laczniePotwierdzone: sumy na pasku', () => {
  it('sumuje potwierdzone sztuki wielu pozycji, uwzględniając cofnięcie do zera', () => {
    const towary = [{ klucz: 'a', jednostka: 'szt' as const }, { klucz: 'b', jednostka: 'szt' as const }, { klucz: 'c', jednostka: 'szt' as const }]
    expect(laczniePotwierdzone(towary, { zebrane: { a: 2, b: 3, c: 0 } })).toEqual({ szt: 5, g: 0 })
  })

  it('sumuje gramy i sztuki osobno, pomija pozycje usunięte z zamówienia', () => {
    expect(laczniePotwierdzone(pozycje, { zebrane: { a: 2, b: 150, x: 99 } })).toEqual({ szt: 2, g: 150 })
  })

  it('bez potwierdzonego zapisu sumy wynoszą zero', () => {
    expect(laczniePotwierdzone(pozycje, undefined)).toEqual({ szt: 0, g: 0 })
  })
})
