import { Prisma, type PrismaClient } from '@prisma/client'
import { organizationIdOf } from '@/lib/db'
import { obiekt } from '@/lib/pomocniki/json'
import { LIMIT_PROFILI_PACZEK, odczytajProfile, type ProfilPaczki } from './profil-paczki'

export async function profilePaczki(db: PrismaClient): Promise<ProfilPaczki[]> {
  const org = await db.organization.findFirst({ select: { settings: true } })
  return odczytajProfile(obiekt(org?.settings)['profilePaczek'])
}

export async function zapiszProfilePaczek(
  db: PrismaClient,
  zmiana: ProfilPaczki[] | ((aktualne: ProfilPaczki[]) => ProfilPaczki[] | null),
  actorId: string,
): Promise<boolean> {
  const organizationId = organizationIdOf(db)
  return db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ settings: Prisma.JsonValue }[]>`SELECT settings FROM "Organization" WHERE id = ${organizationId} FOR UPDATE`
    if (!rows[0]) throw new Error('Brak firmy klienta.')
    const settings = obiekt(rows[0].settings)
    const przed = odczytajProfile(settings['profilePaczek'])
    const profile = typeof zmiana === 'function' ? zmiana(przed) : zmiana
    if (!profile) return false
    const poprawne = odczytajProfile(profile)
    if (poprawne.length !== profile.length || profile.length > LIMIT_PROFILI_PACZEK) throw new Error('Niepoprawny profil paczki.')
    await tx.organization.update({ where: { id: organizationId }, data: { settings: { ...settings, profilePaczek: poprawne } as unknown as Prisma.InputJsonValue } })
    await tx.auditLog.create({ data: { entity: 'Organization.profilePaczek', entityId: organizationId, actorId, before: przed as unknown as Prisma.InputJsonValue, after: poprawne as unknown as Prisma.InputJsonValue } })
    return true
  })
}
