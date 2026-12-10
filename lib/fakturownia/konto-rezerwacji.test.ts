import { describe, expect, it } from 'vitest'
import { KlientFakturowni, kluczKontaFakturowni } from './klient'

describe('Tożsamość konta rezerwacji Fakturowni (KOMP-16)', () => {
  it('wiąże ten sam adres konta niezależnie od zapisu i tokenu, a inne konto rozróżnia', () => {
    const klient = (subdomena: string, token: string) => new KlientFakturowni({ subdomena, token })
    const klucz = kluczKontaFakturowni(klient('sklep-przyklad', 'token-testowy'))
    expect(klucz).toBe('34c98103089bbbbfc5dab16f454d26d74adc0cb1efb7197a902fbd94df327218')
    expect(kluczKontaFakturowni(klient('https://SKLEP-PRZYKLAD.fakturownia.pl/', 'inny-token'))).toBe(klucz)
    expect(kluczKontaFakturowni(klient('drugi-sklep', 'token-testowy'))).not.toBe(klucz)
  })
})
