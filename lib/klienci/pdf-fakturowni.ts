import type { FakturowniaDokument } from '@prisma/client'
import { kluczeKlientowZEnv } from './szyfr'
import { openSecret, sealSecret, type Env } from '../sekrety'

export function zapakujPdf(env: Env, d: FakturowniaDokument, pdf: Uint8Array) {
  const s = sealSecret(kluczeKlientowZEnv(env), d.organizationId, `pdf:${d.id}:${d.saleId}`, Buffer.from(pdf).toString('base64'))
  return {
    pdfCiphertext: new Uint8Array(s.ciphertext), pdfIv: new Uint8Array(s.iv),
    pdfAuthTag: new Uint8Array(s.authTag), pdfKeyVersion: s.keyVersion,
  }
}

export function rozpakujPdf(env: Env, d: FakturowniaDokument): string {
  if (!d.pdfCiphertext || !d.pdfIv || !d.pdfAuthTag || !d.pdfKeyVersion) throw new Error('Niekompletny załącznik PDF.')
  return openSecret(kluczeKlientowZEnv(env), d.organizationId, `pdf:${d.id}:${d.saleId}`, {
    ciphertext: d.pdfCiphertext, iv: d.pdfIv, authTag: d.pdfAuthTag, keyVersion: d.pdfKeyVersion,
  })
}
