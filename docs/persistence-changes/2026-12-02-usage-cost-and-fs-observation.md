---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-02-usage-cost-and-fs-observation

## Summary

Adds optional usage cost disclosure to assistant/compaction usage payloads and introduces the log-only fs/observation event for the read-before-edit observation policy.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-02-usage-cost-and-fs-observation
baseline: false
changes:
  - root: "event:assistant/attempt"
    previous: "2026-09-16-session-format-v4"
    after: "d102f48891c3fa5168fd7101874e8b3b527d62e913e3325101ea4d8795758e77"
    decision: same-version
  - root: "event:assistant/message"
    previous: "2026-09-16-session-format-v4"
    after: "031033335356f07dff0365222d858ec95335a55a3d83251bd7642cd457bfb567"
    decision: same-version
  - root: "event:compaction/summary"
    previous: "2026-09-16-session-format-v4"
    after: "ef24f1ea55e069c12a57651e4882b962a645e754de6a72a8fa1efd2e18860ebd"
    decision: same-version
  - root: "event:fs/observation"
    previous: null
    after: "a8a2271fbd606836913b212f621fadd478df1778d41c6ed9443e5521e050fc63"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing records remain valid. The cost object is optional on every usage payload; readers that predate it ignore absent or present cost without changing token accounting, and writers only attach it when the provider reports cost, so absence never implies zero cost. fs/observation is a new log-only event root written exclusively by the fs-observation-policy plugin; it carries no model-visible payload and no consumer requires it to reconstruct behavior, so same-version readers either project it (new builds) or are unaffected by its absence in older logs.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/llm/token-meter/tests/turn-usage.spec.ts: 144 tests passed; pnpm exec vitest run packages/llm/llm-pi-ai/tests/convert.spec.ts: cost passthrough coverage passed; pnpm exec vitest run packages/fs/fs-observation-policy/tests/policy.spec.ts: 31 tests passed including durable log replay and cold checkpoint restore.

<a id="dev-note"></a>
## Dev Note

None.
