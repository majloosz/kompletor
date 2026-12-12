import { z } from 'zod'
import { postepCwiczenia } from '@/lib/stanowisko/cwiczenie'
import { requirePermissionApi } from '@/lib/stanowisko/sesja-api'

const id = z.uuid()
const wersja = id.nullable()
const ilosci = z.record(z.string().max(100), z.int().nonnegative())
const dane = z.discriminatedUnion('typ', [
  z.object({ typ: z.literal('zapisz'), drillId: z.string().regex(/^[a-z0-9]{1,40}$/i), id, wersja, zebrane: ilosci, limity: ilosci }),
  z.object({ typ: z.literal('odczytaj'), drillId: z.string().regex(/^[a-z0-9]{1,40}$/i), po: z.object({ id, wersja }).optional() }),
])

export async function GET() {
  const ctx = await requirePermissionApi('pakowanie.stanowisko', { odpytywanie: true })
  if (ctx instanceof Response) return ctx
  await ctx.db.$queryRaw`SELECT 1`
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } })
}

export async function POST(request: Request) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return new Response(null, { status: 415 })
  const r = dane.safeParse(await request.json().catch(() => null))
  if (!r.success) return new Response(null, { status: 400 })
  const ctx = await requirePermissionApi('pakowanie.stanowisko', { odpytywanie: r.data.typ === 'odczytaj' })
  if (ctx instanceof Response) return ctx
  const { drillId, ...operacja } = r.data
  return Response.json(await postepCwiczenia(ctx.db, drillId, ctx.user.id, operacja))
}
