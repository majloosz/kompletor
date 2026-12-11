import { describe, expect, it } from 'vitest'
import { miesciSieWLimicie, odczytajProfile } from './profil-paczki'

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

  it('dopuszcza obrót, ale nie przycina boków do limitu', () => {
    expect(miesciSieWLimicie(profil, { length: 8, width: 25, height: 25 })).toBe(true)
    expect(miesciSieWLimicie(profil, { length: 24, width: 25, height: 8 })).toBe(false)
  })
})
