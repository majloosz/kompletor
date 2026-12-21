// Granice kodów zwrotnych Orlen Paczki (`lib/adaptery/orlenpaczka-kody.ts`): odczyt pola `Err` (`kodLiczbowy`) i wynik
// kodu dla nadania, anulowania i odczytu (`wynikKodu`). Bez bazy i bez sieci. Tabela kodów i rodzaj wyniku dla
// wybranych kodów są już w `orlenpaczka.test.ts`; tu progi zapisu, sąsiedzi znanych kodów i treść komunikatów.
import { describe, expect, it } from 'vitest'
import { KODY_ORLEN, kodLiczbowy, wynikKodu, type KlasaKodu, type OperacjaOrlen } from './orlenpaczka-kody'

const OPERACJE: readonly OperacjaOrlen[] = ['nadanie', 'anulowanie', 'odczyt']
const BEZ_PONOWIENIA = 'nie wiadomo, czy paczka powstała: nie twórz jej drugi raz, kliknij „Sprawdź u przewoźnika”'
const kodyKlasy = (klasa: KlasaKodu) => Object.entries(KODY_ORLEN).filter(([, d]) => d.klasa === klasa).map(([k]) => Number(k)).sort((a, b) => a - b)

describe('kodLiczbowy: odczyt pola Err', () => {
  it('brak pola, pusty tekst i same spacje = nieczytelny', () => {
    expect(kodLiczbowy(null)).toBeNull()
    expect(kodLiczbowy(undefined)).toBeNull()
    expect(kodLiczbowy('')).toBeNull()
    expect(kodLiczbowy('   ')).toBeNull()
  })

  it('zera wiodące: „0”, „000” i „006” dają 0 i 6', () => {
    expect(kodLiczbowy('0')).toBe(0)
    expect(kodLiczbowy('000')).toBe(0)
    expect(kodLiczbowy('006')).toBe(6)
    expect(kodLiczbowy('00211')).toBe(211)
  })

  it('najwyżej 5 cyfr: 99999 czytelny, 6 cyfr (także z zerami na początku) nieczytelny', () => {
    expect(kodLiczbowy('99999')).toBe(99999)
    expect(kodLiczbowy('1084')).toBe(1084)
    expect(kodLiczbowy('100000')).toBeNull()
    expect(kodLiczbowy('000006')).toBeNull()
  })

  it('białe znaki na brzegach (spacja, tabulator, nowa linia, twarda spacja) są pomijane', () => {
    expect(kodLiczbowy(' 211 ')).toBe(211)
    expect(kodLiczbowy('\t300\n')).toBe(300)
    expect(kodLiczbowy('\r\n006\r\n')).toBe(6)
    expect(kodLiczbowy('\u00a0999\u00a0')).toBe(999)
  })

  it('spacja w środku, znak, kropka, wykładnik i zapis szesnastkowy = nieczytelny', () => {
    for (const v of ['2 11', '-1', '+1', '-0', '1.0', '6,0', '1e3', '0x1F', '006a', 'Err', '٢١١', '２１１']) {
      expect(kodLiczbowy(v), JSON.stringify(v)).toBeNull()
    }
  })

  it('każdy kod z tabeli wraca z zapisu trzycyfrowego z zerami (jak „006”) i bez zer', () => {
    for (const kod of Object.keys(KODY_ORLEN).map(Number)) {
      expect(kodLiczbowy(String(kod).padStart(3, '0'))).toBe(kod)
      expect(kodLiczbowy(String(kod))).toBe(kod)
    }
  })
})

describe('tabela kodów: niezmienniki klas', () => {
  it('klucze to liczby całkowite od 0 do 99999, czyli każdy kod da się odczytać z pola Err', () => {
    for (const k of Object.keys(KODY_ORLEN)) {
      const n = Number(k)
      expect(Number.isInteger(n) && n >= 0 && n <= 99999, k).toBe(true)
    }
  })

  it('OK tylko kod 0, ostrzeżenia tylko 6, 7 i 8', () => {
    expect(kodyKlasy('OK')).toEqual([0])
    expect(kodyKlasy('OSTRZEZENIE')).toEqual([6, 7, 8])
  })

  it('przejściowe tylko 211 (dane trasy) i 999 (uprawnienia chwilowo niepotwierdzone)', () => {
    expect(kodyKlasy('PRZEJSCIOWY')).toEqual([211, 999])
  })

  it('niepewne (błąd Orlenu w trakcie wykonania) tylko 300, 330, 336 i 901', () => {
    expect(kodyKlasy('NIEPEWNY')).toEqual([300, 330, 336, 901])
  })

  it('opisy niepuste, bez kropki na końcu i bez długiej kreski', () => {
    for (const [kod, d] of Object.entries(KODY_ORLEN)) {
      expect(d.opis.trim(), kod).toBe(d.opis)
      expect(d.opis.length, kod).toBeGreaterThan(3)
      expect(d.opis.endsWith('.'), kod).toBe(false)
      expect(d.opis, kod).not.toContain('—')
    }
  })
})

describe('wynikKodu: kody OK i ostrzeżenia', () => {
  it.each(OPERACJE)('kod 0 przy %s: OK bez ostrzeżenia', (op) => {
    expect(wynikKodu(0, op)).toEqual({ kind: 'OK', ostrzezenie: null })
  })

  it('kody 6, 7 i 8: OK z opisem jako ostrzeżeniem przy każdej operacji', () => {
    for (const kod of [6, 7, 8]) {
      for (const op of OPERACJE) expect(wynikKodu(kod, op)).toEqual({ kind: 'OK', ostrzezenie: KODY_ORLEN[kod]!.opis })
    }
    expect(wynikKodu(6, 'nadanie')).toMatchObject({ ostrzezenie: expect.stringContaining('punktu odbioru') })
    expect(wynikKodu(7, 'nadanie')).toMatchObject({ ostrzezenie: expect.stringContaining('punktu zwrotu') })
  })

  it('sąsiedzi kodów OK (1, 5, 9) to kody nieznane, nie ostrzeżenia', () => {
    for (const kod of [1, 5, 9]) {
      expect(wynikKodu(kod, 'nadanie').kind, `kod ${kod}`).toBe('NIEJEDNOZNACZNY')
      expect(wynikKodu(kod, 'odczyt').kind, `kod ${kod}`).toBe('TRWALY')
    }
  })
})

describe('wynikKodu: „paczka była już anulowana” (201)', () => {
  it('przy anulowaniu OK z ostrzeżeniem (powtórka anulowania jest bezpieczna)', () => {
    expect(wynikKodu(201, 'anulowanie')).toEqual({ kind: 'OK', ostrzezenie: 'paczka była już anulowana' })
  })

  it('przy nadaniu i odczycie trwały błąd z kodem w komunikacie', () => {
    for (const op of ['nadanie', 'odczyt'] as const) {
      expect(wynikKodu(201, op)).toEqual({ kind: 'TRWALY', message: 'Orlen Paczka (kod 201): paczka była już anulowana' })
    }
  })

  it('sąsiedni 202 („nie można już anulować”) zostaje trwały także przy anulowaniu', () => {
    expect(wynikKodu(202, 'anulowanie')).toEqual({ kind: 'TRWALY', message: 'Orlen Paczka (kod 202): paczki nie można już anulować' })
  })
})

describe('wynikKodu: błąd Orlenu w trakcie wykonania', () => {
  it.each([300, 330, 336, 901])('kod %i przy nadaniu: NIEJEDNOZNACZNY z prośbą o „Sprawdź u przewoźnika”', (kod) => {
    const w = wynikKodu(kod, 'nadanie')
    expect(w.kind).toBe('NIEJEDNOZNACZNY')
    if (w.kind === 'OK') return
    expect(w.message.startsWith(`Orlen Paczka (kod ${kod}): ${KODY_ORLEN[kod]!.opis}; `)).toBe(true)
    expect(w.message).toContain(BEZ_PONOWIENIA)
  })

  it.each([300, 330, 336, 901])('kod %i przy anulowaniu i odczycie: PRZEJSCIOWY, bez prośby o sprawdzenie', (kod) => {
    for (const op of ['anulowanie', 'odczyt'] as const) {
      expect(wynikKodu(kod, op)).toEqual({ kind: 'PRZEJSCIOWY', message: `Orlen Paczka (kod ${kod}): ${KODY_ORLEN[kod]!.opis}` })
    }
  })

  it('kody przejściowe 211 i 999 dają PRZEJSCIOWY przy każdej operacji, także przy nadaniu (odmowa przed wykonaniem)', () => {
    for (const kod of [211, 999]) {
      for (const op of OPERACJE) {
        expect(wynikKodu(kod, op)).toEqual({ kind: 'PRZEJSCIOWY', message: `Orlen Paczka (kod ${kod}): ${KODY_ORLEN[kod]!.opis}` })
      }
    }
  })

  it('sąsiedzi kodów przejściowych (210, 998, 1000) nie są przejściowi', () => {
    expect(wynikKodu(210, 'odczyt').kind).toBe('TRWALY')
    expect(wynikKodu(998, 'odczyt').kind).toBe('TRWALY')
    expect(wynikKodu(1000, 'odczyt').kind).toBe('TRWALY')
    expect(wynikKodu(998, 'nadanie').kind).toBe('NIEJEDNOZNACZNY')
  })
})

describe('wynikKodu: kody trwałe i nieznane', () => {
  it('kod trwały: ten sam wynik i komunikat przy każdej operacji', () => {
    for (const kod of [100, 104, 141, 213, 1084]) {
      for (const op of OPERACJE) {
        expect(wynikKodu(kod, op)).toEqual({ kind: 'TRWALY', message: `Orlen Paczka (kod ${kod}): ${KODY_ORLEN[kod]!.opis}` })
      }
    }
  })

  it('200 i 401 mają ten sam opis (zły PartnerID albo PartnerKey), komunikat różni się kodem', () => {
    expect(wynikKodu(200, 'odczyt')).toEqual({ kind: 'TRWALY', message: 'Orlen Paczka (kod 200): zły PartnerID albo PartnerKey' })
    expect(wynikKodu(401, 'odczyt')).toEqual({ kind: 'TRWALY', message: 'Orlen Paczka (kod 401): zły PartnerID albo PartnerKey' })
  })

  it('kod spoza tabeli przy nadaniu: NIEJEDNOZNACZNY z prośbą o sprawdzenie, bez opisu kodu', () => {
    for (const kod of [102, 1085, 99999]) {
      const w = wynikKodu(kod, 'nadanie')
      expect(w.kind).toBe('NIEJEDNOZNACZNY')
      if (w.kind === 'OK') continue
      expect(w.message.startsWith(`Orlen Paczka: nieznany kod ${kod}; `)).toBe(true)
      expect(w.message).toContain(BEZ_PONOWIENIA)
    }
  })

  it('kod spoza tabeli przy anulowaniu i odczycie: TRWALY z samym numerem kodu', () => {
    for (const kod of [102, 1085, 99999]) {
      for (const op of ['anulowanie', 'odczyt'] as const) {
        expect(wynikKodu(kod, op)).toEqual({ kind: 'TRWALY', message: `Orlen Paczka: nieznany kod ${kod}` })
      }
    }
  })

  it('zastępczy kod -1 (nieczytelne Err na liście nadanych paczek) to kod nieznany', () => {
    expect(wynikKodu(-1, 'odczyt')).toEqual({ kind: 'TRWALY', message: 'Orlen Paczka: nieznany kod -1' })
  })

  it('każdy kod tabeli przy każdej operacji: wynik OK bez komunikatu albo komunikat z numerem kodu i opisem', () => {
    for (const [k, d] of Object.entries(KODY_ORLEN)) {
      for (const op of OPERACJE) {
        const w = wynikKodu(Number(k), op)
        if (w.kind === 'OK') {
          expect('message' in w, `${k} ${op}`).toBe(false)
          continue
        }
        expect(w.message.startsWith(`Orlen Paczka (kod ${k}): ${d.opis}`), `${k} ${op}`).toBe(true)
        expect(w.message, `${k} ${op}`).not.toContain('—')
      }
    }
  })
})
