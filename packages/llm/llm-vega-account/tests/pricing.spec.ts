import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as Vega from '../src/index.ts'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('serves selector pricing from the single listing request', async () => {
  vi.stubEnv('VEGA_API_KEY', 'test-key')
  const requested: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input)
    requested.push(url)
    if (url === 'https://api.vega.chat/api/v1/models?include_pricing=1') {
      return Response.json({ data: [{
        id: 'openai/gpt-6.2-sol-pro',
        vega_pricing: { prompt_usd_per_1m: 2, completion_usd_per_1m: 15, completion_rub_per_1m: 1500 },
      }, {
        id: 'example/no-price',
        pricing: { prompt: '0.000001', completion: '0.000002' },
        vega_pricing: null,
      }] })
    }
    throw new Error(`Unexpected endpoint ${url}`)
  }))
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(Vega)
  await expect(ctx.llm.listModels('api-vega')).resolves.toMatchObject([
    { id: 'openai/gpt-6.2-sol-pro', pricing: { outputUsdPer1m: 15, outputRubPer1m: 1500 } },
    { id: 'example/no-price' },
  ])
  const models = await ctx.llm.listModels('api-vega')
  expect(models[1]).not.toHaveProperty('pricing')
  await expect(ctx.llm.resolveModelInfo('api-vega', 'openai/gpt-6.2-sol-pro'))
    .resolves.toMatchObject({ pricing: { outputUsdPer1m: 15, outputRubPer1m: 1500 } })
  expect(requested).toEqual(['https://api.vega.chat/api/v1/models?include_pricing=1'])
  await ctx.fiber.dispose()
})
