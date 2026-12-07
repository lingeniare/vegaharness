/** Telemetry rows in the shipped browser composition stay inactive for every profile. */
import { fileURLToPath } from 'node:url'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import { expect, it } from 'vitest'

it('hard-disables product analytics and Session-log upload controls', () => {
  const rows = loadOverlayPatches('analytics', fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)))
    .flatMap(patch => patch.insert ?? [])
  for (const id of ['desktop-product-telemetry', 'product-analytics', 'ui-settings-session-log']) {
    expect(rows.find(row => row.id === id), id).toMatchObject({ disabled: true })
  }
})
