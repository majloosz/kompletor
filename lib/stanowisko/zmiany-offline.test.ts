// Decyzja 4a (19.12.2026, plan obiegu zamówień 1.3): „Cofnij”/„Wyczyść” przy przerwie połączenia — czyste reguły zapisu po powrocie
// sieci. Ekran: stanowisko-ostrzezenie.test.ts („„Cofnij” i „Wyczyść” przy przerwie połączenia”).
import { describe, expect, it } from 'vitest'
import { postepPoOperacji, type PostepPakowania } from './postep'
import { brakiDoWyslania, dopiszZmiane, dotkniete, opisZmian, zebraneDoZapisu } from './zmiany-offline'

describe('dopiszZmiane', () => {
  it('kolejne czynności tego okna nadpisują stan docelowy dotkniętych pozycji', () => {
    const a = dopiszZmiane(null, 'd1', 'Cofnij', { a: 1 })
    const b = dopiszZmiane(a, 'd1', 'Wyczyść', { a: 0, b: 0 }, { a: null })
    expect(b).toEqual({ drillId: 'd1', operacje: ['Cofnij', 'Wyczyść'], zebrane: { a: 0, b: 0 }, braki: { a: null } })
    expect(dotkniete(b)).toEqual(new Set(['a', 'b']))
  })

  it('zmiany innego okna nie są łączone', () => {
    expect(dopiszZmiane(dopiszZmiane(null, 'd1', 'Cofnij', { a: 1 }), 'd2', 'Cofnij', { b: 0 })).toEqual({ drillId: 'd2', operacje: ['Cofnij'], zebrane: { b: 0 }, braki: {} })
  })
})

describe('brakiDoWyslania: tylko różnica względem serwera', () => {
  const q = dopiszZmiane(null, 'd1', 'Wyczyść', {}, { a: null, b: 2, c: 1, d: null })
  it('zdejmuje istniejące, zapisuje inne ilości, pomija to, co już się zgadza', () => {
    expect(brakiDoWyslania(q, { a: { fixId: 'f1', ilosc: 1 }, b: { fixId: 'f2', ilosc: 1 }, c: { fixId: 'f3', ilosc: 1 } })).toEqual([
      { typ: 'usun', klucz: 'a', fixId: 'f1' },
      { typ: 'zapisz', klucz: 'b', ilosc: 2 },
    ])
  })
  it('ponowne wysłanie po zapisie: nic do zrobienia', () => {
    expect(brakiDoWyslania(q, { b: { fixId: 'f2', ilosc: 2 }, c: { fixId: 'f3', ilosc: 1 } })).toEqual([])
  })
})

describe('zebraneDoZapisu', () => {
  const limity = { a: 3, b: 2, c: 1 }
  it('nadpisuje tylko dotknięte pozycje, resztę bierze z serwera', () => {
    expect(zebraneDoZapisu(dopiszZmiane(null, 'd1', 'Cofnij', { a: 1 }), { zebrane: { a: 3, b: 2 } }, limity)).toEqual({ a: 1, b: 2 })
  })
  it('zero zdejmuje pozycję, ilość ponad limit jest przycinana, pozycji spoza zamówienia nie ma', () => {
    expect(zebraneDoZapisu(dopiszZmiane(null, 'd1', 'Wyczyść', { a: 0, b: 5, x: 2 }), { zebrane: { a: 3 } }, limity)).toEqual({ b: 2 })
  })
  it('serwer ma już docelowy stan (zapis dotarł mimo braku odpowiedzi): null, nic nie wysyłamy', () => {
    expect(zebraneDoZapisu(dopiszZmiane(null, 'd1', 'Cofnij', { a: 0 }), { zebrane: { b: 1 } }, limity)).toBeNull()
  })
})

describe('zebraneDoZapisu + postepPoOperacji: zapis po przerwie przy granicy ilości do zebrania', () => {
  const limity = { a: 3, b: 2 }

  it('licznik równy ilości do zebrania nie jest przycinany, większy jest przycinany dokładnie do niej', () => {
    expect(zebraneDoZapisu(dopiszZmiane(null, 'd1', 'Cofnij', { a: 3 }), { zebrane: { a: 1 } }, limity)).toEqual({ a: 3 })
    expect(zebraneDoZapisu(dopiszZmiane(null, 'd1', 'Cofnij', { a: 4 }), { zebrane: { a: 1 } }, limity)).toEqual({ a: 3 })
    expect(zebraneDoZapisu(dopiszZmiane(null, 'd1', 'Cofnij', { a: 4 }), { zebrane: { a: 3 } }, limity)).toBeNull()
  })

  it('serwer przyjmuje przycięty stan w całości, a kolejne sprawdzenie połączenia niczego nie wysyła', () => {
    const naSerwerze: PostepPakowania = { wersja: 'op1', ostatnia: 'op1', ostatniKlucz: 'a', zebrane: { a: 1, b: 2 }, limity }
    const q = dopiszZmiane(null, 'd1', 'Cofnij', { a: 4, b: 0 })
    const cel = zebraneDoZapisu(q, naSerwerze, limity)
    expect(cel).toEqual({ a: 3 })
    const zapis = { typ: 'zapisz' as const, id: 'op2', wersja: 'op1', zebrane: cel!, limity }
    const po = postepPoOperacji(naSerwerze, limity, zapis)!
    expect(po.zebrane).toEqual({ a: 3 })
    expect(po.wersja).toBe('op2')
    expect(zebraneDoZapisu(q, po, limity)).toBeNull()
    expect(postepPoOperacji(po, limity, zapis)).toBeNull()
  })
})

it('opisZmian liczy powtórzenia', () => {
  expect(opisZmian({ operacje: ['Cofnij', 'Cofnij', 'Wyczyść'] })).toBe('„Cofnij” ×2, „Wyczyść”')
})
