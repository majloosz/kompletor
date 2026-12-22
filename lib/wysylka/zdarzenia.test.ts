// Granice zdarzenia „numer nadania gotowy” (lib/wysylka/zdarzenia.ts): który przewoźnik idzie do kanału razem z numerem
// (`przewoznikDoKanalu`, używane przez plan zapisów NADANIE w lib/kanaly/zapis-host.ts i przez ręczny numer w
// lib/wysylka/reczna.ts) oraz kształt wiersza AuditLog zapisywanego przez `zglosNumerNadania`. Plan zapisów czyta z tego
// wiersza pola `orderId`, `trackingNumber` i `carrier` (`a.after->>'…'`), więc testy pilnują tych kluczy.
// Bez bazy i sieci: transakcja to atrapa z samym `auditLog.create`.
import type { Prisma } from '@prisma/client'
import { describe, expect, it, vi } from 'vitest'
import { NUMER_NADANIA_GOTOWY, type NumerNadaniaGotowy, przewoznikDoKanalu, zglosNumerNadania } from './zdarzenia'

describe('przewoznikDoKanalu: przewoźnik z przesyłki', () => {
  it('znany przewoźnik przesyłki wygrywa z przewoźnikiem zamówienia', () => {
    expect(przewoznikDoKanalu('PACZKOMATY', 'DPD')).toBe('PACZKOMATY')
    expect(przewoznikDoKanalu('DPD', 'INPOST_KURIER')).toBe('DPD')
    expect(przewoznikDoKanalu('POCZTA_POLSKA', 'BRAK')).toBe('POCZTA_POLSKA')
  })

  it('przewoźnik przesyłki inny niż BRAK wygrywa także z zamówieniem ALLEGRO', () => {
    expect(przewoznikDoKanalu('PACZKOMATY', 'ALLEGRO')).toBe('PACZKOMATY')
    expect(przewoznikDoKanalu('DPD', 'ALLEGRO')).toBe('DPD')
  })

  it('przesyłka ALLEGRO zostaje ALLEGRO bez względu na zamówienie', () => {
    expect(przewoznikDoKanalu('ALLEGRO', 'DPD')).toBe('ALLEGRO')
    expect(przewoznikDoKanalu('ALLEGRO', 'ALLEGRO')).toBe('ALLEGRO')
    expect(przewoznikDoKanalu('ALLEGRO', null)).toBe('ALLEGRO')
  })

  it('przewoźnik przesyłki przy braku przewoźnika zamówienia (null, undefined, pusty tekst)', () => {
    for (const z of [null, undefined, '']) expect(przewoznikDoKanalu('GLS', z), String(z)).toBe('GLS')
  })
})

describe('przewoznikDoKanalu: „BRAK” z przesyłki nadanej poza Kompletorem', () => {
  it('„BRAK” bierze przewoźnika zamówienia', () => {
    expect(przewoznikDoKanalu('BRAK', 'DPD')).toBe('DPD')
    expect(przewoznikDoKanalu('BRAK', 'PACZKOMATY')).toBe('PACZKOMATY')
    expect(przewoznikDoKanalu('BRAK', 'OSOBISTY')).toBe('OSOBISTY')
  })

  it('wyjątek: „BRAK” przy zamówieniu ALLEGRO zostaje „BRAK” (świadomie inny przewoźnik)', () => {
    expect(przewoznikDoKanalu('BRAK', 'ALLEGRO')).toBe('BRAK')
  })

  it('„BRAK” przy zamówieniu bez przewoźnika (null, undefined, pusty tekst) daje „BRAK”', () => {
    for (const z of [null, undefined, '']) expect(przewoznikDoKanalu('BRAK', z), String(z)).toBe('BRAK')
  })

  it('„BRAK” przy zamówieniu „BRAK” daje „BRAK”', () => {
    expect(przewoznikDoKanalu('BRAK', 'BRAK')).toBe('BRAK')
  })
})

describe('przewoznikDoKanalu: brak przewoźnika przesyłki', () => {
  it('null, undefined i pusty tekst biorą przewoźnika zamówienia', () => {
    for (const p of [null, undefined, '']) expect(przewoznikDoKanalu(p, 'DPD'), String(p)).toBe('DPD')
  })

  it('wyjątek ALLEGRO dotyczy tylko „BRAK”: pusty przewoźnik przesyłki przy zamówieniu ALLEGRO daje ALLEGRO', () => {
    for (const p of [null, undefined, '']) expect(przewoznikDoKanalu(p, 'ALLEGRO'), String(p)).toBe('ALLEGRO')
  })

  it('oba puste (null, undefined, pusty tekst w każdym układzie) dają „BRAK”', () => {
    const puste = [null, undefined, '']
    for (const p of puste) for (const z of puste) expect(przewoznikDoKanalu(p, z), `${String(p)}/${String(z)}`).toBe('BRAK')
  })

  it('pusty przewoźnik przesyłki i zamówienie „BRAK” dają „BRAK”', () => {
    expect(przewoznikDoKanalu(null, 'BRAK')).toBe('BRAK')
    expect(przewoznikDoKanalu('', 'BRAK')).toBe('BRAK')
  })
})

describe('przewoznikDoKanalu: dokładne porównanie tekstu', () => {
  it('„BRAK” rozpoznawane tylko wielkimi literami i bez białych znaków; inne zapisy idą do kanału bez zmian', () => {
    for (const p of ['brak', 'Brak', ' BRAK', 'BRAK ', 'BRAK\n']) expect(przewoznikDoKanalu(p, 'DPD'), JSON.stringify(p)).toBe(p)
  })

  it('wyjątek ALLEGRO tylko dla zamówienia zapisanego dokładnie „ALLEGRO”', () => {
    expect(przewoznikDoKanalu('BRAK', 'allegro')).toBe('allegro')
    expect(przewoznikDoKanalu('BRAK', 'Allegro')).toBe('Allegro')
    expect(przewoznikDoKanalu('BRAK', ' ALLEGRO')).toBe(' ALLEGRO')
  })

  it('same białe znaki w przewoźniku przesyłki to niepusty tekst: idą do kanału jak są', () => {
    expect(przewoznikDoKanalu(' ', 'DPD')).toBe(' ')
    expect(przewoznikDoKanalu('\t', null)).toBe('\t')
  })

  it('same białe znaki w przewoźniku zamówienia przy „BRAK” idą do kanału jak są', () => {
    expect(przewoznikDoKanalu('BRAK', ' ')).toBe(' ')
    expect(przewoznikDoKanalu(null, ' ')).toBe(' ')
  })

  it('nieznany przewoźnik bez skracania (długość przycina dopiero plan zapisów do 40 znaków)', () => {
    const dlugi = 'X'.repeat(41)
    expect(przewoznikDoKanalu(dlugi, 'DPD')).toBe(dlugi)
    expect(przewoznikDoKanalu('BRAK', dlugi)).toBe(dlugi)
    expect(przewoznikDoKanalu(null, dlugi)).toBe(dlugi)
  })
})

function atrapaTx(create: (args: unknown) => Promise<unknown> = async () => ({})) {
  const fn = vi.fn(create)
  return { tx: { auditLog: { create: fn } } as unknown as Prisma.TransactionClient, create: fn }
}

const zdarzenie = (z: Partial<NumerNadaniaGotowy> = {}): NumerNadaniaGotowy => ({
  shipmentId: 'sh_1',
  orderId: 'o_1',
  packageNo: 1,
  carrier: 'PACZKOMATY',
  adapterKey: 'inpost.shipx.v1',
  trackingNumber: '123456789012345678901234',
  ...z,
})

describe('zglosNumerNadania: wiersz AuditLog', () => {
  it('nazwa zdarzenia to NUMER_NADANIA_GOTOWY', () => {
    expect(NUMER_NADANIA_GOTOWY).toBe('NUMER_NADANIA_GOTOWY')
  })

  it('jeden zapis: entity NUMER_NADANIA_GOTOWY, entityId = id przesyłki, actorId bez zmian, after = całe zdarzenie', async () => {
    const { tx, create } = atrapaTx()
    const z = zdarzenie()
    await zglosNumerNadania(tx, z, 'user:u_1')
    expect(create).toHaveBeenCalledTimes(1)
    expect(create).toHaveBeenCalledWith({
      data: { entity: 'NUMER_NADANIA_GOTOWY', entityId: 'sh_1', actorId: 'user:u_1', after: { ...z } },
    })
  })

  it('after ma klucze czytane przez plan zapisów do kanału (orderId, trackingNumber, carrier)', async () => {
    const { tx, create } = atrapaTx()
    await zglosNumerNadania(tx, zdarzenie({ orderId: 'o_9', trackingNumber: 'NR-1', carrier: 'DPD' }), 'system:wysylka')
    const after = (create.mock.calls[0]?.[0] as { data: { after: Record<string, unknown> } }).data.after
    expect(after.orderId).toBe('o_9')
    expect(after.trackingNumber).toBe('NR-1')
    expect(after.carrier).toBe('DPD')
    expect(Object.keys(after).sort()).toEqual(['adapterKey', 'carrier', 'orderId', 'packageNo', 'shipmentId', 'trackingNumber'])
  })

  it('after to kopia: inny obiekt niż przekazany, a przekazany obiekt bez zmian', async () => {
    const { tx, create } = atrapaTx()
    const z = zdarzenie()
    const przed = { ...z }
    await zglosNumerNadania(tx, z, 'user:u_1')
    const after = (create.mock.calls[0]?.[0] as { data: { after: unknown } }).data.after
    expect(after).not.toBe(z)
    expect(after).toEqual(z)
    expect(z).toEqual(przed)
  })

  it('entityId to id przesyłki, nie zamówienia (dosyłka i paczka n mają własny wiersz)', async () => {
    const { tx, create } = atrapaTx()
    await zglosNumerNadania(tx, zdarzenie({ shipmentId: 'sh_2', orderId: 'o_1', packageNo: 2 }), 'user:u_1')
    const data = (create.mock.calls[0]?.[0] as { data: { entityId: string; after: { packageNo: number } } }).data
    expect(data.entityId).toBe('sh_2')
    expect(data.after.packageNo).toBe(2)
  })

  it('funkcja nie sprawdza numeru ani przewoźnika: pusty numer i przewoźnik BRAK też trafiają do wiersza', async () => {
    const { tx, create } = atrapaTx()
    await zglosNumerNadania(tx, zdarzenie({ trackingNumber: '', carrier: 'BRAK' }), '')
    const data = (create.mock.calls[0]?.[0] as { data: { actorId: string; after: { trackingNumber: string; carrier: string } } }).data
    expect(data.actorId).toBe('')
    expect(data.after.trackingNumber).toBe('')
    expect(data.after.carrier).toBe('BRAK')
  })

  it('pola spoza typu w przekazanym obiekcie też trafiają do after (kopia przez rozwinięcie)', async () => {
    const { tx, create } = atrapaTx()
    const z = { ...zdarzenie(), dodatkowe: 'x' } as NumerNadaniaGotowy
    await zglosNumerNadania(tx, z, 'user:u_1')
    const after = (create.mock.calls[0]?.[0] as { data: { after: Record<string, unknown> } }).data.after
    expect(after.dodatkowe).toBe('x')
  })

  it('błąd zapisu przechodzi do wywołującego (transakcja się wycofa)', async () => {
    const { tx } = atrapaTx(async () => {
      throw new Error('zapis odrzucony')
    })
    await expect(zglosNumerNadania(tx, zdarzenie(), 'user:u_1')).rejects.toThrow('zapis odrzucony')
  })

  it('zwraca undefined, nie wynik zapisu', async () => {
    const { tx } = atrapaTx(async () => ({ id: 'a_1' }))
    await expect(zglosNumerNadania(tx, zdarzenie(), 'user:u_1')).resolves.toBeUndefined()
  })
})
