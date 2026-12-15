---
description: "The VEGA account-managed search and fetch providers for ctx.web: auxiliary chat/completions calls carrying openrouter:web_search and openrouter:web_fetch server tools."
kind: "package-reference"
---

# @deepseek-ai/dsh-web-vega

## Summary

With `dsh-web-vega`, the harness searches and fetches the web through VEGA's OpenRouter-compatible server tools. Each operation is one auxiliary `chat/completions` turn on the `api-vega` route carrying `{"type":"openrouter:web_search"}` or `{"type":"openrouter:web_fetch"}`, authenticated with the account managed key. The auxiliary model defaults to the initiating request's own model — guaranteed on the account whitelist — with a configured fallback. Every request is recorded to the session as a secret-free `web/vega-search-llm-request` / `web/vega-fetch-llm-request` event before dispatch, and credential-bearing requests reject redirects before any target is contacted. Pin it through `searchProvider: api-vega` / `fetchProvider: api-vega`; `ctx.web` performs no readiness fallback.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount the provider next to the web service and pin the selection, alongside the VEGA account and model route.

### Minimal configuration

```yaml
- name: '@deepseek-ai/dsh-web'
  config:
    searchProvider: api-vega
    fetchProvider: api-vega
- name: '@deepseek-ai/dsh-web-vega'
```

Auxiliary requests follow the `llm-vega-account` route's volatile `anonymize` field — the same flag the composer PII-shield control writes — so the `X-Vega-Anonymize` header matches the chat path; `model`/`maxTokens` bound the auxiliary turn; `maxFetchContentTokens` bounds the page content the fetch server tool returns.

### Search depth

`ctx.web` may carry `depth: fast | balanced | deep`; `dsh-tool-web` resolves an omitted model argument to its configured default before calling the provider. This package maps the depth to `openrouter:web_search` parameters and clamps `max_results` to the seam's `maxResults` bound:

| depth | Default server-tool parameters |
|---|---|
| `fast` | `engine: exa`, `mode: instant`, `max_results: 3`, `max_uses: 1`, `search_context_size: low` |
| `balanced` | `engine: exa`, `mode: auto`, `max_results: 5`, `max_uses: 1` |
| `deep` | `engine: exa`, `mode: deep`, `max_results: 10`, `max_uses: 1`, `search_context_size: high` |

`searchParameters` configures parameters shared by every depth, and `searchProfiles.fast`/`balanced`/`deep` override the shared and built-in values for one depth. The configuration accepts the documented `engine`, `mode`, result/use/total-result caps, context size or exact character cap, user location, domain filters, and X-search object in camelCase; the provider converts them to the server tool's snake_case wire fields. A direct seam search without `depth` applies only `searchParameters` and the caller's `maxResults`, preserving provider-agnostic callers that do not express effort. The recorded session event body is exactly the secret-free body sent to VEGA.

<a id="model-experience"></a>
## Model Experience

### Auxiliary VEGA request

#### What the model sees

Each search or fetch costs one non-streamed auxiliary model turn whose input never enters the conversation. The auxiliary model receives the search query or fetch target plus its own tool surface; server-side retrieval happens inside VEGA, and the conversation tool result carries the extracted answer text plus citeable URLs.

#### Token effect

The auxiliary turn's tokens are billed by VEGA but do not accumulate in Session context; `model`/`maxTokens` bound each call, `maxFetchContentTokens` bounds fetched page content, and the conversation sees only the compact extracted answer.

#### KV Cache effect

Auxiliary turns are independent single requests with no shared conversation prefix, so conversation KV cache is unaffected; VEGA-side reuse is opaque to the harness.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- The provider is usable only while the account is signed in and the initiating request runs on `api-vega`; `ctx.web` pins the selection — deployments choose DeepSeek or key-based providers through web-search settings.
- Redirect rejection applies to every request this provider makes.

<a id="dev-note"></a>
### Dev Note

Search and fetch ride the same auxiliary `api-vega` model route that `llm-vega-account` serves; this package owns only the request/response mapping against VEGA retrieval endpoints, never its own credential path. Results carry citeable URLs because VEGA performs retrieval server-side — the provider must not drop the URL list when a deployment truncates the answer text.
