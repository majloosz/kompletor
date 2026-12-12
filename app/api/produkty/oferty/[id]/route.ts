import { bezpiecznyAdresZdjecia, miniaturaOferty } from '@/lib/produkty/zdjecia'
import { requirePermissionApi } from '@/lib/stanowisko/sesja-api'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const ctx = await requirePermissionApi('panel.podglad')
  if (ctx instanceof Response) return ctx
  const { id } = await params
  const oferta = await ctx.db.channelOfferRead.findFirst({
    where: { id, channel: { in: ['ALLEGRO', 'WOO'] } },
    select: { imageUrls: true },
  })
  const url = oferta?.imageUrls.map(bezpiecznyAdresZdjecia).find((u) => !!u)
  if (!url) return new Response(null, { status: 404 })
  const mini = await miniaturaOferty(url).catch(() => null)
  if (!mini) return new Response(null, { status: 502 })
  return new Response(new Uint8Array(mini), {
    headers: {
      'content-type': 'image/webp',
      'cache-control': 'private, max-age=3600',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  })
}
