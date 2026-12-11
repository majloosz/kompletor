import { describe, expect, it } from 'vitest'
import { potwierdzenieAllegro } from './allegro'

describe('Potwierdzenie dokumentu Allegro', () => {
  const dokument = { numer: 'FV 12', pdf: new Uint8Array() }
  const plik = (status: string) => ({ id: 'plik', invoiceNumber: dokument.numer, file: { uploadedAt: '2026-12-01', securityVerification: { status } } })
  it('wymaga gotowego pliku z właściwym numerem', () => {
    expect(potwierdzenieAllegro({ invoices: [plik('ACCEPTED')] }, dokument)).toBe('plik')
    expect(potwierdzenieAllegro({ invoices: [plik('ACCEPTED')] }, { ...dokument, numer: 'inna' })).toBeNull()
    expect(() => potwierdzenieAllegro({ invoices: [plik('WAITING')] }, dokument)).toThrow('Oczekiwanie')
    expect(() => potwierdzenieAllegro({ invoices: [plik('REJECTED')] }, dokument)).toThrow('odrzuciło')
    expect(() => potwierdzenieAllegro({ invoices: [plik('ACCEPTED'), plik('ACCEPTED')] }, dokument)).toThrow('Niejednoznaczny')
  })
  it('rozpoznaje ten sam link po przerwanym zapisie', () => {
    const url = 'https://test.invalid/pa.pdf'
    expect(potwierdzenieAllegro({ links: [{ url, id: 'pa' }] }, { url })).toBe('pa')
    expect(potwierdzenieAllegro({ links: [] }, { url })).toBeNull()
  })
})
