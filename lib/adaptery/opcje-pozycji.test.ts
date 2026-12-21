// Granice wspólnego czyszczenia opcji pozycji (`lib/adaptery/opcje-pozycji.ts`), z którego korzystają adaptery Woo,
// PrestaShop i IdoSell: zakres encji liczbowych (najwyższy punkt kodowy, surogaty, liczba cyfr), encje nazwane
// (wielkość liter, długość nazwy, brak średnika), kolejność „najpierw znaczniki, potem encje”, znaki sterujące
// i twarde spacje, limity nazwy 100 i wartości 300 znaków przy 99/100/101 i 299/300/301 (przycięcie przed `trim`),
// `tekstOpcji` dla liczb i typów spoza tekstu oraz limit 20 opcji w `listaOpcji` (puste nie liczą się do limitu).
// Bez bazy i bez sieci. Droga przez mapowanie Woo jest w `woo-opcje.test.ts`, tu sam moduł wspólny.
import { describe, expect, it } from 'vitest'
import type { ChannelLineOption } from './kontrakt'
import { listaOpcji, OPCJE_MAX_LICZBA, OPCJE_MAX_NAZWA, OPCJE_MAX_WARTOSC, opcjaPozycji, tekstOpcji, tekstZHtml } from './opcje-pozycji'

const opcja = (i: number): ChannelLineOption => ({ name: `Opcja ${i}`, value: String(i) })

describe('tekstZHtml: encje liczbowe na granicach zakresu', () => {
  it('najwyższy punkt kodowy U+10FFFF przechodzi, o jeden wyżej znika (dziesiętnie i szesnastkowo)', () => {
    expect(tekstZHtml('a&#x10FFFF;b')).toBe(`a${String.fromCodePoint(0x10ffff)}b`)
    expect(tekstZHtml('a&#1114111;b')).toBe(`a${String.fromCodePoint(0x10ffff)}b`)
    expect(tekstZHtml('a&#x110000;b')).toBe('ab')
    expect(tekstZHtml('a&#1114112;b')).toBe('ab')
  })

  it('surogaty D800–DFFF znikają, sąsiedzi D7FF i E000 przechodzą', () => {
    expect(tekstZHtml('a&#xD7FF;b')).toBe('a\uD7FFb')
    expect(tekstZHtml('a&#xD800;b')).toBe('ab')
    expect(tekstZHtml('a&#xDFFF;b')).toBe('ab')
    expect(tekstZHtml('a&#xE000;b')).toBe('a\uE000b')
  })

  it('punkt kodowy 1 to znak sterujący (spacja), 0 znika', () => {
    expect(tekstZHtml('a&#1;b')).toBe('a b')
    expect(tekstZHtml('a&#x0;b')).toBe('ab')
  })

  it('szesnastkowo do 6 cyfr, 7 cyfr zostaje dosłownie; wielkie X i cyfry A–F też działają', () => {
    expect(tekstZHtml('&#x000041;')).toBe('A')
    expect(tekstZHtml('&#x0000041;')).toBe('&#x0000041;')
    expect(tekstZHtml('&#X142;')).toBe('ł')
    expect(tekstZHtml('&#x00C5;&#x00c5;')).toBe('ÅÅ')
  })

  it('dziesiętnie do 7 cyfr, 8 cyfr zostaje dosłownie', () => {
    expect(tekstZHtml('&#0000065;')).toBe('A')
    expect(tekstZHtml('&#00000065;')).toBe('&#00000065;')
  })

  it('encja bez cyfr albo bez średnika zostaje dosłownie', () => {
    expect(tekstZHtml('a &#; b')).toBe('a &#; b')
    expect(tekstZHtml('a &#x; b')).toBe('a &#x; b')
    expect(tekstZHtml('a &#65 b')).toBe('a &#65 b')
  })
})

describe('tekstZHtml: encje nazwane', () => {
  it('nazwa bez względu na wielkość liter', () => {
    expect(tekstZHtml('A &AMP; B &Amp; C')).toBe('A & B & C')
    expect(tekstZHtml('&BDQUO;x&RDQUO;')).toBe('„x”')
  })

  it('każda encja z tabeli daje swój znak', () => {
    expect(tekstZHtml('&lt;&gt;&quot;&apos;&ndash;&mdash;&hellip;&laquo;&raquo;&ldquo;&rsquo;&lsquo;&deg;&times;&euro;&copy;&reg;'))
      .toBe('<>"\'–—…«»“’‘°×€©®')
  })

  it('nazwa jednoliterowa i dłuższa niż 11 znaków nie jest encją; brak średnika zostawia tekst', () => {
    expect(tekstZHtml('a &b; c')).toBe('a &b; c')
    expect(tekstZHtml('&abcdefghijk;')).toBe('&abcdefghijk;')
    expect(tekstZHtml('&abcdefghijkl;')).toBe('&abcdefghijkl;')
    expect(tekstZHtml('Kawa &amp herbata')).toBe('Kawa &amp herbata')
  })

  it('jedno przejście: podwójnie zakodowana encja zostaje jako tekst encji', () => {
    expect(tekstZHtml('&amp;lt;b&amp;gt;')).toBe('&lt;b&gt;')
    expect(tekstZHtml('&amp;#65;')).toBe('&#65;')
  })
})

describe('tekstZHtml: znaczniki, białe znaki i znaki sterujące', () => {
  it('znaczniki znikają przed dekodowaniem, więc zakodowany znacznik zostaje jako tekst', () => {
    expect(tekstZHtml('&lt;b&gt;Ziarno&lt;/b&gt;')).toBe('<b>Ziarno</b>')
    expect(tekstZHtml('<b>Ziarno</b>')).toBe('Ziarno')
  })

  it('samotny „<” bez zamknięcia zostaje', () => {
    expect(tekstZHtml('rozmiar < 5 cm')).toBe('rozmiar < 5 cm')
  })

  it('twarda spacja U+00A0, U+2007 i U+202F oraz &nbsp; stają się zwykłą spacją i są ściskane', () => {
    expect(tekstZHtml('3,00\u00A0zł\u2007x\u202Fy')).toBe('3,00 zł x y')
    expect(tekstZHtml('a&nbsp;&nbsp;&NBSP;b')).toBe('a b')
  })

  it('znaki sterujące (także zdekodowane z encji: tab, nowa linia, DEL) dają jedną spację', () => {
    expect(tekstZHtml('a\u0001\u001Fb\u007Fc')).toBe('a b c')
    expect(tekstZHtml('a&#9;&#10;&#13;b&#127;c')).toBe('a b c')
  })

  it('pusty tekst i same białe znaki dają pusty napis', () => {
    expect(tekstZHtml('')).toBe('')
    expect(tekstZHtml(' \t\n&nbsp;<br/> ')).toBe('')
  })
})

describe('tekstOpcji', () => {
  it('napis wraca bez zmian, także pusty', () => {
    expect(tekstOpcji('')).toBe('')
    expect(tekstOpcji('  x  ')).toBe('  x  ')
  })

  it('skończone liczby jako napis: zero, -0, ułamek, ujemna, bardzo duża', () => {
    expect(tekstOpcji(0)).toBe('0')
    expect(tekstOpcji(-0)).toBe('0')
    expect(tekstOpcji(2.5)).toBe('2.5')
    expect(tekstOpcji(-3)).toBe('-3')
    expect(tekstOpcji(1e21)).toBe('1e+21')
  })

  it('NaN, nieskończoności, bigint, bool, null, undefined, obiekt, tablica i Number jako obiekt = null', () => {
    for (const v of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 5n, true, false, null, undefined, {}, [], ['a'], Object(5), Object('a')]) {
      expect(tekstOpcji(v)).toBeNull()
    }
  })
})

describe('opcjaPozycji: limity długości', () => {
  it('nazwa 99, 100 i 101 znaków: do 100 bez zmian, 101 przycięta do 100', () => {
    expect(opcjaPozycji('n'.repeat(99), 'w')!.name).toHaveLength(99)
    expect(opcjaPozycji('n'.repeat(100), 'w')!.name).toBe('n'.repeat(100))
    expect(opcjaPozycji('n'.repeat(101), 'w')!.name).toBe('n'.repeat(100))
    expect(OPCJE_MAX_NAZWA).toBe(100)
  })

  it('wartość 299, 300 i 301 znaków: do 300 bez zmian, 301 przycięta do 300', () => {
    expect(opcjaPozycji('n', 'w'.repeat(299))!.value).toHaveLength(299)
    expect(opcjaPozycji('n', 'w'.repeat(300))!.value).toBe('w'.repeat(300))
    expect(opcjaPozycji('n', 'w'.repeat(301))!.value).toBe('w'.repeat(300))
    expect(OPCJE_MAX_WARTOSC).toBe(300)
  })

  it('limit liczy znaki po oczyszczeniu z HTML i encji, nie surowy tekst', () => {
    const o = opcjaPozycji(`<b>${'n'.repeat(100)}</b>`, `${'&amp;'.repeat(300)}`)!
    expect(o.name).toBe('n'.repeat(100))
    expect(o.value).toBe('&'.repeat(300))
  })

  it('przycięcie przed trim: spacja na granicy limitu znika, opcja ma wtedy mniej niż limit', () => {
    expect(opcjaPozycji(`${'n'.repeat(99)} x`, 'w')!.name).toBe('n'.repeat(99))
    expect(opcjaPozycji('n', `${'w'.repeat(299)} x`)!.value).toBe('w'.repeat(299))
  })
})

describe('opcjaPozycji: puste i nie-tekst', () => {
  it('„0” i liczba 0 to poprawna nazwa i wartość', () => {
    expect(opcjaPozycji('0', 0)).toEqual({ name: '0', value: '0' })
    expect(opcjaPozycji(7, 2.5)).toEqual({ name: '7', value: '2.5' })
  })

  it('nazwa albo wartość pusta po oczyszczeniu (spacje, &nbsp;, sam znacznik, znak sterujący) = null', () => {
    for (const pusty of ['', '   ', '&nbsp;', '<br/>', '<p></p>', '\u0000', '\u00A0\u202F']) {
      expect(opcjaPozycji(pusty, 'w')).toBeNull()
      expect(opcjaPozycji('n', pusty)).toBeNull()
    }
  })

  it('nie-tekst po którejkolwiek stronie = null, bez wyjątku', () => {
    for (const v of [null, undefined, Number.NaN, Number.POSITIVE_INFINITY, true, {}, ['a']]) {
      expect(opcjaPozycji(v, 'w')).toBeNull()
      expect(opcjaPozycji('n', v)).toBeNull()
    }
  })
})

describe('listaOpcji: limit 20 i kolejność z kanału', () => {
  it('19, 20 i 21 opcji: najwyżej 20, pierwsze w kolejności z kanału', () => {
    expect(OPCJE_MAX_LICZBA).toBe(20)
    expect(listaOpcji(Array.from({ length: 19 }, (_, i) => opcja(i)))).toHaveLength(19)
    expect(listaOpcji(Array.from({ length: 20 }, (_, i) => opcja(i)))).toHaveLength(20)
    const wynik = listaOpcji(Array.from({ length: 21 }, (_, i) => opcja(i)))!
    expect(wynik).toHaveLength(20)
    expect(wynik[0]).toEqual(opcja(0))
    expect(wynik[19]).toEqual(opcja(19))
  })

  it('null nie zajmuje miejsca w limicie: 20 opcji przeplecionych z null przechodzi w całości', () => {
    const kandydaci = Array.from({ length: 20 }, (_, i) => [null, opcja(i)]).flat()
    expect(listaOpcji(kandydaci)).toEqual(Array.from({ length: 20 }, (_, i) => opcja(i)))
  })

  it('pusta lista i same null = null (brak opcji, nie pusta tablica)', () => {
    expect(listaOpcji([])).toBeNull()
    expect(listaOpcji([null, null, null])).toBeNull()
  })

  it('przyjmuje dowolny iterowalny ciąg i kończy czytanie po limicie (nieskończony generator)', () => {
    let przeczytane = 0
    function* bezKonca() {
      for (let i = 0; ; i++) {
        przeczytane++
        yield opcja(i)
      }
    }
    expect(listaOpcji(bezKonca())).toHaveLength(OPCJE_MAX_LICZBA)
    expect(przeczytane).toBe(OPCJE_MAX_LICZBA + 1)
  })
})
