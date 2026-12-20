// Granice ubezpieczenia przesyłki (decyzja Miłosza 2026-12-18: do wartości towaru, DPD najwyżej 1000 zł w cenie przesyłki;
// 2026-12-20: limit obejmuje warianty dpd_…, pobranie ponad 1000 zł nadal 1000 zł, 0 zł = bez ubezpieczenia).
// Czyste funkcje, bez bazy i bez adapterów; przypadki ogólne są w lib/adaptery/basecourier-zapis.test.ts.
import { describe, expect, it } from 'vitest'
import { czyUslugaDpd, darmoweUbezpieczenie, LIMIT_UBEZPIECZENIA_DPD_PLN, ubezpieczenieDoWartosci } from './ubezpieczenie'

const pln = (wartoscZamowienia?: number, pobranie?: number | null) => ({ wartoscZamowienia, waluta: 'PLN', pobranie })

describe('czyUslugaDpd: kod kuriera Base Courier', () => {
  it('dpd i warianty dpd_…, nic poza tym', () => {
    expect(czyUslugaDpd('dpd')).toBe(true)
    expect(czyUslugaDpd('dpd_classic')).toBe(true)
    expect(czyUslugaDpd('dpd_')).toBe(true)
    expect(czyUslugaDpd('dpdx')).toBe(false)
    expect(czyUslugaDpd('xdpd')).toBe(false)
    expect(czyUslugaDpd('DPD')).toBe(false)
    expect(czyUslugaDpd('')).toBe(false)
    expect(czyUslugaDpd(null)).toBe(false)
    expect(czyUslugaDpd(undefined)).toBe(false)
  })
})

describe('ubezpieczenieDoWartosci: granica DPD 1000 zł', () => {
  it('domyślna granica: dokładnie 1000 zł, grosz poniżej i grosz powyżej', () => {
    expect(LIMIT_UBEZPIECZENIA_DPD_PLN).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(1000), undefined, 'dpd')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(999.99), undefined, 'dpd')).toBe(999.99)
    expect(ubezpieczenieDoWartosci(pln(1000.01), undefined, 'dpd')).toBe(1000)
  })

  it('wariant dpd_… ma tę samą granicę', () => {
    expect(ubezpieczenieDoWartosci(pln(1000), undefined, 'dpd_classic')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(999.99), undefined, 'dpd_classic')).toBe(999.99)
    expect(ubezpieczenieDoWartosci(pln(1000.01), undefined, 'dpd_classic')).toBe(1000)
  })

  it('usługa niebędąca DPD nie ma granicy (pełna kwota, także ponad 1000 zł)', () => {
    expect(ubezpieczenieDoWartosci(pln(1000.01), undefined, 'dpdx')).toBe(1000.01)
    expect(ubezpieczenieDoWartosci(pln(1000.01), undefined, 'DPD')).toBe(1000.01)
    expect(ubezpieczenieDoWartosci(pln(1000.01), undefined, null)).toBe(1000.01)
  })

  it('pobranie ponad granicę DPD też jest przycięte do 1000 zł (decyzja Miłosza 2026-12-20), także w wariancie dpd_…', () => {
    expect(ubezpieczenieDoWartosci(pln(500, 1000), undefined, 'dpd')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(500, 999.99), undefined, 'dpd')).toBe(999.99)
    expect(ubezpieczenieDoWartosci(pln(500, 1000.01), undefined, 'dpd')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(500, 2500), undefined, 'dpd')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(500, 2500), undefined, 'dpd_classic')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(500, 2500), 'dpd:PLN:abc', 'dpd_classic')).toBe(1000)
  })

  it('wpis dpd:PLN:… w bezplatneUbezpieczenie obniża granicę', () => {
    const limity = 'paczkomaty:PLN:100, dpd:PLN:500'
    expect(ubezpieczenieDoWartosci(pln(500), limity, 'dpd')).toBe(500)
    expect(ubezpieczenieDoWartosci(pln(499.99), limity, 'dpd')).toBe(499.99)
    expect(ubezpieczenieDoWartosci(pln(500.01), limity, 'dpd')).toBe(500)
    expect(ubezpieczenieDoWartosci(pln(100, 500.01), limity, 'dpd')).toBe(500)
  })

  it('wpis dpd:PLN:… w bezplatneUbezpieczenie podnosi granicę ponad 1000 zł', () => {
    const limity = 'dpd:PLN:1500.50'
    expect(ubezpieczenieDoWartosci(pln(1000.01), limity, 'dpd')).toBe(1000.01)
    expect(ubezpieczenieDoWartosci(pln(1500.5), limity, 'dpd')).toBe(1500.5)
    expect(ubezpieczenieDoWartosci(pln(1500.49), limity, 'dpd')).toBe(1500.49)
    expect(ubezpieczenieDoWartosci(pln(1500.51), limity, 'dpd')).toBe(1500.5)
  })

  it('nieczytelny, zdublowany albo nie-PLN wpis DPD: domyślne 1000 zł', () => {
    expect(ubezpieczenieDoWartosci(pln(1000.01), 'dpd:PLN:abc', 'dpd')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(1000.01), 'dpd:PLN:500.123', 'dpd')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(1000.01), 'dpd:PLN:500,dpd:PLN:600', 'dpd')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(1000.01), 'dpd:EUR:500', 'dpd')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(1000.01), 'paczkomaty:PLN:2000', 'dpd')).toBe(1000)
  })

  // decyzja Miłosza 2026-12-20: limit obejmuje całe DPD, także warianty usług dpd_…
  it('wpis dpd:PLN:… obejmuje wariant dpd_… (niższa i wyższa granica)', () => {
    expect(ubezpieczenieDoWartosci(pln(800), 'dpd:PLN:500', 'dpd_classic')).toBe(500)
    expect(ubezpieczenieDoWartosci(pln(499.99), 'dpd:PLN:500', 'dpd_classic')).toBe(499.99)
    expect(ubezpieczenieDoWartosci(pln(100, 500.01), 'paczkomaty:PLN:100, dpd:PLN:500', 'dpd_pickup')).toBe(500)
    expect(ubezpieczenieDoWartosci(pln(1500.51), 'dpd:PLN:1500.50', 'dpd_')).toBe(1500.5)
    expect(ubezpieczenieDoWartosci(pln(1200), 'dpd:PLN:1500.50', 'dpd_classic')).toBe(1200)
  })

  it('wariant dpd_…: własny wpis dokładnego kodu ma pierwszeństwo przed dpd:PLN:…', () => {
    expect(ubezpieczenieDoWartosci(pln(800), 'dpd_classic:PLN:500', 'dpd_classic')).toBe(500)
    expect(ubezpieczenieDoWartosci(pln(800), 'dpd:PLN:300, dpd_classic:PLN:500', 'dpd_classic')).toBe(500)
    expect(ubezpieczenieDoWartosci(pln(800), 'dpd:PLN:300, dpd_classic:PLN:500', 'dpd')).toBe(300)
    expect(ubezpieczenieDoWartosci(pln(800), 'dpd:PLN:300, dpd_classic:PLN:500', 'dpd_pickup')).toBe(300)
  })

  it('wariant dpd_… z wadliwym wpisem: wpis dpd:PLN:…, a bez niego domyślne 1000 zł', () => {
    expect(ubezpieczenieDoWartosci(pln(1000.01), 'dpd_classic:PLN:abc', 'dpd_classic')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(800), 'dpd_classic:PLN:abc, dpd:PLN:500', 'dpd_classic')).toBe(500)
    expect(ubezpieczenieDoWartosci(pln(1000.01), 'dpd:PLN:500.123', 'dpd_classic')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(1000.01), 'dpd:PLN:500,dpd:PLN:600', 'dpd_classic')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(1000.01), 'dpd:EUR:500', 'dpd_classic')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(1000.01), 'paczkomaty:PLN:2000', 'dpd_classic')).toBe(1000)
  })

  it('wpis dpd:PLN:… nie dotyczy innych przewoźników', () => {
    expect(ubezpieczenieDoWartosci(pln(800), 'dpd:PLN:500', 'inpost')).toBe(800)
    expect(ubezpieczenieDoWartosci(pln(800), 'dpd:PLN:500', 'dpdx')).toBe(800)
    expect(ubezpieczenieDoWartosci(pln(800), 'dpd:PLN:500', null)).toBe(800)
  })

  it('granica 0 zł albo kwota poniżej grosza: null (bez ubezpieczenia, pole nie idzie do przewoźnika)', () => {
    expect(ubezpieczenieDoWartosci(pln(800), 'dpd:PLN:0', 'dpd')).toBeNull()
    expect(ubezpieczenieDoWartosci(pln(800), 'dpd:PLN:0.00', 'dpd_classic')).toBeNull()
    expect(ubezpieczenieDoWartosci(pln(0.004), undefined, 'inpost')).toBeNull()
    expect(ubezpieczenieDoWartosci(pln(0.01), undefined, 'inpost')).toBe(0.01)
  })

  it('zaokrąglenie do grosza przed i po granicy', () => {
    expect(ubezpieczenieDoWartosci(pln(999.994), undefined, 'dpd')).toBe(999.99)
    expect(ubezpieczenieDoWartosci(pln(999.996), undefined, 'dpd')).toBe(1000)
    expect(ubezpieczenieDoWartosci(pln(123.456), undefined, 'inpost')).toBe(123.46)
  })
})

describe('ubezpieczenieDoWartosci: kwota = wyższa z wartości towaru i pobrania, tylko PLN', () => {
  it('pobranie równe, grosz niższe i grosz wyższe od wartości towaru', () => {
    expect(ubezpieczenieDoWartosci(pln(100, 100), undefined, 'inpost')).toBe(100)
    expect(ubezpieczenieDoWartosci(pln(100, 99.99), undefined, 'inpost')).toBe(100)
    expect(ubezpieczenieDoWartosci(pln(100, 100.01), undefined, 'inpost')).toBe(100.01)
  })

  it('ujemne, zerowe i nieskończone kwoty są pomijane', () => {
    expect(ubezpieczenieDoWartosci(pln(100, -50), undefined, 'inpost')).toBe(100)
    expect(ubezpieczenieDoWartosci(pln(-10, 20), undefined, 'inpost')).toBe(20)
    expect(ubezpieczenieDoWartosci(pln(0, 0), undefined, 'inpost')).toBeNull()
    expect(ubezpieczenieDoWartosci(pln(0, null), undefined, 'inpost')).toBeNull()
    expect(ubezpieczenieDoWartosci(pln(Number.POSITIVE_INFINITY), undefined, 'inpost')).toBeNull()
    expect(ubezpieczenieDoWartosci(pln(Number.POSITIVE_INFINITY, 50), undefined, 'dpd')).toBe(50)
  })

  it('waluta dokładnie PLN: inna, małe litery i brak = bez ubezpieczenia', () => {
    expect(ubezpieczenieDoWartosci({ wartoscZamowienia: 100, waluta: 'pln' }, undefined, 'inpost')).toBeNull()
    expect(ubezpieczenieDoWartosci({ wartoscZamowienia: 100, waluta: 'CZK' }, undefined, 'dpd')).toBeNull()
    expect(ubezpieczenieDoWartosci({ wartoscZamowienia: 100, waluta: null }, undefined, 'inpost')).toBeNull()
    expect(ubezpieczenieDoWartosci({ wartoscZamowienia: 100 }, undefined, 'inpost')).toBeNull()
  })
})

describe('darmoweUbezpieczenie: tylko w bezpłatnym limicie umowy', () => {
  const limity = 'inpost_locker_allegro:PLN:100, inpost_locker_allegro:EUR:50'

  it('wartość dokładnie na limicie, grosz poniżej i grosz powyżej', () => {
    expect(darmoweUbezpieczenie(pln(100), limity, 'inpost_locker_allegro')).toBe(100)
    expect(darmoweUbezpieczenie(pln(99.99), limity, 'inpost_locker_allegro')).toBe(99.99)
    expect(darmoweUbezpieczenie(pln(100.01), limity, 'inpost_locker_allegro')).toBeNull()
  })

  it('limit w walucie zamówienia (inne waluty reguł Allegro też), poza nimi null', () => {
    expect(darmoweUbezpieczenie({ wartoscZamowienia: 50, waluta: 'EUR' }, limity, 'inpost_locker_allegro')).toBe(50)
    expect(darmoweUbezpieczenie({ wartoscZamowienia: 50.01, waluta: 'EUR' }, limity, 'inpost_locker_allegro')).toBeNull()
    expect(darmoweUbezpieczenie({ wartoscZamowienia: 50, waluta: 'CZK' }, limity, 'inpost_locker_allegro')).toBeNull()
    expect(darmoweUbezpieczenie({ wartoscZamowienia: 50, waluta: 'GBP' }, 'x:GBP:100', 'x')).toBeNull()
  })

  it('brak wartości, zero, usługi albo wpisu: null', () => {
    expect(darmoweUbezpieczenie(pln(0), limity, 'inpost_locker_allegro')).toBeNull()
    expect(darmoweUbezpieczenie(pln(-1), limity, 'inpost_locker_allegro')).toBeNull()
    expect(darmoweUbezpieczenie(pln(), limity, 'inpost_locker_allegro')).toBeNull()
    expect(darmoweUbezpieczenie(pln(50), limity, null)).toBeNull()
    expect(darmoweUbezpieczenie(pln(50), limity, 'inpost_courier_allegro')).toBeNull()
    expect(darmoweUbezpieczenie(pln(50), undefined, 'inpost_locker_allegro')).toBeNull()
  })
})
