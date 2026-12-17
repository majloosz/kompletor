// Program do faktur wynika wyłącznie z ustawień firmy.
import type { PrismaClient } from '@prisma/client'
import { parseUstawieniaDokumentow, type UstawieniaDokumentow } from './ustawienia'

export async function ustawieniaDokumentowFirmy(db: PrismaClient): Promise<UstawieniaDokumentow> {
  const org = await db.organization.findFirst({ select: { settings: true } })
  return parseUstawieniaDokumentow(org?.settings)
}
