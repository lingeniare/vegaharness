---
kind: upgrade-guide
description: "The default model for base-backed profiles changes from DeepSeek to the VEGA route."
---

# VEGA default model

## Change

Base-backed profiles now default to `api-vega` and `deepseek/deepseek-v4.1-flash` instead of `deepseek-official` and `deepseek-flash`. Saved model selections and explicit profile patches still take precedence.

## Migration

1. Sign in to VEGA or configure `VEGA_API_KEY` for the VEGA route. To retain the previous default, add an `agent-default-model` entry with `provider: deepseek-official` and `model: deepseek-flash` to the profile's `cordis.patch.yml`.
2. Create a new session and check the model selector or run a task with the selected profile.
