// wspólny odczyt telefonu dla przewoźników (prefiks kraju dla Wysyłam z Allegro, 9 cyfr dla InPost ShipX).
import { describe, expect, it } from 'vitest'
import { KOD_PROBLEMU_TELEFONU, ocenaTelefonu, odczytajTelefon, problemTelefonu, telefonBezPrefiksu, telefonZPrefiksem, wymogTelefonu } from './telefon'

describe('telefonZPrefiksem', () => {
  it('numer polski w różnych zapisach → +48 i 9 cyfr', () => {
    for (const t of ['600 100 200', '600-100-200', '600100200', '+48600100200', '+48 600 100 200', '0048600100200', '0048 600-100-200', '48600100200', '(+48) 600.100.200', ' 600 100 200 '])
      expect(telefonZPrefiksem(t), t).toBe('+48600100200')
  })

  it('numer zagraniczny z „+” albo „00” zostaje ze swoim prefiksem', () => {
    expect(telefonZPrefiksem('+49 151 12345678')).toBe('+4915112345678')
    expect(telefonZPrefiksem('0049 151 12345678')).toBe('+4915112345678')
    expect(telefonZPrefiksem('+420 601 123 456')).toBe('+420601123456')
    expect(odczytajTelefon('+49 151 12345678')).toEqual({ prefiks: null, krajowyPL: null, miedzynarodowy: '+4915112345678' })
  })

  it('śmieci, pusty, za krótki, za długi, numer zagraniczny bez prefiksu = null (bez zgadywania)', () => {
    for (const t of ['', '   ', 'brak', 'tel. 600100200', '600 1OO 200', '60010020', '6001002001', '+48 600 100 20', '+48 600 100 2000', '0600100200', '015112345678', '4915112345678', '+0600100200', '+1234567', '+1234567890123456', '++48600100200', '600100200 wew. 12'])
      expect(telefonZPrefiksem(t), t).toBeNull()
    expect(telefonZPrefiksem(null)).toBeNull()
    expect(telefonZPrefiksem(undefined)).toBeNull()
  })

  it('numer polski: krajowy do ShipX', () => {
    expect(odczytajTelefon('+48 600 100 200')).toEqual({ prefiks: '48', krajowyPL: '600100200', miedzynarodowy: '+48600100200' })
    expect(odczytajTelefon('+48 060 010 020')).toBeNull()
  })

  it('+48 tylko dla kraju PL albo bez kraju; inny kraj bez prefiksu = null', () => {
    expect(odczytajTelefon('601123456', { krajDomyslny: 'CZ' })).toBeNull()
    expect(telefonZPrefiksem('601 123 456', { krajDomyslny: 'cz' })).toBeNull()
    expect(telefonZPrefiksem('48601123456', { krajDomyslny: 'DE' })).toBeNull()
    expect(telefonZPrefiksem('601123456', { krajDomyslny: 'PL' })).toBe('+48601123456')
    expect(telefonZPrefiksem('601123456', { krajDomyslny: ' pl ' })).toBe('+48601123456')
    expect(telefonZPrefiksem('601123456', { krajDomyslny: null })).toBe('+48601123456')
    expect(telefonZPrefiksem('601123456')).toBe('+48601123456')
    expect(telefonZPrefiksem('+420 601 123 456', { krajDomyslny: 'CZ' })).toBe('+420601123456')
    expect(telefonZPrefiksem('00420601123456', { krajDomyslny: 'CZ' })).toBe('+420601123456')
  })

  it('komunikat bez wartości numeru, z przykładem formatu', () => {
    const m = telefonBezPrefiksu('odbiorcy')
    expect(m).toContain('telefon odbiorcy')
    expect(m).toContain('+48')
  })
})

describe('telefon wymagany przed nadaniem', () => {
  const DOWOLNY = { format: 'DOWOLNY' } as const
  const PL = { format: 'PL' } as const

  it('sam prefiks kraju albo pusty = BRAK', () => {
    for (const t of ['+48', ' +48 ', '0048', '+', '', '   ', '+48 ', '(+48)'])
      expect(ocenaTelefonu(t, 'PL', DOWOLNY), t).toBe('BRAK')
    expect(ocenaTelefonu(null, 'PL', DOWOLNY)).toBe('BRAK')
    expect(ocenaTelefonu(undefined, null, PL)).toBe('BRAK')
  })

  it('9 cyfr, ze spacjami, myślnikami i prefiksem = OK', () => {
    for (const t of ['600100200', '600 100 200', '600-100-200', '+48 600-100-200', '0048600100200'])
      for (const w of [DOWOLNY, PL]) expect(ocenaTelefonu(t, 'PL', w), t).toBe('OK')
  })

  it('niepełny albo nieczytelny = ZLY', () => {
    for (const t of ['60010020', '+48 600 100 20', 'brak', '48', '0600100200'])
      expect(ocenaTelefonu(t, 'PL', DOWOLNY), t).toBe('ZLY')
  })

  it('zagraniczny: z „+” przechodzi tam, gdzie wolno; moduł polski = NIE_PL', () => {
    expect(ocenaTelefonu('+49 151 12345678', 'DE', DOWOLNY)).toBe('OK')
    expect(ocenaTelefonu('+49 151 12345678', 'PL', PL)).toBe('NIE_PL')
    // bez prefiksu przy kraju innym niż PL nie zgadujemy +48
    expect(ocenaTelefonu('601123456', 'CZ', DOWOLNY)).toBe('ZLY')
  })

  it('mapa wymagań: rodzina z klucza adaptera', () => {
    expect(wymogTelefonu('basecourier.zapis.v1')).toMatchObject({ format: 'DOWOLNY' })
    expect(wymogTelefonu('basecourier.v1')).toMatchObject({ format: 'DOWOLNY' })
    expect(wymogTelefonu('inpost.shipx.zapis.v1')).toMatchObject({ format: 'PL' })
    expect(wymogTelefonu('orlenpaczka.zapis.v1')).toMatchObject({ format: 'PL' })
    expect(wymogTelefonu('pocztapolska.enadawca.zapis.v1')).toMatchObject({ format: 'PL' })
    for (const k of ['dpd.services.zapis.v1', 'gls.ade.zapis.v1', 'allegro.wysylam.zapis.v1', null, undefined, '']) expect(wymogTelefonu(k), String(k)).toBeNull()
  })

  it('problem BLAD z nazwą usługi i drogą poprawy, bez numeru', () => {
    const p = problemTelefonu('basecourier.zapis.v1', 'Paczkomaty', { telefon: '+48', kraj: 'PL' })
    expect(p).toEqual({ kod: KOD_PROBLEMU_TELEFONU, poziom: 'BLAD', tekst: expect.stringContaining('Brak numeru telefonu klienta (wymagany dla Paczkomaty przez Base Courier)') })
    expect(p!.tekst).toContain('Popraw adres albo punkt odbioru przed nadaniem')
    const zly = problemTelefonu('inpost.shipx.zapis.v1', 'InPost kurier', { telefon: '511 22 3', kraj: 'PL' })
    expect(zly!.tekst).toMatch(/niepełny albo nieczytelny/)
    expect(zly!.tekst).not.toContain('511 22 3')
    expect(zly!.tekst).toContain('wymagany dla InPost kurier,')
    expect(problemTelefonu('orlenpaczka.zapis.v1', 'Orlen Paczka', { telefon: '+49 151 12345678', kraj: 'PL' })!.tekst).toMatch(/^Numer telefonu klienta nie jest polskim numerem.*Orlen Paczka go wymaga/)
    expect(problemTelefonu('basecourier.zapis.v1', 'Paczkomaty', { telefon: '600 100 200', kraj: 'PL' })).toBeNull()
    expect(problemTelefonu('dpd.services.zapis.v1', 'DPD', { telefon: '+48', kraj: 'PL' })).toBeNull()
    expect(problemTelefonu('basecourier.zapis.v1', 'Paczkomaty', null)).toBeNull()
  })

  it('DPD za granicą: podany telefon bez prefiksu kraju = BLAD z podpowiedzią (+49…); pusty i poprawny przechodzą; w kraju bez zmian', () => {
    const p = problemTelefonu('dpd.services.zapis.v1', 'DPD', { telefon: '170 9876 5432', kraj: 'de' })!
    expect(p).toMatchObject({ kod: KOD_PROBLEMU_TELEFONU, poziom: 'BLAD' })
    expect(p.tekst).toContain('z „+” i prefiksem kraju (np. +49')
    expect(p.tekst).not.toContain('9876')
    expect(problemTelefonu('dpd.services.zapis.v1', 'DPD', { telefon: '600100200', kraj: 'CZ' })).toMatchObject({ poziom: 'BLAD' })
    for (const telefon of [null, '', '+49', '+49 151 2345 6789', '0049 151 2345 6789', '+48 600 100 200']) expect(problemTelefonu('dpd.services.zapis.v1', 'DPD', { telefon, kraj: 'DE' })).toBeNull()
    for (const kraj of [null, '', 'PL', 'pl']) expect(problemTelefonu('dpd.services.zapis.v1', 'DPD', { telefon: '600 100 20', kraj })).toBeNull()
  })
})

// granice odczytu i oceny telefonu przed nadaniem (2026-12-21, tylko testy: dokumentują obecne działanie)
describe('granice telefonu przed nadaniem', () => {
  const DOWOLNY = { format: 'DOWOLNY' } as const
  const PL = { format: 'PL' } as const

  it('numer zagraniczny z „+”: 8 i 15 cyfr przechodzi, 7 i 16 nie', () => {
    expect(telefonZPrefiksem('+12345678')).toBe('+12345678')
    expect(telefonZPrefiksem('+123456789012345')).toBe('+123456789012345')
    expect(telefonZPrefiksem('+1234567')).toBeNull()
    expect(telefonZPrefiksem('+1234567890123456')).toBeNull()
  })

  it('numer zagraniczny z „00”: te same granice 8–15 cyfr, „0” po „00” odpada', () => {
    expect(telefonZPrefiksem('0012345678')).toBe('+12345678')
    expect(telefonZPrefiksem('00123456789012345')).toBe('+123456789012345')
    expect(telefonZPrefiksem('001234567')).toBeNull()
    expect(telefonZPrefiksem('001234567890123456')).toBeNull()
    expect(telefonZPrefiksem('000123456789')).toBeNull()
  })

  it('prefiks 48 zawsze oznacza numer polski: dokładnie 9 cyfr po nim, bez zagranicznej furtki', () => {
    expect(odczytajTelefon('+48 100 000 000')).toEqual({ prefiks: '48', krajowyPL: '100000000', miedzynarodowy: '+48100000000' })
    expect(odczytajTelefon('+48 999 999 999')).toEqual({ prefiks: '48', krajowyPL: '999999999', miedzynarodowy: '+48999999999' })
    // 10 i 12 cyfr z prefiksem 48 mieszczą się w 8–15, ale nie są czytane jako numer zagraniczny
    expect(odczytajTelefon('+4860010020')).toBeNull()
    expect(odczytajTelefon('+486001002000')).toBeNull()
    expect(odczytajTelefon('0048060010020')).toBeNull()
  })

  it('numer krajowy bez prefiksu: 9 cyfr od 1 do 9 na początku, „0” na początku odpada', () => {
    expect(telefonZPrefiksem('100000000')).toBe('+48100000000')
    expect(telefonZPrefiksem('999999999')).toBe('+48999999999')
    expect(telefonZPrefiksem('060010020')).toBeNull()
    expect(telefonZPrefiksem('48060010020')).toBeNull()
    expect(telefonZPrefiksem('4860010020')).toBeNull()
    expect(telefonZPrefiksem('486001002000')).toBeNull()
  })

  it('9 cyfr zaczynających się od 48 to numer krajowy, a 11 cyfr od 48 to ten sam numer z prefiksem', () => {
    expect(odczytajTelefon('486001002')).toEqual({ prefiks: '48', krajowyPL: '486001002', miedzynarodowy: '+48486001002' })
    expect(telefonZPrefiksem('48486001002')).toBe('+48486001002')
  })

  it('separatory: spacje (także tabulator i nowy wiersz), myślnik, nawias okrągły, kropka i ukośnik znikają; inne znaki dają null', () => {
    expect(telefonZPrefiksem('600\t100\n200')).toBe('+48600100200')
    expect(telefonZPrefiksem('600/100.200')).toBe('+48600100200')
    for (const t of ['600_100_200', '600,100,200', '[600]100200', '600+100200', '+48 600 100 200#'])
      expect(telefonZPrefiksem(t), t).toBeNull()
  })

  it('kraj domyślny: pusty i same spacje działają jak PL, kod trzyliterowy „POL” nie', () => {
    expect(telefonZPrefiksem('601123456', { krajDomyslny: '' })).toBe('+48601123456')
    expect(telefonZPrefiksem('601123456', { krajDomyslny: '   ' })).toBe('+48601123456')
    expect(telefonZPrefiksem('601123456', { krajDomyslny: 'POL' })).toBeNull()
    expect(telefonZPrefiksem('48601123456', { krajDomyslny: 'POL' })).toBeNull()
    // numer z „+” nie zależy od kraju
    expect(telefonZPrefiksem('+48 601 123 456', { krajDomyslny: 'POL' })).toBe('+48601123456')
  })

  it('BRAK albo ZLY: „+” lub „00” z najwyżej 3 cyframi to brak numeru, od 4 cyfr numer nieczytelny', () => {
    for (const t of ['+4', '+420', '00', '000', '00420', '+ 48', '+-'])
      expect(ocenaTelefonu(t, 'PL', DOWOLNY), t).toBe('BRAK')
    for (const t of ['+4201', '004201', '420', '++'])
      expect(ocenaTelefonu(t, 'PL', DOWOLNY), t).toBe('ZLY')
  })

  it('format PL: polski numer z „+48” przechodzi przy kraju innym niż PL; bez prefiksu przy innym kraju to ZLY, nie NIE_PL', () => {
    expect(ocenaTelefonu('+48 600 100 200', 'DE', PL)).toBe('OK')
    expect(ocenaTelefonu('600100200', 'DE', PL)).toBe('ZLY')
    expect(ocenaTelefonu('+420 601 123 456', 'CZ', PL)).toBe('NIE_PL')
    expect(ocenaTelefonu('+420 601 123 456', 'CZ', DOWOLNY)).toBe('OK')
    expect(ocenaTelefonu('+49 151 12345678', null, PL)).toBe('NIE_PL')
  })

  it('wymóg z klucza bez kropki i z pustym pierwszym członem', () => {
    expect(wymogTelefonu('inpost')).toMatchObject({ format: 'PL', modul: 'InPost' })
    expect(wymogTelefonu('basecourier')).toMatchObject({ format: 'DOWOLNY', modul: 'Base Courier' })
    expect(wymogTelefonu('.inpost.v1')).toBeNull()
    expect(wymogTelefonu('inpostx.shipx.v1')).toBeNull()
  })

  it('nazwa usługi w komunikacie: bez przewoźnika sama nazwa modułu, nazwa zawierająca moduł bez „przez”', () => {
    expect(problemTelefonu('basecourier.zapis.v1', '', { telefon: null, kraj: 'PL' })!.tekst).toContain('(wymagany dla Base Courier)')
    expect(problemTelefonu('inpost.shipx.zapis.v1', 'inpost Paczkomaty', { telefon: '', kraj: 'PL' })!.tekst).toContain('(wymagany dla inpost Paczkomaty)')
    expect(problemTelefonu('pocztapolska.enadawca.zapis.v1', 'Pocztex', { telefon: '600 100 20', kraj: 'PL' })!.tekst).toContain('wymagany dla Pocztex przez Poczta Polska,')
    expect(problemTelefonu('orlenpaczka.zapis.v1', 'Orlen Paczka', { telefon: '+49 151 12345678', kraj: null })!.tekst).toMatch(/^Numer telefonu klienta nie jest polskim numerem/)
  })

  it('moduł z wymogiem i odbiorca za granicą: bez cichego +48, numer z prefiksem przechodzi', () => {
    const zly = problemTelefonu('basecourier.zapis.v1', 'Kurier', { telefon: '601123456', kraj: 'CZ' })
    expect(zly).toMatchObject({ kod: KOD_PROBLEMU_TELEFONU, poziom: 'BLAD' })
    expect(zly!.tekst).toMatch(/niepełny albo nieczytelny/)
    expect(zly!.tekst).not.toContain('601123456')
    expect(problemTelefonu('basecourier.zapis.v1', 'Kurier', { telefon: '+420 601 123 456', kraj: 'CZ' })).toBeNull()
    expect(problemTelefonu('inpost.shipx.zapis.v1', 'InPost kurier', { telefon: '+48 600 100 200', kraj: 'DE' })).toBeNull()
  })

  it('DPD za granicą: klucz bez kropki, kraj ze spacjami i małymi literami; granica BRAK/ZLY decyduje o błędzie', () => {
    expect(problemTelefonu('dpd', 'DPD', { telefon: '600100200', kraj: 'DE' })).toMatchObject({ kod: KOD_PROBLEMU_TELEFONU, poziom: 'BLAD' })
    expect(problemTelefonu('dpd.services.zapis.v1', 'DPD', { telefon: '600100200', kraj: ' de ' })).toMatchObject({ poziom: 'BLAD' })
    // sam „+” z 1–3 cyframi to brak numeru: bez numeru DPD nadaje
    expect(problemTelefonu('dpd.services.zapis.v1', 'DPD', { telefon: '+4', kraj: 'DE' })).toBeNull()
    expect(problemTelefonu('dpd.services.zapis.v1', 'DPD', { telefon: '+420', kraj: 'CZ' })).toBeNull()
    expect(problemTelefonu('dpd.services.zapis.v1', 'DPD', { telefon: '+4201', kraj: 'CZ' })).toMatchObject({ poziom: 'BLAD' })
    // kraj z samych spacji = PL, inna rodzina modułu = bez reguły DPD
    expect(problemTelefonu('dpd.services.zapis.v1', 'DPD', { telefon: '600 100 20', kraj: '   ' })).toBeNull()
    expect(problemTelefonu('dpdx.v1', 'DPD', { telefon: '600100200', kraj: 'DE' })).toBeNull()
  })
})
