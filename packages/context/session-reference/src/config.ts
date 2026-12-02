/** Configuration and stable diagnostics for session references. */

/** Hard maximum references accepted by one message. */
export const MAX_REFERENCES = 3
/** Default number of discovery candidates returned to a host. */
export const DEFAULT_CANDIDATE_LIMIT = 50
/** Minimum automatic UTF-8 budget for one rendered reference JSON object. */
export const DEFAULT_MAX_REFERENCE_BYTES = 65_536
/** Default number of recent same-workspace sessions represented by one automatic briefing. */
export const DEFAULT_BRIEFING_MAX_SESSIONS = 4
/** Hard upper bound accepted for `briefingMaxSessions`. */
export const MAX_BRIEFING_SESSIONS = 8
/** Minimum complete automatic-briefing UTF-8 byte budget accepted. */
export const MIN_BRIEFING_BYTES = 256
/** Default complete automatic-briefing UTF-8 byte budget. */
export const DEFAULT_BRIEFING_MAX_BYTES = 3_072
/** Hard upper bound accepted for `briefingMaxBytes`. */
export const MAX_BRIEFING_BYTES = 16_384

/** Session-reference service configuration. */
export interface Config {
  /** Maximum distinct source sessions referenced by one message, from one to three. */
  maxReferences?: number
  /** Default host candidate-list limit. */
  candidateLimit?: number
  /** Explicit maximum rendered UTF-8 bytes per source; absent uses the model-relative budget with a 64 KiB floor. */
  maxReferenceBytes?: number
  /** Fraction of the model context window per source, estimated at four bytes per token; between zero and one. */
  referenceContextFraction?: number
  /** Whether a new same-workspace root session receives one automatic briefing at its first turn. */
  briefingEnabled?: boolean
  /** Maximum number of recent same-workspace sessions carried by one automatic briefing. */
  briefingMaxSessions?: number
  /** Maximum UTF-8 bytes of one complete rendered automatic briefing, including wrapper and provenance lines. */
  briefingMaxBytes?: number
}

/** Stable failure codes exposed to host adapters. */
export type SessionReferenceErrorCode =
  | 'SESSION_REFERENCE_INVALID_CONFIG'
  | 'SESSION_REFERENCE_INVALID_REFERENCE'
  | 'SESSION_REFERENCE_SELF_REFERENCE'
  | 'SESSION_REFERENCE_TOO_MANY'
  | 'SESSION_REFERENCE_READ_FAILED'
  | 'SESSION_REFERENCE_BUDGET_EXCEEDED'
  | 'SESSION_REFERENCE_CANCELLED'

/** Typed session-reference failure suitable for host protocol error mapping. */
export class SessionReferenceError extends Error {
  /** @param message Human-readable diagnosis. @param code Stable routing code. @param options Optional cause. */
  constructor(
    message: string,
    readonly code: SessionReferenceErrorCode,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'SessionReferenceError'
  }
}
