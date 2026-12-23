import type { ChatViewSlotProps } from '../contract/slots.ts'

/**
 * Compact token count: 517 / 12.2K / 517K / 1.2M.
 * @param value - non-negative token count.
 * @param t - Chat locale seat.
 * @returns locale-owned compact display string.
 */
export function formatTokens(value: number, t: ChatViewSlotProps['t']): string {
  const scaled = (candidate: number): string =>
    candidate >= 100 ? String(Math.round(candidate)) : String(Math.round(candidate * 10) / 10)
  if (value < 1_000) return String(value)
  if (value < 1_000_000) return t('number.thousand', { value: scaled(value / 1_000) })
  return t('number.million', { value: scaled(value / 1_000_000) })
}

/**
 * Exact integer token count with locale-owned digit grouping.
 * @param value - non-negative safe integer token count.
 * @param t - Chat locale seat.
 * @returns an unrounded display string.
 */
export function formatExactTokens(value: number, t: ChatViewSlotProps['t']): string {
  const digits = String(value)
  const groups: string[] = []
  for (let end = digits.length; end > 0; end -= 3) {
    groups.unshift(digits.slice(Math.max(0, end - 3), end))
  }
  return groups.join(t('number.groupSeparator'))
}

/**
 * Format a non-negative amount with cent precision at or above 0.01 and two
 * significant digits below it. The caller owns the currency marker.
 * @param cost - finite non-negative amount.
 * @param decimals - fraction digits for the ordinary range.
 * @returns bare amount with cent precision or significant-digit precision.
 */
function formatCostAmount(cost: number, decimals: number): string {
  if (cost >= 0.01) return cost.toFixed(decimals)
  if (cost === 0) return (0).toFixed(decimals)
  const magnitude = Math.floor(Math.log10(cost))
  const places = Math.min(8, 1 - magnitude)
  return cost.toFixed(places)
}

/**
 * Compact USD cost: `$X.XX` at or above one cent, and below it enough decimal
 * places for two significant digits (`$0.0042`) so small spends stay
 * meaningful. Cost values are provider-reported USD amounts, so the currency
 * marker and decimal point stay invariant across locales.
 * @param cost - finite non-negative USD amount.
 * @returns display string with cent precision or significant-digit precision.
 */
export function formatCostUsd(cost: number): string {
  return `$${formatCostAmount(cost, 2)}`
}

/**
 * Compact RUB cost: `X,XX ₽` at or above one kopeck, and below it enough
 * decimal places for two significant digits (`0,0042 ₽`) so small spends stay
 * meaningful. Russian locale conventions use a comma decimal separator and a
 * trailing ruble sign.
 * @param cost - finite non-negative RUB amount.
 * @returns display string with kopeck precision or significant-digit precision.
 */
export function formatCostRub(cost: number): string {
  const amount = formatCostAmount(cost, 2).replace('.', ',')
  return `${amount} ₽`
}

/** Round a cache-read ratio to exact percentage units, with positive ties rounded up. */
function roundedPercentUnits(cacheReadTokens: number, denominator: number, decimalPlaces: 0 | 1): number {
  const unitsPerPercent = decimalPlaces === 0 ? 1 : 10
  const scale = unitsPerPercent * 100
  const doubledScale = scale * 2
  const denominatorQuotient = Math.floor(denominator / doubledScale)
  const denominatorRemainder = denominator % doubledScale
  let lower = 0
  let upper = scale
  while (lower < upper) {
    const candidate = Math.floor((lower + upper + 1) / 2)
    const factor = candidate * 2 - 1
    const threshold = factor * denominatorQuotient
      + Math.ceil(factor * denominatorRemainder / doubledScale)
    if (cacheReadTokens >= threshold) lower = candidate
    else upper = candidate - 1
  }
  return lower
}

function displayPercentUnits(units: number, decimalPlaces: 0 | 1): string {
  if (decimalPlaces === 0) return String(units)
  const whole = Math.floor(units / 10)
  const tenths = units % 10
  return tenths === 0 ? String(whole) : `${whole}.${tenths}`
}

/**
 * Display-ready cache-hit share without rounding a partial hit to 100%.
 * @param cacheReadTokens - exact prompt tokens served from cache.
 * @param promptTokens - exact aggregate prompt tokens.
 * @param decimalPlaces - ordinary-ratio precision; partial hits that would
 * round to 100 automatically use enough additional precision to stay honest.
 * @returns percentage text, or null when there was no prompt input.
 */
export function formatCacheHitPercent(
  cacheReadTokens: number,
  promptTokens: number,
  decimalPlaces: 0 | 1 = 0,
): string | null {
  if (promptTokens === 0) return null
  const missedInputTokens = promptTokens - cacheReadTokens
  if (missedInputTokens === 0) return '100'

  const roundedUnits = roundedPercentUnits(cacheReadTokens, promptTokens, decimalPlaces)
  const fullHitUnits = decimalPlaces === 0 ? 100 : 1_000
  if (roundedUnits < fullHitUnits) return displayPercentUnits(roundedUnits, decimalPlaces)

  let distinguishingPlaces = 1
  let scaledDoubleGap = missedInputTokens * 200
  const denominatorTens = Math.floor(promptTokens / 10)
  while (scaledDoubleGap <= denominatorTens) {
    scaledDoubleGap *= 10
    distinguishingPlaces += 1
  }
  const denominatorOnes = promptTokens % 10
  let roundedLoss = 5
  for (let loss = 1; loss < 5; loss += 1) {
    const factor = loss * 2 + 1
    const threshold = factor * denominatorTens + Math.floor(factor * denominatorOnes / 10)
    if (scaledDoubleGap <= threshold) {
      roundedLoss = loss
      break
    }
  }
  return `99.${'9'.repeat(distinguishingPlaces - 1)}${10 - roundedLoss}`
}
