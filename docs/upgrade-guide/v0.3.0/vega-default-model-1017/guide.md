---
kind: upgrade-guide
description: "Base-backed profiles now use the whitelisted deepseek/deepseek-v4.1-flash-1017 VEGA model."
---

# VEGA default model revision

## Change

Base-backed profiles previously named `deepseek/deepseek-v4.1-flash` as the default `api-vega` model. VEGA no longer whitelists that id; the default is now `deepseek/deepseek-v4.1-flash-1017`. Saved model selections and explicit profile patches still take precedence.

## Migration

1. If a profile patch explicitly sets `agent-default-model` to `deepseek/deepseek-v4.1-flash`, change `model` in that profile's `cordis.patch.yml` to `deepseek/deepseek-v4.1-flash-1017` or another id shown by the signed-in VEGA model picker.
2. Start a new Session and confirm the composer model selector shows the replacement model before sending a request.
