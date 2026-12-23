/** VEGA account-route adapter: pi-ai transport plus listing readiness, VEGA headers, and account error translation. */
import { ACCOUNT_QUOTA_EXCEEDED_CODE, isQuotaExceededError, LlmError, type BuiltinLlmFailureCode } from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions, LlmModelInfo, LlmResolvedModelInfo, PreparedAdapterCall, StreamChunk, TokenCostRates, TokenUsage,
} from '@deepseek-ai/dsh-llm'
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai'
import type { PiAiAdapterOptions, PiAiReasoningEfforts, PiAiRequestHeaderContext } from '@deepseek-ai/dsh-llm-pi-ai'

/**
 * Add a tariff-derived RUB cost to one usage chunk, preserving unsupported values as absent.
 * @param usage - token accounting for the call.
 * @param rates - per-token RUB rates for the route model.
 * @returns the same usage with `costRub`, or unchanged when the product is not finite.
 */
function withRubCost(usage: TokenUsage, rates: TokenCostRates): TokenUsage {
  const input = usage.inputTokens * rates.input
  const output = usage.outputTokens * rates.output
  const cacheRead = (usage.cacheReadTokens ?? 0) * rates.cacheRead
  const cacheWrite = (usage.cacheWriteTokens ?? 0) * rates.cacheWrite
  const total = input + output + cacheRead + cacheWrite
  if (![input, output, cacheRead, cacheWrite, total].every(Number.isFinite)) return usage
  return { ...usage, costRub: { input, output, cacheRead, cacheWrite, total } }
}

/**
 * Attach RUB tariff cost to every usage chunk of one stream.
 * @param chunks - upstream stream.
 * @param rates - per-token RUB rates for the route model.
 * @returns the stream with `costRub` on its usage chunks.
 */
async function* pricedInRub(
  chunks: AsyncIterable<StreamChunk>,
  rates: TokenCostRates,
): AsyncGenerator<StreamChunk> {
  for await (const chunk of chunks) {
    yield chunk.type === 'usage' ? { type: 'usage', usage: withRubCost(chunk.usage, rates) } : chunk
  }
}

/** The account credential released for one request destination. */
export interface VegaAccountCredential {
  /** Managed key the request carries. */
  readonly token: string
  /** Remove this credential after the destination rejected it, while it still matches the stored login. */
  reject(): Promise<void>
  /** Aborts when the account signs out; the request carrying this credential ends. */
  readonly revoked: AbortSignal
}

/** Account credential access the adapter needs, bound to the mounted account service. */
export interface VegaAccountBinding {
  /** Release the managed credential for one request destination; undefined while signed out. */
  readonly credential: (url: string) => Promise<VegaAccountCredential | undefined>
}

/** Constructor options for {@link VegaAdapter}. */
export interface VegaAdapterOptions extends Omit<PiAiAdapterOptions, 'resolveApiKey' | 'prepareHeaders'> {
  /** Endpoint every route model shares; the listing lives at `<baseURL>/models`. */
  readonly baseURL: string
  /** Resolve per request whether to send `X-Vega-Anonymize: true` (PII shield opt-in). */
  readonly anonymize: () => boolean
  /** Wait for the listing's first load so first-use requests see the live catalog. */
  readonly catalogView: (signal?: AbortSignal) => Promise<void>
  /** Server-declared reasoning effort a model uses when the caller does not choose. */
  readonly defaultReasoning: (model: string) => keyof PiAiReasoningEfforts | undefined
  /** Selector pricing for one model id, decoded from `vega_pricing` in the listing. */
  readonly pricing?: (model: string) => import('@deepseek-ai/dsh-llm').LlmModelPricing | undefined
  /** Per-token RUB tariff rates for one model id, used to price usage in rubles. */
  readonly rubRates?: (model: string) => TokenCostRates | undefined
  /** Account credential source and rejection sink. */
  readonly account: VegaAccountBinding
}

/** Failure vocabulary the VEGA gateway emits inside OpenAI-style error bodies. */
interface TranslatedFailure {
  readonly message: string
  readonly code: BuiltinLlmFailureCode
}

const PII_CODE = /"code"\s*:\s*"(pii_[a-z_]+)"|\b(pii_[a-z_]+)\b/i

/**
 * Map a pi-ai-classified failure onto the account error vocabulary.
 * @param message - provider error text (pi-ai flattens the wire body into it).
 * @param code - pi-ai's own classification of that text.
 * @returns the account failure, or `undefined` when the failure needs no translation.
 */
function translateFailure(message: string, code: string): TranslatedFailure | undefined {
  if (code === 'AUTH' && /\b(?:401|403)\b/.test(message)) {
    return { message: 'VEGA account key was rejected; sign in again to continue', code: 'ACCOUNT_TOKEN_INVALID' }
  }
  if (code === 'QUOTA' || isQuotaExceededError(message) || /\b402\b/.test(message)) {
    return { message, code: ACCOUNT_QUOTA_EXCEEDED_CODE }
  }
  const pii = PII_CODE.exec(message)
  const piiName = pii?.[1] ?? pii?.[2]
  if (piiName !== undefined) {
    const name = piiName.toLowerCase()
    // `pii_unavailable` never reached the provider (fail-closed), so it keeps
    // the retry-classified server code; other shield rejections are terminal.
    if (name === 'pii_unavailable') return { message, code: 'SERVER' }
    return { message, code: 'INVALID_REQUEST' }
  }
  return undefined
}

/**
 * pi-ai model adapter for the account-managed `api-vega` route. The account
 * service owns the credential; `GET /models?include_pricing=1` supplies the live catalog.
 */
export class VegaAdapter extends PiAiAdapter {
  /** The credential the last resolution handed pi-ai, for `reject` binding. */
  private credential: VegaAccountCredential | undefined

  /** @param options - VEGA account binding, endpoint, and listing gate, plus the pi-ai options it forwards. */
  constructor(private readonly vega: VegaAdapterOptions) {
    super({
      ...vega,
      resolveApiKey: async () => {
        const credential = await vega.account.credential(vega.baseURL)
        if (credential === undefined) {
          throw new LlmError('no VEGA account credential is stored', 'MISSING_CREDENTIAL')
        }
        this.credential = credential
        return credential.token
      },
      prepareHeaders: (request, headers) => this.vegaHeaders(request, headers),
    })
  }

  /** Request headers every VEGA call carries: session scope, shield opt-in, attribution. */
  private vegaHeaders(request: PiAiRequestHeaderContext, headers: Headers): Headers {
    if (this.vega.anonymize()) headers.set('x-vega-anonymize', 'true')
    if (request.sessionId !== undefined) headers.set('x-vega-session', String(request.sessionId).slice(0, 200))
    headers.set('x-openrouter-title', 'VEGA')
    return headers
  }

  /**
   * A first request waits for the listing load before dispatch, like `connect()`
   * on the account adapter: without it the first-use window would race the
   * catalog and could reject a whitelisted model.
   */
  override async listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    await this.vega.catalogView()
    const models = await super.listModels(provider)
    return models.map((model) => {
      const entryPricing = this.vega.pricing?.(model.id)
      if (entryPricing === undefined) return model
      return {
        ...model,
        pricing: {
          ...model.pricing,
          ...entryPricing,
        },
      }
    })
  }

  /**
   * Merge the listing's `vega_pricing` rates into a resolved model so every
   * catalog read carries them, not only `listModels`.
   * @param info - resolved model info from the pi-ai transport.
   * @returns the same info with VEGA output pricing merged when published.
   */
  private withPricing(info: LlmResolvedModelInfo): LlmResolvedModelInfo {
    const entryPricing = this.vega.pricing?.(info.id)
    if (entryPricing === undefined) return info
    return {
      ...info,
      pricing: {
        ...info.pricing,
        ...entryPricing,
      },
    }
  }

  override async resolveModel(provider: string, model: string, signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
    await this.vega.catalogView(signal)
    return this.withPricing(this.withDefaultReasoning(await super.resolveModel(provider, model, signal), model))
  }

  override stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    const rates = this.vega.rubRates?.(options.model)
    const stream = this.translated(this.withCatalog(options))
    return rates === undefined ? stream : pricedInRub(stream, rates)
  }

  override async prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall> {
    await this.vega.catalogView(signal)
    const prepared = await super.prepareCall(provider, model, signal)
    const rates = this.vega.rubRates?.(model)
    return {
      model: this.withDefaultReasoning(prepared.model, model),
      stream: (options) => {
        const stream = this.translated(prepared.stream(options))
        return rates === undefined ? stream : pricedInRub(stream, rates)
      },
    }
  }

  /** Materialize the server-declared reasoning default without changing the caller's selected effort. */
  private withDefaultReasoning(info: LlmResolvedModelInfo, model: string): LlmResolvedModelInfo {
    const level = this.vega.defaultReasoning(model)
    if (level === undefined || info.reasoning === undefined) return info
    const effort = info.reasoning.efforts.find(candidate => String(candidate.id) === level)
    if (effort === undefined || info.reasoning.defaultEffort === effort.id) return info
    return { ...info, reasoning: { ...info.reasoning, defaultEffort: effort.id } }
  }

  private async *withCatalog(options: GenerateOptions): AsyncIterable<StreamChunk> {
    await this.vega.catalogView(options.signal)
    yield* super.stream(options)
  }

  /**
   * Deliver account-translated failures on both error paths pi-ai uses: thrown
   * pre-stream errors and in-band terminal `finish` chunks. An auth rejection
   * also retires the rejected key through the account service.
   */
  private async *translated(chunks: AsyncIterable<StreamChunk>): AsyncGenerator<StreamChunk> {
    try {
      for await (const chunk of chunks) {
        if (chunk.type === 'finish' && chunk.reason.kind === 'error') {
          const translated = translateFailure(chunk.reason.failure.message, chunk.reason.failure.code)
          if (translated !== undefined) {
            this.rejectOnAuthFailure(translated)
            yield { ...chunk, reason: { kind: 'error', failure: translated } }
            continue
          }
        }
        yield chunk
      }
    } catch (error) {
      if (error instanceof LlmError) {
        if (error.code === 'MISSING_CREDENTIAL') {
          throw new LlmError('VEGA account sign-in is required', 'ACCOUNT_SIGN_IN_REQUIRED', { cause: error })
        }
        const translated = translateFailure(error.message, error.code)
        if (translated !== undefined) {
          this.rejectOnAuthFailure(translated)
          throw new LlmError(translated.message, translated.code, { cause: error })
        }
      }
      throw error
    }
  }

  /** Server rejection retires the credential the request used, while it is still the stored login. */
  private rejectOnAuthFailure(translated: TranslatedFailure): void {
    const credential = this.credential
    if (translated.code !== 'ACCOUNT_TOKEN_INVALID' || credential === undefined) return
    void credential.reject().catch(() => undefined)
  }
}
