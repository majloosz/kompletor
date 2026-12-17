// Migracja jawnego programu do faktur: firmom bez `settings.faktury.program` zapisuje program wg reguły
// (lib/dokumenty/program-faktur-reguly.ts), ale tylko gdy to ten sam program, z którym firma działa dziś. Firmy „do
// decyzji” zostają bez zmian (właściciel wybiera program w panelu). Opis: docs/program-faktur-migracja.md.
//
//   npm run program-faktur:migracja -- [--firma <slug> | --wszystkie-firmy] [--zapisz]
//   w obrazie:  kompletor program-faktur-migracja --wszystkie-firmy [--zapisz]
//
// Bez --zapisz: na sucho (klient firmy tylko do odczytu), plan dla każdej firmy, nic nie zapisuje.
// Z --zapisz: każda firma osobno, w transakcji z blokadą firmy i ponowną oceną, z wpisem w AuditLog
// (Organization.faktury, aktor cli:program-faktur-migracja). Powtórka po zapisie nic nie zmienia (program już jawny).
// Kod wyjścia 1 = błąd którejś firmy (reszta leci dalej).
import 'dotenv/config'
import { createOrgClient, createSystemClient } from '../lib/db'
import { listActiveOrganizations } from '../lib/organizacje'
import { bramkaOpcji } from '../lib/cli/opcje'
import { envMaWfirme, ocenFirme, zapiszJawnyProgram } from '../lib/dokumenty/program-faktur-migracja'
import { opisOceny } from '../lib/dokumenty/program-faktur-reguly'

const POMOC = `kompletor program-faktur-migracja (pomoc: -h, --help)

Migracja jawnego programu do faktur: firmom bez settings.faktury.program zapisuje program wg reguły, ale tylko gdy to
ten sam program, z którym firma działa dziś. Firmy „do decyzji” zostają bez zmian. Opis: docs/program-faktur-migracja.md.

  npm run program-faktur:migracja -- [--firma <slug> | --wszystkie-firmy] [--zapisz]
  w obrazie:  kompletor program-faktur-migracja --wszystkie-firmy [--zapisz]

Bez --zapisz: na sucho, plan dla każdej firmy, nic nie zapisuje.
Z --zapisz: każda firma osobno, z wpisem w AuditLog; powtórka nic nie zmienia.`

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main(): Promise<number> {
  bramkaOpcji({ pomoc: POMOC, opcje: ['--firma', '--wszystkie-firmy', '--zapisz'] })
  const zapisz = process.argv.includes('--zapisz')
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
  if (!zapisz) console.log('NA SUCHO (bez --zapisz nic nie zostanie zapisane)')
  const envWfirmy = envMaWfirme(process.env)
  if (envWfirmy) console.log('uwaga: env zawiera klucze wFirmy (self-host) — liczone jako ślad wFirmy każdej firmy')
  const licz = { jawny: 0, zapisano: 0, doZapisu: 0, decyzja: 0, pominieto: 0, blad: 0 }
  for (const org of firmy) {
    // na sucho klient tylko do odczytu: nawet błąd w kodzie nie zapisze
    const db = createOrgClient(org.id, { poolMax: 1, ...(zapisz ? {} : { readOnly: true }) })
    try {
      const o = await ocenFirme(db, { envWfirmy })
      for (const l of opisOceny(org.slug, o)) console.log(l)
      if (o.stan === 'jawny') licz.jawny++
      else if (o.stan === 'decyzja') licz.decyzja++
      else if (!zapisz) licz.doZapisu++
      else {
        const w = await zapiszJawnyProgram(db, org.id, o.propozycja!, { envWfirmy })
        if (w.kod === 'zapisano') {
          licz.zapisano++
          console.log(`  zapisano „${w.program}” (wpis w historii ustawień)`)
        } else {
          licz.pominieto++
          console.log(`  pominięto: ${w.powod}`)
        }
      }
    } catch (e) {
      licz.blad++
      console.log(`firma ${org.slug}: błąd ${(e instanceof Error ? e.message : String(e)).slice(0, 300)}`)
    } finally {
      await db.$disconnect()
    }
  }
  console.log(
    zapisz
      ? `razem firm: ${firmy.length}; jawny już był: ${licz.jawny}; zapisano: ${licz.zapisano}; pominięto: ${licz.pominieto}; do decyzji: ${licz.decyzja}; błędy: ${licz.blad}`
      : `razem firm: ${firmy.length}; jawny już jest: ${licz.jawny}; do zapisu z --zapisz: ${licz.doZapisu}; do decyzji: ${licz.decyzja}; błędy: ${licz.blad}`,
  )
  return licz.blad ? 1 : 0
}

main().then(
  (code) => process.exit(code),
  (e) => {
    console.error(e instanceof Error ? e.message : String(e))
    process.exit(1)
  },
)
