---
kind: upgrade-guide
description: "VEGA's defaultMaxTokens now limits requests for models that publish an output limit."
---

# VEGA default output limit

## Change

The `llm-vega-account` setting `defaultMaxTokens` previously applied only when the model listing omitted an output limit. It now also caps the default request output for listed models. A smaller model limit still takes precedence.

## Migration

1. If a VEGA model needs a larger default, set `defaultMaxTokens` on the `llm-vega-account` entry in the profile's `cordis.patch.yml` after verifying the upstream provider accepts that limit.
2. Start a new request and inspect its recorded request configuration to confirm the effective `maxTokens` value.
