import { expect, it, vi } from 'vitest'
import { requirePermissionApi } from '@/lib/stanowisko/sesja-api'
import { miniaturaOferty } from '@/lib/produkty/zdjecia'
import { GET } from './route'

vi.mock('@/lib/stanowisko/sesja-api', () => ({ requirePermissionApi: vi.fn() }))
vi.mock('@/lib/produkty/zdjecia', async () => ({ ...await import('@/lib/produkty/zdjecia-url'), miniaturaOferty: vi.fn() }))

const get = () => GET(new Request('https://panel.example/api/produkty/oferty/o1'), { params: Promise.resolve({ id: 'o1' }) })

it('wymaga sesji i pobiera tylko zdjęcie z odczytu firmy', async () => {
  vi.mocked(requirePermissionApi).mockResolvedValueOnce(new Response(null, { status: 401 }))
  expect((await get()).status).toBe(401)
  const findFirst = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ imageUrls: ['https://127.0.0.1/a'] })
    .mockResolvedValue({ imageUrls: ['https://sklep.example/a.jpg'] })
  vi.mocked(requirePermissionApi).mockResolvedValue({ db: { channelOfferRead: { findFirst } } } as never)
  expect((await get()).status).toBe(404)
  expect((await get()).status).toBe(404)
  expect(miniaturaOferty).not.toHaveBeenCalled()
  vi.mocked(miniaturaOferty).mockRejectedValueOnce(new Error()).mockResolvedValueOnce(Buffer.from('webp'))
  expect((await get()).status).toBe(502)
  const response = await get()
  expect(requirePermissionApi).toHaveBeenCalledWith('panel.podglad')
  expect(response.headers.get('content-type')).toBe('image/webp')
  expect(response.headers.get('cache-control')).toContain('private')
  expect(await response.text()).toBe('webp')
})
