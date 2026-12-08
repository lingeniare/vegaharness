---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-08-vega-web-request-limits

## Summary

Adds the generated-token cap to recorded VEGA auxiliary requests and the page-content budget to recorded VEGA fetch tool parameters.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-08-vega-web-request-limits
baseline: false
changes:
  - root: "event:web/vega-fetch-llm-request"
    previous: "2026-10-31-vega-web-request-events"
    after: "f4765d4ca342d555d4ec344aa0c712127f9ca1f25781ed3590f276033cdca8d4"
    decision: same-version
  - root: "event:web/vega-search-llm-request"
    previous: "2026-10-31-vega-web-request-events"
    after: "6839688fe3b30bdc6116f732b6ed0803701381454b38714943ab18b73d32dae4"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing records remain valid: these events are append-only request records, no consumer reads the added fields or replays them as payloads, and absence in an older record simply means the request was written before the limits were materialized. New readers must not infer that an absent field was unlimited server-side; new writers always include the fields. Reading newer records with the prior schema is also safe because the addition is structural metadata on an opaque request record rather than a discriminator or control-flow field.

<a id="verification"></a>
## Verification

node_modules/.bin/vitest run packages/bundle/base/tests/base.spec.ts packages/web/web-vega/tests/provider.spec.ts packages/web/web-vega/tests/redirect.spec.ts packages/llm/llm-vega-account/tests/listing.spec.ts packages/llm/llm-vega-account/tests/request-limit.spec.ts --reporter=dot: 5 files, 16 tests passed.

<a id="dev-note"></a>
## Dev Note

None.
