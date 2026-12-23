---
kind: upgrade-guide
description: "Base-backed profiles now use the openrouter/auto VEGA model as their default."
---

# VEGA default model is now Auto Router

## Change

Base-backed profiles previously named `deepseek/deepseek-v4.1-flash-1017` as the default `api-vega` model. The default is now `openrouter/auto` (Auto Router). Saved model selections and explicit profile patches still take precedence.

## Migration

1. If a profile patch explicitly sets `agent-default-model` to `deepseek/deepseek-v4.1-flash-1017`, change `model` in that profile's `cordis.patch.yml` to `openrouter/auto` or another id shown by the signed-in VEGA model picker.
2. Start a new Session and confirm the composer model selector shows **Auto Router** before sending a request.
