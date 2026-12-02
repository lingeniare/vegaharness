/** Notification preferences stored in the Host user-settings document. */

/** Settings namespace owned by the notifications plugin. */
export const NOTIFICATION_SETTINGS_NAMESPACE = 'ui-notifications'

/** Durable notification section shared by the Host schema and the browser scope. */
export interface NotificationSettings {
  /** Master switch for every system notification category. */
  enabled: boolean
  /** Approval, question, and plan-review requests. */
  requests: boolean
  /** Turn completions while the application is unfocused. */
  turnCompletions: boolean
  /** Terminal background-job states. */
  backgroundJobs: boolean
}

/** Preferences when the user-settings document has no override. */
export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = Object.freeze({
  enabled: true,
  requests: true,
  turnCompletions: true,
  backgroundJobs: true,
})
