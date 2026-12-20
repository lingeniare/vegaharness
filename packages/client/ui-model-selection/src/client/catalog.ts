/** One Host-generation model catalog shared by every Session selector. */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type { ModelSelection } from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelCatalog, ModelProviderGroup } from '@deepseek-ai/dsh-api-settings-controller/types'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'

/** Observable lifecycle of the shared model catalog. */
export interface ModelCatalogState {
  value: ModelCatalog | null
  status: 'idle' | 'loading' | 'ready' | 'error'
  error: string | null
}

/** Provider routes the product hides from every model picker, matching the Models settings page. */
const HIDDEN_PROVIDER_GROUPS: ReadonlySet<string> = new Set(['deepseek-official'])

/**
 * Output price used for ordering: USD when published, else RUB.
 * @param pricing - optional per-1M-token output pricing.
 * @returns the comparable rate, or undefined when the model publishes none.
 */
function outputPrice(pricing: ModelProviderGroup['models'][number]['pricing']): number | undefined {
  if (pricing === undefined) return undefined
  if (pricing.outputUsdPer1m !== undefined && Number.isFinite(pricing.outputUsdPer1m)) return pricing.outputUsdPer1m
  if (pricing.outputRubPer1m !== undefined && Number.isFinite(pricing.outputRubPer1m)) return pricing.outputRubPer1m
  return undefined
}

/**
 * Order each provider group by output price, most expensive first; models
 * without a published price keep their catalog order after the priced ones.
 * @param groups - provider groups in catalog order.
 * @returns groups with models sorted by descending output price.
 */
function sortGroupsByOutputPrice(groups: readonly ModelProviderGroup[]): ModelProviderGroup[] {
  return groups.map(group => ({
    ...group,
    models: group.models
      .map((model, index) => ({ model, index, price: outputPrice(model.pricing) }))
      .toSorted((left, right) => {
        if (left.price === undefined && right.price === undefined) return left.index - right.index
        if (left.price === undefined) return 1
        if (right.price === undefined) return -1
        return right.price - left.price || left.index - right.index
      })
      .map(entry => entry.model),
  }))
}

/** Shares model catalog requests and retains complete results for the current Host generation. */
export class ModelCatalogDirectory {
  /** Current shared catalog value and load lifecycle. */
  readonly store: SnapshotStore<ModelCatalogState> = createSnapshotStore({
    value: null,
    status: 'idle',
    error: null,
  })

  private readonly reasoning = new Map<string, ModelProviderGroup['models'][number]['reasoning']>()

  /**
   * Read the last advertised reasoning metadata, including unavailable models.
   * @param selection - provider and model whose effort is displayed.
   * @returns reasoning metadata observed during this Host generation.
   */
  reasoningFor(selection: ModelSelection): ModelProviderGroup['models'][number]['reasoning'] {
    return this.reasoning.get(JSON.stringify([selection.provider, selection.model]))
  }

  private generation = 0
  private inflight: Promise<ModelCatalog> | undefined

  /**
   * @param ctx - the providing plugin's context, whose `remote.models`
   * namespace carries the Host-generation catalog.
   */
  constructor(private readonly ctx: ClientContext) {}

  /**
   * Return the current generation's catalog, retrying provider failures and sharing any in-flight load.
   * @returns the loaded global catalog.
   */
  load(): Promise<ModelCatalog> {
    const state = this.store.getSnapshot()
    if (state.status === 'ready' && state.value !== null && state.value.failures.length === 0) {
      return Promise.resolve(state.value)
    }
    if (this.inflight !== undefined) return this.inflight
    const generation = this.generation
    this.store.update((draft) => {
      draft.status = 'loading'
      draft.error = null
    })
    const operation = this.ctx.remote.models.catalog().then((response) => {
      if (!response.ok) {
        throw new Error(`${response.error.code}: ${response.error.message}`)
      }
      // deepseek-official is hidden product-wide (the Models settings page
      // drops it too), so the pickers never offer its models even when a key
      // from the environment makes its catalog load.
      const value: ModelCatalog = {
        ...response.value,
        groups: sortGroupsByOutputPrice(
          response.value.groups.filter(group => !HIDDEN_PROVIDER_GROUPS.has(group.id)),
        ),
        failures: response.value.failures.filter(failure => !HIDDEN_PROVIDER_GROUPS.has(failure.id)),
      }
      if (generation === this.generation) {
        for (const group of response.value.groups) {
          for (const model of group.models) {
            this.reasoning.set(JSON.stringify([group.id, model.id]), model.reasoning)
          }
        }
        this.store.set({ value, status: 'ready', error: null })
      }
      return value
    }).catch((error: unknown) => {
      if (generation === this.generation) {
        this.store.update((draft) => {
          draft.status = 'error'
          draft.error = error instanceof Error ? error.message : String(error)
        })
      }
      throw error
    }).finally(() => {
      if (generation === this.generation && this.inflight === operation) this.inflight = undefined
    })
    this.inflight = operation
    return operation
  }

  /**
   * Invalidate the loaded catalog; the next explicit menu read reloads it.
   * @param clear - whether values from the previous Host generation must be hidden.
   */
  private invalidate(clear = false): void {
    this.generation += 1
    this.inflight = undefined
    const value = clear ? null : this.store.getSnapshot().value
    this.store.set({ value, status: 'idle', error: null })
  }

  /** Invalidate and reload the catalog after a Host-side model input changes. */
  refresh(): void {
    this.invalidate()
    void this.load().catch(() => { /* the selector exposes the shared error */ })
  }

  /** Clear Host-specific values and load the replacement Host generation. */
  resetGeneration(): void {
    this.reasoning.clear()
    this.invalidate(true)
    void this.load().catch(() => { /* the selector exposes the shared error */ })
  }
}
