---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-09-vega-web-search-depth

## Summary

Expands the recorded VEGA web-search server-tool parameters from a required result count to the optional OpenRouter search-parameter object used for depth profiles.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-09-vega-web-search-depth
baseline: false
changes:
  - root: "event:web/vega-search-llm-request"
    previous: "2026-12-08-vega-web-request-limits"
    after: "7ca1eaec20cf489925715d3df6ff74c5495a5384b9a4fd63f0bf8b480691aede"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing records remain valid. The event is an append-only, secret-free record of an auxiliary request and is not replayed as control input. Older writers always supplied max_results; newer writers may omit it or add optional search controls, while readers treat the body as opaque request evidence. Reading newer records with the prior schema is safe because the parameters remain metadata on an opaque request record rather than a discriminator or control-flow field.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/web/web-vega/tests/provider.spec.ts packages/web/web-vega/tests/search-parameters.spec.ts packages/web/web-vega/tests/redirect.spec.ts: 19 tests passed.

<a id="dev-note"></a>
## Dev Note

None.
