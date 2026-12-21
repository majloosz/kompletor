import { describe, expect, it } from 'vitest'
import { pozycjePelnejPaczki } from './pelna-paczka'

const produkt = { id: 'bombka', sku: 'BOMBKA-1', kind: 'STOCKED', unit: 'SZT' }
const produktKg = { id: 'kawa', sku: 'KAWA-1', kind: 'STOCKED', unit: 'KG' }
const linia = { id: 'linia-1', productId: 'bombka', qty: 2, qtyRejected: 0, removed: false }
const liniaKg = { id: 'linia-2', productId: 'kawa', qty: 1500, qtyRejected: 0, removed: false }
const rezerwacja = { orderLineId: 'linia-1', productId: 'bombka', warehouseId: 'magazyn', qtyBase: 2, state: 'ACTIVE' }
const rezerwacjaKg = { orderLineId: 'linia-2', productId: 'kawa', warehouseId: 'magazyn', qtyBase: 1500, state: 'ACTIVE' }
const paczka = {
  parentOrderId: null, packageNo: 1, dzieci: 0, braki: 0, lokalnyMagazynId: 'magazyn', linie: [linia, liniaKg],
  rezerwacje: [rezerwacja, rezerwacjaKg], produkty: [produkt, produktKg], dopuszczoneSku: ['BOMBKA-1', 'KAWA-1'],
  towary: new Map([['bombka-1', 114], ['kawa-1', 219]]),
}

describe('Pełna paczka dla rezerwacji Fakturowni (KOMP-18)', () => {
  it('mapuje każdą fizyczną pozycję i jej pełną ilość, zachowując jednostki', () => {
    expect(pozycjePelnejPaczki(paczka)).toEqual({ '114': 2, '219': 1.5 })
    expect(pozycjePelnejPaczki({ ...paczka, rezerwacje: [rezerwacja] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, rezerwacje: [{ ...rezerwacja, qtyBase: 1 }, rezerwacjaKg] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, rezerwacje: [{ ...rezerwacja, warehouseId: 'inny' }, rezerwacjaKg] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, rezerwacje: [rezerwacja, rezerwacjaKg, { ...rezerwacja, state: 'CONSUMING' }] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, rezerwacje: [rezerwacja, rezerwacjaKg, { ...rezerwacja, state: 'CONSUMED' }] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, dopuszczoneSku: ['BOMBKA-1'] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, dopuszczoneSku: null })).toEqual({ '114': 2, '219': 1.5 })
    expect(pozycjePelnejPaczki({ ...paczka, towary: new Map([['bombka-1', 114]]) })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, towary: new Map([['bombka-1', 114], ['kawa-1', 114]]) })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, dzieci: 1 })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, braki: 1 })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, linie: [{ ...linia, qtyRejected: 1 }, liniaKg] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, produkty: [{ ...produkt, kind: 'BUNDLE' }, produktKg] })).toBeNull()
  })

  it('sumuje części rezerwacji w gramach bez błędu ułamkowego', () => {
    expect(pozycjePelnejPaczki({
      ...paczka,
      linie: [linia, { ...liniaKg, qty: 300 }],
      rezerwacje: [rezerwacja, { ...rezerwacjaKg, qtyBase: 100 }, { ...rezerwacjaKg, qtyBase: 200 }],
    })).toEqual({ '114': 2, '219': 0.3 })
  })

  // Granice reguły, od której zależy automatyczna sprzedaż po nadaniu (plan obiegu, 1.1 i 1.2, „moment sprzedaży”).
  it('nie wystawia dokumentu dla paczki dodatkowej, kolejnej paczki ani bez magazynu i pozycji', () => {
    expect(pozycjePelnejPaczki({ ...paczka, parentOrderId: 'zamowienie-glowne' })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, packageNo: 2 })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, lokalnyMagazynId: '' })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, linie: [], rezerwacje: [] })).toBeNull()
  })

  it('pozycja usunięta, bez produktu albo z niepoprawną ilością blokuje całą paczkę', () => {
    // usunięta pozycja blokuje także bez własnej rezerwacji: paczka nie jest już tym, co zarezerwowano
    expect(pozycjePelnejPaczki({ ...paczka, linie: [linia, liniaKg, { ...linia, id: 'linia-3', removed: true }] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, linie: [{ ...linia, removed: true }, liniaKg] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, linie: [linia, liniaKg, { ...linia, id: 'linia-3', productId: null }] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, linie: [{ ...linia, qty: 0 }, liniaKg], rezerwacje: [rezerwacjaKg] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, linie: [{ ...linia, qty: 1.5 }, liniaKg] })).toBeNull()
    // zduplikowany identyfikator pozycji albo produktu = dane niespójne, bez zgadywania
    expect(pozycjePelnejPaczki({ ...paczka, linie: [linia, liniaKg, linia] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, produkty: [produkt, produktKg, produkt] })).toBeNull()
  })

  it('liczy dokładnie ilość pozycji z aktywnych części RES, pomija zwolnione', () => {
    // zwolniona część (np. z innego magazynu po przeniesieniu) nie liczy się i nie blokuje
    const zwolniona = { ...rezerwacja, warehouseId: 'inny', qtyBase: 5, state: 'RELEASED' }
    expect(pozycjePelnejPaczki({ ...paczka, rezerwacje: [zwolniona, rezerwacja, rezerwacjaKg] })).toEqual({ '114': 2, '219': 1.5 })
    // dwie aktywne części sumują się do pełnej ilości
    expect(pozycjePelnejPaczki({ ...paczka, rezerwacje: [{ ...rezerwacja, qtyBase: 1 }, { ...rezerwacja, qtyBase: 1 }, rezerwacjaKg] })).toEqual({ '114': 2, '219': 1.5 })
    // nadmiar rezerwacji ponad ilość pozycji to też niezgodność
    expect(pozycjePelnejPaczki({ ...paczka, rezerwacje: [{ ...rezerwacja, qtyBase: 3 }, rezerwacjaKg] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, rezerwacje: [rezerwacja, { ...rezerwacja, qtyBase: 1 }, rezerwacjaKg] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, rezerwacje: [{ ...rezerwacja, qtyBase: 0 }, rezerwacja, rezerwacjaKg] })).toBeNull()
    // rezerwacja obcej pozycji albo innego produktu niż na pozycji
    expect(pozycjePelnejPaczki({ ...paczka, rezerwacje: [rezerwacja, rezerwacjaKg, { ...rezerwacja, orderLineId: 'obca' }] })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, rezerwacje: [{ ...rezerwacja, productId: 'kawa' }, rezerwacjaKg] })).toBeNull()
  })

  it('łączy pozycje tego samego towaru Fakturowni w jedną ilość', () => {
    const druga = { ...linia, id: 'linia-1b', qty: 3 }
    expect(pozycjePelnejPaczki({
      ...paczka,
      linie: [linia, druga, liniaKg],
      rezerwacje: [rezerwacja, { ...rezerwacja, orderLineId: 'linia-1b', qtyBase: 3 }, rezerwacjaKg],
    })).toEqual({ '114': 5, '219': 1.5 })
    // druga pozycja bez rezerwacji = paczka niepełna
    expect(pozycjePelnejPaczki({ ...paczka, linie: [linia, druga, liniaKg] })).toBeNull()
  })

  it('pozycja bez stanu (e-book) nie potrzebuje RES, ale nie może jej mieć ani być jedyną', () => {
    const ebook = { id: 'ebook', sku: 'EBOOK-1', kind: 'DIGITAL', unit: 'SZT' }
    const liniaEbook = { id: 'linia-3', productId: 'ebook', qty: 1, qtyRejected: 0, removed: false }
    const zEbookiem = { ...paczka, linie: [linia, liniaKg, liniaEbook], produkty: [produkt, produktKg, ebook] }
    expect(pozycjePelnejPaczki(zEbookiem)).toEqual({ '114': 2, '219': 1.5 })
    const rezEbooka = { orderLineId: 'linia-3', productId: 'ebook', warehouseId: 'magazyn', qtyBase: 1, state: 'ACTIVE' }
    expect(pozycjePelnejPaczki({ ...zEbookiem, rezerwacje: [rezerwacja, rezerwacjaKg, rezEbooka], towary: new Map<string, number>([...paczka.towary, ['ebook-1', 300]]), dopuszczoneSku: null })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, linie: [liniaEbook], rezerwacje: [], produkty: [ebook] })).toBeNull()
  })

  it('dopasowuje SKU bez wielkości liter i spacji, a identyfikator Fakturowni przyjmuje tylko dodatnią liczbę', () => {
    expect(pozycjePelnejPaczki({ ...paczka, produkty: [{ ...produkt, sku: ' Bombka-1 ' }, produktKg] })).toEqual({ '114': 2, '219': 1.5 })
    expect(pozycjePelnejPaczki({ ...paczka, dopuszczoneSku: [' bombka-1', 'kawa-1 '] })).toEqual({ '114': 2, '219': 1.5 })
    // identyfikator zapisany tekstem (np. z JSON katalogu): ta sama reguła co `identyfikatorFakturowni`
    const towaryZTekstem = (id: string) => new Map<string, unknown>([['bombka-1', id], ['kawa-1', 219]]) as unknown as ReadonlyMap<string, number>
    expect(pozycjePelnejPaczki({ ...paczka, towary: towaryZTekstem('114') })).toEqual({ '114': 2, '219': 1.5 })
    expect(pozycjePelnejPaczki({ ...paczka, towary: towaryZTekstem('0114') })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, towary: new Map([['bombka-1', 0], ['kawa-1', 219]]) })).toBeNull()
    expect(pozycjePelnejPaczki({ ...paczka, produkty: [{ ...produkt, sku: '' }, produktKg] })).toBeNull()
  })
})
