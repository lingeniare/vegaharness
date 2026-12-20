/** Model display name normalization and per-1K output price formatting. */
import type { LlmModelPricing } from '@deepseek-ai/dsh-llm/types'

const PROVIDER_PREFIX = /^[^:]{1,40}:\s+/

/**
 * Strip a leading `<Provider>: ` prefix from a catalog model name (e.g. `OpenAI: GPT-6.2 Sol Pro` -> `GPT-6.2 Sol Pro`).
 * @param name - raw catalog model name.
 * @returns model name without the leading provider prefix.
 */
export function stripProviderPrefix(name: string): string {
  const match = PROVIDER_PREFIX.exec(name)
  if (match === null) return name
  const stripped = name.slice(match[0].length).trimStart()
  return stripped.length > 0 ? stripped : name
}

function fractionDigits(value: number): number {
  if (value >= 1) return 2
  if (value >= 0.01) return 3
  return 5
}

/**
 * Format a model's output price per 1K tokens in RUB for Russian locales and USD otherwise.
 * The column header names the per-1K unit, so the value carries only the amount.
 * @param pricing - optional per-1M-token pricing rates.
 * @param locale - active BCP 47 locale id.
 * @returns formatted per-1K output price string, or undefined when the currency rate is unavailable.
 */
export function formatOutputPricePer1k(pricing: LlmModelPricing | undefined, locale: string): string | undefined {
  if (pricing === undefined) return undefined
  const isRu = locale.toLowerCase().startsWith('ru')
  const per1m = isRu ? pricing.outputRubPer1m : pricing.outputUsdPer1m
  if (per1m === undefined || !Number.isFinite(per1m) || per1m < 0) return undefined
  const per1k = per1m / 1000
  const maxDigits = fractionDigits(per1k)
  if (isRu) {
    const formatted = new Intl.NumberFormat('ru-RU', {
      minimumFractionDigits: 0,
      maximumFractionDigits: maxDigits,
    }).format(per1k)
    return `${formatted} ₽`
  }
  const formatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDigits,
  }).format(per1k)
  return `$${formatted}`
}
