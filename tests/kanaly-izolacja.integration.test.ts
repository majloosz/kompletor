import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { przelaczRegule, zapiszRegule } from '@/lib/automaty/dane'
import { defaultRegistry } from '@/lib/adaptery/domyslne'
import { loadChannelAccounts } from '@/lib/adaptery/konta'
import { dodajKonto, wylaczKonto } from '@/lib/kanaly/konta'
import { zlecTestPoNaprawie } from '@/lib/kanaly/zadania'
import { dodajKonto as dodajKontoCli } from '@/scripts/konto-kanalu'
import { applyOrgPreset } from '@/lib/organizacje'
import { ORG_A, testDb, testSystemDb, truncateAll } from './db'

const db = testDb()
const opts = { actorId: 'test', env: { APP_MODE: 'self-host' }, registry: defaultRegistry() }

afterAll(async () => { await db.$disconnect() })
beforeEach(async () => { await truncateAll(db) })

describe('pilotaż cienia: aktywacja nowego konta', () => {
  it('tworzy nieaktywne konto z presetu nawet przy żądanej aktywacji', async () => {
    await applyOrgPreset(testSystemDb(), { id: ORG_A, slug: 'test-a', name: 'Firma testowa A', channels: [{ channel: 'WOO', channelAccountId: 'sklep', name: 'Sklep', adapterKey: 'woo.rest.v1', active: true }] })
    expect((await db.channelConfig.findFirstOrThrow({ where: { channel: 'WOO', channelAccountId: 'sklep' } })).active).toBe(false)
    expect((await loadChannelAccounts(db)).some((a) => a.channelAccountId === 'sklep')).toBe(false)
  })

  it('tworzy konto z CLI nieaktywne i nie udostępnia go odczytowi', async () => {
    await dodajKontoCli(db, defaultRegistry(), { kanal: 'SHOPER', konto: 'sklep1', nazwa: 'Sklep', adapter: 'shoper.rest.v1', config: { baseUrl: 'https://sklep.example' } }, 'test')
    expect((await db.channelConfig.findFirstOrThrow({ where: { channel: 'SHOPER', channelAccountId: 'sklep1' } })).active).toBe(false)
    expect((await loadChannelAccounts(db)).some((a) => a.channel === 'SHOPER')).toBe(false)
  })

  it('pozwala włączyć Allegro przy aktywnej regule ogólnej i potem kierować regułę na to konto', async () => {
    const ref = { channel: 'ALLEGRO', channelAccountId: 'sklep' } as const
    await db.channelConfig.create({ data: { ...ref, name: 'Allegro', adapterKey: 'allegro.v1', config: {}, active: false } })
    const regula = { name: 'Oznacz opłacone', event: 'OPLACONO', conditions: [], actions: [{ typ: 'oznacz', znacznik: 'gwiazdka' }] }
    const { id } = await zapiszRegule(db, { regula, enabled: true }, 'test')
    await wylaczKonto(db, ref, true, opts)
    expect(await db.channelConfig.findFirstOrThrow({ where: ref })).toMatchObject({ active: true, automationIsolation: false })
    expect(await db.automationRule.findUniqueOrThrow({ where: { id } })).toMatchObject({ enabled: true, conditions: [] })
    await db.channelConfig.updateMany({ where: ref, data: { automationIsolation: true } })
    const conditions = [{ typ: 'zrodlo', wartosci: ['ALLEGRO:sklep'] }]
    await zapiszRegule(db, { id, regula: { ...regula, conditions } }, 'test')
    await przelaczRegule(db, id, false, 'test')
    await przelaczRegule(db, id, true, 'test')
    expect(await db.automationRule.findUniqueOrThrow({ where: { id } })).toMatchObject({ enabled: true, conditions })
  })

  it('nie planuje odczytu przed wykluczeniem konta ze wszystkich aktywnych reguł', async () => {
    const ref = await dodajKonto(db, { adapterKey: 'woo.rest.v1', name: 'Sklep testowy', form: { baseUrl: 'https://sklep.example' } }, opts)
    expect((await loadChannelAccounts(db)).some((a) => a.channelAccountId === ref.channelAccountId)).toBe(false)
    expect(await zlecTestPoNaprawie(db, ref)).toBe('NIC')
    const rule = await db.automationRule.create({ data: { name: 'Anulowanie', event: 'W_STATUSIE_DNI', enabled: true, conditions: [], actions: [{ typ: 'anulujZamowienie' }] } })
    await expect(wylaczKonto(db, ref, true, opts)).rejects.toThrow(/wyklucz/)
    expect((await db.channelConfig.findFirstOrThrow({ where: ref })).active).toBe(false)
    await db.automationRule.update({ where: { id: rule.id }, data: { conditions: [{ typ: 'zrodlo', nie: true, wartosci: [`${ref.channel}:${ref.channelAccountId}`] }] } })
    await wylaczKonto(db, ref, true, opts)
    expect((await loadChannelAccounts(db)).some((a) => a.channelAccountId === ref.channelAccountId)).toBe(true)
  })

  it('chroni aktywne konto przed zmianą reguły i ponownym włączeniem niebezpiecznej reguły', async () => {
    const ref = await dodajKonto(db, { adapterKey: 'woo.rest.v1', name: 'Sklep testowy', form: { baseUrl: 'https://sklep.example' } }, opts)
    const conditions = [{ typ: 'zrodlo', nie: true, wartosci: [`${ref.channel}:${ref.channelAccountId}`] }]
    const regula = { name: 'Oznacz opłacone', event: 'OPLACONO', conditions, actions: [{ typ: 'oznacz', znacznik: 'gwiazdka' }] }
    const { id } = await zapiszRegule(db, { regula, enabled: true }, 'test')
    await wylaczKonto(db, ref, true, opts)
    await expect(zapiszRegule(db, { id, regula: { ...regula, conditions: [] } }, 'test')).rejects.toThrow(/musi wykluczać/)
    expect(await db.automationRule.findUniqueOrThrow({ where: { id }, select: { conditions: true, enabled: true } })).toEqual({ conditions, enabled: true })
    await przelaczRegule(db, id, false, 'test')
    await zapiszRegule(db, { id, regula: { ...regula, conditions: [] } }, 'test')
    await expect(przelaczRegule(db, id, true, 'test')).rejects.toThrow(/musi wykluczać/)
    expect((await db.automationRule.findUniqueOrThrow({ where: { id } })).enabled).toBe(false)
  })

  it('współbieżna aktywacja i edycja reguły nie mogą obie naruszyć izolacji', async () => {
    const ref = await dodajKonto(db, { adapterKey: 'woo.rest.v1', name: 'Sklep testowy', form: { baseUrl: 'https://sklep.example' } }, opts)
    const conditions = [{ typ: 'zrodlo', nie: true, wartosci: [`${ref.channel}:${ref.channelAccountId}`] }]
    const regula = { name: 'Oznacz opłacone', event: 'OPLACONO', conditions, actions: [{ typ: 'oznacz', znacznik: 'gwiazdka' }] }
    const { id } = await zapiszRegule(db, { regula, enabled: true }, 'test')
    const other = testDb()
    try {
      const [activation, edit] = await Promise.allSettled([
        wylaczKonto(db, ref, true, opts),
        zapiszRegule(other, { id, regula: { ...regula, conditions: [] } }, 'test'),
      ])
      const account = await db.channelConfig.findFirstOrThrow({ where: ref })
      const rule = await db.automationRule.findUniqueOrThrow({ where: { id } })
      if (activation.status === 'fulfilled') {
        expect(edit).toMatchObject({ status: 'rejected', reason: { message: expect.stringMatching(/musi wykluczać/) } })
        expect(account.active).toBe(true)
        expect(rule.conditions).toEqual(conditions)
      } else {
        expect(activation.reason).toMatchObject({ message: expect.stringMatching(/wyklucz/) })
        expect(edit.status).toBe('fulfilled')
        expect(account.active).toBe(false)
        expect(rule.conditions).toEqual([])
      }
    } finally {
      await other.$disconnect()
    }
  })

})
