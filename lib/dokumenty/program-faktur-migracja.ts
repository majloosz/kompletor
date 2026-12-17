// Dane i zapis dla skryptów `program-faktur-diagnostyka` i `program-faktur-migracja` (reguła: program-faktur-reguly.ts,
// opis: docs/program-faktur-migracja.md). Klient firmy (RLS), każda firma osobno. Odczyt bierze z sekretów tylko nazwy
// (bez szyfrogramów), z tabel tylko liczby. Zapis: jedno pole `settings.faktury.program`, w transakcji z blokadą wiersza
// firmy, z ponowną oceną w transakcji i wpisem w AuditLog; firma z jawnym programem jest pomijana (powtórka nic nie robi).
import type { Prisma, PrismaClient } from '@prisma/client'
import { appModeOf } from '../db'
import { obiekt } from '../pomocniki/json'
import { SEKRETY_FAKTUROWNI } from '../fakturownia/ustawienia'
import { DEFAULT_WAREHOUSE, runTx, type Tx } from '../rdzen/stan'
import { zrodloZMagazynu } from '../rdzen/zrodlo-stanu'
import { ocenProgramFirmy, SEKRETY_WFIRMY, type DaneFirmyProgramu, type OcenaProgramu } from './program-faktur-reguly'

export const AKTOR_MIGRACJI = 'cli:program-faktur-migracja'

/** Czy w env (self-host, klucze z env) są ustawione klucze wFirmy. Tylko obecność, wartości nie są czytane dalej. */
export function envMaWfirme(env: Record<string, string | undefined>): boolean {
  return appModeOf(env) === 'self-host' && SEKRETY_WFIRMY.some((k) => !!env[k]?.trim())
}

async function zbierz(db: Tx, settings: Prisma.JsonValue, envWfirmy: boolean): Promise<DaneFirmyProgramu> {
  // po kolei (także w transakcji zapisu): jedno połączenie, bez równoległych zapytań w transakcji
  const mag = await db.warehouse.findFirst({ where: { id: DEFAULT_WAREHOUSE }, select: { stockSource: true, wfirmaWarehouseId: true } })
  const sekrety = await db.integrationSecret.findMany({ where: { name: { in: [...SEKRETY_WFIRMY, ...SEKRETY_FAKTUROWNI] } }, select: { name: true } })
  const towaryWfirmy = await db.wfirmaGood.count()
  const dokumentyFakturowni = await db.fakturowniaDokument.count()
  return { settings, zrodloStanu: zrodloZMagazynu(mag), sekrety: [...new Set(sekrety.map((s) => s.name))], envWfirmy, towaryWfirmy, dokumentyFakturowni }
}

/** Ocena firmy klienta (tylko odczyt; działa na kliencie tylko do odczytu). */
export async function ocenFirme(db: PrismaClient, opts: { envWfirmy?: boolean } = {}): Promise<OcenaProgramu> {
  const org = await db.organization.findFirst({ select: { settings: true } })
  if (!org) throw new Error('Brak firmy klienta')
  return ocenProgramFirmy(await zbierz(db, org.settings, !!opts.envWfirmy))
}

export type WynikZapisu = { kod: 'zapisano'; program: string } | { kod: 'pominieto'; powod: string }

/**
 * Zapis jawnego programu, gdy ocena w transakcji (pod blokadą firmy) nadal daje `zapis` z tą samą propozycją.
 * Inaczej nic nie zapisuje (ktoś zmienił ustawienia w międzyczasie albo program jest już jawny).
 */
export async function zapiszJawnyProgram(db: PrismaClient, organizationId: string, oczekiwany: string, opts: { envWfirmy?: boolean; actorId?: string } = {}): Promise<WynikZapisu> {
  return runTx(db, async (tx) => {
    const rows = await tx.$queryRaw<{ settings: Prisma.JsonValue }[]>`SELECT settings FROM "Organization" WHERE id = ${organizationId} FOR UPDATE`
    if (!rows[0]) throw new Error('Brak firmy klienta')
    const ocena = ocenProgramFirmy(await zbierz(tx, rows[0].settings, !!opts.envWfirmy))
    if (ocena.stan === 'jawny') return { kod: 'pominieto', powod: `program już jawny: ${ocena.program}` }
    if (ocena.stan !== 'zapis' || ocena.propozycja !== oczekiwany) return { kod: 'pominieto', powod: `ocena zmieniła się w międzyczasie: ${ocena.stan}, ${ocena.propozycja ?? '—'}` }
    const settings = obiekt(rows[0].settings)
    const faktury = obiekt(settings['faktury'])
    await tx.organization.update({ where: { id: organizationId }, data: { settings: { ...settings, faktury: { ...faktury, program: oczekiwany } } as Prisma.InputJsonValue } })
    await tx.auditLog.create({
      data: {
        entity: 'Organization.faktury',
        entityId: organizationId,
        actorId: opts.actorId ?? AKTOR_MIGRACJI,
        before: { program: null },
        after: { program: oczekiwany, powod: `migracja jawnego programu: ${ocena.powod}` },
      },
    })
    return { kod: 'zapisano', program: oczekiwany }
  })
}
