import type { Prisma, PrismaClient } from '@prisma/client'
import { AllegroZapisAdapter } from '@/lib/adaptery/allegro-zapis'
import { jestOdlozone, LimitTempaError } from '@/lib/integracje/oslona'
import { ReadOnlyViolation } from '@/lib/zrodla/http'
import { parseKodKonta } from '@/lib/kanaly/konta'
import { obiekt } from '@/lib/pomocniki/json'
import { runTx, type Tx } from '@/lib/rdzen/stan'
import { enqueue } from '@/lib/worker/kolejka'
import { allegroOfertyPoSygnaturze } from '@/lib/zrodla/allegro'
import { kodyBledowAllegro } from '@/lib/zrodla/allegro-zapis'
import { ID_OFERTY, potwierdzPublikacjeAllegro, sciezkaOperacji, skrotOferty } from './allegro-weryfikacja'
import { OFERTY_MASOWO_MAX, przebiegOfert, PrzygotowanieError, type PodgladWierszaAllegro } from './masowo'
import { powodyBlokadyWystawienia } from './publikacja'
import { getAllegro, kontekstPublikacji, nowaPamiecPrzebiegu, powiazPoWystawieniu, trescPublikacjiAllegro, type ZaleznosciPublikacji } from './publikacja-serwer'

export const PUBLIKACJA_MASOWA_JOB = 'oferty-publikuj-allegro'
const KIND = 'oferty-publikacja-allegro'
const idPublikacji = (przebieg: string) => `${przebieg}-allegro`
export const kluczWiersza = (w: Pick<PodgladWierszaAllegro, 'productId' | 'klucz'>) => `${w.productId}|${w.klucz}`

type StanPozycji = 'CZEKA' | 'SPRAWDZ' | 'OPUBLIKOWANA' | 'BLAD'
export type PozycjaPublikacji = PodgladWierszaAllegro & {
  statusPublikacji: StanPozycji
  komunikat?: string
  offerId?: string
  operacja?: string
  tresc?: Record<string, unknown>
}
interface Publikacja { actorId: string; pozycje: PozycjaPublikacji[] }

const statystyki = (p: Publikacja) => p as unknown as Prisma.InputJsonValue

export async function odczytajPublikacje(db: PrismaClient, przebieg: string) {
  const run = await db.importRun.findFirst({ where: { id: idPublikacji(przebieg), kind: KIND }, select: { id: true, status: true, stats: true } })
  if (!run?.stats) return null
  return { id: run.id, status: run.status, ...(run.stats as unknown as Publikacja) }
}

export async function zlecPublikacje(db: PrismaClient, przebieg: string, wybrane: string[], actorId: string) {
  const p = await przebiegOfert(db, przebieg)
  const klucze = new Set(wybrane)
  if (!p?.raport?.gotoweAllegro || klucze.size === 0 || klucze.size > OFERTY_MASOWO_MAX) throw new PrzygotowanieError('Zaznacz gotowe pozycje Allegro do publikacji.')
  const pozycje = p.raport.gotoweAllegro.filter(w => klucze.has(kluczWiersza(w)))
  if (pozycje.length !== klucze.size) throw new PrzygotowanieError('Zaznaczenie zawiera pozycję spoza tego podglądu.')
  const stats = statystyki({ actorId, pozycje: pozycje.map(p => ({ ...p, statusPublikacji: 'CZEKA' })) })
  const id = idPublikacji(przebieg)
  await db.importRun.upsert({ where: { id }, create: { id, kind: KIND, stats }, update: {} })
  await enqueue(db, PUBLIKACJA_MASOWA_JOB, { przebieg }, { dedupeKey: id })
}

export async function ponowSprawdzeniePublikacji(db: PrismaClient, przebieg: string) {
  const p = await odczytajPublikacje(db, przebieg)
  if (!p?.pozycje.some(w => w.statusPublikacji === 'CZEKA' || w.statusPublikacji === 'SPRAWDZ')) return
  await db.importRun.update({ where: { id: p.id }, data: { status: 'RUNNING', finishedAt: null } })
  await enqueue(db, PUBLIKACJA_MASOWA_JOB, { przebieg }, { dedupeKey: p.id })
}

async function zajmijPublikacje(db: Tx, w: PozycjaPublikacji, runId: string) {
  const liczba = await db.$executeRaw`
    UPDATE "Product" SET "allegroOfferChoices" = jsonb_set(
      COALESCE("allegroOfferChoices", '{}'::jsonb), ARRAY[${w.klucz}],
      COALESCE("allegroOfferChoices" -> ${w.klucz}, '{}'::jsonb) || jsonb_build_object('proba', ${runId}::text)
    ) WHERE "id" = ${w.productId} AND "allegroOfferChoices" -> ${w.klucz} ->> 'proba' IS NULL`
  return liczba === 1
}

async function zwolnijProbe(db: Tx, w: PozycjaPublikacji, runId: string) {
  await db.$executeRaw`
    UPDATE "Product" SET "allegroOfferChoices" = "allegroOfferChoices" #- ARRAY[${w.klucz}, 'proba']
    WHERE "id" = ${w.productId} AND "allegroOfferChoices" -> ${w.klucz} ->> 'proba' = ${runId}`
}

const zapiszBlad = (w: PozycjaPublikacji, komunikat: string) => Object.assign(w, { statusPublikacji: 'BLAD', komunikat })

export async function publikujZaznaczoneAllegro(db: PrismaClient, payload: Prisma.JsonValue, deps: ZaleznosciPublikacji & { signal?: AbortSignal }) {
  const przebieg = obiekt(payload)['przebieg']
  if (typeof przebieg !== 'string' || !/^[a-z0-9_-]{1,64}$/i.test(przebieg)) return
  const p = await odczytajPublikacje(db, przebieg)
  if (!p?.pozycje.some(w => w.statusPublikacji === 'CZEKA' || w.statusPublikacji === 'SPRAWDZ')) return
  const { id, actorId, pozycje } = p
  const zapisz = (klient: Tx = db) => klient.importRun.update({ where: { id }, data: { stats: statystyki({ actorId, pozycje }) } })
  const zakonczProbe = (w: PozycjaPublikacji) => runTx(db, async tx => {
    await zapisz(tx)
    await zwolnijProbe(tx, w, id)
  })
  await db.importRun.update({ where: { id }, data: { status: 'RUNNING', finishedAt: null } })
  const pamiec = nowaPamiecPrzebiegu()
  for (const w of pozycje) {
    deps.signal?.throwIfAborted()
    if (w.statusPublikacji !== 'CZEKA' && w.statusPublikacji !== 'SPRAWDZ') continue
    try {
      const k = await kontekstPublikacji(db, w.productId, w.klucz, deps, pamiec)
      const konto = parseKodKonta(w.klucz)
      if (!k || konto?.channel !== 'ALLEGRO' || !(k.adapter instanceof AllegroZapisAdapter) || !k.konto.aktywne || !k.konto.wystawianieWlaczone) {
        w.komunikat = 'Sprawdź połączenie z tym kontem Allegro i uprawnienie do publikacji.'
        if (w.statusPublikacji === 'CZEKA') w.statusPublikacji = 'BLAD'
        await zapisz()
        continue
      }
      const adapter = k.adapter
      const get = getAllegro(adapter)
      if (w.statusPublikacji === 'CZEKA') {
        const tresc = trescPublikacjiAllegro(k)
        const powody = powodyBlokadyWystawienia(k.konto, k.podglad)
        if (powody.length || !tresc || skrotOferty(tresc) !== w.skrot) {
          zapiszBlad(w, powody.join(' ') || 'Oferta zmieniła się od podglądu. Przygotuj ją jeszcze raz.')
          await zapisz()
          continue
        }
        const jest = await allegroOfertyPoSygnaturze(get, k.produkt.sku)
        if (jest.length) {
          zapiszBlad(w, 'Na tym koncie istnieje oferta o tym SKU. Sprawdź ją w Allegro.')
          await zapisz()
          continue
        }
        w.statusPublikacji = 'SPRAWDZ'
        w.tresc = tresc
        const zajeta = await runTx(db, async tx => {
          if (!await zajmijPublikacje(tx, w, id)) return false
          await zapisz(tx)
          return true
        })
        if (!zajeta) {
          zapiszBlad(w, 'Trwa ustalanie wyniku poprzedniej próby publikacji tego produktu.')
          await zapisz()
          continue
        }
        deps.signal?.throwIfAborted()
        const r = await adapter.zapisOfert('POST', '/sale/product-offers', tresc).catch(e => {
          if (jestOdlozone(e) || e instanceof ReadOnlyViolation) return null
          throw e
        })
        if (!r || r.status === 429) {
          w.statusPublikacji = 'CZEKA'
          w.komunikat = 'Nic nie wysłano. Sprawdź konto i kontynuuj publikację za chwilę.'
          await zakonczProbe(w)
          continue
        }
        if (r.status >= 400 && r.status < 500 && ![408, 409].includes(r.status)) {
          const kody = kodyBledowAllegro(r.body)
          zapiszBlad(w, `Allegro odrzuciło publikację (HTTP ${r.status}${kody.length ? `, ${kody.join(', ')}` : ''}).`)
          await zakonczProbe(w)
          continue
        }
        const offerId = String(r.body?.id ?? '')
        if (ID_OFERTY.test(offerId)) w.offerId = offerId
        if (r.status === 202) {
          const operacja = sciezkaOperacji(r.location, k.acc?.config.apiUrl, w.offerId)
          if (operacja) w.operacja = operacja
        }
        await zapisz()
      }
      if (w.operacja) {
        const r = await adapter.operacjaOferty(w.operacja)
        if (r.status !== 303) {
          if (r.status === 422) {
            zapiszBlad(w, 'Allegro nie ukończyło publikacji. Sprawdź ofertę na tym koncie.')
            await zakonczProbe(w)
          } else {
            w.komunikat = 'Allegro jeszcze nie potwierdziło publikacji. Sprawdź ponownie za chwilę.'
            await zapisz()
          }
          continue
        }
        w.offerId = w.operacja.split('/')[3]!
        delete w.operacja
      }
      const sku = obiekt(w.tresc?.external)['id']
      const znalezione = typeof sku === 'string' ? await allegroOfertyPoSygnaturze(get, sku) : []
      const oferta = znalezione[0]
      if (znalezione.length !== 1 || !oferta || !ID_OFERTY.test(oferta.id) || (w.offerId && w.offerId !== oferta.id)) {
        w.komunikat = znalezione.length > 1 ? 'Kilka ofert ma to samo SKU na tym koncie. Sprawdź wynik ręcznie.' : 'Allegro jeszcze nie potwierdziło wyniku. Sprawdź ponownie za chwilę.'
        await zapisz()
        continue
      }
      const r = await get<Record<string, unknown>>(`/sale/product-offers/${oferta.id}`, [])
      if (r.status !== 200 || !r.body || String(r.body.id) !== oferta.id || !w.tresc || !potwierdzPublikacjeAllegro(w.tresc, r.body)) {
        w.komunikat = 'Oferta o tym SKU ma inny stan lub dane niż zatwierdzony podgląd. Sprawdź ją w Allegro.'
        await zapisz()
        continue
      }
      const wynik = await powiazPoWystawieniu(db, 'allegro', konto, w.productId, { kind: 'OK', idZewnetrzne: oferta.id, juzIstnialo: false, komunikat: 'Potwierdzono publikację w Allegro.' }, actorId)
      w.offerId = oferta.id
      w.statusPublikacji = 'OPUBLIKOWANA'
      w.komunikat = wynik.komunikat
      await zakonczProbe(w)
    } catch (e) {
      if (deps.signal?.aborted) throw e
      if (w.statusPublikacji === 'CZEKA' && e instanceof LimitTempaError) w.komunikat = 'Osiągnięto limit połączeń z Allegro. Kontynuuj publikację za chwilę.'
      else if (w.statusPublikacji === 'CZEKA') zapiszBlad(w, 'Nie udało się sprawdzić oferty w Allegro. Przygotuj ją ponownie.')
      else w.komunikat = 'Allegro nie potwierdziło wyniku. Wznowienie sprawdzi to samo konto i SKU.'
      await zapisz()
    }
  }
  await db.importRun.update({ where: { id }, data: { status: pozycje.every(w => w.statusPublikacji === 'OPUBLIKOWANA') ? 'OK' : 'PARTIAL', finishedAt: new Date() } })
}
