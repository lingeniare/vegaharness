/** Host registration for browser notification preferences. */

import type { Context, Volatile } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-settings'
import z from '@deepseek-ai/schemastery'
import { DEFAULT_NOTIFICATION_SETTINGS } from './notification-settings.ts'

export {
  DEFAULT_NOTIFICATION_SETTINGS,
  NOTIFICATION_SETTINGS_NAMESPACE,
  type NotificationSettings,
} from './notification-settings.ts'

/** Runtime notification preferences projected to the browser. */
export interface Config {
  /** Master switch for every system notification category. */
  enabled: Volatile<boolean>
  /** Approval, question, and plan-review requests. */
  requests: Volatile<boolean>
  /** Turn completions while the application is unfocused. */
  turnCompletions: Volatile<boolean>
  /** Terminal background-job states. */
  backgroundJobs: Volatile<boolean>
}

/** Live notification preferences. */
export const Config = z.object({
  enabled: z.boolean().default(DEFAULT_NOTIFICATION_SETTINGS.enabled).volatile(),
  requests: z.boolean().default(DEFAULT_NOTIFICATION_SETTINGS.requests).volatile(),
  turnCompletions: z.boolean().default(DEFAULT_NOTIFICATION_SETTINGS.turnCompletions).volatile(),
  backgroundJobs: z.boolean().default(DEFAULT_NOTIFICATION_SETTINGS.backgroundJobs).volatile(),
})

/**
 * Expose this entry's volatile fields in the Host settings document.
 * @param ctx - Host plugin context.
 */
export function apply(ctx: Context): void {
  ctx.inject(['settings'], child => child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)))
}
