import type { PrismaClient } from '@prisma/client'
import { parseKodKonta } from '@/lib/kanaly/konta'
import { obiekt } from '@/lib/pomocniki/json'
import { wyborRecznyZWejscia, type WyborReczny } from './publikacja'

export const kluczOfertyAllegro = (klucz: string): boolean => parseKodKonta(klucz)?.channel === 'ALLEGRO'

export function odczytajWyborAllegro(wybory: unknown, klucz: string): WyborReczny {
  return wyborRecznyZWejscia(obiekt(obiekt(wybory)[klucz])['wybor'])
}

export async function zapiszWyborAllegro(db: PrismaClient, productId: string, klucz: string, raw: unknown): Promise<boolean> {
  const konto = parseKodKonta(klucz)
  if (konto?.channel !== 'ALLEGRO' || !await db.channelConfig.findFirst({ where: konto, select: { channel: true } })) return false
  const wybor = wyborRecznyZWejscia(raw)
  const liczba = await db.$executeRaw`
    UPDATE "Product" SET "allegroOfferChoices" = jsonb_set(
      COALESCE("allegroOfferChoices", '{}'::jsonb), ARRAY[${klucz}],
      COALESCE("allegroOfferChoices" -> ${klucz}, '{}'::jsonb) || jsonb_build_object('wybor', ${JSON.stringify(wybor)}::jsonb)
    ) WHERE "id" = ${productId}`
  return liczba === 1
}
