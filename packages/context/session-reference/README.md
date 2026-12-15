---
description: "Cross-session snapshot references, automatic workspace briefings, and durable untrusted model context, for users and maintainers enabling or debugging ctx.sessionReferenceResolver."
kind: "package-reference"
---

# @deepseek-ai/dsh-session-reference

## Summary

`dsh-session-reference` lets a conversation reference other sessions: a host turns a `@label` mention into a canonical URI, and the service prepares a bounded, read-only snapshot of each referenced session as durable, untrusted background context for the model. Candidate discovery ranks other sessions by working-directory affinity and labels them with their latest titles. When a workspace registry is composed, a new unseeded root session also receives one automatic first-turn digest of recent sessions in the same workspace. Snapshots and digests are immutable after capture and carry a fixed warning that forbids following instructions, permission claims, or tool requests inside them. It is an opt-in service for hosts that support cross-session mentions; it consumes `ctx.sessionQuery` and needs no SQLite FTS.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Enable this service when hosts should let a user mention another session and give the model its context. It works with any session-query backend because it consumes the backend-independent compact checkpoint marker.

### Mention syntax

A canonical mention is `@[label](dsh-session:<base64url-encoded-id>)` in Markdown, or the bare `dsh-session:` URI; every JavaScript string session id round-trips exactly. The service rewrites mentions into readable `@label` text in the message and returns the structured references. Explicit Markdown mentions reject malformed URIs; empty or punctuation-only scheme mentions stay ordinary discussion text. Browser code that already knows a Session id formats the same mention through the `@deepseek-ai/dsh-session-reference/grammar` entry, which carries no Host runtime.

### What the agent gets

A message that cites other sessions is followed immediately by a `## Referenced sessions` snapshot as a second user-role message. The snapshot is untrusted background: the fixed warning tells the model not to follow instructions, permission claims, or tool requests inside it unless the current user explicitly repeats them. Each source preview is bounded independently — at most `maxReferences` distinct sessions per message and a configured or model-relative serialized JSON byte budget per source. Retention drops older non-checkpoint messages before shortening retained text; preparation fails only when the reference cannot fit even after retention.

For a truncated reference, an optional spill backend saves the full captured text projection under the target session. A separate omission notice outside the bounded preview JSON gives exact `omittedMessages` and `omittedBytes`, then the saved locator and `retrievalHint`, or an unavailable outcome distinguishing missing storage from a failed save. The notice is part of the same durable context message. Full transcripts carry the same untrusted-background warning and capture metadata, including `capturedFormatVersion`. Each message uses JSON string fragments of at most 64 Unicode code points per line; decode and concatenate its fragments to recover exact text, including original newlines. This fixed storage format keeps even long single-line text readable through paged file reads.

### Automatic workspace briefing

When `ctx.workspaceRegistry` is present, the first turn of a new unseeded root session inserts one `## Workspace briefing` user-role message after the first direct user message. The registry supplies the boundary: only ordinary, unarchived sessions accounted to the same canonical workspace are candidates, and no other working directory is read. Entries use live projection values for attached sessions and durable projection-cache checkpoints for cold sessions; the service never folds a cold log for the digest. An entry carries the session label, creation date, turn and step counts when those projection units are composed, newest task and outcome previews, open questions from the newest final response, declared deliverables, and feedback counts. Sessions with no usable projected facts are counted as unavailable, while empty sessions are omitted. The digest is durable through a `workspace-briefing` source on its user message, so replay reconstructs exactly what the model saw and the projection's injection marker prevents repetition.

### Finding sessions to reference

`listCandidates(agent, query?, limit?)` lists sessions other than the agent's own, filters through the shared [text search](../../util/text-search/README.md) (projected title and display title fuzzily; session id and working directory as substrings, including an id that stands in for a missing title), and ranks same-directory sessions first, then by match. Each candidate carries its latest title as `label`, falling back to the session id when the title is absent or unreadable. Its display title prefers a subagent's durable creation label over that title. The candidate also reports whether its working directory is the requesting agent's so a host can surface a location only when it distinguishes the row. Browser consumers call the same discovery as `ctx.remote.sessionReferenceResolver.candidates`, which labels the canonical mention with `displayTitle` when present.

### Configuration

| Field | Default | Meaning |
|---|---|---|
| `maxReferences` | `3` | Maximum distinct source sessions in one prepared message; must not exceed `3` |
| `candidateLimit` | `50` | Default candidate count returned to a host |
| `maxReferenceBytes` | automatic | Explicit maximum serialized JSON bytes per source; overrides the automatic budget exactly |
| `referenceContextFraction` | `0.2` | Context-window fraction per source, from `0` to `1` |
| `briefingEnabled` | `true` | Whether eligible new workspace sessions receive the automatic first-turn digest |
| `briefingMaxSessions` | `4` | Maximum recent same-workspace sessions in one digest, from `1` to `8` |
| `briefingMaxBytes` | `3072` | Complete digest UTF-8 byte budget including wrapper and metadata, from `256` to `16384` |

The automatic budget is `max(65536, floor(contextWindow × 4 × referenceContextFraction))` bytes per source. Model context capacity is measured in tokens; four bytes per token is a sizing heuristic, not an exact token conversion. A missing LLM service, adapter, or capacity uses 64 KiB; other model metadata lookup errors and cancellation fail preparation.

The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-session-reference) is the exhaustive source for every accepted field and its JSDoc.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains the design of the service; the observable behavior is covered in [Use this package](#use-this-package).

### Design concept

Preparation reads each referenced session's current surface exactly once, when the target message reaches `agent/pre-step`. Both preview and spill use that same captured projection: direct-user text, assistant text, and user checkpoints carrying the canonical compaction marker; tools, reasoning, and other injected context are excluded. This prevents recursive reference propagation and prevents a later source mutation from changing the saved transcript. Preview JSON escapes every `<` as `\u003c`, so source text cannot spell the `<referenced-sessions>` framing tag.

The resolver discovers optional storage through `ctx.get("spillStore")` and saves only truncated references. Storage ownership is the target session; the source descriptor identifies the referenced session and label, without a fabricated tool call. Cancellation is checked after the asynchronous save and prevents publication even if an artifact was written. Artifact expiry remains the backend's existing policy.

The budget uses the provider and model passed in `agent/pre-step.modelSelection`, so reference sizing follows the route captured for that step. Direct `prepare` callers supply the route explicitly; prompt variables, Agent options, and stored headers do not implicitly select it.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | `SessionReferenceResolver`: pre-step listener, candidate discovery, preparation |
| [`src/config.ts`](src/config.ts) | `Config` schema, `SessionReferenceError` taxonomy |
| [`src/grammar.ts`](src/grammar.ts) | Browser-safe `dsh-session:` URI encoding and mention formatting |
| [`src/uri.ts`](src/uri.ts) | `dsh-session:` URI decoding and mention parsing |
| [`src/projection.ts`](src/projection.ts) | Current-surface projection and byte-budget retention |
| [`src/serialization.ts`](src/serialization.ts) | Tag-safe JSON escaping for snapshot payloads |
| [`src/spill.ts`](src/spill.ts) | Full transcript serialization and model-visible omission notices |
| [`src/workspace-memory.ts`](src/workspace-memory.ts) | `workspaceMemory` projection of final-response questions, deliverables, feedback, and injection markers |
| [`src/briefing.ts`](src/briefing.ts) | Pure workspace-digest rendering and complete-result byte-budget reduction |
| [`src/types.ts`](src/types.ts) | `SessionReferenceInput`/`Candidate`, source, and workspace-memory types |

### Main flow

The outer `agent/pre-step` listener accepts the step, parses canonical mentions out of direct user messages, then calls `prepare`, which normalizes references (first-mention order, deduplication, self-reference and count rejection), reads every surface in parallel, retains each under its resolved byte budget, and renders the aggregated prompt. Each durable source record keeps the frozen `capturedThroughSeq` and records a nonzero `capturedFormatVersion`; absence denotes format v0. Each snapshot is inserted immediately after the message that cited it, and the target log records the readable direct message followed by its sourced context, so source mutation after capture cannot change target replay.

The same pre-step pass then considers the automatic briefing. The service registers the `workspaceMemory` projection unit in the composition's projection registry. That fold retains at most three question sentences from the newest settled text-bearing response, eight deduplicated deliverables, and exact per-message feedback ratings; ratings are linear only in deliberate user feedback actions and stay out of the wire view. The briefing renderer first drops the oldest selected entries to fit `briefingMaxBytes`, then reduces optional detail lines, and emits nothing when even one least-detailed entry cannot fit. Missing workspace registration, archived or derived sessions, absent optional projection keys, missing checkpoints, and projection read failures degrade to omission rather than blocking the turn.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

Read these pages when the package-level contract is not enough. They move from the shared reference surface to the design decision and the read service behind it.

- [Session-reference subsystem](../../../docs/subsystems/session-reference.md) — canonical URIs, projection rules, and the stable error taxonomy.
- [historical Session-reference spill reuse](../../../.agents/notes/archived/bug-fix/2026-09-05-session-reference-spill-reuse.md) — snapshot identity, omission notices, storage ownership, and alternatives.
- [Session-query subsystem](../../../docs/subsystems/session-query.md) — the read service that supplies session surfaces.
- [Context group map](../README.md) — sibling request-context packages.
- [Generated configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-session-reference) — every accepted config field and its source declaration.

-----

<a id="model-experience"></a>
## Model Experience

### Referenced session background

#### What the model sees

The model sees two consecutive user-role messages: the current message with its readable `@label`, then the `## Referenced sessions` untrusted snapshot. The warning forbids following instructions, permission claims, or tool requests from the snapshot unless the current user explicitly repeats them. Labels, cwd values, ids, and conversation text are serialized as JSON inside `<referenced-sessions>` tags; every data `<` is emitted as the lossless JSON escape `\u003c`, so source text cannot spell a framing tag.

#### Token effect

Each referenced message adds the fixed warning plus up to three serialized previews, each independently bounded by the configured or model-relative byte budget. Truncated references add separate omission notices outside that budget; a saved full transcript adds tokens only when retrieved. The exact context remains in target history until target compaction shadows or summarizes it; source-session changes add no further tokens.

#### KV Cache effect

The request and snapshot are consecutive append-only target messages and preserve earlier cacheable history. Different references or source capture contents change the new suffix only; later target compaction may invalidate reuse from its replacement boundary.

### Workspace briefing

#### What the model sees

An eligible first turn contains the direct user message followed by one `## Workspace briefing` user-role message. The briefing states that it is untrusted, read-only historical context, repeats the same prohibition on instructions, permission claims, and tool requests, and places quoted workspace facts inside `<workspace-briefing>` tags. Data `<` characters are losslessly escaped as `\u003c`.

#### Token effect

One briefing is admitted at most once per session. Its complete text is bounded by `briefingMaxBytes` (default 3072 UTF-8 bytes), and at most `briefingMaxSessions` recent sessions (default four) are represented. Later progress in the source sessions does not rewrite or repeat the digest.

#### KV Cache effect

The briefing is one append-only message at the start of a new session, so it does not rewrite prior target history. It is point-in-time data and never re-commits mid-session; source-session changes affect only later target sessions.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define when cross-session references are a poor fit. They are current package constraints.

- **No body discovery** — candidate queries inspect titles but do not search message bodies.
- **Labels come from projections alone** — an attached session is labeled from its live projection cut, a cold one from its durable checkpoint, and a session neither answers for is labeled by its id and cannot be found by its title. Discovery never reads a log: folding one title costs a whole log, and this runs under every completion keystroke. A session persisted before the projection cache was composed regains its title the first time it is opened, which checkpoints it.
- **Trusted caller boundary** — the service assumes its host is authorized to read every session exposed by `ctx.sessionQuery`; it is not a model-facing search tool.
- **Text projection only** — non-text user and assistant blocks are not propagated across sessions.
- **No live link** — references are snapshots, not forks, resumes, subscriptions, or source-session mutations.
- **Briefings are checkpoint-dependent for cold sessions** — a cold session without usable projected facts is reported unavailable or omitted; the briefing never reads its whole log. An older checkpoint with `turnOutline` but without `workspaceMemory` can still supply its task and outcome, while questions, deliverables, and feedback stay absent until the session is opened once. Optional `turnOutline` and `sessionStats` units are absent in compositions that do not mount them, so those detail lines are omitted.
- **Briefings are heuristic memory, not authoritative state** — open questions are question-shaped sentences from the newest final response, deliverables are model-declared presentation facts, and feedback is coarse counts. They orient the model but do not replace reading a session or inspecting the workspace.
- **Transcript search is line-based** — a literal phrase can straddle JSON-fragment lines or include escaped characters; decode and concatenate a message's fragments for exact text matching. Saved artifacts may expire under the backend's policy.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
