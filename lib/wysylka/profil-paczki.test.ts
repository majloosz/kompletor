import { describe, expect, it } from 'vitest'
import { gabarytProfilu, miesciSieWLimicie, odczytajProfile, profilDlaModulu, wagaProfiluG } from './profil-paczki'

describe('profil paczki z planu KOMP-9', () => {
  const profil = { id: 'mala', nazwa: '25×25×8 cm', lengthCm: 25, widthCm: 25, heightCm: 8, weightG: 600 }

  it('waży co najmniej tyle, ile znane produkty, a dzielnik 6000 stosuje tylko dla kuriera InPost przez BL', () => {
    expect(wagaProfiluG(profil, 26000, false)).toBe(26000)
    expect(wagaProfiluG(profil, 100, true)).toBe(600)
    const karton = odczytajProfile([{ ...profil, lengthCm: 60, widthCm: 40, heightCm: 50, wagaGabarytowa: true }])[0]!
    expect(wagaProfiluG(karton, 1000, false)).toBe(30000)
    expect(wagaProfiluG(karton, 1000, true)).toBe(20000)
    expect(wagaProfiluG(karton, 22001, true)).toBe(22001)
    expect(wagaProfiluG({ ...karton, heightCm: 51 }, 1000, true)).toBe(21000)
  })

  it('zachowuje wymiary i wcześniej ustawioną wagę', () => {
    expect(odczytajProfile([profil])).toEqual([profil])
  })

  it('odrzuca brak wagi, niepoprawne wymiary i zduplikowany identyfikator', () => {
    expect(odczytajProfile([{ ...profil, weightG: 0 }])).toEqual([])
    expect(odczytajProfile([{ ...profil, lengthCm: -1 }])).toEqual([])
    expect(odczytajProfile([profil, profil])).toEqual([])
  })

  it('starszy profil pasuje do trzech modułów, nowy może być ograniczony lub ukryty', () => {
    const shipx = 'inpost.shipx.zapis.v1'
    const allegro = 'allegro.wysylam.zapis.v1'
    expect(profilDlaModulu(profil, shipx)).toBe(true)
    expect(profilDlaModulu(profil, allegro)).toBe(true)
    expect(profilDlaModulu(profil, 'basecourier.zapis.v1')).toBe(true)
    const [base] = odczytajProfile([{ ...profil, operator: 'basecourier' }])
    expect(profilDlaModulu(base!, 'basecourier.v1')).toBe(true)
    expect(profilDlaModulu(base!, shipx)).toBe(false)
    expect(profilDlaModulu(profil, 'dpd.zapis.v1')).toBe(false)
    const [profilAllegro] = odczytajProfile([{ ...profil, operator: 'allegro' }])
    expect(profilDlaModulu(profilAllegro!, shipx)).toBe(false)
    expect(profilDlaModulu(profilAllegro!, allegro)).toBe(true)
    const [ukryty] = odczytajProfile([{ ...profil, operator: 'shipx', ukryty: true }])
    expect(profilDlaModulu(ukryty!, shipx)).toBe(false)
    expect(odczytajProfile([{ ...profil, operator: 'dpd' }])).toEqual([])
  })

  it('dobiera gabaryt kartonu dla BL Paczki, kuriera i paczkomatów', () => {
    expect(gabarytProfilu(profil, 'basecourier.zapis.v1', 'PACZKOMATY')).toBe('INPOST_A')
    expect(gabarytProfilu({ ...profil, heightCm: 12 }, 'basecourier.zapis.v1', 'PACZKOMATY')).toBe('INPOST_B')
    expect(gabarytProfilu({ ...profil, lengthCm: 70 }, 'basecourier.zapis.v1', 'PACZKOMATY')).toBeNull()
    expect(gabarytProfilu(profil, 'basecourier.zapis.v1', 'INPOST_KURIER')).toBe('INPOST_KURIER')
    expect(gabarytProfilu({ ...profil, lengthCm: 121 }, 'basecourier.zapis.v1', 'INPOST_KURIER')).toBeNull()
    expect(gabarytProfilu({ ...profil, lengthCm: 120, widthCm: 60, heightCm: 41 }, 'basecourier.zapis.v1', 'INPOST_KURIER')).toBeNull()
    expect(gabarytProfilu({ ...profil, lengthCm: 120, widthCm: 60, heightCm: 40 }, 'basecourier.zapis.v1', 'INPOST_KURIER')).toBe('INPOST_KURIER')
    expect(gabarytProfilu(profil, 'basecourier.zapis.v1', 'DPD_EMPIK')).toBeNull()
    expect(gabarytProfilu({ ...profil, operator: 'shipx' }, 'basecourier.zapis.v1', 'PACZKOMATY')).toBeNull()
    expect(gabarytProfilu(profil, 'inpost.shipx.zapis.v1', 'DPD')).toBeNull()
  })

  it('dopuszcza obrót, ale nie przycina boków do limitu', () => {
    expect(miesciSieWLimicie(profil, { length: 8, width: 25, height: 25 })).toBe(true)
    expect(miesciSieWLimicie(profil, { length: 24, width: 25, height: 8 })).toBe(false)
  })

  it.each(['inpost.shipx.zapis.v1', 'basecourier.zapis.v1'])('%s: karton na granicy gabarytu C mieści się także po obróceniu', (klucz) => {
    const graniczny = { ...profil, lengthCm: 64, widthCm: 38, heightCm: 41 }
    expect(gabarytProfilu(graniczny, klucz, 'PACZKOMATY')).toBe('INPOST_C')
    expect(gabarytProfilu({ ...graniczny, lengthCm: 38, widthCm: 41, heightCm: 64 }, klucz, 'PACZKOMATY')).toBe('INPOST_C')
  })

  it.each([
    ['długość', 65, 38, 41],
    ['szerokość', 64, 39, 41],
    ['wysokość', 64, 38, 42],
  ])('gabaryt C: %s większa o 1 cm wyklucza profil w obu modułach', (_bok, lengthCm, widthCm, heightCm) => {
    const zaDuzy = { ...profil, lengthCm, widthCm, heightCm }
    expect(gabarytProfilu(zaDuzy, 'inpost.shipx.zapis.v1', 'PACZKOMATY')).toBeNull()
    expect(gabarytProfilu(zaDuzy, 'basecourier.zapis.v1', 'PACZKOMATY')).toBeNull()
  })
})

it('zaokrągla wagę gabarytową w górę do pełnych kg i sortuje po objętości z paczkomatami na początku', () => {
  const karton = (id: string, nazwa: string, lengthCm: number, widthCm: number, heightCm: number) => ({ id, nazwa, lengthCm, widthCm, heightCm, wagaGabarytowa: true })
  const lista = odczytajProfile([
    karton('duzy', '45×35×15', 45, 35, 15),
    karton('c', 'Kart. paczkomat C', 64, 38, 31),
    karton('sredni', '45×25×8', 45, 25, 8),
    karton('a', 'Kart. paczkomat A', 64, 38, 8),
    karton('maly', '35×25×8', 35, 25, 8),
    karton('b', 'Kart. paczkomat B', 64, 38, 15),
  ])
  expect(lista.map(p => [p.id, p.weightG])).toEqual([['a', 5000], ['b', 10000], ['c', 19000], ['maly', 2000], ['sredni', 3000], ['duzy', 6000]])
  expect(odczytajProfile([{ ...lista[0], heightCm: 10 }])[0]?.weightG).toBe(7000)
  expect(odczytajProfile([karton('rowny', '40×25×8', 40, 25, 8)])[0]?.weightG).toBe(2000)
})

describe('granice wagi gabarytowej i limitów profilu (odczytajProfile)', () => {
  const karton = (lengthCm: number, widthCm: number, heightCm: number, extra: Record<string, unknown> = {}) =>
    ({ id: 'k', nazwa: 'Karton', lengthCm, widthCm, heightCm, wagaGabarytowa: true, ...extra })
  const waga = (p: Record<string, unknown>) => odczytajProfile([p])[0]?.weightG

  it.each([
    ['3999 cm³ (43×31×3)', 43, 31, 3, 1000],
    ['4000 cm³ (20×20×10)', 20, 20, 10, 1000],
    ['4001 cm³ (4001×1×1)', 4001, 1, 1, 2000],
    ['8000 cm³ (20×20×20)', 20, 20, 20, 2000],
    ['8001 cm³ (127×9×7)', 127, 9, 7, 3000],
  ])('%s: pełny kg co 4000 cm³, nadwyżka 1 cm³ daje kolejny kg', (_opis, l, w, h, oczekiwana) => {
    expect(waga(karton(l, w, h))).toBe(oczekiwana)
  })

  it('waga gabarytowa zastępuje wpisaną wagę profilu', () => {
    expect(waga(karton(20, 20, 10, { weightG: 600 }))).toBe(1000)
    expect(waga(karton(20, 20, 10, { weightG: 50_000 }))).toBe(1000)
  })

  it('waga gabarytowa dokładnie 100 kg przechodzi, 101 kg odrzuca cały odczyt profili', () => {
    expect(waga(karton(100, 100, 40))).toBe(100_000)
    expect(odczytajProfile([karton(57143, 7, 1)])).toEqual([])
    const zwykly = { id: 'zwykly', nazwa: 'Zwykły', lengthCm: 25, widthCm: 25, heightCm: 8, weightG: 600 }
    expect(odczytajProfile([zwykly, { ...karton(57143, 7, 1), id: 'za_ciezki' }])).toEqual([])
  })

  it('wpisana waga: 1 g i 100 000 g przechodzą, 0 g i 100 001 g nie', () => {
    const p = (weightG: number) => ({ id: 'p', nazwa: 'P', lengthCm: 10, widthCm: 10, heightCm: 10, weightG })
    expect(odczytajProfile([p(1)])[0]?.weightG).toBe(1)
    expect(odczytajProfile([p(99_999)])[0]?.weightG).toBe(99_999)
    expect(odczytajProfile([p(100_000)])[0]?.weightG).toBe(100_000)
    expect(odczytajProfile([p(100_001)])).toEqual([])
    expect(odczytajProfile([p(0)])).toEqual([])
  })

  it('wymiar profilu: do 100 000 włącznie (bez limitu 300 cm ręcznej paczki), 0 i 100 001 odrzucone', () => {
    const p = (lengthCm: number) => ({ id: 'p', nazwa: 'P', lengthCm, widthCm: 10, heightCm: 10, weightG: 1000 })
    expect(odczytajProfile([p(301)])[0]?.lengthCm).toBe(301)
    expect(odczytajProfile([p(100_000)])[0]?.lengthCm).toBe(100_000)
    expect(odczytajProfile([p(100_001)])).toEqual([])
    expect(odczytajProfile([p(0)])).toEqual([])
  })
})

describe('granice kuriera InPost przez BL Paczkę (gabarytProfilu)', () => {
  const bok = (lengthCm: number, widthCm: number, heightCm: number) => ({ id: 'k', nazwa: 'K', lengthCm, widthCm, heightCm, weightG: 1000 })

  it.each([
    ['suma 219 cm', 100, 100, 19, 'INPOST_KURIER'],
    ['suma 220 cm', 100, 100, 20, 'INPOST_KURIER'],
    ['suma 221 cm', 100, 100, 21, null],
    ['najdłuższy bok 119 cm', 119, 1, 1, 'INPOST_KURIER'],
    ['najdłuższy bok 120 cm na szerokości', 1, 120, 1, 'INPOST_KURIER'],
    ['najdłuższy bok 121 cm na wysokości', 1, 1, 121, null],
  ])('Base Courier: %s', (_opis, l, w, h, oczekiwany) => {
    expect(gabarytProfilu(bok(l, w, h), 'basecourier.zapis.v1', 'INPOST_KURIER')).toBe(oczekiwany)
  })

  it('ShipX nie stosuje limitów 120 cm i sumy 220 cm dla kuriera', () => {
    expect(gabarytProfilu(bok(121, 1, 1), 'inpost.shipx.zapis.v1', 'INPOST_KURIER')).toBe('INPOST_KURIER')
    expect(gabarytProfilu(bok(100, 100, 21), 'inpost.shipx.zapis.v1', 'INPOST_KURIER')).toBe('INPOST_KURIER')
  })
})
