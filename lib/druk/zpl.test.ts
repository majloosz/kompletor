// Granice pomocniczych funkcji ZPL (lib/druk/zpl.ts), bez bazy. Z nich składane są etykieta odbioru osobistego,
// etykieta próbna i wydruk testowy stanowiska druku. Dotąd sprawdzane tylko pośrednio (etykieta-odbioru.test.ts).
// Pole tekstu idzie przez `^FH_`: znaki sterujące ZPL `^`, `~` i znak ucieczki `_` mają być zapisane szesnastkowo.
import { describe, expect, it } from 'vitest'
import { etykietaZpl, poleZpl, PUNKTY_NA_MM, tekstZpl } from './zpl'

/** Liczba wystąpień fragmentu w tekście. */
const ile = (tekst: string, fragment: string) => tekst.split(fragment).length - 1

describe('pole tekstu ZPL (poleZpl)', () => {
  it('zwykły tekst bez zmian, w ramie ^FH_^FD…^FS', () => {
    expect(poleZpl('Stanowisko 1')).toBe('^FH_^FDStanowisko 1^FS')
  })

  it('pusty tekst daje puste pole, a nie brak pola', () => {
    expect(poleZpl('')).toBe('^FH_^FD^FS')
  })

  it('daszek, tylda i podkreślnik zapisane szesnastkowo wielkimi literami (_5E, _7E, _5F)', () => {
    expect(poleZpl('^')).toBe('^FH_^FD_5E^FS')
    expect(poleZpl('~')).toBe('^FH_^FD_7E^FS')
    expect(poleZpl('_')).toBe('^FH_^FD_5F^FS')
    expect(poleZpl('a^b~c_d')).toBe('^FH_^FDa_5Eb_7Ec_5Fd^FS')
  })

  it('kilka znaków sterujących pod rząd: każdy osobno', () => {
    expect(poleZpl('^^~~__')).toBe('^FH_^FD_5E_5E_7E_7E_5F_5F^FS')
  })

  it('nazwa z wstrzykniętym ^FS^XZ nie zamyka pola ani etykiety: w polu jedyne daszki to ramy', () => {
    const pole = poleZpl('Biurko^FS^XZ^XA^FDobce')
    expect(pole).toBe('^FH_^FDBiurko_5EFS_5EXZ_5EXA_5EFDobce^FS')
    expect(ile(pole, '^')).toBe(3)
  })

  it('tekst już zapisany szesnastkowo (_5E) nie jest dekodowany: podkreślnik dostaje własną ucieczkę', () => {
    expect(poleZpl('_5E')).toBe('^FH_^FD_5F5E^FS')
  })

  it('pojedynczy znak nowej linii, CR i tabulator zamieniane na spację', () => {
    expect(poleZpl('a\nb')).toBe('^FH_^FDa b^FS')
    expect(poleZpl('a\rb')).toBe('^FH_^FDa b^FS')
    expect(poleZpl('a\tb')).toBe('^FH_^FDa b^FS')
  })

  it('ciąg CR, LF i tabulatorów zamieniany na jedną spację; zwykłe spacje wokół zostają', () => {
    expect(poleZpl('a\r\n\t\r\nb')).toBe('^FH_^FDa b^FS')
    expect(poleZpl('a \n b')).toBe('^FH_^FDa   b^FS')
  })

  it('złamanie linii na brzegach daje spację na brzegu (bez przycinania)', () => {
    expect(poleZpl('\nTekst\r\n')).toBe('^FH_^FD Tekst ^FS')
  })

  it('polskie znaki bez zmian (etykieta ma ^CI28, UTF-8)', () => {
    expect(poleZpl('Zażółć gęślą jaźń ŁÓDŹ')).toBe('^FH_^FDZażółć gęślą jaźń ŁÓDŹ^FS')
  })
})

describe('tekst na etykiecie (tekstZpl)', () => {
  it('najprostszy tekst: pozycja, czcionka A0 o równej wysokości i szerokości, bez zawijania', () => {
    expect(tekstZpl({ x: 24, y: 54, tekst: 'Sklep', wys: 44 })).toBe('^FO24,54^A0N,44,44^FH_^FDSklep^FS')
  })

  it('pozycja 0,0 zapisana wprost', () => {
    expect(tekstZpl({ x: 0, y: 0, tekst: 'A', wys: 10 })).toBe('^FO0,0^A0N,10,10^FH_^FDA^FS')
  })

  it('szerokość pola: ^FB z jedną linią, do lewej, przed polem tekstu', () => {
    expect(tekstZpl({ x: 24, y: 54, tekst: 'A', wys: 44, szer: 752 })).toBe('^FO24,54^A0N,44,44^FB752,1,0,L,0^FH_^FDA^FS')
  })

  it('szerokość z wyśrodkowaniem i liczbą linii', () => {
    expect(tekstZpl({ x: 24, y: 54, tekst: 'A', wys: 44, szer: 752, linii: 3, srodek: true })).toBe('^FO24,54^A0N,44,44^FB752,3,0,C,0^FH_^FDA^FS')
  })

  it('srodek: false i linii 1 podane wprost dają to samo co domyślne', () => {
    const domyslne = tekstZpl({ x: 1, y: 2, tekst: 'A', wys: 3, szer: 100 })
    expect(tekstZpl({ x: 1, y: 2, tekst: 'A', wys: 3, szer: 100, srodek: false, linii: 1 })).toBe(domyslne)
  })

  it('wyśrodkowanie i liczba linii bez szerokości są pomijane (bez ^FB)', () => {
    const t = tekstZpl({ x: 5, y: 6, tekst: 'A', wys: 20, linii: 3, srodek: true })
    expect(t).toBe('^FO5,6^A0N,20,20^FH_^FDA^FS')
    expect(t).not.toContain('^FB')
  })

  it('szerokość 0 traktowana jak brak szerokości (bez ^FB)', () => {
    expect(tekstZpl({ x: 5, y: 6, tekst: 'A', wys: 20, szer: 0, srodek: true })).not.toContain('^FB')
  })

  it('odwrócony tekst: ^FR zaraz po pozycji, przed czcionką; bez odwrócenia brak ^FR', () => {
    expect(tekstZpl({ x: 24, y: 54, tekst: 'PRÓBA', wys: 60, szer: 752, srodek: true, odwrocony: true })).toBe('^FO24,54^FR^A0N,60,60^FB752,1,0,C,0^FH_^FDPRÓBA^FS')
    expect(tekstZpl({ x: 24, y: 54, tekst: 'A', wys: 60, odwrocony: false })).not.toContain('^FR')
  })

  it('tekst idzie przez poleZpl: znaki sterujące i nowe linie zabezpieczone także z ^FB', () => {
    expect(tekstZpl({ x: 1, y: 2, tekst: 'a^b\nc', wys: 3, szer: 100 })).toBe('^FO1,2^A0N,3,3^FB100,1,0,L,0^FH_^FDa_5Eb c^FS')
  })
})

describe('etykieta ZPL (etykietaZpl)', () => {
  it('8 punktów na milimetr (203 dpi)', () => {
    expect(PUNKTY_NA_MM).toBe(8)
  })

  it('pusta etykieta 100 × 150 mm: ^XA, ^CI28, 800 × 1200 punktów, ^LH0,0, ^XZ i nowa linia na końcu', () => {
    expect(etykietaZpl([]).toString('utf8')).toBe('^XA\n^CI28\n^PW800\n^LL1200\n^LH0,0\n^XZ\n')
  })

  it('treść w podanej kolejności między nagłówkiem a ^XZ, każdy element w osobnej linii', () => {
    expect(etykietaZpl(['^FO1,1^GB10,10,1^FS', '^FO2,2^GB5,5,1^FS']).toString('utf8')).toBe('^XA\n^CI28\n^PW800\n^LL1200\n^LH0,0\n^FO1,1^GB10,10,1^FS\n^FO2,2^GB5,5,1^FS\n^XZ\n')
  })

  it('własny rozmiar: szerokość i długość w punktach (50 × 30 mm = 400 × 240), także 1 × 1 mm', () => {
    const z = etykietaZpl([], 50, 30).toString('utf8')
    expect(z).toContain('^PW400\n^LL240\n')
    expect(etykietaZpl([], 1, 1).toString('utf8')).toContain('^PW8\n^LL8\n')
  })

  it('bufor w UTF-8: polskie znaki zajmują po 2 bajty i wracają bez zmian', () => {
    const tresc = [tekstZpl({ x: 0, y: 0, tekst: 'ąę', wys: 10 })]
    const buf = etykietaZpl(tresc)
    const tekst = buf.toString('utf8')
    expect(tekst).toContain('^FDąę^FS')
    expect(buf.length).toBe(tekst.length + 2)
  })

  it('złośliwa nazwa w polu nie dodaje drugiego ^XZ ani ^XA: jedna etykieta na wydruk', () => {
    const z = etykietaZpl([tekstZpl({ x: 0, y: 0, tekst: 'X^XZ^XA~JA', wys: 10 })]).toString('utf8')
    expect(ile(z, '^XZ')).toBe(1)
    expect(ile(z, '^XA')).toBe(1)
    expect(z).not.toContain('~JA')
  })
})
