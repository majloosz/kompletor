import { describe, expect, it } from 'vitest'
import {
  powodEtykietyPrzesylki,
  POWOD_BEZ_ETYKIETY,
  POWOD_BEZ_ETYKIETY_DODATKOWEJ,
  POWOD_BEZ_UPRAWNIENIA_ETYKIETY,
} from './masowo-progi'

describe('powodEtykietyPrzesylki', () => {
  const gotowa = { mozeMagazyn: true, wylaczone: null, stan: 'UTWORZONA', etykieta: true }

  it('brak uprawnienia blokuje nawet gotową etykietę i ma pierwszeństwo przed innymi powodami', () => {
    expect(powodEtykietyPrzesylki({ ...gotowa, mozeMagazyn: false })).toBe(POWOD_BEZ_UPRAWNIENIA_ETYKIETY)
    expect(powodEtykietyPrzesylki({ ...gotowa, mozeMagazyn: false, reczna: true, wylaczone: 'Nadawanie wyłączone' })).toBe(POWOD_BEZ_UPRAWNIENIA_ETYKIETY)
  })

  it('wyłączone konto blokuje także zapisaną etykietę i ma pierwszeństwo przed stanem przesyłki', () => {
    const wylaczone = 'Nadawanie wyłączone'
    expect(powodEtykietyPrzesylki({ ...gotowa, wylaczone })).toBe(wylaczone)
    expect(powodEtykietyPrzesylki({ ...gotowa, wylaczone, stan: 'ANULOWANA' })).toBe(wylaczone)
  })

  it.each(['TWORZENIE', 'NIEJEDNOZNACZNA', 'BLAD'])('stan %s blokuje etykietę nawet gdy plik jest zapisany', (stan) => {
    expect(powodEtykietyPrzesylki({ ...gotowa, stan })).toBe('Przesyłka nie jest utworzona u przewoźnika.')
    expect(powodEtykietyPrzesylki({ ...gotowa, stan, etykieta: false })).toBe('Przesyłka nie jest utworzona u przewoźnika.')
  })

  it('anulowana przesyłka z zachowaną etykietą ma osobny powód odmowy', () => {
    expect(powodEtykietyPrzesylki({ ...gotowa, stan: 'ANULOWANA' })).toBe('Przesyłka anulowana: etykieta nie nadaje się do nadania.')
  })

  it.each([
    { dodatkowa: false, powod: POWOD_BEZ_ETYKIETY },
    { dodatkowa: true, powod: POWOD_BEZ_ETYKIETY_DODATKOWEJ },
  ])('pobranie etykiety odblokowuje utworzoną przesyłkę (dodatkowa: $dodatkowa)', ({ dodatkowa, powod }) => {
    expect(powodEtykietyPrzesylki({ ...gotowa, dodatkowa, etykieta: false })).toBe(powod)
    expect(powodEtykietyPrzesylki({ ...gotowa, dodatkowa })).toBeNull()
  })
})
