import { afterEach, expect, it, vi } from 'vitest'
import { decodeVegaModel, requestVegaListing, requestVegaPricing } from '../src/listing.ts'

afterEach(() => { vi.unstubAllGlobals() })

it('loads the authenticated model whitelist and excludes models that cannot serve chat', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({ data: [
    { id: 'deepseek/deepseek-v4.1-flash', name: 'VEGA Flash' },
    { id: 'example/vision', name: 'VEGA Vision', architecture: { input_modalities: ['text', 'image'], output_modalities: ['text'] } },
    { id: 'example/speech', architecture: { output_modalities: ['audio'] } },
  ] }))
  vi.stubGlobal('fetch', fetch)
  const url = 'https://api.vega.chat/api/v1/models'
  const headers = { authorization: 'Bearer sk-apivega-test' }
  const signal = new AbortController().signal

  await expect(requestVegaListing(url, headers, signal)).resolves.toMatchObject({
    entries: [
      { id: 'deepseek/deepseek-v4.1-flash', name: 'VEGA Flash', capabilities: { facts: { inputModalities: ['text'] } } },
      { id: 'example/vision', name: 'VEGA Vision', capabilities: { facts: { inputModalities: ['text', 'image'] } } },
    ],
    skipped: 1,
  })
  expect(fetch).toHaveBeenCalledTimes(1)
  const [endpoint, request] = fetch.mock.calls[0]!
  expect(endpoint).toBe(url)
  expect(request).toMatchObject({ redirect: 'error', signal })
  expect(new Headers(request?.headers).get('authorization')).toBe(headers.authorization)
})

it('decodes reasoning controls and supported request parameters', () => {
  expect(decodeVegaModel({
    id: 'minimax/minimax-m4',
    reasoning: {
      mandatory: true,
      default_enabled: true,
      supported_efforts: ['max', 'xhigh', 'high', 'medium', 'low'],
      default_effort: 'max',
      supports_max_tokens: true,
    },
    supported_parameters: ['max_tokens', 'reasoning'],
  })).toMatchObject({
    capabilities: {
      facts: {
        reasoning: {
          mandatory: true,
          defaultEnabled: true,
          supportedEfforts: ['max', 'xhigh', 'high', 'medium', 'low'],
          defaultEffort: 'max',
          supportsMaxTokens: true,
        },
        supportedParameters: ['max_tokens', 'reasoning'],
      },
    },
  })
})

it('uses the smaller published output limit', () => {
  expect(decodeVegaModel({ id: 'example/model', top_provider: { max_completion_tokens: 300_000 }, per_request_limits: { completion_tokens: 262_144 } }))
    .toMatchObject({ capabilities: { facts: { maxOutputTokens: 262_144 } } })
})

it('decodes VEGA /pricing output rates in RUB and USD per 1M tokens', async () => {
  const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValue(Response.json({
    data: [
      { id: 'openai/gpt-6.2-sol-pro', completion_rub_per_1m: 1500, completion_usd_per_1m: 15 },
      { model: 'anthropic/claude-opus-4', completion_rub_per_1m: '7500', completion_usd_per_1m: '75', input_cache_read_rub_per_1m: null },
      { id: 'example/no-price', completion_rub_per_1m: null, completion_usd_per_1m: null },
    ],
    pagination: { total_pages: 1 },
  }))
  vi.stubGlobal('fetch', fetch)
  const result = await requestVegaPricing(
    'https://api.vega.chat/api/v1/pricing',
    { authorization: 'Bearer sk-apivega-test' },
    new AbortController().signal,
  )
  expect(result.get('openai/gpt-6.2-sol-pro')).toEqual({ outputUsdPer1m: 15, outputRubPer1m: 1500 })
  expect(result.get('anthropic/claude-opus-4')).toEqual({ outputUsdPer1m: 75, outputRubPer1m: 7500 })
  expect(result.has('example/no-price')).toBe(false)
})
