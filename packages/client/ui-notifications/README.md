---
description: "System notifications for Session input requests, turn completion, and background-job settlement, with Host-synced General Settings preferences."
kind: "package-reference"
---

# @deepseek-ai/dsh-client-ui-notifications

## Summary

`dsh-client-ui-notifications` raises operating-system notifications when a Session needs input, when a turn finishes while the application is unfocused, or when a background job reaches a terminal state. Its General Settings group exposes one master switch and independent switches for requests, turn completions, and background jobs. Settings live in the Host user-settings document, so every connected Client follows the same preferences. Web Clients use the Web Notifications API; the Desktop shell uses its native-notification bridge and clicking a notification focuses the application window.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Load the plugin through the Web bundle. It fills the existing `settings.general.group.notifications.item` seat in General Settings. All notification categories default to on, but browsers still require their own notification permission; when permission is undecided, the settings group shows an explicit **Allow notifications** action. A blocked or unsupported platform is reported in the same group.

Pending approvals, questions, plan-review requests, and other registered input requests notify once when their interaction key first appears. The notification is suppressed while the user is already viewing that Session in a focused main view. Turn completion uses the Host reading record: the first observed completion position after the reading baseline is established is history, not a new event, and only a later `completedTurn` advance with an unread completion can notify. Because an open focused application already shows the result, turn-completion notifications require the application window or tab to be unfocused. A failed completion uses failure copy. Terminal background jobs arrive through the forwarded `api-job/settled` Host event and notify once per job unless the user is viewing the owning Session or, for an unowned job, the application is focused. A settlement a live job wait already delivered to its waiter is not re-reported as a separate background event.

Clicking a Web notification focuses its browser window. Clicking a Desktop notification restores, shows, and focuses the Desktop window.

### Failures

The settings group reports an unavailable or refused settings write without claiming the value changed. Web platform denial and unsupported environments are presentation states, not settings failures; notification triggers continue to be evaluated and are dropped by the presenter while permission is not granted.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

The Host entry declares volatile `enabled`, `requests`, `turnCompletions`, and `backgroundJobs` fields in the `ui-notifications` settings namespace and configures them into the shared user-settings document. The Client receives the same fields as its synced plugin config, so trigger evaluation reads the live Host-backed values rather than a browser-local copy.

The browser half owns two pieces. `NotificationCenter` is a React-free trigger engine over `ctx.uiSession.sessionStatus`, the Session catalog, and forwarded job-settlement events. It deduplicates pending interactions by interaction key, jobs by job identity, and turn completions by the `(Session, completedTurn)` position; reading-readiness prevents startup history from notifying. `WebSystemNotificationPresenter` owns permission state and presentation. It prefers the Desktop preload bridge when `dshDesktop.notifications` exists and otherwise constructs Web `Notification` objects, using the payload tag as the platform replacement identity.

The settings row receives the shared `ConfigForm` for `ui-notifications` and the presenter permission source through its slot inject face. Writes use the ConfigForm revision-fenced `set` operation; the component derives switch state only from the accepted form snapshot.

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Host volatile settings schema and settings-document configuration |
| [`src/client/index.ts`](src/client/index.ts) | Browser plugin registration, trigger wiring, and settings-slot injection |
| [`src/client/notification-center.ts`](src/client/notification-center.ts) | Trigger policy and deduplication |
| [`src/client/presenter.ts`](src/client/presenter.ts) | Web/Desktop presentation and permission state |
| [`src/client/NotificationsRow.tsx`](src/client/NotificationsRow.tsx) | General Settings group content |
| [`src/client/locales.ts`](src/client/locales.ts) | English and Russian `settings.notifications` dictionaries |

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [dsh-client-ui-session-status](../ui-session-status/README.md) — the status table whose pending interactions, reading readiness, and completed-turn positions drive request and completion notifications.
- [dsh-api-job-controller](../../api/job-controller/README.md) — terminal job projections and the `api-job/settled` Host event.
- [dsh-api-remotes](../../api/remotes/README.md) — the forwarded-event allowlist that carries job settlement to Clients with session-resource access control.
- [dsh-client-ui-settings](../ui-settings/README.md) — the Host-synced ConfigForm and settings write queue used by the preferences row.
- [dsh-client-ui-settings-general](../ui-settings-general/README.md) — the General Settings group owning the notifications item slot.

-----

<a id="model-experience"></a>
## Model Experience

None, as this package presents existing Host and Session state to a human and adds no tools, prompts, messages, schemas, streams, or Session events.

#### KV Cache effect

None; the package never assembles or sends provider requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define current package constraints, not a task backlog.

- **Live Client required** — notifications are evaluated in the browser or Desktop renderer. Closing the Client means no Web notification is created for events that occur while it is absent, and reconnecting does not replay missed notifications.
- **No deep Session navigation** — clicking a notification focuses the application window but does not yet select the originating Session or job row.
- **Platform permission is external** — the settings row can request permission only while the platform state is undecided; after denial, the user must enable notifications in browser or operating-system settings.
- **Browser permission refresh is indirect** — the Web Notifications API publishes no permission-change event, so an externally changed permission is observed on focus or visibility changes rather than immediately.
- **Desktop OS suppression is not observable** — Electron exposes native-notification support but not the operating system's per-application denial or focus-assist suppression, so the Desktop settings row can show an available presenter while the operating system drops or quietly suppresses the notification.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
