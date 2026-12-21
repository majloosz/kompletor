// Granice klasyfikacji błędów eNadawcy (`lib/adaptery/pocztapolska-kody.ts`): kolejność wzorców opisu, odstęp do 40
// znaków we wzorcach DUPLIKAT i BUFOR, wybór najgorszego błędu z listy, treść komunikatu (numer kodu, brak opisu,
// opis eNadawcy poza komunikatem) i „nie znaleziono” przy odczycie po GUID (`jestNieZnaleziono`). Bez bazy i bez sieci.
// Tabela opisów → klas na atrapie SOAP jest już w `pocztapolska.test.ts`; tu progi i kolejność.
import { describe, expect, it } from 'vitest'
import type { BladEnadawcy } from '../zrodla/pocztapolska'
import { jestNieZnaleziono, klasyfikujBledy, NIE_ZNALEZIONO_PP_NUMERY, WZORCE_BLEDOW_PP } from './pocztapolska-kody'

const blad = (opis: string, numer: number | null = 1): BladEnadawcy => ({ numer, opis, guid: null })
const jeden = (opis: string, numer: number | null = 1) => klasyfikujBledy([blad(opis, numer)])!
const odstep = (n: number) => 'x'.repeat(n)

const DUPLIKAT = 'Przesyłka o podanym guid już istnieje'
const BUFOR = 'Bufor nie istnieje'
const PRZEJSCIOWY = 'Usługa chwilowo niedostępna'
const LOGIN = 'Błąd autoryzacji'
const NIEZNANY = 'Zła masa przesyłki'

describe('wzorce DUPLIKAT i BUFOR: odstęp do 40 znaków', () => {
  it('guid i „istnieje” rozdzielone 0 i 40 znakami = DUPLIKAT, 41 znakami = opis nieznany', () => {
    expect(jeden('guidistnieje').klasa).toBe('DUPLIKAT')
    expect(jeden(`guid${odstep(40)}istnieje`).klasa).toBe('DUPLIKAT')
    expect(jeden(`guid${odstep(41)}istnieje`)).toMatchObject({ klasa: 'TRWALY', znany: false })
  })

  it('bufor i „wysłan” rozdzielone 40 znakami = BUFOR, 41 znakami = opis nieznany', () => {
    expect(jeden(`bufor${odstep(40)}wysłany`).klasa).toBe('BUFOR')
    expect(jeden(`bufor${odstep(41)}wysłany`)).toMatchObject({ klasa: 'TRWALY', znany: false })
  })

  it('słowo kluczowe przed „guid” albo „bufor” nie wystarcza', () => {
    expect(jeden('Już istnieje przesyłka o tym guid')).toMatchObject({ klasa: 'TRWALY', znany: false })
    expect(jeden('Zamknięty bufor')).toMatchObject({ klasa: 'TRWALY', znany: false })
  })

  it('wielkość liter i zapis bez polskich znaków: GUID JUZ, ENVELOPE ZAMKNIETY', () => {
    expect(jeden('GUID JUZ UZYTY').klasa).toBe('DUPLIKAT')
    expect(jeden('ENVELOPE ZAMKNIETY').klasa).toBe('BUFOR')
    expect(jeden('Envelope został wyslany').klasa).toBe('BUFOR')
  })
})

describe('kolejność wzorców: pierwszy pasujący wygrywa', () => {
  it('tabela zaczyna się od DUPLIKAT i BUFOR, kończy na PRZEJSCIOWY', () => {
    expect(WZORCE_BLEDOW_PP.map((w) => w.klasa)).toEqual(['DUPLIKAT', 'BUFOR', 'TRWALY', 'TRWALY', 'PRZEJSCIOWY'])
  })

  it('opis z GUID i buforem = DUPLIKAT', () => {
    expect(jeden('Bufor został wysłany, guid już użyty').klasa).toBe('DUPLIKAT')
  })

  it('autoryzacja albo urząd nadania z „spróbuj ponownie” = TRWALY, nie PRZEJSCIOWY', () => {
    expect(jeden('Błąd autoryzacji, spróbuj ponownie')).toMatchObject({ klasa: 'TRWALY', errorClass: 'UWIERZYTELNIENIE', znany: true })
    expect(jeden('Urząd nadania chwilowo niedostępny')).toMatchObject({ klasa: 'TRWALY', errorClass: 'KONFIGURACJA', znany: true })
  })

  it('logowanie przed konfiguracją: „hasło do umowy” = UWIERZYTELNIENIE', () => {
    expect(jeden('Nieprawidłowe hasło do umowy').errorClass).toBe('UWIERZYTELNIENIE')
  })

  it('warianty wzorców konta: brak uprawnień, hasl bez ogonka, numer umowy', () => {
    expect(jeden('Brak uprawnień do metody').errorClass).toBe('UWIERZYTELNIENIE')
    expect(jeden('Zle haslo').errorClass).toBe('UWIERZYTELNIENIE')
    expect(jeden('Nieprawidłowy numer umowy').errorClass).toBe('KONFIGURACJA')
  })

  it('PRZEJSCIOWY: timeout i przekroczony czas w dowolnej wielkości liter', () => {
    expect(jeden('TIMEOUT').klasa).toBe('PRZEJSCIOWY')
    expect(jeden('Przekroczono czas oczekiwania').klasa).toBe('PRZEJSCIOWY')
    expect(jeden('Serwer przeciazony').klasa).toBe('PRZEJSCIOWY')
  })

  it('errorClass tylko przy koncie i urzędzie: BUFOR, DUPLIKAT, PRZEJSCIOWY i opis nieznany bez pola', () => {
    for (const opis of [BUFOR, DUPLIKAT, PRZEJSCIOWY, NIEZNANY]) expect(jeden(opis)).not.toHaveProperty('errorClass')
  })
})

describe('lista błędów: najgorszy wygrywa', () => {
  const klasa = (...opisy: string[]) => klasyfikujBledy(opisy.map((o, i) => blad(o, i + 1)))?.klasa

  it('pusta lista = null', () => {
    expect(klasyfikujBledy([])).toBeNull()
  })

  it('DUPLIKAT przegrywa z każdą inną klasą, niezależnie od kolejności', () => {
    expect(klasa(DUPLIKAT, PRZEJSCIOWY)).toBe('PRZEJSCIOWY')
    expect(klasa(PRZEJSCIOWY, DUPLIKAT)).toBe('PRZEJSCIOWY')
    expect(klasa(DUPLIKAT, BUFOR)).toBe('BUFOR')
    expect(klasa(DUPLIKAT, LOGIN)).toBe('TRWALY')
  })

  it('same DUPLIKAT = DUPLIKAT', () => {
    expect(klasa(DUPLIKAT, DUPLIKAT)).toBe('DUPLIKAT')
  })

  it('BUFOR wygrywa z PRZEJSCIOWY, a opis nieznany z BUFOR', () => {
    expect(klasa(PRZEJSCIOWY, BUFOR)).toBe('BUFOR')
    expect(klasyfikujBledy([blad(BUFOR, 1), blad(NIEZNANY, 2)])).toMatchObject({ klasa: 'TRWALY', znany: false })
  })

  it('dwa TRWALY: zostaje pierwszy z listy (znany albo nieznany)', () => {
    expect(klasyfikujBledy([blad(LOGIN, 1), blad(NIEZNANY, 2)])).toMatchObject({ znany: true, errorClass: 'UWIERZYTELNIENIE', message: 'eNadawca odrzucił login albo hasło (kod 1)' })
    expect(klasyfikujBledy([blad(NIEZNANY, 2), blad(LOGIN, 1)])).toMatchObject({ znany: false, message: expect.stringContaining('(kod 2)') })
  })

  it('kod w komunikacie pochodzi z błędu, który wygrał', () => {
    expect(klasyfikujBledy([blad(PRZEJSCIOWY, 10), blad(BUFOR, 20)])?.message).toBe('bufor partii nie istnieje albo został już wysłany (kod 20)')
  })
})

describe('komunikat', () => {
  it('opis znany: tekst z tabeli i numer kodu, także 0 i ujemny; bez numeru bez nawiasu', () => {
    expect(jeden(PRZEJSCIOWY, 7).message).toBe('eNadawca chwilowo niedostępny (kod 7)')
    expect(jeden(PRZEJSCIOWY, 0).message).toBe('eNadawca chwilowo niedostępny (kod 0)')
    expect(jeden(PRZEJSCIOWY, -5).message).toBe('eNadawca chwilowo niedostępny (kod -5)')
    expect(jeden(PRZEJSCIOWY, null).message).toBe('eNadawca chwilowo niedostępny')
  })

  it('opis znany nie trafia do komunikatu', () => {
    expect(jeden('Usługa chwilowo niedostępna dla Jan Testowy', 3).message).not.toContain('Jan Testowy')
  })

  it('opis nieznany: stały tekst z kodem, bez treści opisu (może zawierać dane adresata)', () => {
    const w = jeden('Nieprawidłowy adres: Jan Testowy, ul. Fikcyjna 1, 00-001 Warszawa', 412)
    expect(w).toMatchObject({ klasa: 'TRWALY', znany: false })
    expect(w.message.startsWith('eNadawca odrzucił dane przesyłki (kod 412): odrzuconej przesyłki eNadawca nie zapisuje')).toBe(true)
    expect(w.message).toContain('podaj ten kod opiekunowi umowy w Poczcie Polskiej')
    for (const fragment of ['Jan Testowy', 'Fikcyjna', '00-001']) expect(w.message).not.toContain(fragment)
  })

  it('opis pusty: „, bez opisu” po kodzie albo od razu po tekście, gdy brak numeru', () => {
    expect(jeden('', 9).message.startsWith('eNadawca odrzucił dane przesyłki (kod 9), bez opisu: ')).toBe(true)
    expect(jeden('', null).message.startsWith('eNadawca odrzucił dane przesyłki, bez opisu: ')).toBe(true)
  })

  it('opis niepusty bez numeru: bez kodu i bez „bez opisu”', () => {
    expect(jeden(NIEZNANY, null).message.startsWith('eNadawca odrzucił dane przesyłki: ')).toBe(true)
  })
})

describe('jestNieZnaleziono: odczyt po GUID', () => {
  const nz = (opis: string, numer: number | null = null, numery?: ReadonlySet<number>) => jestNieZnaleziono({ numer, opis, guid: null }, numery)

  it('domyślny zbiór numerów jest pusty: decyduje tylko opis', () => {
    expect(NIE_ZNALEZIONO_PP_NUMERY.size).toBe(0)
    expect(nz('', 1501)).toBe(false)
    expect(nz('Inny błąd', 0)).toBe(false)
  })

  it('wszystkie warianty opisu, w dowolnej wielkości liter', () => {
    for (const opis of ['Nie znaleziono przesyłki', 'NIE ODNALEZIONO', 'Przesyłka nie istnieje', 'Brak przesyłki o podanym guid', 'brak przesylki', 'BRAK PRZESYŁKI']) expect([opis, nz(opis)]).toEqual([opis, true])
  })

  it('opisy bliskie, ale inne: „nieznaleziono”, „znaleziono”, „brak przesyłek”, pusty', () => {
    for (const opis of ['Nieznaleziono', 'Znaleziono przesyłkę', 'Brak przesyłek w buforze', 'Błąd odczytu', '']) expect([opis, nz(opis)]).toEqual([opis, false])
  })

  it('numer ze zbioru wystarcza bez opisu, także numer 0; numer spoza zbioru i brak numeru nie', () => {
    const numery = new Set([0, 1501])
    expect(nz('', 0, numery)).toBe(true)
    expect(nz('', 1501, numery)).toBe(true)
    expect(nz('', 1500, numery)).toBe(false)
    expect(nz('', null, numery)).toBe(false)
  })
})
