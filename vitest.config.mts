import { relative } from 'node:path'
import { BaseSequencer, type TestSpecification } from 'vitest/node'
import { defineConfig } from 'vitest/config'
import tsconfigPaths from 'vite-tsconfig-paths'

// Domyślny podział Vitest skupia cztery najdłuższe pliki w grupach 1 i 3.
class GrupyIntegracji extends BaseSequencer {
  override async shard(files: TestSpecification[]) {
    const grupa = await super.shard(files)
    const { shard, root } = this.ctx.config
    if (shard?.count !== 4) return grupa

    const przeniesione = new Map([
      ['tests/fakturownia-obieg.integration.test.ts', 2],
      ['tests/obieg-zamowienia.integration.test.ts', 4],
    ])
    const domyslne = new Set(grupa)
    return files.filter((plik) => {
      const cel = przeniesione.get(relative(root, plik.moduleId).replaceAll('\\', '/'))
      return cel === undefined ? domyslne.has(plik) : cel === shard.index
    })
  }
}

// Tryby: `unit` (bez bazy), `integration` (baza TEST_DATABASE_URL z docker-compose), domyślnie oba.
// agent-druku/ to osobny pakiet z własnym package.json i vitest — tu pomijany.
export default defineConfig(({ mode }) => ({
  plugins: [tsconfigPaths()],
  test: {
    environment: 'node',
    ...(mode === 'integration' ? { sequence: { sequencer: GrupyIntegracji } } : {}),
    include:
      mode === 'unit'
        ? ['**/*.test.ts']
        : mode === 'integration'
          ? ['**/*.integration.test.ts']
          : ['**/*.test.ts'],
    exclude: ['node_modules/**', '.next/**', 'agent-druku/**', ...(mode === 'unit' ? ['**/*.integration.test.ts'] : [])],
    globalSetup: mode === 'unit' ? [] : ['./tests/global-setup.ts'],
    fileParallelism: mode === 'unit',
    // tryb nadania bez blokad (pilotaż 2026-12-18, lib/wysylka/bez-blokad.ts) jest domyślnie włączony na produkcji;
    // testy domyślnie sprawdzają pełne blokady (ZK, tryb konta), a tryb bez blokad włączają same (vi.stubEnv)
    env: { NADANIE_BEZ_BLOKAD: '0' },
    // reset bazy w beforeEach zakłada też firmy testowe (ok. 1,5–3 s, pod obciążeniem więcej)
    ...(mode === 'unit' ? {} : { hookTimeout: 60_000, testTimeout: 30_000 }),
  },
}))
