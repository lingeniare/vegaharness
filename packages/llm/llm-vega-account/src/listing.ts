/** VEGA (api.vega.chat) `GET /models` listing: OpenRouter rows decoded into catalog entries. */
import { attributionHeaders, LlmError } from '@deepseek-ai/dsh-llm'
import type { LlmModelPricing, ModelModality } from '@deepseek-ai/dsh-llm'
import type { ListedReasoning, ListingEntry, ListingPricing, ModelListing } from '@deepseek-ai/dsh-llm-deepseek'

const LISTED_MODALITIES = ['text', 'image'] as const satisfies readonly ModelModality[]

type Fields = Readonly<Record<string, unknown>>

function fieldsOf(value: unknown): Fields | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Fields : undefined
}

/** A positive safe integer capacity, or `undefined` when absent or invalid. */
function capacity(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined
}

function stringList(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/** An OpenRouter price rate: per-token USD written as a decimal string; `undefined` when absent or unparsable. */
function priceRate(value: unknown): number | undefined {
  if (typeof value !== 'string') return undefined
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
}

/**
 * Decode the row's `pricing` object. The rates are facts the gateway publishes
 * about its own billing; a row without a parsable prompt/completion pair
 * discloses nothing, and absent cache rates stay absent rather than guessed.
 */
function decodePricing(fields: Fields): ListingPricing | undefined {
  const pricing = fieldsOf(fields.pricing)
  if (pricing === undefined) return undefined
  const input = priceRate(pricing.prompt)
  const output = priceRate(pricing.completion)
  if (input === undefined || output === undefined) return undefined
  const cacheRead = priceRate(pricing.input_cache_read)
  const cacheWrite = priceRate(pricing.input_cache_write)
  return {
    input,
    output,
    ...cacheRead === undefined ? {} : { cacheRead },
    ...cacheWrite === undefined ? {} : { cacheWrite },
  }
}

/** Decode the row's reasoning metadata, preserving the gateway's effort spellings. */
function decodeReasoning(value: unknown): ListedReasoning | undefined {
  const fields = fieldsOf(value)
  if (fields === undefined) return undefined
  const efforts = fields.supported_efforts
  return {
    ...typeof fields.mandatory === 'boolean' ? { mandatory: fields.mandatory } : {},
    ...typeof fields.default_enabled === 'boolean' ? { defaultEnabled: fields.default_enabled } : {},
    ...efforts === null ? { supportedEfforts: null } : Array.isArray(efforts) ? { supportedEfforts: stringList(efforts) } : {},
    ...typeof fields.default_effort === 'string' ? { defaultEffort: fields.default_effort } : {},
    ...typeof fields.supports_max_tokens === 'boolean' ? { supportsMaxTokens: fields.supports_max_tokens } : {},
  }
}

/**
 * Decode one OpenRouter `/models` row. Rows that cannot serve a text request —
 * no usable id, no text output, no text input — are skipped, not listed.
 * @param row - one `data[]` member.
 * @returns the catalog entry, or `undefined` when the row is not a text model.
 */
export function decodeVegaModel(row: unknown): ListingEntry | undefined {
  const fields = fieldsOf(row)
  if (fields === undefined || typeof fields.id !== 'string' || fields.id.length === 0) return undefined
  const architecture = fieldsOf(fields.architecture)
  const output = stringList(architecture?.output_modalities)
  if (output.length > 0 && !output.includes('text')) return undefined
  const input = stringList(architecture?.input_modalities)
  if (input.length > 0 && !input.includes('text')) return undefined
  const inputModalities = LISTED_MODALITIES.filter(modality => input.includes(modality))
  const topProvider = fieldsOf(fields.top_provider)
  const name = typeof fields.name === 'string' && fields.name.trim().length > 0 ? fields.name.trim() : undefined
  const contextWindow = capacity(fields.context_length)
  const limits = fieldsOf(fields.per_request_limits)
  const caps = [capacity(topProvider?.max_completion_tokens), capacity(limits?.completion_tokens)]
    .filter((value): value is number => value !== undefined)
  const maxOutputTokens = caps.length === 0 ? undefined : Math.min(...caps)
  const pricing = decodePricing(fields)
  const reasoning = decodeReasoning(fields.reasoning)
  const supportedParameters = Array.isArray(fields.supported_parameters) ? stringList(fields.supported_parameters) : undefined
  return {
    id: fields.id,
    ...name === undefined ? {} : { name },
    requirement: { kind: 'none' },
    ...pricing === undefined ? {} : { pricing },
    capabilities: {
      usable: true,
      facts: {
        inputModalities: inputModalities.length > 0 ? inputModalities : ['text'],
        ...contextWindow === undefined ? {} : { contextWindow },
        ...maxOutputTokens === undefined ? {} : { maxOutputTokens },
        ...reasoning === undefined ? {} : { reasoning },
        ...supportedParameters === undefined ? {} : { supportedParameters },
      },
    },
  }
}

/**
 * Fetch and decode the account-scoped model whitelist.
 * @param url - listing endpoint (`<baseURL>/models`).
 * @param headers - credential headers the account released for this endpoint.
 * @param signal - request deadline from the listing cache.
 * @returns decoded entries in server order and the count of unusable rows.
 */
export async function requestVegaListing(url: string, headers: Readonly<Record<string, string>>,
  signal: AbortSignal): Promise<ModelListing> {
  const response = await fetch(url, {
    headers: { ...headers, ...attributionHeaders() },
    redirect: 'error', signal,
  }).catch((error: unknown) => { throw new LlmError(`vega model listing request failed: ${String(error)}`, 'DISCOVERY_FAILED', { cause: error }) })
  if (!response.ok) {
    await response.body?.cancel()
    throw new LlmError(`vega model listing failed with HTTP ${response.status}`, 'DISCOVERY_FAILED')
  }
  const payload: unknown = await response.json().catch((error: unknown) => {
    throw new LlmError('vega model listing response is not valid JSON', 'DISCOVERY_FAILED', { cause: error })
  })
  const data = fieldsOf(payload)?.data
  if (!Array.isArray(data)) throw new LlmError('vega model listing payload is not a model array', 'DISCOVERY_FAILED')
  const entries: ListingEntry[] = []
  const seen = new Set<string>()
  let skipped = 0
  for (const row of data) {
    const entry = decodeVegaModel(row)
    if (entry === undefined || seen.has(entry.id)) { skipped++; continue }
    seen.add(entry.id)
    entries.push(entry)
  }
  return { entries, skipped }
}

const PRICING_PAGE_LIMIT = 500
const MAX_PRICING_PAGES = 20

function nonNegativeNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : undefined
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
  }
  return undefined
}

function pricingRowsOf(payload: unknown): readonly unknown[] | undefined {
  if (Array.isArray(payload)) return payload as readonly unknown[]
  const fields = fieldsOf(payload)
  if (fields === undefined) return undefined
  for (const key of ['data', 'models', 'items', 'pricing'] as const) {
    const candidate = fields[key]
    if (Array.isArray(candidate)) return candidate as readonly unknown[]
  }
  return undefined
}

function hasMorePricingPages(payload: unknown, page: number, rowCount: number): boolean {
  if (rowCount === 0) return false
  const fields = fieldsOf(payload)
  const pagination = fieldsOf(fields?.pagination) ?? fields
  if (typeof pagination?.has_more === 'boolean') return pagination.has_more
  if (typeof pagination?.has_next === 'boolean') return pagination.has_next
  const totalPages = nonNegativeNumber(pagination?.total_pages)
  if (totalPages !== undefined) return page < totalPages
  return rowCount >= PRICING_PAGE_LIMIT
}

/**
 * Fetch and decode VEGA `GET /pricing` output rates (USD and RUB per 1M tokens).
 * @param url - pricing endpoint (`<baseURL>/pricing`).
 * @param headers - credential headers the account released for this endpoint.
 * @param signal - request deadline from the listing cache.
 * @returns map of model id to output pricing rates.
 * @throws when the endpoint answers with an error status or a non-JSON body, so
 * the caller can log the failure instead of silently showing no prices.
 */
export async function requestVegaPricing(
  url: string,
  headers: Readonly<Record<string, string>>,
  signal: AbortSignal,
): Promise<ReadonlyMap<string, LlmModelPricing>> {
  const result = new Map<string, LlmModelPricing>()
  const endpoint = new URL(url)
  for (let page = 1; page <= MAX_PRICING_PAGES; page++) {
    endpoint.searchParams.set('limit', String(PRICING_PAGE_LIMIT))
    endpoint.searchParams.set('page', String(page))
    const response = await fetch(endpoint.href, {
      headers: { ...headers, ...attributionHeaders() },
      redirect: 'error',
      signal,
    }).catch((error: unknown) => {
      throw new LlmError(`vega pricing request failed: ${String(error)}`, 'DISCOVERY_FAILED', { cause: error })
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw new LlmError(`vega pricing failed with HTTP ${response.status}`, 'DISCOVERY_FAILED')
    }
    const payload: unknown = await response.json().catch((error: unknown) => {
      throw new LlmError('vega pricing response is not valid JSON', 'DISCOVERY_FAILED', { cause: error })
    })
    const rows = pricingRowsOf(payload)
    if (rows === undefined) break
    let added = 0
    for (const row of rows) {
      const fields = fieldsOf(row)
      if (fields === undefined) continue
      const id = typeof fields.id === 'string' && fields.id.length > 0
        ? fields.id
        : typeof fields.model === 'string' && fields.model.length > 0
          ? fields.model
          : typeof fields.model_id === 'string' && fields.model_id.length > 0
            ? fields.model_id
            : undefined
      if (id === undefined) continue
      const outputUsdPer1m = nonNegativeNumber(fields.completion_usd_per_1m)
      const outputRubPer1m = nonNegativeNumber(fields.completion_rub_per_1m)
      if (outputUsdPer1m === undefined && outputRubPer1m === undefined) continue
      if (!result.has(id)) added++
      result.set(id, {
        ...(outputUsdPer1m === undefined ? {} : { outputUsdPer1m }),
        ...(outputRubPer1m === undefined ? {} : { outputRubPer1m }),
      })
    }
    if (!hasMorePricingPages(payload, page, rows.length) || added === 0) break
  }
  return result
}
