import { describe, expect, it } from 'vitest'
import type { Carrier, OrderStatus } from '@prisma/client'
import { wybierzStatusFirmy, type StatusFirmyT } from '../panel/statusy'
import { czekaWZk, STATUS_BLAD, STATUS_GENEROWANIE_DOKUMENTU, STATUS_ZK } from '../rdzen/statusy'
import { celRealizacji, nadanieCzeka, type FaktyNadaniaZk } from './statusy-obiegu'

const def = (key: string, baseStatus: OrderStatus, sortOrder: number, carriers: Carrier[] = []): StatusFirmyT =>
  ({ key, name: key, color: 'szary', sortOrder, baseStatus, carriers, active: true })

// kolejność jak w układzie statusów: błąd i ZK przed zwykłymi, żeby sprawdzić, że nigdy nie są domyślne
const defs = [
  def(STATUS_ZK, 'DO_REALIZACJI', 1),
  def(STATUS_BLAD, 'DO_REALIZACJI', 2),
  def('DO_REALIZACJI_DPD', 'DO_REALIZACJI', 3, ['DPD', 'DPD_EMPIK']),
  def('DO_REALIZACJI_INPOST', 'DO_REALIZACJI', 4, ['PACZKOMATY', 'INPOST_KURIER']),
  def('DO_REALIZACJI_POZOSTALE', 'DO_REALIZACJI', 5),
  def(STATUS_GENEROWANIE_DOKUMENTU, 'SPAKOWANE', 6),
  def('SPAKOWANE', 'SPAKOWANE', 7),
]

describe('workflow ZK, krok 1: rezerwacja → realizacja u kuriera albo Błąd', () => {
  it('po potwierdzonym RES wybiera status realizacji przewoźnika, nigdy ZK ani błąd', () => {
    expect(celRealizacji(defs, 'DPD')?.key).toBe('DO_REALIZACJI_DPD')
    expect(celRealizacji(defs, 'PACZKOMATY')?.key).toBe('DO_REALIZACJI_INPOST')
    expect(celRealizacji(defs, 'ALLEGRO')?.key).toBe('DO_REALIZACJI_POZOSTALE')
    expect(celRealizacji(defs, null)?.key).toBe('DO_REALIZACJI_POZOSTALE')
  })

  it('bez zwykłego statusu realizacji zwraca null (nazwa etapu), a nie ZK', () => {
    expect(celRealizacji([def(STATUS_ZK, 'DO_REALIZACJI', 1), def(STATUS_BLAD, 'DO_REALIZACJI', 2)], 'DPD')).toBeNull()
  })

  it('„Błąd” dalej czeka w ZK (sklep nie dostaje statusu, worker ponawia RES)', () => {
    expect(czekaWZk({ status: 'DO_REALIZACJI', companyStatus: STATUS_ZK })).toBe(true)
    expect(czekaWZk({ status: 'DO_REALIZACJI', companyStatus: STATUS_BLAD })).toBe(true)
    expect(czekaWZk({ status: 'DO_REALIZACJI', companyStatus: 'DO_REALIZACJI_DPD' })).toBe(false)
    expect(czekaWZk({ status: 'DO_REALIZACJI', companyStatus: null })).toBe(false)
    expect(czekaWZk({ status: 'SPAKOWANE', companyStatus: STATUS_BLAD })).toBe(false)
  })

  it('statusy błędów są tylko wprost: domyślnym etapu zostaje zwykły status', () => {
    expect(wybierzStatusFirmy(defs, { status: 'SPAKOWANE', carrier: 'DPD' })?.key).toBe('SPAKOWANE')
    expect(wybierzStatusFirmy(defs, { status: 'SPAKOWANE', carrier: 'DPD', companyStatus: STATUS_BLAD })?.key).toBe(STATUS_BLAD)
    expect(wybierzStatusFirmy(defs, { status: 'DO_REALIZACJI', carrier: 'DPD', companyStatus: STATUS_BLAD })?.key).toBe(STATUS_BLAD)
    expect(wybierzStatusFirmy(defs, { status: 'SPAKOWANE', carrier: 'DPD', companyStatus: STATUS_GENEROWANIE_DOKUMENTU })?.key).toBe(STATUS_GENEROWANIE_DOKUMENTU)
    // po przejściu dalej (np. „Wysłane”) przypisany błąd z innego etapu nie wygrywa
    expect(wybierzStatusFirmy([...defs, def('WYSLANE', 'WYSLANE', 8)], { status: 'WYSLANE', carrier: 'DPD', companyStatus: STATUS_BLAD })?.key).toBe('WYSLANE')
  })
})

describe('workflow ZK, krok 3: numer przesyłki do sklepu dopiero po dokumencie i PDF', () => {
  const f = (x: Partial<FaktyNadaniaZk>): FaktyNadaniaZk => ({ kanal: 'WOO', status: 'SPAKOWANE', wObieguZDokumentem: true, dokumentZamkniety: false, ...x })

  it('czeka, póki dokument bieżącej paczki nie jest zamknięty (także przy „Błąd”)', () => {
    expect(nadanieCzeka(f({}))).toBe(true)
    expect(nadanieCzeka(f({ kanal: 'ALLEGRO' }))).toBe(true)
    expect(nadanieCzeka(f({ status: 'DO_WYSLANIA' }))).toBe(true)
    expect(nadanieCzeka(f({ status: 'DO_WYJASNIENIA' }))).toBe(true)
  })

  it('wychodzi po zamknięciu dokumentu albo po „Wysłane”', () => {
    expect(nadanieCzeka(f({ dokumentZamkniety: true }))).toBe(false)
    expect(nadanieCzeka(f({ status: 'WYSLANE' }))).toBe(false)
    expect(nadanieCzeka(f({ status: 'ODEBRANE' }))).toBe(false)
  })

  it('nie zmienia zamówień spoza obiegu ZK z dokumentem', () => {
    expect(nadanieCzeka(f({ kanal: 'EMPIK' }))).toBe(false)
    expect(nadanieCzeka(f({ wObieguZDokumentem: false }))).toBe(false)
    expect(nadanieCzeka(f({ status: 'ANULOWANE' }))).toBe(false)
  })
})
