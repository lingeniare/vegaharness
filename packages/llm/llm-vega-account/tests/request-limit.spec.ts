import { afterEach, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import * as Vega from '../src/index.ts'

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })

it.each([
  { listed: 524_288, expected: 128_000 },
  { listed: 32_000, expected: 32_000 },
])('sends output limit $expected when listing advertises $listed', async ({ listed, expected }) => {
  vi.stubEnv('VEGA_API_KEY', 'test-key')
  const requests: Record<string, unknown>[] = []
  const requestHeaders: Headers[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    const model = {
      id: 'minimax/minimax-m4',
      context_length: 1_000_000,
      top_provider: { max_completion_tokens: listed },
      supported_parameters: ['max_tokens', 'reasoning'],
      reasoning: { mandatory: true, default_enabled: true, supported_efforts: ['max', 'high'], default_effort: 'max' },
    }
    if (url.includes('/models?')) return Response.json({ data: [model] })
    if (url.endsWith('/chat/completions')) {
      if (typeof init?.body !== 'string') throw new Error('chat completion request body is not text')
      requests.push(JSON.parse(init.body) as Record<string, unknown>)
      requestHeaders.push(new Headers(init?.headers))
      return new Response('data: {"choices":[{"delta":{"content":"hello"},"index":0,"finish_reason":null}]}\n\ndata: {"choices":[{"delta":{},"index":0,"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { 'content-type': 'text/event-stream' } })
    }
    throw new Error(`Unexpected endpoint ${url}`)
  }))
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(Vega)
  const prepared = await ctx.llm.prepareCall({ provider: 'api-vega', model: 'minimax/minimax-m4' })
  expect(prepared.config.maxTokens).toBe(expected)
  expect(prepared.config.reasoningEffort).toBe('max')
  for await (const _chunk of prepared.stream({ ...prepared.config, messages: [] })) { /* consume response */ }
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ max_tokens: expected, reasoning: { effort: 'max' } })
  expect(requests[0]).not.toHaveProperty('max_completion_tokens')
  expect(requestHeaders[0]?.get('x-openrouter-title')).toBe('VEGA')
  await ctx.fiber.dispose()
})
