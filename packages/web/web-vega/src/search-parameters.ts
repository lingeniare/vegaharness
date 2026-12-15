/**
 * OpenRouter `openrouter:web_search` parameter configuration and resolution.
 * The config surface uses camelCase; the exact wire body recorded in Session
 * events uses the server tool's snake_case parameter names.
 */

import z from '@deepseek-ai/schemastery'
import type { WebSearchDepth } from '@deepseek-ai/dsh-web'

/** Search engines documented for `openrouter:web_search`. */
export const VEGA_SEARCH_ENGINES = ['auto', 'native', 'exa', 'firecrawl', 'parallel', 'perplexity'] as const

/** One search engine documented for `openrouter:web_search`. */
export type VegaSearchEngine = typeof VEGA_SEARCH_ENGINES[number]

/** Engine-specific modes documented for Exa and Parallel. Other engines ignore `mode`. */
export const VEGA_SEARCH_MODES = [
  'instant', 'fast', 'auto', 'deep-lite', 'deep', 'deep-reasoning',
  'turbo', 'basic', 'advanced',
] as const

/** One engine-specific mode documented for `openrouter:web_search`. */
export type VegaSearchMode = typeof VEGA_SEARCH_MODES[number]

/** Approximate user location configuration; every field is optional in the server tool. */
export interface VegaSearchUserLocationConfig {
  /** Location kind; only approximate location is documented. */
  readonly type?: 'approximate'
  /** City name used for approximate location. */
  readonly city?: string
  /** Region or state used for approximate location. */
  readonly region?: string
  /** Country code or name used for approximate location. */
  readonly country?: string
  /** IANA timezone used for approximate location. */
  readonly timezone?: string
}

/** X search configuration for native search on xAI models. */
export interface VegaSearchXSearchConfig {
  /** X handles whose posts may be searched; mutually exclusive with excludedXHandles. */
  readonly allowedXHandles?: readonly string[]
  /** X handles whose posts are excluded; mutually exclusive with allowedXHandles. */
  readonly excludedXHandles?: readonly string[]
  /** Earliest post date in ISO format. */
  readonly fromDate?: string
  /** Latest post date in ISO format. */
  readonly toDate?: string
  /** Whether image understanding is enabled for X search. */
  readonly enableImageUnderstanding?: boolean
  /** Whether video understanding is enabled for X search. */
  readonly enableVideoUnderstanding?: boolean
}

/** CamelCase configuration mirror of the documented `openrouter:web_search` parameters. */
export interface VegaSearchParametersConfig {
  /** Search engine used by the server tool. */
  readonly engine?: VegaSearchEngine
  /** Engine-specific search mode. */
  readonly mode?: VegaSearchMode
  /** Maximum results returned by one server-side search call. */
  readonly maxResults?: number
  /** Maximum number of server-side searches the auxiliary model may perform in one request. */
  readonly maxUses?: number
  /** Cumulative result cap across all server-side searches in one request. */
  readonly maxTotalResults?: number
  /** Approximate per-result context budget. */
  readonly searchContextSize?: 'low' | 'medium' | 'high'
  /** Exact per-result character cap; takes precedence over searchContextSize where supported. */
  readonly maxCharacters?: number
  /** Approximate user location for providers that use location. */
  readonly userLocation?: VegaSearchUserLocationConfig
  /** Domains the search may include. */
  readonly allowedDomains?: readonly string[]
  /** Domains the search must exclude. */
  readonly excludedDomains?: readonly string[]
  /** X search options for native xAI search. */
  readonly xSearch?: VegaSearchXSearchConfig
}

/** Optional per-depth overrides. */
export type VegaSearchProfilesConfig = Partial<Record<WebSearchDepth, VegaSearchParametersConfig>>

/** Exact snake_case parameters accepted by the `openrouter:web_search` server tool. */
export interface VegaSearchWireParameters {
  readonly engine?: VegaSearchEngine
  readonly mode?: VegaSearchMode
  readonly max_results?: number
  readonly max_uses?: number
  readonly max_total_results?: number
  readonly search_context_size?: 'low' | 'medium' | 'high'
  readonly max_characters?: number
  readonly user_location?: VegaSearchUserLocationConfig
  readonly allowed_domains?: readonly string[]
  readonly excluded_domains?: readonly string[]
  readonly x_search?: {
    readonly allowed_x_handles?: readonly string[]
    readonly excluded_x_handles?: readonly string[]
    readonly from_date?: string
    readonly to_date?: string
    readonly enable_image_understanding?: boolean
    readonly enable_video_understanding?: boolean
  }
}

/** Built-in retrieval profiles; deployments can override every field through plugin config. */
export const VEGA_DEFAULT_SEARCH_PROFILES = {
  fast: {
    engine: 'exa',
    mode: 'instant',
    maxResults: 3,
    searchContextSize: 'low',
    maxUses: 1,
  },
  balanced: {
    engine: 'exa',
    mode: 'auto',
    maxResults: 5,
    maxUses: 1,
  },
  deep: {
    engine: 'exa',
    mode: 'deep',
    maxResults: 10,
    searchContextSize: 'high',
    maxUses: 1,
  },
} as const satisfies Record<WebSearchDepth, VegaSearchParametersConfig>

/** Treat an empty array as absent: schemastery materializes omitted array fields as empty arrays. */
function nonEmptyArray<T>(value: readonly T[] | undefined): readonly T[] | undefined {
  return value !== undefined && value.length > 0 ? value : undefined
}

/** Overlay two parameter sets without letting an absent override erase a present base value. */
function overlayParameters(
  base: VegaSearchParametersConfig,
  override: VegaSearchParametersConfig | undefined,
): VegaSearchParametersConfig {
  if (override === undefined) return base
  const engine = override.engine ?? base.engine
  const mode = override.mode ?? base.mode
  const maxResults = override.maxResults ?? base.maxResults
  const maxUses = override.maxUses ?? base.maxUses
  const maxTotalResults = override.maxTotalResults ?? base.maxTotalResults
  const searchContextSize = override.searchContextSize ?? base.searchContextSize
  const maxCharacters = override.maxCharacters ?? base.maxCharacters
  const userLocation = override.userLocation ?? base.userLocation
  const allowedDomains = nonEmptyArray(override.allowedDomains) ?? nonEmptyArray(base.allowedDomains)
  const excludedDomains = nonEmptyArray(override.excludedDomains) ?? nonEmptyArray(base.excludedDomains)
  const xSearch = override.xSearch ?? base.xSearch
  return {
    ...engine !== undefined ? { engine } : {},
    ...mode !== undefined ? { mode } : {},
    ...maxResults !== undefined ? { maxResults } : {},
    ...maxUses !== undefined ? { maxUses } : {},
    ...maxTotalResults !== undefined ? { maxTotalResults } : {},
    ...searchContextSize !== undefined ? { searchContextSize } : {},
    ...maxCharacters !== undefined ? { maxCharacters } : {},
    ...userLocation !== undefined ? { userLocation } : {},
    ...allowedDomains !== undefined ? { allowedDomains } : {},
    ...excludedDomains !== undefined ? { excludedDomains } : {},
    ...xSearch !== undefined ? { xSearch } : {},
  }
}

/** Project configured camelCase parameters into the exact server-tool wire shape. */
function toWireParameters(config: VegaSearchParametersConfig): VegaSearchWireParameters {
  const xSearch = config.xSearch
  const allowedDomains = nonEmptyArray(config.allowedDomains)
  const excludedDomains = nonEmptyArray(config.excludedDomains)
  const allowedXHandles = nonEmptyArray(xSearch?.allowedXHandles)
  const excludedXHandles = nonEmptyArray(xSearch?.excludedXHandles)
  return {
    ...config.engine !== undefined ? { engine: config.engine } : {},
    ...config.mode !== undefined ? { mode: config.mode } : {},
    ...config.maxUses !== undefined ? { max_uses: config.maxUses } : {},
    ...config.maxTotalResults !== undefined ? { max_total_results: config.maxTotalResults } : {},
    ...config.searchContextSize !== undefined ? { search_context_size: config.searchContextSize } : {},
    ...config.maxCharacters !== undefined ? { max_characters: config.maxCharacters } : {},
    ...config.userLocation !== undefined ? { user_location: config.userLocation } : {},
    ...allowedDomains !== undefined ? { allowed_domains: [...allowedDomains] } : {},
    ...excludedDomains !== undefined ? { excluded_domains: [...excludedDomains] } : {},
    ...xSearch !== undefined ? {
      x_search: {
        ...allowedXHandles !== undefined ? { allowed_x_handles: [...allowedXHandles] } : {},
        ...excludedXHandles !== undefined ? { excluded_x_handles: [...excludedXHandles] } : {},
        ...xSearch.fromDate !== undefined ? { from_date: xSearch.fromDate } : {},
        ...xSearch.toDate !== undefined ? { to_date: xSearch.toDate } : {},
        ...xSearch.enableImageUnderstanding !== undefined ? { enable_image_understanding: xSearch.enableImageUnderstanding } : {},
        ...xSearch.enableVideoUnderstanding !== undefined ? { enable_video_understanding: xSearch.enableVideoUnderstanding } : {},
      },
    } : {},
  }
}

/**
 * Resolve the parameters sent for one search. A depth selects its built-in
 * profile, global config overlays that profile, and the depth's configured
 * profile overlays both. Without a depth only global config applies, preserving
 * the provider's previous direct-call behavior. `maxResults` remains the seam's
 * hard bound and clamps the profile's per-search server-tool result count.
 * @param input - the seam depth and bound plus this operation's configured parameters.
 * @returns the exact wire parameters, or undefined when no parameter applies.
 */
export function resolveVegaSearchToolParameters(input: {
  readonly depth?: WebSearchDepth
  readonly maxResults?: number
  readonly shared?: VegaSearchParametersConfig
  readonly profiles?: VegaSearchProfilesConfig
}): VegaSearchWireParameters | undefined {
  const depthDefaults = input.depth === undefined ? {} : VEGA_DEFAULT_SEARCH_PROFILES[input.depth]
  const withShared = overlayParameters(depthDefaults, input.shared)
  const merged = input.depth === undefined
    ? withShared
    : overlayParameters(withShared, input.profiles?.[input.depth])
  const wire = toWireParameters(merged)
  const maxResults = merged.maxResults === undefined
    ? input.maxResults
    : input.maxResults === undefined
      ? merged.maxResults
      : Math.min(merged.maxResults, input.maxResults)
  const complete = {
    ...wire,
    ...maxResults !== undefined ? { max_results: maxResults } : {},
  }
  return Object.keys(complete).length === 0 ? undefined : complete
}

/** Validate constraints across fields of one configured parameter object. */
function validateParameters<T extends {
  readonly xSearch?: {
    readonly allowedXHandles?: readonly string[] | null
    readonly excludedXHandles?: readonly string[] | null
  } | null
}>(config: T): T {
  if (config.xSearch?.allowedXHandles != null && config.xSearch.excludedXHandles != null) {
    throw new Error('web-vega: xSearch cannot configure both allowedXHandles and excludedXHandles')
  }
  return config
}

/** One fresh schema for a parameter object; reuse would make one schema node serve several object positions. */
export function vegaSearchParametersSchema() {
  return z.transform(z.object({
    engine: z.union(VEGA_SEARCH_ENGINES),
    mode: z.union(VEGA_SEARCH_MODES),
    maxResults: z.number().step(1).min(1).max(25),
    maxUses: z.number().step(1).min(1),
    maxTotalResults: z.number().step(1).min(1),
    searchContextSize: z.union(['low', 'medium', 'high'] as const),
    maxCharacters: z.number().step(1).min(1).max(100_000),
    userLocation: z.object({
      type: z.union(['approximate'] as const),
      city: z.string(),
      region: z.string(),
      country: z.string(),
      timezone: z.string(),
    }).default(undefined as never),
    allowedDomains: z.array(z.string().min(1)).default(undefined as never),
    excludedDomains: z.array(z.string().min(1)).default(undefined as never),
    xSearch: z.object({
      allowedXHandles: z.array(z.string().min(1)).max(20).default(undefined as never),
      excludedXHandles: z.array(z.string().min(1)).max(20).default(undefined as never),
      fromDate: z.string(),
      toDate: z.string(),
      enableImageUnderstanding: z.boolean(),
      enableVideoUnderstanding: z.boolean(),
    }).default(undefined as never),
  }), validateParameters)
}
