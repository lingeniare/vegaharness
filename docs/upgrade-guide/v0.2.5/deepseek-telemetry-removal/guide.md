---
kind: upgrade-guide
description: "Shipped profiles no longer mount DeepSeek or product telemetry, and DeepSeek requests no longer carry harness identity headers."
---

# DeepSeek telemetry removal

## Change

Shipped profiles no longer mount Session-log upload, DeepSeek package-inventory, OpenTelemetry Session telemetry, or Desktop product analytics. The Settings upload switch is absent because its Host plugin never mounts. In addition, DeepSeek Messages requests no longer carry the adapter-provided `x-deepseek-harness-user-id`, `x-deepseek-harness-session-id`, or `x-deepseek-harness-compact` headers, and making a request no longer creates `$DSH_HOME/.anonymous-user-id` for that purpose. Direct `DeepSeekAdapter` construction no longer accepts `resolveUserId`.

Deployments and gateways that depend on those request fields, uploaded Session records, package inventory, or product analytics are affected. Local feedback acknowledgements still use the anonymous installation id when feedback is recorded.

## Migration

1. No action is needed to keep the new behavior; upgrading is sufficient. Existing `.anonymous-user-id` files are local state and may be deleted when no custom telemetry consumer needs the stable value.
2. A deployment that deliberately needs Session-record or package-inventory upload must opt in through its own profile composition by re-enabling the relevant rows and, for `session-log-deepseek`, setting its `enabled` configuration. Review [the wire reference](../../../deepseek-llm-api-wire-extensions.md) before relying on those fields.
3. A deployment that needs the former harness identity headers must register those `x-deepseek-harness-` headers through `ctx.deepseekLlmApiExtensions.registerHeader`. Header providers receive the request's optional `sessionId` and `purpose`; user identity must come from a deployment-owned implementation.
4. Confirm migration by making one DeepSeek request through a loopback endpoint and checking that only the deliberately registered telemetry fields or headers appear.
