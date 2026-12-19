// Nadanie tylko z guzika (decyzja Miłosza 2026-12-19, lib/wysylka/nadanie-automatyczne.ts): krok „Utwórz przesyłkę”
// w regule automatycznych akcji ze zdarzenia albo czasowej jest pomijany i nie woła hosta przesyłek; z przycisku reguły
// (kliknięcie operatora) tworzy przesyłkę jak dotąd. Bez bazy: atrapa hosta przesyłek i dziennika zamówienia.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { PrismaClient } from '@prisma/client'
import { POWOD_NADANIE_TYLKO_Z_GUZIKA } from '@/lib/wysylka/nadanie-automatyczne'
import { type KontekstWykonania, wykonajKroki } from './wykonanie'

const { bramkaNadania, utworzPrzesylke } = vi.hoisted(() => ({ bramkaNadania: vi.fn(), utworzPrzesylke: vi.fn() }))
vi.mock('@/lib/wysylka/nadanie', async (orig) => ({ ...(await orig<typeof import('@/lib/wysylka/nadanie')>()), bramkaNadania, utworzPrzesylke }))

function atrapa() {
  const db = { orderEvent: { create: vi.fn(async () => ({})) } }
  return db as unknown as PrismaClient & typeof db
}

const k = (z: Partial<KontekstWykonania> = {}): KontekstWykonania => ({ regulaId: 'r1', regulaNazwa: 'Paczka', lancuch: 0, okazja: 'x', statusy: [], env: {}, now: new Date('2026-12-19T10:00:00Z'), ...z })
const KROK = [{ typ: 'utworzPrzesylke' as const, modul: null, gabaryt: null }]

beforeEach(() => {
  bramkaNadania.mockReset().mockResolvedValue({ powod: null, regula: { adapterKey: 'inpost.shipx.zapis.v1' }, gabaryty: [], modul: 'InPost ShipX' })
  utworzPrzesylke.mockReset().mockResolvedValue({ wynik: 'UTWORZONA', przesylka: { trackingNumber: '620000' } })
})

describe('krok „Utwórz przesyłkę” w automatycznych akcjach: tylko z przycisku', () => {
  it.each([
    ['zdarzenie (np. „Opłacono”, „Spakowano”)', k({ cicho: true })],
    ['reguła czasowa', k({ cicho: true, zPrzycisku: false })],
    ['kontekst bez znacznika przycisku', k()],
  ])('%s: krok pominięty z powodem w historii, host przesyłek niewołany', async (_, ctx) => {
    const db = atrapa()
    expect(await wykonajKroki(db, 'o1', KROK, ctx)).toEqual([{ krok: 'utworzPrzesylke', wynik: 'POMINIETY', opis: POWOD_NADANIE_TYLKO_Z_GUZIKA }])
    expect(bramkaNadania).not.toHaveBeenCalled()
    expect(utworzPrzesylke).not.toHaveBeenCalled()
    expect(db.orderEvent.create).toHaveBeenCalledWith({ data: expect.objectContaining({ orderId: 'o1', kind: 'AUTOMAT_POMINIETY', data: expect.objectContaining({ krok: 'utworzPrzesylke', powod: POWOD_NADANIE_TYLKO_Z_GUZIKA }) }) })
  })

  it('przycisk reguły kliknięty przez operatora: przesyłka tworzona jak dotąd', async () => {
    const w = await wykonajKroki(atrapa(), 'o1', KROK, k({ cicho: false, zPrzycisku: true }))
    expect(w).toEqual([{ krok: 'utworzPrzesylke', wynik: 'WYKONANY', opis: 'przesyłka utworzona' }])
    expect(utworzPrzesylke).toHaveBeenCalledExactlyOnceWith(expect.anything(), { orderId: 'o1', gabaryt: null, userId: 'automat:r1' }, expect.anything())
  })
})
