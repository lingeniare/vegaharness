---
description: "The account-managed api-vega model route: pi-ai transport against api.vega.chat, live /models discovery, X-Vega-Session attribution, PII-shield and error translation."
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-vega-account

## Summary

`dsh-llm-vega-account` connects the harness to `api.vega.chat/api/v1` over the OpenRouter-compatible pi-ai transport. The account-managed `api-vega` route appears first in the model catalog and has no Edit or Delete controls. Authenticated `GET /models` supplies the account whitelist and the price rates used in session cost records.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the provider alongside the VEGA account service; the route activates as soon as sign-in commits a managed key.

When the server omits model capacities, the route defaults to a 1,000,000-token context window and 128,000 output tokens.

### Minimal configuration

```yaml
- id: llm-vega-account
  name: '@deepseek-ai/dsh-llm-vega-account'
```

`anonymize` sends the PII-shield header; it defaults to off, so anonymization is opt-in. It is volatile, so the settings document publishes it to the Web GUI: the composer shield control (`dsh-client-ui-pii-shield`) and the provider settings section both write it, and the adapter re-reads it per request. `dsh-web-vega` auxiliary calls follow the same field through the running entry's effective config. Listing timing and retry policy fields mirror the DeepSeek account provider.

<a id="model-experience"></a>
## Model Experience

### VEGA request

#### What the model sees

Requests are ordinary OpenAI-completions turns: the harness system prompt, message history, tool schemas, and call config arrive unchanged. The provider adds `X-Vega-Session` attribution and optional `X-Vega-Anonymize` headers only — no adapter-authored prompt prose.

#### Token effect

Provider tokenization governs exact input; the adapter adds no tokens beyond the model's own serving, and reported usage remains authoritative.

#### KV Cache effect

An unchanged assembled prefix is eligible for VEGA cache reuse; the provider adds no prompt-varying fields, so reuse follows the same rules as the shared transport.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- An empty server whitelist removes the provider from every picker.
- Model discovery requires a resolved VEGA credential. If the first listing request fails, the picker reports the discovery error and **Retry** makes a fresh request. After a successful load, background refresh failures keep the last catalog for the same credential.
- Live listing and key validation need a real VEGA account; unit coverage exercises the transport seams rather than the remote API.

<a id="dev-note"></a>
### Dev Note

The provider mirrors the `llm-deepseek` account route shape on the `api-vega` route so model pickers, retries, and listing logic stay shared. It reads the stored `sk-apivega-...` managed key from `@deepseek-ai/dsh-vega-account` first; with no account service mounted or no grant stored, it resolves `VEGA_API_KEY` then `DEEPSEEK_API_KEY` through the credential-reference chain, which is what makes non-interactive headless and CI inference possible. With neither available the request rejects with a sign-in prompt rather than falling back to another route.
