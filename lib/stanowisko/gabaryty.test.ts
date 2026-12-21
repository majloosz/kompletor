// Granice podpowiedzi gabarytu na stanowisku (`ocenaGabarytu`, `literaZWymiarow`): zapas 1 cm na karton,
// wypełnienie 80% skrytki, 50% albo stos przy kilku sztukach, krótsze skrytki Orlen Paczki, ścieżka z liczby
// rzeczy (do 3 → A, do 8 → B, waga co 250 g) i pierwszeństwo reguł. Tylko czyste funkcje, bez bazy.
// Skrytki InPost/Allegro (po posortowaniu boków): A 8×38×64, B 19×38×64, C 38×41×64; Orlen: to samo, ale 60 cm.
import { describe, expect, it } from 'vitest'
import { ocenaGabarytu, podpowiedzGabarytu, type PozycjaGabarytu } from './gabaryty'

type Wymiary = readonly [number, number, number]
const szt = (ilosc: number, wymiaryCm?: Wymiary | null): PozycjaGabarytu => ({ ilosc, jednostka: 'szt', wymiaryCm })
const gramy = (ilosc: number, wymiaryCm?: Wymiary | null): PozycjaGabarytu => ({ ilosc, jednostka: 'g', wymiaryCm })

describe('podpowiedź gabarytu z liczby rzeczy (pozycja bez wymiarów)', () => {
  it('3 → A, 4 → B, 8 → B, 9 → C; pusta paczka → A', () => {
    expect(podpowiedzGabarytu('PACZKOMATY', [])).toBe('INPOST_A')
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(3)])).toBe('INPOST_A')
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(4)])).toBe('INPOST_B')
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(8)])).toBe('INPOST_B')
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(9)])).toBe('INPOST_C')
    expect(podpowiedzGabarytu('ALLEGRO', [szt(3)])).toBe('ALLEGRO_A')
    expect(podpowiedzGabarytu('ALLEGRO', [szt(4)])).toBe('ALLEGRO_B')
    expect(podpowiedzGabarytu('ALLEGRO', [szt(9)])).toBe('ALLEGRO_C')
  })

  it('towar na wagę liczony w górę co 250 g: 750 g → 3, 751 g → 4, 2000 g → 8, 2001 g → 9', () => {
    expect(podpowiedzGabarytu('PACZKOMATY', [gramy(750)])).toBe('INPOST_A')
    expect(podpowiedzGabarytu('PACZKOMATY', [gramy(751)])).toBe('INPOST_B')
    expect(podpowiedzGabarytu('PACZKOMATY', [gramy(2000)])).toBe('INPOST_B')
    expect(podpowiedzGabarytu('PACZKOMATY', [gramy(2001)])).toBe('INPOST_C')
    // sztuki i gramy się sumują: 3 szt. + 1 g = 4 rzeczy; 0 g nie dolicza rzeczy
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(3), gramy(1)])).toBe('INPOST_B')
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(3), gramy(0)])).toBe('INPOST_A')
  })

  it('Orlen Paczka: A/B/C z liczby rzeczy to S/M/L', () => {
    expect(podpowiedzGabarytu('ORLEN_PACZKA', [szt(3)])).toBe('ORLEN_S')
    expect(podpowiedzGabarytu('ORLEN_PACZKA', [szt(4)])).toBe('ORLEN_M')
    expect(podpowiedzGabarytu('ORLEN_PACZKA', [szt(9)])).toBe('ORLEN_L')
  })
})

describe('zapas 1 cm na karton przy każdym boku skrytki', () => {
  it('najkrótszy bok: 7 cm mieści się w A (8 cm), 8 cm już nie', () => {
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [7, 10, 10])])).toBe('INPOST_A')
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [8, 10, 10])])).toBe('INPOST_B')
  })

  it('środkowy bok: 37 cm mieści się w A; 38 cm nie mieści się ani w A, ani w B (38 cm), dopiero w C (41 cm)', () => {
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [5, 37, 40])])).toBe('INPOST_A')
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [5, 38, 40])])).toBe('INPOST_C')
  })

  it('najdłuższy bok: 63 cm mieści się w A; 64 cm (długość skrytki) nie mieści się nigdzie: brak podpowiedzi i ostrzeżenie', () => {
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [5, 10, 63])])).toBe('INPOST_A')
    const o = ocenaGabarytu('PACZKOMATY', [szt(1, [10, 64, 5])])
    expect(o.gabaryt).toBeNull()
    // wymiary produktu po posortowaniu, skrytka C w kolejności z definicji
    expect(o.ostrzezenie).toContain('Produkt 5 × 10 × 64 cm')
    expect(o.ostrzezenie).toContain('największej skrytce 41 × 38 × 64 cm')
  })

  it('skrytka C: najkrótszy bok 37 cm i środkowy 40 cm mieszczą się; 38 cm albo 41 cm już nie (bez podpowiedzi)', () => {
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [37, 40, 50])])).toBe('INPOST_C')
    const grubsza = ocenaGabarytu('PACZKOMATY', [szt(1, [38, 40, 50])])
    expect(grubsza).toEqual({ gabaryt: null, ostrzezenie: expect.stringContaining('Produkt 38 × 40 × 50 cm') })
    const szersza = ocenaGabarytu('PACZKOMATY', [szt(1, [37, 41, 50])])
    expect(szersza).toEqual({ gabaryt: null, ostrzezenie: expect.stringContaining('Produkt 37 × 41 × 50 cm') })
  })

  it('Orlen Paczka ma skrytki 60 cm: 59 cm → S, 60 cm bez podpowiedzi; ten sam towar u InPost i Allegro to A', () => {
    expect(podpowiedzGabarytu('ORLEN_PACZKA', [szt(1, [5, 10, 59])])).toBe('ORLEN_S')
    expect(ocenaGabarytu('ORLEN_PACZKA', [szt(1, [2.5, 10, 60])])).toEqual({
      gabaryt: null,
      ostrzezenie: 'Produkt 2,5 × 10 × 60 cm (z kartonem) nie mieści się w największej skrytce 41 × 38 × 60 cm: brak podpowiedzi gabarytu, sprawdź wymiary na karcie albo wyślij kurierem.',
    })
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [5, 10, 60])])).toBe('INPOST_A')
    expect(podpowiedzGabarytu('ALLEGRO', [szt(1, [5, 10, 60])])).toBe('ALLEGRO_A')
  })

  it('kilka za dużych sztuk: ostrzeżenie podaje pierwszą', () => {
    const o = ocenaGabarytu('ORLEN_PACZKA', [szt(1, [5, 10, 61]), szt(1, [3, 3, 62])])
    expect(o.gabaryt).toBeNull()
    expect(o.ostrzezenie).toContain('Produkt 5 × 10 × 61 cm')
    expect(o.ostrzezenie).not.toContain('3 × 3 × 62')
  })
})

describe('wypełnienie skrytki', () => {
  it('jedna sztuka do 80% objętości: A 7×37×60 = 15 540 cm³ (próg 15 564,8) → A, 7×37×61 = 15 799 cm³ → B', () => {
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [7, 37, 60])])).toBe('INPOST_A')
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [7, 37, 61])])).toBe('INPOST_B')
  })

  it('B: 18×37×55 = 36 630 cm³ (próg 36 966,4) → B, 18×37×56 = 37 296 cm³ → C', () => {
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [18, 37, 55])])).toBe('INPOST_B')
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [18, 37, 56])])).toBe('INPOST_C')
  })

  it('ponad 80% C, ale sztuka się mieści: C bez ostrzeżenia', () => {
    // 37×40×53 = 78 440 cm³ ≤ 79 769,6; 37×40×54 = 79 920 cm³ > 79 769,6
    expect(ocenaGabarytu('PACZKOMATY', [szt(1, [37, 40, 53])])).toEqual({ gabaryt: 'INPOST_C', ostrzezenie: null })
    expect(ocenaGabarytu('PACZKOMATY', [szt(1, [37, 40, 54])])).toEqual({ gabaryt: 'INPOST_C', ostrzezenie: null })
  })

  it('kilka sztuk bez stosu: objętość dokładnie 50% A (9 728 cm³) → A, o 1 cm³ więcej → B', () => {
    // stos 4 + 4 cm + karton = 9 cm > 8 cm, więc decyduje połowa objętości: 4 736 + 4 992 = 9 728 cm³
    const dwie = [szt(1, [4, 32, 37]), szt(1, [4, 24, 52])]
    expect(podpowiedzGabarytu('PACZKOMATY', dwie)).toBe('INPOST_A')
    expect(podpowiedzGabarytu('PACZKOMATY', [...dwie, szt(1, [1, 1, 1])])).toBe('INPOST_B')
  })

  it('kilka sztuk ponad 50%: stos 7 cm + karton = 8 cm mieści się w A, stos 8 cm już nie', () => {
    // 8 640 + 1 800 = 10 440 cm³ (ponad 50%, poniżej 80% A)
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [4, 36, 60]), szt(1, [3, 20, 30])])).toBe('INPOST_A')
    // 8 640 + 2 400 = 11 040 cm³, stos 8 cm
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [4, 36, 60]), szt(1, [4, 20, 30])])).toBe('INPOST_B')
    // stos liczy też sztuki tej samej pozycji: 2 × 3,5 cm = 7 cm → A (12 600 cm³), 2 × 4 cm = 8 cm → B (14 400 cm³, poniżej 80%)
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(2, [3.5, 30, 60])])).toBe('INPOST_A')
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(2, [4, 30, 60])])).toBe('INPOST_B')
  })
})

describe('wymiary niepełne lub błędne: podpowiedź z liczby rzeczy', () => {
  it('bok 0, ujemny, NaN albo nieskończony: jak brak wymiarów (5 rzeczy → B zamiast A z wymiarów)', () => {
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(5, [30, 20, 2])])).toBe('INPOST_A')
    for (const zle of [[30, 20, 0], [30, -20, 2], [30, Number.NaN, 2], [30, Number.POSITIVE_INFINITY, 2]] as const) {
      expect(ocenaGabarytu('PACZKOMATY', [szt(5, zle)])).toEqual({ gabaryt: 'INPOST_B', ostrzezenie: null })
    }
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(5, null)])).toBe('INPOST_B')
  })

  it('pozycja na wagę z wymiarami wyłącza podpowiedź z wymiarów całej paczki', () => {
    // 1 szt. + 1000 g (1 + 4 = 5 rzeczy) → B, choć sama koperta to A
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(1, [30, 20, 2]), gramy(1000, [5, 5, 5])])).toBe('INPOST_B')
  })

  it('niezebrana pozycja (0 szt.) nie wyłącza wymiarów, nawet z błędnymi albo za dużymi wymiarami', () => {
    expect(podpowiedzGabarytu('PACZKOMATY', [szt(5, [30, 20, 2]), szt(0, [0, 0, 0])])).toBe('INPOST_A')
    expect(ocenaGabarytu('PACZKOMATY', [szt(5, [30, 20, 2]), szt(0, [70, 20, 10])])).toEqual({ gabaryt: 'INPOST_A', ostrzezenie: null })
  })

  it('pierwszeństwo: brak wymiarów jednej pozycji wyłącza ostrzeżenie o za dużej sztuce innej (stan obecny)', () => {
    // 70 cm nie mieści się w żadnej skrytce, ale druga pozycja bez wymiarów → 2 rzeczy → A, bez ostrzeżenia
    expect(ocenaGabarytu('PACZKOMATY', [szt(1, [70, 20, 10]), szt(1)])).toEqual({ gabaryt: 'INPOST_A', ostrzezenie: null })
    expect(ocenaGabarytu('PACZKOMATY', [szt(1), szt(1, [70, 20, 10])])).toEqual({ gabaryt: 'INPOST_A', ostrzezenie: null })
  })
})

describe('przewoźnik', () => {
  it('jeden gabaryt przewoźnika ma pierwszeństwo przed wymiarami i ostrzeżeniem', () => {
    const zaDuza = [szt(1, [5, 10, 64])]
    expect(ocenaGabarytu('INPOST_KURIER', zaDuza)).toEqual({ gabaryt: 'INPOST_KURIER', ostrzezenie: null })
    expect(ocenaGabarytu('DPD_EMPIK', zaDuza)).toEqual({ gabaryt: 'DPD', ostrzezenie: null })
    expect(ocenaGabarytu('GLS', zaDuza)).toEqual({ gabaryt: 'GLS', ostrzezenie: null })
    expect(ocenaGabarytu('DHL', zaDuza)).toEqual({ gabaryt: 'DHL', ostrzezenie: null })
    expect(ocenaGabarytu('POCZTA_POLSKA', zaDuza)).toEqual({ gabaryt: 'POCZTA_POLSKA', ostrzezenie: null })
    expect(ocenaGabarytu('OSOBISTY', zaDuza)).toEqual({ gabaryt: 'OSOBISTY', ostrzezenie: null })
  })

  it('nieustalony przewoźnik: skrytki InPost i pierwszy pasujący gabaryt z listy (InPost przed Allegro)', () => {
    expect(podpowiedzGabarytu(null, [szt(1, [8, 10, 10])])).toBe('INPOST_B')
    expect(podpowiedzGabarytu(undefined, [szt(9)])).toBe('INPOST_C')
    const o = ocenaGabarytu(null, [szt(1, [5, 10, 64])])
    expect(o.gabaryt).toBeNull()
    expect(o.ostrzezenie).toContain('największej skrytce 41 × 38 × 64 cm')
  })
})
