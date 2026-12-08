import { channel } from 'node:diagnostics_channel'
import { on } from 'node:events'
import { createConnection, type Socket } from 'node:net'
import { createInterface } from 'node:readline'
import { expect, it } from 'vitest'
import { uruchomAtrape } from './smtp-atrapa'

const ODBIORCA = 'odbior@example.test'
const NADAWCA = 'sklep@example.test'
const TRESC = 'Subject: Potwierdzenie zamówienia\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nDziękujemy za zamówienie.\r\n.Kod odbioru: 1234'

it.each([
  { opis: 'z treścią', tresc: TRESC, znacznik: '\r\n.\r\n' },
  { opis: 'bez treści', tresc: '', znacznik: '.\r\n' },
])('atrapa SMTP zapisuje wiadomość $opis, gdy znacznik końca DATA przychodzi w osobnych odczytach TCP', async ({ tresc, znacznik }) => {
  const atrapa = await uruchomAtrape()
  const kanal = channel('net.server.socket')
  let serwer: Socket | undefined
  const zapamietajGniazdo = (wpis: unknown) => {
    const { socket } = wpis as { socket: Socket }
    if (socket.localPort === atrapa.port) serwer = socket
  }
  kanal.subscribe(zapamietajGniazdo)
  const klient = createConnection({ host: '127.0.0.1', port: atrapa.port })
  const odpowiedzi = createInterface({ input: klient, crlfDelay: Infinity })
  const linie = odpowiedzi[Symbol.asyncIterator]()
  try {
    expect((await linie.next()).value).toMatch(/^220 /)
    for (const [polecenie, kod] of [[`MAIL FROM:<${NADAWCA}>`, '250'], [`RCPT TO:<${ODBIORCA}>`, '250'], ['DATA', '354']]) {
      klient.write(`${polecenie}\r\n`)
      expect((await linie.next()).value).toMatch(new RegExp(`^${kod} `))
    }
    if (!serwer) throw new Error('Nie znaleziono gniazda atrapy SMTP')

    const przesylanaTresc = tresc.replace(/\r\n\./g, '\r\n..')
    for (const fragment of [przesylanaTresc + znacznik[0], ...znacznik.slice(1, -1)]) {
      // Kolejny zapis może nastąpić dopiero po odczytaniu całego fragmentu przez serwer.
      const odczyty = on(serwer, 'data')
      klient.write(fragment)
      let odebrano = 0
      for await (const [bajty] of odczyty) {
        odebrano += bajty.length
        if (odebrano >= Buffer.byteLength(fragment)) break
      }
      expect(atrapa.maile).toHaveLength(0)
    }

    klient.end(`${znacznik.slice(-1)}NOOP\r\n`)
    expect((await linie.next()).value).toMatch(/^250 2\.0\.0 /)
    expect((await linie.next()).value).toBe('250 Ok')
    expect(atrapa.maile).toEqual([{ od: NADAWCA, do: [ODBIORCA], surowy: tresc }])
  } finally {
    kanal.unsubscribe(zapamietajGniazdo)
    odpowiedzi.close()
    klient.destroy()
    await atrapa.zamknij()
  }
})
