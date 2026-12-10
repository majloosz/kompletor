import { Prisma, type PrismaClient } from '@prisma/client'
import { organizationIdOf } from '@/lib/db'
import { obiekt } from '@/lib/pomocniki/json'
import { odczytajProfile, type ProfilPaczki } from './profil-paczki'

export async function profilePaczki(db: PrismaClient): Promise<ProfilPaczki[]> {
  const org = await db.organization.findFirst({ select: { settings: true } })
  return odczytajProfile(obiekt(org?.settings)['profilePaczek'])
}

export async function zapiszProfilePaczek(db: PrismaClient, profile: ProfilPaczki[], actorId: string): Promise<void> {
  const poprawne = odczytajProfile(profile)
  if (poprawne.length !== profile.length || profile.length > 20) throw new Error('Niepoprawny profil paczki.')
  const organizationId = organizationIdOf(db)
  await db.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<{ settings: Prisma.JsonValue }[]>`SELECT settings FROM "Organization" WHERE id = ${organizationId} FOR UPDATE`
    if (!rows[0]) throw new Error('Brak firmy klienta.')
    const settings = obiekt(rows[0].settings)
    const przed = odczytajProfile(settings['profilePaczek'])
    await tx.organization.update({ where: { id: organizationId }, data: { settings: { ...settings, profilePaczek: poprawne } as unknown as Prisma.InputJsonValue } })
    await tx.auditLog.create({ data: { entity: 'Organization.profilePaczek', entityId: organizationId, actorId, before: przed as unknown as Prisma.InputJsonValue, after: poprawne as unknown as Prisma.InputJsonValue } })
  })
}
