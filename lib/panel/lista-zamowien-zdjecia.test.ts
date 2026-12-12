import { expect, it, vi } from 'vitest'
import { orderListLines } from './lista-zamowien'

vi.mock('@/lib/db', () => ({ organizationIdOf: () => 'firma' }))
vi.mock('./dane', () => ({ OPEN_SHORTAGE: {}, ZGLOSZONY_W_CIENIU: {}, productInfo: async () => new Map() }))

it('jednym odczytem dobiera zdjęcia ofert po kanale, koncie i ofercie także bez produktu', async () => {
  const woo = { channel: 'WOO', channelAccountId: '1' }
  const allegro = { channel: 'ALLEGRO', channelAccountId: '1' }
  const drugie = { channel: 'ALLEGRO', channelAccountId: '2' }
  const lines = [woo, allegro, drugie, woo].map((order, i) => ({
    order, orderId: String(i), offerId: '1', productId: i === 0 || i === 1 ? 'p' : null, qty: 1, qtyRejected: 0, shortages: [],
  }))
  const url = 'https://sklep.example/produkt.jpg'
  const findMany = vi.fn().mockResolvedValue([
    { ...woo, externalId: '1', id: 'woo', imageUrls: [url] },
    { ...allegro, externalId: '1', id: 'allegro', imageUrls: ['https://a.allegroimg.com/original/zdjecie.jpg'] },
    { ...drugie, externalId: '1', id: 'drugie', imageUrls: ['https://a.allegroimg.com.example/b.jpg'] },
  ])
  const db = {
    orderLine: { findMany: async () => lines },
    packDrillFix: { findMany: async () => [] },
    productImage: { findMany: async () => [{ id: 'glowne', productId: 'p' }, { id: 'lokalne', productId: 'p', sourceUrl: url }] },
    channelOfferRead: { findMany },
  }
  const out = await orderListLines(db as never, lines.map((l) => l.orderId))
  expect(findMany).toHaveBeenCalledTimes(1)
  expect(out.get('0')![0]).toMatchObject({ zdjecie: 'lokalne', zdjecieOferty: undefined })
  expect(out.get('1')![0]).toMatchObject({ zdjecie: 'glowne', zdjecieOferty: 'https://a.allegroimg.com/original/zdjecie.jpg' })
  expect(out.get('2')![0]).toMatchObject({ zdjecie: null, zdjecieOferty: undefined })
  expect(out.get('3')![0]).toMatchObject({ zdjecie: null, zdjecieOferty: '/api/produkty/oferty/woo' })
})
