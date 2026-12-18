import type { PrismaClient } from '@prisma/client'
import { pdfFakturyZamowienia } from '../dokumenty/pdf'
import { lockOrder, moveOrderInTx } from '../rdzen/przejscia'
import { runTx } from '../rdzen/stan'
import { BladPrzekazania, przekazDoAllegro } from './allegro'
import { kluczKontaFakturowni, type KlientFakturowni } from './klient'
import { czyZamowienieWObieguZk } from './obieg-zk'
import { parseUstawieniaFakturowni } from './ustawienia'
import { wyczyscStatusDokumentuZkTx } from './statusy-obiegu'
import type { ZaleznosciPrzebiegu } from './zadanie'
import { zapakujPdf } from '../klienci/pdf-fakturowni'
import { paczkaOdlozona } from '../wysylka/druk-paczki'

export async function zakonczDokument(db: PrismaClient, api: KlientFakturowni, id: string, deps: ZaleznosciPrzebiegu, now: Date) {
  const d = await db.fakturowniaDokument.findFirstOrThrow({ where: { id }, include: { order: true, shipment: true } })
  const o = d.order
  if (d.completedAt || d.state !== 'UZGODNIONY' || !d.invoiceAttemptId || !d.saleId || !d.wzId ||
      o.status !== 'SPAKOWANE' || o.pendingAction || o.packageNo !== d.packageNo ||
      d.shipment.state !== 'UTWORZONA' || !d.shipment.trackingNumber || !d.shipment.labelFetchedAt ||
      d.providerAccountKey !== kluczKontaFakturowni(api)) return false
  const actorId = 'system:fakturownia'
  const pdf = await pdfFakturyZamowienia(db, o.id, { actorId, attemptId: d.invoiceAttemptId, secrets: deps.secrets, fetch: deps.fetch })
  if (!pdf.numer) throw new BladPrzekazania('Brak numeru dokumentu sprzedaży.')
  if (!d.pdfSavedAt) {
    await db.fakturowniaDokument.update({ where: { id }, data: { ...zapakujPdf(deps.secrets.env, d, pdf.bytes), pdfSavedAt: now } })
  }
  if (o.channel === 'ALLEGRO' && !d.allegroDocumentId) {
    const allegroDocumentId = await przekazDoAllegro(db, api, d, o, pdf.bytes, pdf.numer, deps.secrets, deps.fetch)
    await db.fakturowniaDokument.update({ where: { id }, data: { allegroDocumentId } })
  }
  return runTx(db, async tx => {
    const order = await lockOrder(tx, o.id)
    const org = await tx.organization.findFirstOrThrow({ select: { settings: true } })
    const u = parseUstawieniaFakturowni(org.settings)
    if (order.status !== 'SPAKOWANE' || order.packageNo !== d.packageNo || order.pendingAction ||
        !u.dokumenty || !await czyZamowienieWObieguZk(tx, order, u)) return false
    // paczka odłożona do wyjaśnienia (także w trakcie tej finalizacji): „Wysłane” i numer dla sklepu czekają na wznowienie
    if (await paczkaOdlozona(tx, o.id, d.shipmentId)) return false
    const s = await tx.shipment.findFirst({ where: { id: d.shipmentId, state: 'UTWORZONA' }, select: { trackingNumber: true } })
    if (!s?.trackingNumber || s.trackingNumber !== d.shipment.trackingNumber) throw new BladPrzekazania('Sprawdź numer przesyłki przed zamknięciem.')
    await tx.fakturowniaDokument.update({ where: { id }, data: { completedAt: now, deliveryError: null } })
    // ponowienie po „Błąd” się udało: błąd schodzi razem z przejściem do „Wysłane” (workflow krok 3)
    await wyczyscStatusDokumentuZkTx(tx, o.id, 'Dokument i PDF zapisane w Kompletorze. Zamówienie wysłane.')
    const ctx = { actorId, now, trackingNo: s.trackingNumber }
    await moveOrderInTx(tx, o.id, 'DO_WYSLANIA', ctx)
    await moveOrderInTx(tx, o.id, 'WYSLANE', ctx)
    return true
  })
}
