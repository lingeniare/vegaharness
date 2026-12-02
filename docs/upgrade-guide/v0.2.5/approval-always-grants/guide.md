---
kind: upgrade-guide
description: "Approval outcomes now include allowed-always, and user-approval requires storageDomain."
---

# Approval always grants

## Change

`ApprovalOutcome` now includes `allowed-always` in addition to `allowed-once`, `rejected`, `cancelled`, and `unavailable`. Custom approval answerers may return it only when the request carries `req.grant`; the service persists that exact scope before allowing the operation. Custom consumers that switch exhaustively on approval outcomes must handle the new grant outcome. `@deepseek-ai/dsh-user-approval` also requires the `storageDomain` service so grants can persist outside Session logs. Exact shell-command grants are available only when the composition provides `workingDirectory`; otherwise requests still use one-shot approval.

## Migration

1. Update exhaustive `ApprovalOutcome` switches: treat `allowed-always` as permission for the current operation only, exactly as `allowed-once`; do not implement independent caching in the consumer.
2. Update custom Cordis compositions that mount `@deepseek-ai/dsh-user-approval` to mount `@deepseek-ai/dsh-storage-domain` as well. Shipped base profiles already do.
3. Update custom answerer types to accept the expanded outcome union. Return `allowed-always` only for a user-initiated exact-scope choice; otherwise keep returning `allowed-once`.
4. Confirm the composition starts and that an always-approved exact shell command no longer prompts on an identical later call.
