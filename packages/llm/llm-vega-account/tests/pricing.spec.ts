import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as Vega from '../src/index.ts'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it('prices a VEGA request in rubles from its published ruble tariffs', async () => {
  vi.stubEnv('VEGA_API_KEY', 'test-key')
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = String(input instanceof Request ? input.url : input)
    if (url === 'https://api.vega.chat/api/v1/models?include_pricing=1') {
      return Response.json({ data: [{
        id: 'openai/gpt-6.2-sol-pro',
        vega_pricing: {
          prompt_usd_per_1m: 2,
          prompt_rub_per_1m: 160,
          completion_usd_per_1m: 15,
          completion_rub_per_1m: 1500,
          input_cache_read_usd_per_1m: 0.5,
          input_cache_read_rub_per_1m: 40,
        },
      }] })
    }
    if (url.endsWith('/chat/completions')) {
      return new Response([
        'data: {"choices":[{"delta":{"content":"hello"},"index":0,"finish_reason":null}]}',
        '',
        'data: {"choices":[{"delta":{},"index":0,"finish_reason":"stop"}],"usage":{"prompt_tokens":1000,"completion_tokens":100,"total_tokens":1100,"prompt_tokens_details":{"cached_tokens":100}}}',
        '',
        'data: [DONE]',
        '',
        '',
      ].join('\n'), { headers: { 'content-type': 'text/event-stream' } })
    }
    throw new Error(`Unexpected endpoint ${url}`)
  }))
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(Vega)
  const prepared = await ctx.llm.prepareCall({ provider: 'api-vega', model: 'openai/gpt-6.2-sol-pro' })
  let usage: { costRub?: { total: number; input: number; output: number; cacheRead: number } } | undefined
  for await (const chunk of prepared.stream({ ...prepared.config, messages: [] })) {
    if (chunk.type === 'usage') usage = chunk.usage
  }
  expect(usage?.costRub?.input).toBeCloseTo(0.144)
  expect(usage?.costRub?.output).toBeCloseTo(0.15)
  expect(usage?.costRub?.cacheRead).toBeCloseTo(0.004)
  expect(usage?.costRub?.total).toBeCloseTo(0.298)
  await ctx.fiber.dispose()
})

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
