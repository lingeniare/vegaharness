/**
 * One language-server instance: a connection plus the initialize handshake, the serialized abortable
 * query queue, the transient `didOpen`→request→`didClose` lifecycle, and bounded teardown. One
 * instance owns one `(provider id, canonical workspace)` process. Queries serialize through a single
 * queue so a cancellation that fails to stop the server can terminate it without killing unrelated
 * work; distinct instances run in parallel.
 * @module @deepseek-ai/dsh-lsp-stdio/instance
 */

import { LspError } from '@deepseek-ai/dsh-lsp'
import type {
  LspDiagnostic,
  LspOperation,
  LspProviderQuery,
  LspQueryResult,
} from '@deepseek-ai/dsh-lsp'
import { deadline, timeoutOf } from '@deepseek-ai/dsh-timeout'
import { abortable, abortError } from './abort.ts'
import { LspConnection } from './connection.ts'
import type { ConnectionSpawner, ConnectionSpec, ConnectionWriter } from './connection.ts'
import type { HostSource } from './host.ts'
import type { WireServerCapabilities } from './protocol.ts'
import {
  initializeCapabilities,
  negotiatePositionEncoding,
  normalizeDiagnosticReport,
  normalizeHover,
  normalizeLocations,
  normalizePublishDiagnostics,
  requestMethod,
  supportsOperation,
  supportsTransientOpen,
} from './translate.ts'

/** Everything an instance needs beyond the connection spec. */
export interface InstanceSpec extends ConnectionSpec {
  /** Canonical workspace file URI supplied by the filesystem provider. */
  readonly workspaceUri: string
  /** Static `initialize` options forwarded to the server. */
  readonly initializationOptions: unknown
  /** Graceful `shutdown`/`exit` budget before escalation (ms). */
  readonly shutdownTimeoutMs: number
  /** Quiet interval after the latest fresh diagnostics publication before push fallback settles (ms). */
  readonly diagnosticsSettleMs: number
}

type DiagnosticsPublication =
  | { readonly sequence: number; readonly diagnostics: readonly LspDiagnostic[] }
  | { readonly sequence: number; readonly error: Error }

interface DiagnosticsWaiter {
  readonly after: number
  readonly resolve: (sequence: number) => void
  readonly cleanup: () => void
}

/**
 * The one-entry replacement cache for a push-diagnostics wait. A newer accepted publication replaces
 * the prior one rather than merging with it; a versioned publication for another document generation
 * is stale and never enters the cache. Unversioned publications are accepted only because the
 * protocol cannot correlate them more precisely.
 */
class PublishDiagnosticsCache {
  private sequence = 0
  private latest: DiagnosticsPublication | undefined
  private readonly waiters = new Set<DiagnosticsWaiter>()

  constructor(
    private readonly uri: string,
    private readonly version: number,
  ) {}

  /** Accept one untrusted notification when it belongs to this document generation. */
  accept(params: unknown): void {
    if (params !== null && typeof params === 'object') {
      const record = params as Record<string, unknown>
      if (typeof record.uri === 'string' && record.uri !== this.uri) return
      const version = record.version
      if (isValidVersion(version) && version !== this.version) return
    }
    let publication: DiagnosticsPublication
    try {
      const normalized = normalizePublishDiagnostics(params)
      if (normalized.uri !== this.uri) return
      if (normalized.version !== undefined && normalized.version !== this.version) return
      publication = { sequence: ++this.sequence, diagnostics: normalized.diagnostics }
    } catch (error) {
      publication = {
        sequence: ++this.sequence,
        /* v8 ignore next -- normalizePublishDiagnostics throws LspError; coercion is defensive. */
        error: error instanceof Error ? error : new Error(String(error)),
      }
    }
    this.latest = publication
    for (const waiter of [...this.waiters]) {
      if (waiter.after >= publication.sequence) continue
      this.waiters.delete(waiter)
      waiter.cleanup()
      waiter.resolve(publication.sequence)
    }
  }

  /**
   * Await the next accepted publication after `after`.
   * @param after - the latest sequence already observed.
   * @param signal - optional cancellation for the wait.
   * @returns the newly current sequence number.
   */
  waitForNext(after: number, signal?: AbortSignal): Promise<number> {
    if (signal?.aborted) return Promise.reject(abortError(signal))
    if (this.latest !== undefined && this.latest.sequence > after) return Promise.resolve(this.latest.sequence)
    return new Promise<number>((resolve, reject) => {
      const waiter: DiagnosticsWaiter = {
        after,
        resolve,
        cleanup: () => {
          signal?.removeEventListener('abort', onAbort)
        },
      }
      const onAbort = (): void => {
        this.waiters.delete(waiter)
        waiter.cleanup()
        reject(abortError(signal as AbortSignal))
      }
      this.waiters.add(waiter)
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  }

  /**
   * Read the current replacement diagnostics after `waitForNext` publishes a sequence.
   * @returns the latest complete diagnostic set.
   * @throws the malformed-publication failure when the current publication was invalid.
   */
  currentDiagnostics(): readonly LspDiagnostic[] {
    const latest = this.latest
    /* v8 ignore next -- callers reach here only after waitForNext publishes `latest`; defensive. */
    if (latest === undefined) throw new Error('diagnostics publication cache is empty')
    if ('error' in latest) throw latest.error
    return latest.diagnostics
  }
}

/** Whether a raw publishDiagnostics version is structurally valid enough to freshness-check. */
function isValidVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

/**
 * A single initialized server process. Not exported as a provider — the provider single-flights and
 * pools these. `query()` serializes; `dispose()` rejects queued work and tears the process down.
 */
export class LspInstance {
  private readonly connection: LspConnection
  /** The serialization tail: each query awaits the prior one, so lifecycles never interleave. */
  private queue: Promise<unknown> = Promise.resolve()
  private disposed = false
  /** The one teardown transaction shared by abort, failure, and explicit disposal. */
  private teardownPromise: Promise<void> | undefined
  /** Set once the process closes, so the pool can synchronously skip a dead instance. */
  private processClosed = false
  /** The server's negotiated capabilities once `initialize` succeeds; a failed handshake rejects every query. */
  private readonly ready: Promise<WireServerCapabilities>
  /** Last didOpen generation per document URI, monotonic even across close/reopen. */
  private readonly documentVersions = new Map<string, number>()
  /** The active push-diagnostics replacement cache, when a diagnostics query is waiting. */
  private diagnosticsPublications: PublishDiagnosticsCache | undefined

  /**
   * @param spec - the launch, initialize, and teardown parameters.
   * @param spawner - the subprocess seam's spawn function.
   * @param writer - optional connection writer used by transport conformance tests.
   */
  constructor(private readonly spec: InstanceSpec, spawner: ConnectionSpawner, writer?: ConnectionWriter) {
    this.connection = new LspConnection(
      spec,
      spawner,
      (method, params) => this.answerServerRequest(method, params),
      writer,
      (method, params) => { this.answerServerNotification(method, params) },
    )
    this.ready = this.initialize()
    // A handshake rejection must not surface as an unhandled rejection before the first query awaits
    // it; queries attach the real handler.
    this.ready.catch(() => {})
    void this.connection.closed.then(() => { this.processClosed = true })
  }

  /** Synchronous liveness check: true once the process has closed or the instance was disposed. */
  get dead(): boolean {
    return this.processClosed || this.disposed || this.connection.failed
  }

  /**
   * Test whether a caught query error came from this instance's transport.
   * @param error - error caught by the provider.
   * @returns `true` only for the connection's retained fatal transport cause.
   */
  isTransportFailure(error: unknown): boolean {
    return this.connection.failedWith(error)
  }

  /**
   * Run one query through the serialized queue.
   * @param request - the resolved provider query.
   * @param source - the pre-validated, already-read host source (the provider reads before spawning).
   * @param signal - optional cancellation for this query's full lifecycle.
   * @returns the normalized result.
   */
  query(request: LspProviderQuery, source: HostSource, signal?: AbortSignal): Promise<LspQueryResult> {
    // Serialize behind prior work, but observe abort DURING the queue wait too: if an earlier query
    // hangs (e.g. a signal-less service caller), a later tool's timeout must still be able to give up
    // rather than block on the shared tail forever.
    const run = abortable(this.queue, signal)
      .then(() => this.runQuery(request, source, signal))
      .catch(async (error: unknown) => {
        if (!this.isTransportFailure(error)) throw error
        await this.awaitTeardownAttempt()
        throw this.connection.settledFailure(error)
      })
    // Keep the tail alive regardless of this query's outcome so the next caller still serializes. The
    // tail follows the ACTUAL prior work (this.queue), not the abortable view, so a caller giving up
    // on the wait does not deserialize the queue.
    this.queue = this.queue.then(() => run).then(() => undefined, () => undefined)
    return run
  }

  private async initialize(): Promise<WireServerCapabilities> {
    const initializeResult = await this.connection.request('initialize', {
      // A subprocess provider may run in another PID namespace or machine;
      // the host PID would let the server monitor an unrelated process.
      processId: null,
      rootUri: this.spec.workspaceUri,
      workspaceFolders: [{ uri: this.spec.workspaceUri, name: 'workspace' }],
      capabilities: CLIENT_CAPABILITIES,
      initializationOptions: this.spec.initializationOptions,
    })
    const capabilities = initializeCapabilities(initializeResult)
    // An omitted encoding defaults to utf-16; any other value is a protocol error we reject here.
    negotiatePositionEncoding(capabilities.positionEncoding)
    await this.connection.notify('initialized', {})
    return capabilities
  }

  private async runQuery(request: LspProviderQuery, source: HostSource, signal?: AbortSignal): Promise<LspQueryResult> {
    if (this.disposed) throw new LspError('LSP instance was disposed', 'LSP_DISPOSED')
    /* v8 ignore next -- the abortable queue wait rejects a pre-aborted signal before runQuery; this is a belt-and-suspenders guard. */
    if (signal?.aborted) throw abortError(signal)
    // Observe abort during the handshake wait, and never pool a poisoned instance: if the wait ends
    // in failure — an abort on a still-pending handshake, OR `initialize` rejecting (utf-8
    // negotiation, malformed result) without the process exiting — tear the instance down so a
    // permanently-rejecting/pending `ready` can't make every later query for this workspace fail.
    let capabilities: WireServerCapabilities
    try {
      capabilities = await abortable(this.ready, signal)
    } catch (error) {
      if (!this.dead) {
        await this.awaitTeardownAttempt()
      }
      throw error
    }
    // Push diagnostics have no server capability bit: when pull diagnostics are absent, the host
    // falls back to a fresh publishDiagnostics wait instead of rejecting the operation.
    if (request.operation !== 'diagnostics' && !supportsOperation(capabilities, request.operation)) {
      throw new LspError(`server does not support ${request.operation}`, 'LSP_UNSUPPORTED_OPERATION')
    }
    if (!supportsTransientOpen(capabilities.textDocumentSync)) {
      throw new LspError('server does not support the transient textDocument/didOpen this host requires', 'LSP_UNSUPPORTED_OPERATION')
    }

    const uri = source.fileUrl
    const version = this.nextDocumentVersion(uri)
    const usePullDiagnostics = request.operation === 'diagnostics' && supportsOperation(capabilities, 'diagnostics')
    const publications = request.operation === 'diagnostics' && !usePullDiagnostics
      ? new PublishDiagnosticsCache(uri, version)
      : undefined
    let opened = false
    try {
      /* v8 ignore next -- guards an abort landing between the ready wait and didOpen; not deterministically reproducible. */
      if (signal?.aborted) throw abortError(signal)
      // Arm before didOpen so a fast publication cannot race listener installation.
      this.diagnosticsPublications = publications
      try {
        await abortable(this.connection.notify('textDocument/didOpen', {
          textDocument: { uri, languageId: request.languageId, version, text: source.text },
        }), signal)
      } catch (error) {
        // A canceled backpressured write or failed stdin leaves the protocol stream unusable before
        // `opened` can arm the didClose cleanup. Teardown here makes the pool evict the instance.
        await this.awaitTeardownAttempt()
        throw error
      }
      opened = true
      if (publications !== undefined) {
        const diagnostics = await this.collectPublishedDiagnostics(publications, signal)
        return { kind: 'diagnostics', uri, diagnostics, resolvedWorkspaceUri: this.spec.workspaceUri }
      }
      const payload = await this.sendRequest(request, uri, signal)
      return this.normalize(request.operation, payload, uri)
    } finally {
      this.diagnosticsPublications = undefined
      // A disposed or closed instance (e.g. an aborted request whose server ignored
      // `$/cancelRequest`) is already tearing down; sending didClose would race that teardown and let
      // the next queued query's document lifecycle overlap the still-active request.
      if (opened && !this.dead) {
        try {
          await this.connection.notify('textDocument/didClose', { textDocument: { uri } })
        } catch (_closeFailure: unknown) {
          // A close-write failure does not replace the settled result/error, but the instance can no
          // longer be trusted. The provider re-awaits this teardown and owns failure reporting.
          await this.awaitTeardownAttempt()
        }
      }
    }
  }

  /** Allocate the next per-document open generation; edits and reopen generations both invalidate older pushes. */
  private nextDocumentVersion(uri: string): number {
    const version = (this.documentVersions.get(uri) ?? 0) + 1
    this.documentVersions.set(uri, version)
    return version
  }

  /**
   * Wait for a fresh push publication, then for a quiet interval in which no newer replacement
   * arrives. This captures servers that publish syntax/project/semantic sets as successive complete
   * replacements without merging partial entries or treating a quiet timer as an error.
   */
  private async collectPublishedDiagnostics(
    publications: PublishDiagnosticsCache,
    signal?: AbortSignal,
  ): Promise<readonly LspDiagnostic[]> {
    let sequence = await publications.waitForNext(0, signal)
    for (;;) {
      const quiet = deadline(signal, this.spec.diagnosticsSettleMs, 'LSP_DIAGNOSTICS_SETTLE')
      try {
        sequence = await publications.waitForNext(sequence, quiet.signal)
      } catch (error) {
        if (timeoutOf(quiet.signal, 'LSP_DIAGNOSTICS_SETTLE') !== undefined) {
          return publications.currentDiagnostics()
        }
        throw error
      } finally {
        quiet[Symbol.dispose]()
      }
    }
  }

  private async sendRequest(
    request: LspProviderQuery,
    uri: string,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const params = {
      textDocument: { uri },
      ...(request.operation === 'diagnostics'
        ? {}
        : { position: { line: request.position.line, character: request.position.character } }),
      // findReferences always includes declarations: the caller gets no flag and impact analysis
      // never omits the defining site.
      ...(request.operation === 'findReferences' ? { context: { includeDeclaration: true } } : {}),
    }
    const requestId = this.connection.peekNextId()
    const send = this.connection.request(requestMethod(request.operation), params)
    if (signal === undefined) return send
    return this.raceAbort(send, requestId, signal)
  }

  /**
   * Race a pending request against abort. On abort, send `$/cancelRequest` and give the server a
   * bounded grace to acknowledge; if it does not settle in time, invalidate and tear down the
   * instance so the still-active request cannot overlap the next queued query's document lifecycle.
   */
  private async raceAbort(send: Promise<unknown>, requestId: number, signal: AbortSignal): Promise<unknown> {
    try {
      return await abortable(send, signal)
    } catch (error) {
      if (!signal.aborted) throw error
      this.connection.cancel(requestId)
      // Wait, bounded, for the server to honor the cancellation. If it does not, the request is still
      // running: terminate the instance (disposal awaits process close) so nothing outlives the query.
      const grace = deadline(undefined, this.spec.killGraceMs, 'LSP_CANCEL_GRACE')
      try {
        // `settled` is true if the request finished (either outcome) before the grace elapsed.
        const settled = await Promise.race([
          send.then(markSettled, markSettled),
          new Promise<boolean>((resolve) => {
            /* v8 ignore next -- the cancel-grace deadline signal is freshly armed and not yet aborted here; defensive. */
            if (grace.signal.aborted) { resolve(false); return }
            grace.signal.addEventListener('abort', () => { resolve(false) }, { once: true })
          }),
        ])
        if (!settled) await this.awaitTeardownAttempt()
      } finally {
        grace[Symbol.dispose]()
      }
      throw error
    }
  }

  private normalize(operation: LspOperation, payload: unknown, uri: string): LspQueryResult {
    if (operation === 'hover') {
      return { kind: 'hover', hover: normalizeHover(payload) }
    }
    if (operation === 'diagnostics') {
      return {
        kind: 'diagnostics',
        uri,
        diagnostics: normalizeDiagnosticReport(payload),
        resolvedWorkspaceUri: this.spec.workspaceUri,
      }
    }
    // The filesystem provider owns URI syntax for the execution platform, which may differ from the
    // harness host. Preserve that coordinate through rendering instead of reparsing `spec.cwd` there.
    return { kind: 'locations', locations: normalizeLocations(payload), resolvedWorkspaceUri: this.spec.workspaceUri }
  }

  /** Route server→client notifications; only publishDiagnostics has a consumer in this host. */
  private answerServerNotification(method: string, params: unknown): void {
    if (method === 'textDocument/publishDiagnostics') this.diagnosticsPublications?.accept(params)
  }

  private answerServerRequest(method: string, params: unknown): Promise<unknown> {
    if (method === 'workspace/configuration') {
      // Answer every requested item with the one static configuration value.
      const record = params as { items?: unknown[] } | null
      /* v8 ignore next -- a configuration request always carries an items array; the empty fallback is defensive. */
      const items = Array.isArray(record?.items) ? record.items : []
      return Promise.resolve(items.map(() => this.spec.configuration))
    }
    if (LIFECYCLE_NOOP_METHODS.has(method)) {
      // Accept lifecycle bookkeeping requests with an empty result; we register nothing dynamic.
      return Promise.resolve(null)
    }
    if (method === 'workspace/applyEdit') {
      // This host never applies edits or runs commands.
      return Promise.reject(new Error('workspace/applyEdit is not permitted by this host'))
    }
    return Promise.reject(new Error(`unsupported server request: ${method}`))
  }

  /**
   * Reject queued work, attempt graceful `shutdown`/`exit`, then escalate SIGTERM→SIGKILL, awaiting
   * process close so nothing outlives disposal.
   */
  async dispose(): Promise<void> {
    await this.startTeardown()
  }

  /** Publish disposal once and make every caller await the same quiescence boundary. */
  private startTeardown(): Promise<void> {
    this.disposed = true
    this.teardownPromise ??= this.tearDown()
    return this.teardownPromise
  }

  /** Await teardown while leaving its memoized failure for provider-level finalization. */
  private async awaitTeardownAttempt(): Promise<void> {
    try {
      await this.startTeardown()
    } catch (_teardownFailure: unknown) {
      // LocalLspProvider re-awaits the same teardown and combines it with the query outcome.
    }
  }

  private async tearDown(): Promise<void> {
    const shutdownDeadline = deadline(undefined, this.spec.shutdownTimeoutMs, 'LSP_SHUTDOWN')
    try {
      await this.gracefulShutdown(shutdownDeadline.signal)
    } catch (_gracefulShutdownFailed) {
      // Graceful shutdown failed or timed out; managed-range cleanup below remains authoritative.
    } finally {
      shutdownDeadline[Symbol.dispose]()
    }
    await this.forceTerminate()
  }

  /** Best-effort LSP `shutdown`/`exit`, including process close, bounded by `signal`. */
  private async gracefulShutdown(signal: AbortSignal): Promise<void> {
    await abortable(this.connection.request('shutdown', null), signal)
    await this.connection.notify('exit', null)
    await abortable(this.connection.closed, signal)
  }

  /**
   * Terminate the provider-managed range, then await the direct server result
   * and whole-range quiescence. The awaits are unbounded on purpose because
   * quiescence, not another timer, is the postcondition disposal owes callers.
   */
  private async forceTerminate(): Promise<void> {
    this.connection.terminate()
    await Promise.all([
      this.connection.closed,
      this.connection.waitForManagedRangeExit(),
    ])
  }
}

/** Server→client request methods this host acknowledges with an empty result (no dynamic registration). */
const LIFECYCLE_NOOP_METHODS = new Set([
  'window/workDoneProgress/create',
  'client/registerCapability',
  'client/unregisterCapability',
])

/** Mark a settled request in the cancel-grace race (either outcome means the request finished). */
function markSettled(): boolean {
  return true
}

/**
 * The client capabilities advertised at `initialize`: UTF-16 positions, workspace folders and
 * configuration, markdown/plaintext hover, and link support for definition/implementation. No
 * dynamic registration; the server's returned capabilities are authoritative.
 */
const CLIENT_CAPABILITIES = {
  general: { positionEncodings: ['utf-16'] },
  workspace: { workspaceFolders: true, configuration: true },
  textDocument: {
    synchronization: { dynamicRegistration: false },
    hover: { contentFormat: ['markdown', 'plaintext'] },
    definition: { linkSupport: true },
    implementation: { linkSupport: true },
    references: {},
    diagnostic: { dynamicRegistration: false, relatedDocumentSupport: false },
    publishDiagnostics: { versionSupport: true },
  },
} as const
