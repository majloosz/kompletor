// Kliknięcie przycisku reguły, które nic nie wykonało (ten sam klucz drugi raz): ekran dostaje wynik wcześniejszego
// wykonania, nigdy „zrobione” po błędzie (błąd 1 przycisków gabarytów, 2026-12-18).
import { describe, expect, it } from 'vitest'
import { wynikPowtorki } from './powtorka'

describe('wynikPowtorki', () => {
  it('wcześniejsze wykonanie z błędem przewoźnika: błąd, nie „zrobione”', () => {
    const steps = [{ krok: 'utworzPrzesylke', wynik: 'BLAD', opis: 'InPost: brak punktu odbioru' }]
    expect(wynikPowtorki({ result: 'BLAD', steps })).toEqual({ blad: 'InPost: brak punktu odbioru', kroki: steps })
  })

  it('częściowo albo pominięta: pierwszy niewykonany krok', () => {
    const steps = [
      { krok: 'utworzPrzesylke', wynik: 'WYKONANY', opis: 'przesyłka utworzona' },
      { krok: 'drukujEtykiete', wynik: 'BLAD', opis: 'drukarka niedostępna' },
    ]
    expect(wynikPowtorki({ result: 'CZESCIOWO', steps }).blad).toBe('drukarka niedostępna')
    expect(wynikPowtorki({ result: 'POMINIETA', steps: [{ krok: 'utworzPrzesylke', wynik: 'POMINIETY', opis: 'nadawanie wyłączone' }] }).blad).toBe('nadawanie wyłączone')
    // wynik bez kroków (np. uszkodzony zapis) też nie jest sukcesem
    expect(wynikPowtorki({ result: 'BLAD', steps: null }).blad).toBeTruthy()
  })

  it('wykonanie w toku: komunikat, że trwa (nie „zrobione”)', () => {
    expect(wynikPowtorki({ result: 'W_TOKU', steps: null }).blad).toMatch(/jeszcze trwa/)
  })

  it('wcześniejszy sukces: bez błędu (podwójne kliknięcie po sukcesie nie wykonuje drugi raz)', () => {
    const steps = [{ krok: 'utworzPrzesylke', wynik: 'WYKONANY', opis: 'przesyłka utworzona' }]
    expect(wynikPowtorki({ result: 'WYKONANA', steps })).toEqual({ blad: null, kroki: steps })
  })

  it('brak wykonania (reguła nic nie zrobiła): błąd z prośbą o ponowienie', () => {
    expect(wynikPowtorki(null).blad).toMatch(/nie wykonała/)
  })
})
