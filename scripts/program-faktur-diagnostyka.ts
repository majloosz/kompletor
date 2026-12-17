// Diagnostyka programu do faktur (tylko odczyt): firmy bez jawnego `settings.faktury.program`, jak działają dziś,
// ślady wFirmy i Fakturowni (same nazwy i liczby, bez wartości ustawień i sekretów) i co zrobiłaby migracja.
// Opis i kolejność kroków: docs/program-faktur-migracja.md.
//
//   npm run program-faktur:diagnostyka -- [--firma <slug> | --wszystkie-firmy]
//   w obrazie:  kompletor program-faktur-diagnostyka --wszystkie-firmy
//
// Klient firmy tylko do odczytu (sesja z default_transaction_read_only): niczego nie zapisuje. Kod wyjścia 0 = odczyt
// udany (także gdy są firmy do decyzji), 1 = błąd odczytu którejś firmy.
import 'dotenv/config'
import { createOrgClient, createSystemClient } from '../lib/db'
import { listActiveOrganizations } from '../lib/organizacje'
import { bramkaOpcji } from '../lib/cli/opcje'
import { envMaWfirme, ocenFirme } from '../lib/dokumenty/program-faktur-migracja'
import { opisOceny } from '../lib/dokumenty/program-faktur-reguly'

const POMOC = `kompletor program-faktur-diagnostyka (pomoc: -h, --help)

Diagnostyka programu do faktur (tylko odczyt): firmy bez jawnego settings.faktury.program, jak działają dziś,
ślady wFirmy i Fakturowni (same nazwy i liczby, bez wartości ustawień i sekretów) i co zrobiłaby migracja.
Opis i kolejność kroków: docs/program-faktur-migracja.md.

  npm run program-faktur:diagnostyka -- [--firma <slug> | --wszystkie-firmy]
  w obrazie:  kompletor program-faktur-diagnostyka --wszystkie-firmy

Niczego nie zapisuje (klient firmy tylko do odczytu).`

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main(): Promise<number> {
  bramkaOpcji({ pomoc: POMOC, opcje: ['--firma', '--wszystkie-firmy'] })
  const wszystkie = process.argv.includes('--wszystkie-firmy')
  const sys = createSystemClient({ poolMax: 1 })
  let firmy: { id: string; slug: string }[]
  try {
    const orgs = await listActiveOrganizations(sys)
    if (wszystkie) firmy = orgs
    else {
      const slug = arg('--firma') ?? process.env['SELFHOST_ORG_SLUG']
      const found = slug ? orgs.find((o) => o.slug === slug) : orgs.length === 1 ? orgs[0] : undefined
      if (!found) throw new Error(slug ? `Nie ma aktywnej firmy ${slug}` : `Wskaż firmę (--firma) albo --wszystkie-firmy, aktywnych: ${orgs.length}`)
      firmy = [found]
    }
  } finally {
    await sys.$disconnect()
  }
  const envWfirmy = envMaWfirme(process.env)
  if (envWfirmy) console.log('uwaga: env zawiera klucze wFirmy (self-host) — liczone jako ślad wFirmy każdej firmy')
  const licz = { jawny: 0, zapis: 0, decyzja: 0, blad: 0 }
  for (const org of firmy) {
    const db = createOrgClient(org.id, { poolMax: 1, readOnly: true })
    try {
      const o = await ocenFirme(db, { envWfirmy })
      licz[o.stan]++
      for (const l of opisOceny(org.slug, o)) console.log(l)
    } catch (e) {
      licz.blad++
      console.log(`firma ${org.slug}: błąd odczytu ${(e instanceof Error ? e.message : String(e)).slice(0, 300)}`)
    } finally {
      await db.$disconnect()
    }
  }
  console.log(`razem firm: ${firmy.length}; jawny program: ${licz.jawny}; migracja zapisze: ${licz.zapis}; do decyzji: ${licz.decyzja}; błędy: ${licz.blad}`)
  return licz.blad ? 1 : 0
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof Error ? e.message : String(e))
    process.exit(1)
  },
)
