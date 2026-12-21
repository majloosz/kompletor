// Granice formularza „Wpisz dane klienta” (zamówienie ręczne, karta, API ogólne): `rekordZDanych`, `daneZFormularza`
// i `adresDoKopii` z `lib/klienci/walidacja.ts`. Czyste funkcje, bez bazy. Dane fikcyjne, NIP fikcyjny z poprawną
// sumą kontrolną (wagi 6 5 7 2 3 4 5 6 7: 118 mod 11 = 8).
import { describe, expect, it } from 'vitest'
import { adresDoKopii, BladFormularzaKlienta, daneZFormularza, rekordZDanych, rekordZFormularza, type DaneKlientaWe } from './walidacja'

const NIP = '1234563218'
const ADRES = { ulica: 'ul. Atrapowa', kod: '60-003', miasto: 'Poznań' }
const OSOBA = { imie: 'Ewa Fikcyjna' }

const blad = (d: DaneKlientaWe): string => {
  try {
    rekordZDanych(d)
  } catch (e) {
    expect(e).toBeInstanceOf(BladFormularzaKlienta)
    return (e as Error).message
  }
  throw new Error('oczekiwano BladFormularzaKlienta')
}

describe('rekordZDanych: długość pól', () => {
  it('domyślny limit 200 znaków po przycięciu (także polskie litery), 201 to błąd z nazwą pola', () => {
    expect(rekordZDanych({ imie: `  ${'a'.repeat(200)}  ` }).nabywca?.imieNazwisko).toBe('a'.repeat(200))
    expect(rekordZDanych({ imie: 'ż'.repeat(200) }).nabywca?.imieNazwisko).toHaveLength(200)
    expect(blad({ imie: 'a'.repeat(201) })).toBe('Imię i nazwisko: najwyżej 200 znaków')
    expect(blad({ ...OSOBA, miasto: 'ó'.repeat(201) })).toBe('Miasto: najwyżej 200 znaków')
  })

  it('numer domu i lokalu: 20 znaków przechodzi, 21 nie', () => {
    const r = rekordZDanych({ ...OSOBA, ...ADRES, dom: '1'.repeat(20), lokal: '2'.repeat(20) })
    expect(r.dostawa?.numerDomu).toBe('1'.repeat(20))
    expect(r.dostawa?.numerLokalu).toBe('2'.repeat(20))
    expect(blad({ ...OSOBA, ...ADRES, dom: '1'.repeat(21) })).toBe('Numer domu: najwyżej 20 znaków')
    expect(blad({ ...OSOBA, ...ADRES, lokal: '2'.repeat(21) })).toBe('Numer lokalu: najwyżej 20 znaków')
  })

  it('punkt odbioru 40 i 41 znaków, uwagi 1000 i 1001 znaków', () => {
    expect(rekordZDanych({ ...OSOBA, punkt: 'P'.repeat(40) }).punktOdbioru).toEqual({ kod: 'P'.repeat(40), nazwa: null })
    expect(blad({ ...OSOBA, punkt: 'P'.repeat(41) })).toBe('Punkt odbioru: najwyżej 40 znaków')
    expect(rekordZDanych({ ...OSOBA, uwagi: 'ą'.repeat(1000) }).uwagiKlienta).toHaveLength(1000)
    expect(blad({ ...OSOBA, uwagi: 'ą'.repeat(1001) })).toBe('Uwagi klienta: najwyżej 1000 znaków')
  })

  it('kod pocztowy poza PL: 10 znaków przechodzi bez wzorca NN-NNN, 11 to błąd długości', () => {
    expect(rekordZDanych({ ...OSOBA, ...ADRES, kraj: 'GB', kod: 'SW1A 1AA12' }).dostawa?.kodPocztowy).toBe('SW1A 1AA12')
    expect(blad({ ...OSOBA, ...ADRES, kraj: 'GB', kod: 'SW1A 1AA123' })).toBe('Kod pocztowy: najwyżej 10 znaków')
  })

  it('błąd długości ma pierwszeństwo przed brakiem imienia i firmy', () => {
    expect(blad({ uwagi: 'x'.repeat(1001) })).toBe('Uwagi klienta: najwyżej 1000 znaków')
  })

  it('wartość inna niż tekst to błąd z nazwą pola; null i brak pola to puste pole', () => {
    expect(blad({ imie: 5 as unknown as string })).toBe('Imię i nazwisko: tekst')
    expect(rekordZDanych({ imie: null, firma: 'Atrapa sp. z o.o.', email: undefined })).toMatchObject({ nabywca: { imieNazwisko: null, firma: 'Atrapa sp. z o.o.' }, email: null })
  })
})

describe('rekordZDanych: nabywca i kraj', () => {
  it('imię albo firma: puste i same białe znaki to brak, wystarczy jedno z nich', () => {
    expect(blad({})).toBe('Podaj imię i nazwisko albo firmę')
    expect(blad({ imie: ' \t\n ', firma: '   ' })).toBe('Podaj imię i nazwisko albo firmę')
    expect(rekordZDanych({ firma: ' Atrapa ' }).nabywca).toEqual({ imieNazwisko: null, firma: 'Atrapa' })
  })

  it('kraj: brak = PL, małe litery i spacje po brzegach przechodzą, 3 znaki to błąd długości, znak spoza A-Z to błąd kodu', () => {
    expect(rekordZDanych({ ...OSOBA, ...ADRES }).dostawa?.kraj).toBe('PL')
    expect(rekordZDanych({ ...OSOBA, ...ADRES, kraj: '   ' }).dostawa?.kraj).toBe('PL')
    expect(rekordZDanych({ ...OSOBA, ...ADRES, kraj: ' pl ' }).dostawa?.kraj).toBe('PL')
    expect(blad({ ...OSOBA, kraj: 'POL' })).toBe('Kraj: najwyżej 2 znaków')
    expect(blad({ ...OSOBA, kraj: 'P' })).toBe('Kraj: dwuliterowy kod, np. PL')
    expect(blad({ ...OSOBA, kraj: 'D1' })).toBe('Kraj: dwuliterowy kod, np. PL')
    expect(blad({ ...OSOBA, kraj: 'äb' })).toBe('Kraj: dwuliterowy kod, np. PL')
  })
})

describe('rekordZDanych: adres dostawy i kod pocztowy', () => {
  it('ulica, kod i miasto tylko razem; sam numer domu też wymaga pełnego adresu', () => {
    expect(blad({ ...OSOBA, ulica: 'ul. Atrapowa', miasto: 'Poznań' })).toBe('Adres dostawy: ulica, kod pocztowy i miasto razem')
    expect(blad({ ...OSOBA, kod: '60-003' })).toBe('Adres dostawy: ulica, kod pocztowy i miasto razem')
    expect(blad({ ...OSOBA, dom: '7' })).toBe('Adres dostawy: ulica, kod pocztowy i miasto razem')
    expect(rekordZDanych({ ...OSOBA, ...ADRES }).dostawa).toEqual({ imieNazwisko: 'Ewa Fikcyjna', firma: null, ulica: 'ul. Atrapowa', numerDomu: null, numerLokalu: null, kodPocztowy: '60-003', miasto: 'Poznań', kraj: 'PL' })
  })

  it('kod PL: NN-NNN (00-000, 99-999, spacje po brzegach), inaczej błąd', () => {
    expect(rekordZDanych({ ...OSOBA, ...ADRES, kod: '00-000' }).dostawa?.kodPocztowy).toBe('00-000')
    expect(rekordZDanych({ ...OSOBA, ...ADRES, kod: ' 99-999 ' }).dostawa?.kodPocztowy).toBe('99-999')
    for (const kod of ['60003', '60 003', '6-0003', '60-03', '60-0031', '60–003', 'AB-CDE', '٦٠-٠٠٣']) {
      expect(blad({ ...OSOBA, ...ADRES, kod })).toBe('Kod pocztowy w formacie NN-NNN')
    }
  })

  it('wzorzec NN-NNN tylko dla kraju PL; kraj podany małymi literami też jest PL', () => {
    expect(rekordZDanych({ ...OSOBA, ...ADRES, kraj: 'DE', kod: '10115' }).dostawa?.kodPocztowy).toBe('10115')
    expect(blad({ ...OSOBA, ...ADRES, kraj: 'pl', kod: '10115' })).toBe('Kod pocztowy w formacie NN-NNN')
  })
})

describe('rekordZDanych: e-mail i telefon', () => {
  it('e-mail: najkrótszy a@b.c i polskie litery przechodzą; bez kropki w domenie, ze spacją lub dwoma @ nie', () => {
    expect(rekordZDanych({ ...OSOBA, email: 'a@b.c' }).email).toBe('a@b.c')
    expect(rekordZDanych({ ...OSOBA, email: ' żółw@łąka.pl ' }).email).toBe('żółw@łąka.pl')
    for (const email of ['a@b', '@b.c', 'a@.c', 'a@b.', 'a b@c.pl', 'a@@b.pl', 'a@b@c.pl']) {
      expect(blad({ ...OSOBA, email })).toBe('E-mail: zły format')
    }
  })

  it('komunikat błędu nie powtarza wartości pola', () => {
    expect(blad({ ...OSOBA, email: 'tajny.adres@nigdzie' })).not.toContain('tajny')
    expect(blad({ ...OSOBA, f_nazwa: 'Atrapa', f_nip: '9998887776' })).not.toContain('9998887776')
  })

  it('telefon: 8 cyfr odpada, 9 cyfr przechodzi (krajowy), 15 przechodzi, 16 odpada (bez utrwalania treści komunikatu); zapis bez zmian', () => {
    expect(blad({ ...OSOBA, telefon: '511 222 33' })).toBe('Telefon: co najmniej 9 cyfr')
    expect(rekordZDanych({ ...OSOBA, telefon: ' 511 222 333 ' }).telefon).toBe('511 222 333')
    expect(rekordZDanych({ ...OSOBA, telefon: '123456789012345' }).telefon).toBe('123456789012345')
    expect(() => rekordZDanych({ ...OSOBA, telefon: '1234567890123456' })).toThrow(BladFormularzaKlienta)
    expect(rekordZDanych({ ...OSOBA, telefon: '00123456789012345' }).telefon).toBe('00123456789012345')
  })

  it('telefon: 30 znaków przechodzi, 31 to błąd długości przed sprawdzeniem cyfr', () => {
    const t30 = `+48${' '.repeat(18)}511222333`
    expect(t30).toHaveLength(30)
    expect(rekordZDanych({ ...OSOBA, telefon: t30 }).telefon).toBe(t30)
    expect(blad({ ...OSOBA, telefon: `+48${' '.repeat(19)}511222333` })).toBe('Telefon: najwyżej 30 znaków')
  })
})

describe('rekordZDanych: dane do faktury', () => {
  it('NIP z przedrostkiem PL (także małymi literami), spacjami i myślnikami zapisuje się jako 10 cyfr', () => {
    for (const f_nip of [NIP, 'PL1234563218', 'pl 123-456-32-18', ' 123 456 32 18 ']) {
      expect(rekordZDanych({ ...OSOBA, f_nazwa: 'Atrapa', f_nip }).faktura).toEqual({ nazwa: 'Atrapa', nip: NIP, ulica: null, kodPocztowy: null, miasto: null, kraj: 'PL' })
    }
  })

  it('NIP: 9 i 11 cyfr, zła suma kontrolna, inne znaki i 21 znaków to błąd', () => {
    for (const f_nip of ['123456321', '12345632180', '1234563219', '0234563218', '123456321A', '123.456.32.18']) {
      expect(blad({ ...OSOBA, f_nazwa: 'Atrapa', f_nip })).toBe('NIP: 10 cyfr z poprawną sumą kontrolną')
    }
    expect(blad({ ...OSOBA, f_nazwa: 'Atrapa', f_nip: `${NIP}${' '.repeat(10)}1` })).toBe('NIP: najwyżej 20 znaków')
  })

  it('dowolne pole faktury bez nazwy to błąd; sama nazwa wystarcza', () => {
    expect(blad({ ...OSOBA, f_nip: NIP })).toBe('Dane do faktury: podaj nazwę')
    expect(blad({ ...OSOBA, f_miasto: 'Poznań' })).toBe('Dane do faktury: podaj nazwę')
    expect(rekordZDanych({ ...OSOBA, f_nazwa: 'Atrapa' }).faktura).toEqual({ nazwa: 'Atrapa', nip: null, ulica: null, kodPocztowy: null, miasto: null, kraj: 'PL' })
  })

  it('kod do faktury zawsze NN-NNN, także gdy dostawa jest za granicą', () => {
    expect(rekordZDanych({ ...OSOBA, f_nazwa: 'Atrapa', f_kod: '60-003' }).faktura?.kodPocztowy).toBe('60-003')
    expect(blad({ ...OSOBA, ...ADRES, kraj: 'DE', kod: '10115', f_nazwa: 'Atrapa', f_kod: '10115' })).toBe('Kod pocztowy do faktury w formacie NN-NNN')
  })
})

describe('daneZFormularza i rekordZFormularza', () => {
  it('bierze tylko znane pola tekstowe; plik w polu i nieznane pole są pomijane', () => {
    const f = new FormData()
    f.set('imie', new Blob(['x']), 'plik.txt')
    f.set('firma', 'Atrapa')
    f.set('haslo', 'nie')
    expect(daneZFormularza(f)).toEqual({ firma: 'Atrapa' })
    expect(rekordZFormularza(f).nabywca).toEqual({ imieNazwisko: null, firma: 'Atrapa' })
  })
})

describe('adresDoKopii', () => {
  it('numer domu z lokalem, kraj tylko spoza PL, telefon na końcu; bez adresu dostawy null', () => {
    const pl = rekordZDanych({ ...OSOBA, firma: 'Atrapa', ...ADRES, dom: '7', lokal: '2', telefon: '511 222 333' })
    expect(adresDoKopii(pl)).toBe('Ewa Fikcyjna\nAtrapa\nul. Atrapowa 7/2\n60-003 Poznań\ntel. 511 222 333')
    const de = rekordZDanych({ ...OSOBA, ...ADRES, kraj: 'de', kod: '10115', miasto: 'Berlin' })
    expect(adresDoKopii(de)).toBe('Ewa Fikcyjna\nul. Atrapowa\n10115 Berlin\nDE')
    expect(adresDoKopii(rekordZDanych({ ...OSOBA, telefon: '511222333' }))).toBeNull()
  })
})
