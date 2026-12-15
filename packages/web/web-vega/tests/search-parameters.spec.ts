import { describe, expect, it } from 'vitest'
import { resolveVegaSearchToolParameters } from '@deepseek-ai/dsh-web-vega'
import { vegaSearchParametersSchema } from '../src/search-parameters.ts'

describe('resolveVegaSearchToolParameters', () => {
  it('preserves the legacy direct-call shape when no depth is configured', () => {
    expect(resolveVegaSearchToolParameters({})).toBeUndefined()
    expect(resolveVegaSearchToolParameters({ maxResults: 4 })).toEqual({ max_results: 4 })
  })

  it.each([
    ['fast', {
      engine: 'exa', mode: 'instant', max_uses: 1, max_results: 3, search_context_size: 'low',
    }],
    ['balanced', {
      engine: 'exa', mode: 'auto', max_uses: 1, max_results: 5,
    }],
    ['deep', {
      engine: 'exa', mode: 'deep', max_uses: 1, max_results: 10, search_context_size: 'high',
    }],
  ] as const)('maps the built-in %s profile', (depth, expected) => {
    expect(resolveVegaSearchToolParameters({ depth })).toEqual(expected)
  })

  it('clamps the profile result count to the seam maxResults bound', () => {
    expect(resolveVegaSearchToolParameters({ depth: 'deep', maxResults: 4 })).toMatchObject({ max_results: 4 })
    expect(resolveVegaSearchToolParameters({ depth: 'fast', maxResults: 8 })).toMatchObject({ max_results: 3 })
  })

  it('overlays shared and profile configuration without dropping inherited profile fields', () => {
    expect(resolveVegaSearchToolParameters({
      depth: 'deep',
      maxResults: 6,
      shared: {
        engine: 'parallel',
        mode: 'basic',
        maxResults: 8,
        maxUses: 2,
        allowedDomains: ['docs.example'],
      },
      profiles: {
        deep: { mode: 'advanced', maxResults: 20 },
      },
    })).toEqual({
      engine: 'parallel',
      mode: 'advanced',
      max_uses: 2,
      max_results: 6,
      search_context_size: 'high',
      allowed_domains: ['docs.example'],
    })
  })


  it('treats empty array filters as absent and preserves an explicitly empty X search object', () => {
    expect(resolveVegaSearchToolParameters({
      shared: {
        allowedDomains: [],
        excludedDomains: [],
        xSearch: { allowedXHandles: [], excludedXHandles: [] },
      },
    })).toEqual({ x_search: {} })
    expect(resolveVegaSearchToolParameters({
      depth: 'fast',
      shared: { allowedDomains: ['shared.example'] },
      profiles: { fast: { allowedDomains: [] } },
    })).toMatchObject({ allowed_domains: ['shared.example'] })
  })

  it('maps excluded X handles without requiring the remaining X fields', () => {
    expect(resolveVegaSearchToolParameters({
      shared: { xSearch: { excludedXHandles: ['spam'] } },
    })).toEqual({ x_search: { excluded_x_handles: ['spam'] } })
  })

  it('maps the complete documented parameter surface to snake_case wire fields', () => {
    expect(resolveVegaSearchToolParameters({
      maxResults: 7,
      shared: {
        engine: 'native',
        mode: 'fast',
        maxResults: 9,
        maxUses: 2,
        maxTotalResults: 12,
        searchContextSize: 'medium',
        maxCharacters: 1200,
        userLocation: {
          type: 'approximate',
          city: 'San Francisco',
          region: 'California',
          country: 'US',
          timezone: 'America/Los_Angeles',
        },
        allowedDomains: ['example.com'],
        excludedDomains: ['reddit.com'],
        xSearch: {
          allowedXHandles: ['OpenRouterAI'],
          fromDate: '2025-01-01',
          toDate: '2025-12-31',
          enableImageUnderstanding: true,
          enableVideoUnderstanding: false,
        },
      },
    })).toEqual({
      engine: 'native',
      mode: 'fast',
      max_results: 7,
      max_uses: 2,
      max_total_results: 12,
      search_context_size: 'medium',
      max_characters: 1200,
      user_location: {
        type: 'approximate',
        city: 'San Francisco',
        region: 'California',
        country: 'US',
        timezone: 'America/Los_Angeles',
      },
      allowed_domains: ['example.com'],
      excluded_domains: ['reddit.com'],
      x_search: {
        allowed_x_handles: ['OpenRouterAI'],
        from_date: '2025-01-01',
        to_date: '2025-12-31',
        enable_image_understanding: true,
        enable_video_understanding: false,
      },
    })
  })
})

describe('vegaSearchParametersSchema', () => {
  it('rejects mutually exclusive X handle filters', () => {
    const schema = vegaSearchParametersSchema()
    expect(() => schema({
      xSearch: { allowedXHandles: ['a'], excludedXHandles: ['b'] },
    })).toThrow('xSearch cannot configure both allowedXHandles and excludedXHandles')
  })

  it('accepts valid parameter bounds', () => {
    const schema = vegaSearchParametersSchema()
    expect(schema({ maxResults: 25, maxCharacters: 100_000, xSearch: { excludedXHandles: ['b'] } }))
      .toMatchObject({ maxResults: 25, maxCharacters: 100_000 })
    expect(() => schema({ maxResults: 26 })).toThrow()
    expect(() => schema({ maxCharacters: 100_001 })).toThrow()
  })
})
