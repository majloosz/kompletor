import { describe, expect, it } from 'vitest'
import { stanDrukuEtykiety } from './stan-druku-etykiety'

describe('Stan druku według zatwierdzonego planu KOMP-9', () => {
  it('odróżnia przyjęcie przez Windows od fizycznego wydruku i nie rozstrzyga niepewnych wyników', () => {
    expect(stanDrukuEtykiety(null)).toBe('Brak automatycznego zlecenia druku')
    expect(stanDrukuEtykiety('PRZYGOTOWANIE')).toBe('Przygotowanie zlecenia druku')
    expect(stanDrukuEtykiety('OCZEKUJE')).toBe('Oczekuje na potwierdzenie; etykieta mogła już zostać wydrukowana')
    expect(stanDrukuEtykiety('OK')).toBe('Przyjęte przez kolejkę Windows; sprawdź fizyczny wydruk')
    expect(stanDrukuEtykiety('BLAD')).toBe('Błąd lub nieznany wynik; sprawdź drukarkę przed ponowieniem')
    expect(stanDrukuEtykiety('WYGASLO')).toBe('Zlecenie wygasło; sprawdź, czy etykieta została wydrukowana')
  })
})
