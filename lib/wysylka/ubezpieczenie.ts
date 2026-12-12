export function darmoweUbezpieczenie(
  { wartoscZamowienia, waluta }: { wartoscZamowienia?: number; waluta?: string | null },
  limity: unknown,
  usluga: string | null | undefined,
): number | null {
  if (!usluga || !waluta || !['PLN', 'EUR', 'CZK', 'HUF'].includes(waluta) || typeof limity !== 'string') return null
  if (!wartoscZamowienia || wartoscZamowienia <= 0 || !Number.isFinite(wartoscZamowienia)) return null
  const prefix = usluga + ':' + waluta + ':'
  const pasujace = limity.split(',').map((w) => w.trim()).filter((w) => w.startsWith(prefix))
  if (pasujace.length !== 1) return null
  const limit = pasujace[0]!.slice(prefix.length)
  return /^\d+(\.\d{1,2})?$/.test(limit) && Number.isFinite(Number(limit)) && wartoscZamowienia <= Number(limit) ? wartoscZamowienia : null
}
