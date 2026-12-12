import type { Channel, Prisma } from '@prisma/client'

/** A rule excludes an account only when a source condition alone rules it out. */
export function regulaWykluczaKonto(conditions: unknown, channel: Channel, accountId: string): boolean {
  if (!Array.isArray(conditions)) return false
  return conditions.some((condition: unknown) => {
    if (!condition || typeof condition !== 'object' || Array.isArray(condition)) return false
    const c = condition as Record<string, unknown>
    if (c.typ !== 'zrodlo' || !Array.isArray(c.wartosci) || c.wartosci.length === 0 || !c.wartosci.every((v: unknown) => typeof v === 'string')) return false
    if (c.nie !== undefined && typeof c.nie !== 'boolean') return false
    const matching = c.wartosci.some((v: string) => {
      const [ch, acc] = v.split(':')
      return ch === channel && (!acc || acc === accountId)
    })
    return c.nie === true ? matching : !matching
  })
}

// Activation and enabled rule writes take the same lock before reading either side of the invariant.
export async function zablokujZmianyIzolacji(tx: Prisma.TransactionClient): Promise<void> {
  await tx.$executeRaw`LOCK TABLE "AutomationRule" IN SHARE ROW EXCLUSIVE MODE`
}

export async function naruszaIzolacje(tx: Prisma.TransactionClient, organizationId: string, conditions: unknown): Promise<boolean> {
  const accounts = await tx.channelConfig.findMany({
    where: { organizationId, active: true, automationIsolation: true, channel: { not: 'ALLEGRO' } },
    select: { channel: true, channelAccountId: true },
  })
  return accounts.some(({ channel, channelAccountId }) => !regulaWykluczaKonto(conditions, channel, channelAccountId))
}
