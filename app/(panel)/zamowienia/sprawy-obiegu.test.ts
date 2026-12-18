// „Wymaga działania” (plan 1.5): przy sprawie przyczyna, ostatni potwierdzony etap, czas oczekiwania i akcja
// dostępna dla uprawnień osoby; awaria wspólnej drukarki raz, z listą dotkniętych paczek. Render na serwerze.
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Permission } from '@/lib/auth/uprawnienia'
import type { SprawaObiegu } from '@/lib/panel/sprawy-obiegu'
import { SprawyDrukarek, SzczegolySprawy } from './sprawy-obiegu'

const now = new Date('2026-12-10T10:00:00Z')
const od = new Date('2026-12-10T09:40:00Z')
const tekst = (el: ReturnType<typeof h>) => renderToStaticMarkup(el).replace(/<!-- -->/g, '')
const biuro = new Set<Permission>(['zamowienia.faktury'])
const magazyn = new Set<Permission>(['pakowanie.stanowisko'])
const sprawa = (rodzaj: SprawaObiegu['rodzaj'], powod = 'Powód testowy'): SprawaObiegu => ({ rodzaj, powod, etap: 'Etap testowy', od })
const szczegoly = (s: SprawaObiegu, permissions: ReadonlySet<Permission>) => tekst(h(SzczegolySprawy, { s, now, permissions, href: '/zamowienia/z1' }))

describe('SzczegolySprawy', () => {
  it('pokazuje przyczynę, ostatni potwierdzony etap i czas oczekiwania', () => {
    const t = szczegoly(sprawa('pdf', 'Brakuje PDF dokumentu sprzedaży.'), biuro)
    expect(t).toContain('<strong>Brakuje PDF dokumentu sprzedaży.</strong>')
    expect(t).toContain('Etap testowy · oczekuje <time')
    expect(t).toMatch(new RegExp(`datetime="${od.toISOString()}"`, 'i'))
    expect(t).toContain('>20 min</time>')
  })

  it.each([
    ['res', 'Sprawdź istniejącą rezerwację w Fakturowni', '/zamowienia/z1'],
    ['sprzedaz', 'Sprawdź istniejącą sprzedaż i WZ w Fakturowni', '/zamowienia/z1'],
    ['pdf', 'Otwórz dokument sprzedaży i sprawdź PDF', '/zamowienia/z1'],
    ['allegro', 'Sprawdź dokumenty zamówienia w Allegro przed ponowieniem', '/zamowienia/z1'],
    ['ksef', 'Sprawdź status istniejącego dokumentu w KSeF', '/zamowienia/z1'],
  ] as const)('biuro: %s prowadzi najpierw do sprawdzenia stanu u dostawcy', (rodzaj, akcja, href) => {
    const t = szczegoly(sprawa(rodzaj), biuro)
    expect(t).toContain(`<a href="${href}">${akcja}</a>`)
    expect(szczegoly(sprawa(rodzaj), magazyn)).toContain('Przekaż do biura.')
  })

  it.each([
    ['termin', 'Sprawdź najpilniejsze zamówienia', '/pakowanie?kolejnosc=pilne'],
    ['nadanie', 'Sprawdź przesyłkę u przewoźnika', '/zamowienia/z1#h-przesylki'],
    ['gabaryt', 'Otwórz zgłoszenie przy przesyłce', '/zamowienia/z1#h-przesylki'],
    ['druk', 'Sprawdź wydruk etykiety, otwórz przesyłkę', '/zamowienia/z1#h-przesylki'],
  ] as const)('magazyn: %s prowadzi do właściwego miejsca, biuro przekazuje do magazynu', (rodzaj, akcja, href) => {
    expect(szczegoly(sprawa(rodzaj), magazyn)).toContain(`<a href="${href}">${akcja}</a>`)
    const t = szczegoly(sprawa(rodzaj), biuro)
    expect(t).toContain('Przekaż do magazynu.')
    expect(t).not.toContain('<a ')
  })

  it('SKU: link do pozycji przy edycji pozycji albo produktów, w innym razie przekazanie', () => {
    expect(szczegoly(sprawa('sku'), new Set<Permission>(['zamowienia.edycja_pozycji']))).toContain('<a href="/zamowienia/z1#pozycje">Sprawdź powiązanie SKU</a>')
    expect(szczegoly(sprawa('sku'), new Set<Permission>(['produkty.dodawanie']))).toContain('#pozycje')
    expect(szczegoly(sprawa('sku'), magazyn)).toContain('Przekaż do osoby, która powiąże produkt.')
  })
})

describe('SprawyDrukarek', () => {
  const druk = (klucz: string, paczka: string): SprawaObiegu => ({ ...sprawa('druk'), drukarka: { klucz, nazwa: `Stanowisko · ${klucz}`, paczka } })

  it('pokazuje awarię wspólnej drukarki raz, z listą paczek; drukarka bez zamówień na ekranie jest pominięta', () => {
    const zamowienia = [
      { id: 'a', numer: 'A-1', sprawy: [druk('TERM', '1'), sprawa('pdf')] },
      { id: 'b', numer: 'B-2', sprawy: [druk('TERM', '2+1')] },
      { id: 'c', numer: 'C-3', sprawy: [druk('INNA', '1')] },
    ]
    const t = tekst(h(SprawyDrukarek, { zamowienia, widoczne: new Set(['b']), now, permissions: magazyn }))
    expect(t.match(/Problem z drukiem/g)).toHaveLength(1)
    expect(t).toContain('Problem z drukiem · Stanowisko · TERM')
    expect(t).toContain('2 paczek czeka na sprawdzenie wydruku')
    expect(t).toContain('<a href="/zamowienia/a#h-przesylki">A-1 · paczka 1</a>')
    expect(t).toContain('<a href="/zamowienia/b#h-przesylki">B-2 · paczka 2+1</a>')
    expect(t).not.toContain('C-3')
    // tylko sprawy druku z widocznej drukarki (A i B), bez sprawy PDF zamówienia A
    expect(t.match(/Powód testowy/g)).toHaveLength(2)
  })
})
