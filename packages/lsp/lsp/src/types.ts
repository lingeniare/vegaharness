/**
 * LSP seam vocabulary: the normalized request, provider, and result contracts. Types only — the
 * {@link LspError} taxonomy is runtime and lives in `index.ts`. Positions and ranges are zero-based
 * UTF-16, matching the protocol; the model-facing
 * tool owns the one-based cursor convention. The seam exposes no protocol types, process or document
 * controls, or generic JSON-RPC escape hatch — only the five semantic operations.
 * @module @deepseek-ai/dsh-lsp/types
 */

import type { LspProviderId } from './brand.ts'

/**
 * The semantic queries the seam and model expose at a cursor position. A closed union: adding an
 * operation is a compile-enforced change across the seam, providers, and the tool.
 */
export type LspPositionalOperation = 'goToDefinition' | 'findReferences' | 'goToImplementation' | 'hover'

/**
 * The semantic queries the seam and model expose. `diagnostics` is file-level and carries no cursor
 * position; symbols and call hierarchy are not operations here because they need different schemas.
 */
export type LspOperation = LspPositionalOperation | 'diagnostics'

/** A zero-based UTF-16 cursor coordinate, matching the LSP wire convention. */
export interface LspPosition {
  /** Zero-based line. */
  readonly line: number
  /** Zero-based UTF-16 code-unit offset within the line. */
  readonly character: number
}

/** A zero-based UTF-16 half-open range `[start, end)`. */
export interface LspRange {
  readonly start: LspPosition
  readonly end: LspPosition
}

/**
 * A caller's normalized query. `position` exists only on the positional operations; `diagnostics`
 * is a whole-file query. Every field of the selected variant is required: `workspaceRoot` is
 * caller-supplied, `languageId` comes from the provider registration (not here), and consumers own
 * timeouts and result limits — so no field needs implementation defaulting and there is no
 * `resolve()` step.
 */
export type LspQueryRequest =
  | {
    /** Which cursor-position query to run. */
    readonly operation: LspPositionalOperation
    /** The source file to query (relative to `workspaceRoot` or absolute; the provider canonicalizes). */
    readonly filePath: string
    /** The zero-based UTF-16 cursor position to query at. */
    readonly position: LspPosition
    /** The workspace root the provider resolves against and indexes; required, never defaulted. */
    readonly workspaceRoot: string
  }
  | {
    /** Read the file's current diagnostics. */
    readonly operation: 'diagnostics'
    /** The source file to query (relative to `workspaceRoot` or absolute; the provider canonicalizes). */
    readonly filePath: string
    /** The workspace root the provider resolves against and indexes; required, never defaulted. */
    readonly workspaceRoot: string
  }

/**
 * A request as a provider receives it: the caller's {@link LspQueryRequest} plus the `languageId`
 * the seam derived from the provider's extension mapping. The language id only synchronizes the
 * transient document; it does not participate in selection.
 */
export type LspProviderQuery = LspQueryRequest & {
  /** The LSP language id for `filePath`, from this provider's extension mapping. */
  readonly languageId: string
}

/** One resolved location: a document URI and the range within it. */
export interface LspLocation {
  /** The target document URI (`file:` or otherwise), verbatim from the server. */
  readonly uri: string
  /** The range within the target document. */
  readonly range: LspRange
}

/** Normalized hover content, or `null` for no hover at the position. */
export interface LspHover {
  /** The normalized hover text (markdown or plaintext, provider-joined). */
  readonly contents: string
  /** The range the hover applies to, when the server supplied one. */
  readonly range?: LspRange
}

/** Normalized diagnostic severity; the protocol's absent severity is interpreted as `error`. */
export type LspDiagnosticSeverity = 'error' | 'warning' | 'information' | 'hint'

/** One normalized diagnostic within the queried document. */
export interface LspDiagnostic {
  /** The zero-based UTF-16 range the diagnostic applies to. */
  readonly range: LspRange
  /** Severity normalized to a closed vocabulary. */
  readonly severity: LspDiagnosticSeverity
  /** Plain-text diagnostic message. */
  readonly message: string
  /** Human-readable diagnostic source (for example `typescript`), when supplied. */
  readonly source?: string
  /** The diagnostic's opaque numeric or string code, when supplied. */
  readonly code?: number | string
}

/**
 * The closed result union. Navigation operations (`goToDefinition`, `findReferences`,
 * `goToImplementation`) normalize to `locations`; `hover` normalizes to content or `null`;
 * `diagnostics` normalizes to the queried document URI plus its complete current diagnostic set.
 * Consumers `switch` on `kind` to exhaustiveness so a new arm breaks compilation until handled.
 *
 * The `locations` variant carries `resolvedWorkspaceUri`: the provider's canonical `file:` URI for
 * the request's workspace root. A caller that relativizes location URIs MUST use this, not parse the
 * request's possibly symlinked process path with host-platform rules; the execution platform may
 * differ from the caller's.
 */
export type LspQueryResult =
  | { readonly kind: 'locations'; readonly locations: readonly LspLocation[]; readonly resolvedWorkspaceUri: string }
  | { readonly kind: 'hover'; readonly hover: LspHover | null }
  | {
    readonly kind: 'diagnostics'
    /** The canonical URI of the queried document. */
    readonly uri: string
    /** The complete diagnostic set reported for this document at query time. */
    readonly diagnostics: readonly LspDiagnostic[]
    /** The provider's canonical workspace `file:` URI, as in the `locations` variant. */
    readonly resolvedWorkspaceUri: string
  }

/**
 * A language-server backend registered on `ctx.lsp`. Each provider owns a stable {@link
 * LspProviderId} and an extension-to-language-id map (lowercase, leading-dot keys).
 * `findReferences` always includes declarations — the provider enforces this internally; callers
 * get no flag.
 */
export interface LspProvider {
  /** Stable provider identity, reserved atomically with the extension mappings. */
  readonly id: LspProviderId
  /** Lowercase leading-dot extension → LSP language id (e.g. `{ '.ts': 'typescript' }`). */
  readonly extensionToLanguage: Readonly<Record<string, string>>
  /**
   * Run one query. The seam has already selected this provider and derived `languageId`.
   * @param request - the resolved provider query (caller request + derived language id).
   * @param signal - optional cancellation; the provider stops its own work when it aborts.
   * @returns the normalized, closed-union result.
   */
  query(request: LspProviderQuery, signal?: AbortSignal): Promise<LspQueryResult>
}

/**
 * The LSP capability seam (`ctx.lsp`). Owns provider registration/selection and normalized query
 * execution; exposes exactly the five operations and no protocol escape hatch.
 */
export interface LspService {
  /**
   * Register a provider, atomically reserving its id and every normalized extension. Any conflict
   * or invalid input publishes nothing and throws `LspError`; the returned disposer releases all
   * reservations. Disposed with the calling fiber.
   * @param provider - the backend to register.
   * @returns a synchronous disposer releasing the id and all extension reservations.
   */
  registerProvider(provider: LspProvider): () => void
  /**
   * Select a provider by the file's extension and run one query. Selection is per-query and
   * order-independent; no match throws `LspError` `LSP_UNAVAILABLE`.
   * @param request - the normalized query.
   * @param signal - optional cancellation forwarded to the selected provider.
   * @returns the normalized, closed-union result.
   */
  query(request: LspQueryRequest, signal?: AbortSignal): Promise<LspQueryResult>
}
