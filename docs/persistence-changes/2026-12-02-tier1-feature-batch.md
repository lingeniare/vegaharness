---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-02-tier1-feature-batch

## Summary

Tier-1 feature batch: approval/asked gains optional grant scope metadata, approval/decided outcome gains allowed-always, a user-level approval_grants storage domain is added, deliverables/presented files gain optional capture references, workspace/changes gains optional summary, and the open message-source map gains the workspace-briefing kind.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-02-tier1-feature-batch
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-24-todo-reminder-source"
    after: "4861a3d7ee39bd589263dc0aea12d53ae2910d866a2904f6e52921823844d0d8"
    decision: same-version
  - root: "event:approval/asked"
    previous: "2026-09-11-initial"
    after: "c12e089092ef21a45571702a78afa0185e96d152f0459505810bd5de5e7e8f2b"
    decision: same-version
  - root: "event:approval/decided"
    previous: "2026-09-11-initial"
    after: "3540ba912cce0277667259834443a3109f6111e96227a5ba15e2655af1552f3a"
    decision: same-version
  - root: "event:deliverables/presented"
    previous: "2026-09-11-initial"
    after: "bba6d4ebfd779f303c68aa7b54177a26e1df17b531360fec76615e4286465415"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-24-todo-reminder-source"
    after: "002a6f35128b2705e31e27f770a58aff0e940c03bc55e795cb0410ea26c6614c"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-24-todo-reminder-source"
    after: "cb99c5d802f1c3f1447f1c9d141edaa9c6edac48196223982b4135711e240f0b"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-24-todo-reminder-source"
    after: "d60ffd9f3c1c152e718a7ea1008000d99c4205685dbdaeb8e7cf23fdbeea13bd"
    decision: same-version
  - root: "event:workspace/changes"
    previous: "2026-09-14-workspace-changes-event"
    after: "29d7190dc5e19467d72f9ef069d4962585216fd51709c54e8cd7a647565388ad"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing records remain valid; every change is additive. Message sources are an open map with documented unknown-kind preservation: readers that predate workspace-briefing treat those messages by role and content and never require the metadata, matching the plugin-reference precedent. The approval/decided outcome union gains allowed-always as a terminal display value: outcome drives no lifecycle reconstruction (the pending-approval projection settles at decision time regardless of which outcome variant is named), so older readers either render the outcome verbatim or refuse the unknown variant cleanly — no silent misinterpretation is possible in either direction. approval_grants is a new non-session storage domain no legacy reader consults. Optional fields (grant scope, capture, workspace/changes summary) are ignored by older readers, and their absence in pre-change events remains meaningful.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/interaction/user-approval/tests packages/client/ui-approval/tests: 83 tests passed; pnpm exec vitest run packages/session-query/session-log-export/tests: 134 tests passed including capture ZIP export; pnpm exec vitest run packages/context/session-reference/tests: 86 tests passed including Loader-booted composition; pnpm exec vitest run packages/deliverables/workspace-changes/tests: durable summary coverage passed.

<a id="dev-note"></a>
## Dev Note

None.
