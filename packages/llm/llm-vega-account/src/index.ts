/**
 * Account-managed `api-vega` provider route over the pi-ai transport. The
 * mounted `deepseekAccount` service owns the managed key; the route's catalog
 * is the account-scoped `GET <baseURL>/models` whitelist, refreshed through the
 * shared listing cache. No profile exists to edit, so the route declares
 * `accountManaged` and configuration surfaces must not offer Edit/Delete.
 *
 * @module @deepseek-ai/dsh-llm-vega-account
 */
import type {} from '@deepseek-ai/dsh-settings'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type {} from '@deepseek-ai/dsh-fs'
import type {} from '@deepseek-ai/dsh-deepseek-account'
import type { Context } from '@deepseek-ai/cordis'
import { resolveImageAttachmentAccess } from '@deepseek-ai/dsh-llm'
import type { LlmConfigurableProvider, RetryPolicyConfig, TokenCostRates } from '@deepseek-ai/dsh-llm'
import type { Config } from './config.ts'
import { createModelListingCache, resolveListingTiming } from '@deepseek-ai/dsh-llm-deepseek'
import type { ListedReasoning, ListingEntry, ListingSettings, ModelListing } from '@deepseek-ai/dsh-llm-deepseek'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import type { PiAiModelProfile, PiAiProviderProfile, PiAiReasoningEfforts, ResolvedPiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai'
import { deepEqualJson } from '@deepseek-ai/dsh-util-values'
import { credentialRef, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import { VegaAdapter } from './adapter.ts'
import type { VegaAccountBinding } from './adapter.ts'
import { requestVegaListing } from './listing.ts'
import type { VegaListingEntry } from './listing.ts'

export const name = 'llm-vega-account'
export const inject = ['llm']
export { Config } from './config.ts'

/** The single route this plugin owns. */
const PROVIDER = 'api-vega'
const DISPLAY_NAME = 'API VEGA'

/**
 * Signal for environment-resolved credentials, which no sign-out revokes: the
 * reference resolves per request, so a removed key simply stops resolving.
 */
const neverRevoked = new AbortController().signal

type ReasoningLevel = keyof PiAiReasoningEfforts

const WIRE_REASONING_LEVELS = new Map<string, ReasoningLevel>([
  ['none', 'off'],
  ['minimal', 'minimal'],
  ['low', 'low'],
  ['medium', 'medium'],
  ['high', 'high'],
  ['xhigh', 'xhigh'],
  ['max', 'max'],
])

const ALL_WIRE_EFFORTS = ['max', 'xhigh', 'high', 'medium', 'low', 'minimal', 'none']

function showsVegaPricing(entry: ListingEntry): entry is VegaListingEntry {
  return 'selectorPricing' in entry
}

/** One listing entry carrying ruble tariff rates; absent when `vega_pricing` has no complete RUB tariff. */
function showsVegaRubPricing(entry: ListingEntry): entry is VegaListingEntry {
  return 'rubPricing' in entry
}

/** Per-token RUB rates for one listing entry, or undefined when unpublished. */
function rubRatesOf(entry: VegaListingEntry): TokenCostRates | undefined {
  const pricing = entry.rubPricing
  if (pricing === undefined) return undefined
  return {
    input: pricing.input,
    output: pricing.output,
    cacheRead: pricing.cacheRead ?? pricing.input,
    cacheWrite: pricing.cacheWrite ?? pricing.input,
  }
}

/** Select the server-declared default in harness reasoning-level vocabulary. */
function defaultReasoningLevel(reasoning: ListedReasoning | undefined): ReasoningLevel | undefined {
  if (reasoning === undefined) return undefined
  const explicit = typeof reasoning.defaultEffort === 'string' ? WIRE_REASONING_LEVELS.get(reasoning.defaultEffort) : undefined
  if (explicit !== undefined) return explicit
  return reasoning.defaultEnabled === false ? 'off' : undefined
}

/** Project OpenRouter reasoning metadata into pi-ai's offered-level map. */
function reasoningEffortsOf(reasoning: ListedReasoning | undefined): PiAiReasoningEfforts | false {
  if (reasoning === undefined) return false
  const declared = reasoning.supportedEfforts === null ? ALL_WIRE_EFFORTS : reasoning.supportedEfforts ?? []
  const efforts: PiAiReasoningEfforts = {}
  for (const wire of declared) {
    const level = WIRE_REASONING_LEVELS.get(wire)
    if (level === undefined) continue
    efforts[level] = level === 'off' ? 'none' : wire
  }
  const defaultLevel = defaultReasoningLevel(reasoning)
  if (defaultLevel !== undefined && defaultLevel !== 'off' && efforts[defaultLevel] === undefined && typeof reasoning.defaultEffort === 'string') {
    efforts[defaultLevel] = reasoning.defaultEffort
  }
  if (reasoning.mandatory !== true && efforts.off === undefined) {
    if (defaultLevel === 'off' && reasoning.defaultEffort === 'none') efforts.off = 'none'
    else if (reasoning.defaultEnabled === false) efforts.off = null
  }
  if (reasoning.mandatory === true) delete efforts.off
  if (!(['minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const).some(level => typeof efforts[level] === 'string')) return false
  return efforts
}

/** Model-specific wire facts the listing publishes; the route-level OpenRouter shape supplies the rest. */
function compatOf(entry: ListingEntry): PiAiModelProfile['compat'] | undefined {
  if (!entry.capabilities.usable) return undefined
  const parameters = entry.capabilities.facts.supportedParameters
  const compat: NonNullable<PiAiModelProfile['compat']> = {}
  if (entry.id.startsWith('anthropic/') || entry.id.startsWith('openai/')) compat.supportsDeveloperRole = true
  if (entry.id.startsWith('anthropic/')) compat.cacheControlFormat = 'anthropic'
  if (parameters?.includes('strict_tool_schemas') === true) compat.supportsStrictMode = true
  if (parameters?.includes('max_tokens') === false && parameters.includes('max_completion_tokens')) compat.maxTokensField = 'max_completion_tokens'
  return Object.keys(compat).length === 0 ? undefined : compat
}

/** Project one listing entry into a hand-declared pi-ai model profile. */
function toPiModel(entry: ListingEntry, defaultMaxTokens: number): PiAiModelProfile {
  const facts = entry.capabilities.usable ? entry.capabilities.facts : undefined
  const input = facts?.inputModalities === undefined ? undefined : [...facts.inputModalities]
  const pricing = entry.pricing
  const reasoningEfforts = reasoningEffortsOf(facts?.reasoning)
  const compat = compatOf(entry)
  return {
    id: entry.id,
    ...entry.name === undefined ? {} : { name: entry.name },
    ...facts?.contextWindow === undefined ? {} : { contextWindow: facts.contextWindow },
    maxTokens: Math.min(defaultMaxTokens, facts?.maxOutputTokens ?? defaultMaxTokens),
    ...input === undefined || input.length === 0 ? {} : { input },
    ...reasoningEfforts === false ? {} : { reasoningEfforts },
    ...compat === undefined ? {} : { compat },
    // The listing decodes VEGA's USD-per-1M rates into per-token ListingPricing;
    // pi-ai model cost is USD per million.
    // Undisclosed cache rates bill at the input rate, the gateway's own floor.
    ...pricing === undefined ? {} : {
      cost: {
        input: pricing.input * 1e6,
        output: pricing.output * 1e6,
        cacheRead: (pricing.cacheRead ?? pricing.input) * 1e6,
        cacheWrite: (pricing.cacheWrite ?? pricing.input) * 1e6,
      },
    },
  }
}

/** Register the account-managed VEGA route and its live listing-driven catalog. */
export function apply(ctx: Context, config: Config): void {
  ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)) })
  const resolved = config
  const settingsNs = ctx.fiber.entry?.options.id ?? name
  const baseURL = new URL(resolved.baseURL).href.replace(/\/+$/, '')
  const listingURL = `${baseURL}/models`
  const settings = (): ListingSettings => ({
    url: listingURL,
    ...resolveListingTiming({
      modelsTimeoutMs: resolved.modelsTimeoutMs.get(),
      modelsMaxAgeMs: resolved.modelsMaxAgeMs.get(),
    }, name),
  })
  const account: VegaAccountBinding = {
    credential: async (url) => {
      const credential = await ctx.get('deepseekAccount')?.resolveRequestCredential(url)
      const token = credential?.headers['x-dsh-auth-token']
      if (credential !== undefined && token !== undefined) {
        return { token, reject: () => credential.reject(), revoked: credential.revoked }
      }
      // Non-interactive compositions (headless, CI) mount no account service: fall
      // back to the credential reference chain (managed store, env, .env files),
      // mirroring how deepseek-auth orders account sign-in before api-key references.
      const referenceToken = await resolveCredentialRef(ctx, credentialRef('VEGA_API_KEY'))
        ?? await resolveCredentialRef(ctx, credentialRef('DEEPSEEK_API_KEY'))
      if (referenceToken === undefined) return undefined
      return { token: referenceToken, reject: () => Promise.resolve(), revoked: neverRevoked }
    },
  }
  const cache = createModelListingCache(ctx, name, PROVIDER, {
    settings: () => settings(),
    credential: url => account.credential(url).then(credential => credential === undefined ? undefined : { authorization: `Bearer ${credential.token}` }),
    load: (url, headers, signal) => requestVegaListing(url, headers, signal),
  })

  // The profile's static half, re-materialized when deployment config changes;
  // the listing supplies `models` per read so the catalog never goes stale
  // inside a captured snapshot.
  const profileSpec = (): Omit<PiAiProviderProfile, 'models'> & { defaultMaxTokens: number } => {
    const retryPolicy = structuredClone(resolved.retryPolicy.get()) as RetryPolicyConfig | undefined
    return {
      api: 'openai-completions',
      baseURL,
      displayName: DISPLAY_NAME,
      defaultInput: ['text'],
      compat: {
        supportsDeveloperRole: false,
        thinkingFormat: 'openrouter',
        maxTokensField: 'max_tokens',
      },
      defaultContextWindow: resolved.defaultContextWindow.get(),
      defaultMaxTokens: resolved.defaultMaxTokens.get(),
      ...retryPolicy === undefined ? {} : { retryPolicy },
    }
  }
  let memoFacts: unknown
  let memoListing: ModelListing | undefined
  let memoized: ReadonlyMap<string, ResolvedPiAiProviderProfile> | undefined
  const profiles = (): ReadonlyMap<string, ResolvedPiAiProviderProfile> => {
    const facts = profileSpec()
    const view = cache.current()
    if (memoized !== undefined && memoListing === view.listing && deepEqualJson(facts, memoFacts)) return memoized
    const models = (view.listing?.entries ?? []).map(entry => toPiModel(entry, facts.defaultMaxTokens))
    const next = PiAiAdapter.resolveProfiles({ [PROVIDER]: { ...facts, models } }, 'deferred')
    memoized = next
    memoListing = view.listing
    memoFacts = facts
    return next
  }

  const adapter = new VegaAdapter({
    profiles,
    account,
    baseURL,
    anonymize: () => resolved.anonymize.get(),
    catalogView: signal => cache.view(settings(), signal, 'required').then(() => undefined),
    defaultReasoning: (model) => {
      const entry = cache.current().listing?.entries.find(listed => listed.id === model)
      return defaultReasoningLevel(entry?.capabilities.usable === true ? entry.capabilities.facts.reasoning : undefined)
    },
    pricing: (model) => {
      const entry = cache.current().listing?.entries.find(listed => listed.id === model)
      return entry !== undefined && showsVegaPricing(entry) ? entry.selectorPricing : undefined
    },
    rubRates: (model) => {
      const entry = cache.current().listing?.entries.find(listed => listed.id === model)
      return entry === undefined || !showsVegaRubPricing(entry) ? undefined : rubRatesOf(entry)
    },
    auth: PiAiAdapter.authFrom(ctx),
    resolveAttachments: () => ctx.get('attachments'),
    resolveImageAccess: (attachments, ref) => resolveImageAttachmentAccess(
      attachments,
      hostPath => ctx.get('fs')?.processPathFromHostPath(hostPath),
      ref,
    ),
    onReplayDegrade: ({ provider, model, reason }) => {
      ctx.logger.warn(
        `llm-vega-account: unusable replay state on assistant history for route "${provider}/${model}";`
        + ` sending that message as provider-neutral content (${reason})`,
      )
    },
  })
  const registration = ctx.llm.registerAdapter([PROVIDER], adapter)

  const directoryEntries = (): LlmConfigurableProvider[] => [{
    provider: PROVIDER,
    displayName: DISPLAY_NAME,
    settingsNs,
    settingsPath: [],
    declared: false,
    defaultBaseURL: baseURL,
    nativeAuth: { env: [], oauth: true },
    accountManaged: true,
    ...resolved.piiShield ? { piiShielded: true } : {},
  }]
  ctx.llm.registerConfigurableProviders(directoryEntries())

  let registeredPolicy = profiles().get(PROVIDER)?.retryPolicy
  ctx.on('loader/volatile-update', () => {
    let policy: typeof registeredPolicy
    try { policy = profiles().get(PROVIDER)?.retryPolicy }
    catch (error) { ctx.logger.warn(error); return }
    if (deepEqualJson(policy, registeredPolicy)) return
    registration.replace([PROVIDER])
    registeredPolicy = policy
  })
}
