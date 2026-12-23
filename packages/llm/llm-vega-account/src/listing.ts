/** VEGA (api.vega.chat) `GET /models?include_pricing=1` listing: OpenRouter rows decoded into catalog entries. */
import { attributionHeaders, LlmError } from '@deepseek-ai/dsh-llm'
import type { LlmModelPricing, ModelModality } from '@deepseek-ai/dsh-llm'
import type {
  ListedReasoning, ListingEntry, ListingPricing, ListingRubPricing, ModelListing,
} from '@deepseek-ai/dsh-llm-deepseek'

const LISTED_MODALITIES = ['text', 'image'] as const satisfies readonly ModelModality[]

/** One VEGA listing entry carrying the selector rates decoded from its `vega_pricing` object. */
export interface VegaListingEntry extends ListingEntry {
  /** VEGA-marked ruble rates per token; absent when either required tariff is unpublished. */
  readonly rubPricing?: ListingRubPricing
  /** VEGA-marked output rates per 1M tokens for model selectors; absent when `vega_pricing` is `null` or has no completion rate. */
  readonly selectorPricing?: LlmModelPricing
}

/** Decoded VEGA listing whose entries retain their selector pricing. */
export interface VegaModelListing extends ModelListing {
  /** Entries in server order. */
  readonly entries: readonly VegaListingEntry[]
}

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

function nonNegativeNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : undefined
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number(value)
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined
  }
  return undefined
}

interface DecodedVegaPricing {
  readonly cost?: ListingPricing
  readonly rub?: ListingRubPricing
  readonly display?: LlmModelPricing
}

/**
 * Decode the row's VEGA client pricing. `null` leaves the model without a
 * local tariff: cost and selector rates stay absent rather than falling back
 * to the raw OpenRouter `pricing` field or substituting zero.
 * @param fields - one listing row.
 * @returns per-token USD cost rates, per-token RUB cost rates, and per-1M selector rates, each present when published.
 */
function decodeVegaPricing(fields: Fields): DecodedVegaPricing {
  const pricing = fieldsOf(fields.vega_pricing)
  if (pricing === undefined) return {}
  const inputUsdPer1m = nonNegativeNumber(pricing.prompt_usd_per_1m)
  const outputUsdPer1m = nonNegativeNumber(pricing.completion_usd_per_1m)
  const inputRubPer1m = nonNegativeNumber(pricing.prompt_rub_per_1m)
  const outputRubPer1m = nonNegativeNumber(pricing.completion_rub_per_1m)
  const cacheReadUsdPer1m = nonNegativeNumber(pricing.input_cache_read_usd_per_1m)
  const cacheWriteUsdPer1m = nonNegativeNumber(pricing.input_cache_write_usd_per_1m)
  const cacheReadRubPer1m = nonNegativeNumber(pricing.input_cache_read_rub_per_1m)
  const cacheWriteRubPer1m = nonNegativeNumber(pricing.input_cache_write_rub_per_1m)
  // Listing rates carry per token; VEGA publishes per million. Undisclosed
  // cache rates bill at the input rate, the gateway's own floor.
  const cost = inputUsdPer1m === undefined || outputUsdPer1m === undefined ? undefined : {
    input: inputUsdPer1m / 1e6,
    output: outputUsdPer1m / 1e6,
    cacheRead: (cacheReadUsdPer1m ?? inputUsdPer1m) / 1e6,
    cacheWrite: (cacheWriteUsdPer1m ?? inputUsdPer1m) / 1e6,
  }
  const rub = inputRubPer1m === undefined || outputRubPer1m === undefined ? undefined : {
    input: inputRubPer1m / 1e6,
    output: outputRubPer1m / 1e6,
    ...cacheReadRubPer1m === undefined ? {} : { cacheRead: cacheReadRubPer1m / 1e6 },
    ...cacheWriteRubPer1m === undefined ? {} : { cacheWrite: cacheWriteRubPer1m / 1e6 },
  }
  const display = outputUsdPer1m === undefined && outputRubPer1m === undefined ? undefined : {
    ...outputUsdPer1m === undefined ? {} : { outputUsdPer1m },
    ...outputRubPer1m === undefined ? {} : { outputRubPer1m },
  }
  return {
    ...cost === undefined ? {} : { cost },
    ...rub === undefined ? {} : { rub },
    ...display === undefined ? {} : { display },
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
 * Decode one OpenRouter `/models?include_pricing=1` row. Rows that cannot serve a text request —
 * no usable id, no text output, no text input — are skipped, not listed.
 * @param row - one `data[]` member.
 * @returns the catalog entry, or `undefined` when the row is not a text model.
 */
export function decodeVegaModel(row: unknown): VegaListingEntry | undefined {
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
  const { cost, rub, display } = decodeVegaPricing(fields)
  const reasoning = decodeReasoning(fields.reasoning)
  const supportedParameters = Array.isArray(fields.supported_parameters) ? stringList(fields.supported_parameters) : undefined
  return {
    id: fields.id,
    ...name === undefined ? {} : { name },
    requirement: { kind: 'none' },
    ...cost === undefined ? {} : { pricing: cost },
    ...rub === undefined ? {} : { rubPricing: rub },
    ...display === undefined ? {} : { selectorPricing: display },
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
 * Fetch and decode the account-scoped model whitelist with its VEGA pricing.
 * @param url - listing endpoint (`<baseURL>/models?include_pricing=1`).
 * @param headers - credential headers the account released for this endpoint.
 * @param signal - request deadline from the listing cache.
 * @returns decoded entries in server order and the count of unusable rows.
 */
export async function requestVegaListing(url: string, headers: Readonly<Record<string, string>>,
  signal: AbortSignal): Promise<VegaModelListing> {
  const endpoint = new URL(url)
  endpoint.searchParams.set('include_pricing', '1')
  const response = await fetch(endpoint.href, {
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
  const entries: VegaListingEntry[] = []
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
