import { describe, expect, it } from 'vitest'
import { gabarytProfilu, miesciSieWLimicie, odczytajProfile, profilDlaModulu } from './profil-paczki'

describe('profil paczki z planu KOMP-9', () => {
  const profil = { id: 'mala', nazwa: '25×25×8 cm', lengthCm: 25, widthCm: 25, heightCm: 8, weightG: 600 }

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
})
