/** Settings surface listing and revoking durable approval grants. */
import { useCallback } from 'react'
import { Button, StateDot } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { ApprovalGrant } from '@deepseek-ai/dsh-user-approval/types'
import type { ApprovalGrantFace } from './grant-controller.ts'
import css from './ApprovalGrantsSettings.module.css'

/** Renderer-derived section props, localized copy, and grant actions. */
export type ApprovalGrantsSettingsProps =
  PropsRuntime<'settings.section'>
  & InjectFace<ApprovalGrantFace>
  & PropsLocale<'approval'>

/**
 * Present exact durable grants and revoke them individually.
 * @param props - live grant state, actions, and localized copy.
 * @returns the approval grants settings page.
 */
export function ApprovalGrantsSettings(props: ApprovalGrantsSettingsProps) {
  const { t, useApprovalGrants, reload, revoke } = props
  const state = useApprovalGrants(value => value)
  return <section className={css.section} aria-label={t('grantsTitle')} aria-busy={state.loading || undefined}>
    <header className={css.header}>
      <div>
        <h2 className={css.title}>{t('grantsTitle')}</h2>
        <p className={css.description}>{t('grantsDescription')}</p>
      </div>
      <Button variant="outline" size="sm" disabled={state.loading || state.revoking !== null} onClick={reload}>
        {t('refresh')}
      </Button>
    </header>
    {state.error !== null && <p className={css.error} role="alert">{t(state.error === 'load' ? 'grantsLoadError' : 'grantsRevokeError')}</p>}
    {state.loading && state.grants.length === 0 && <div className={css.loading} role="status" aria-label={t('grantsLoading')}>
      <StateDot state="ongoing" size={20} />
    </div>}
    {!state.loading && state.grants.length === 0 && state.error === null && <p className={css.empty}>{t('grantsEmpty')}</p>}
    {state.grants.length > 0 && <ul className={css.list}>
      {state.grants.map(grant => (
        <GrantItem
          key={grant.id}
          grant={grant}
          revoking={state.revoking !== null}
          isRevoking={state.revoking === grant.id}
          onRevoke={revoke}
          t={t}
        />
      ))}
    </ul>}
  </section>
}

/** One durable grant row with its own stable revoke handler. */
function GrantItem({ grant, revoking, isRevoking, onRevoke, t }: {
  grant: ApprovalGrant
  revoking: boolean
  isRevoking: boolean
  onRevoke: ApprovalGrantsSettingsProps['revoke']
  t: ApprovalGrantsSettingsProps['t']
}) {
  const onClick = useCallback(() => { onRevoke(grant.id) }, [grant.id, onRevoke])
  return <li className={css.item}>
    <div className={css.itemBody}>
      <code className={css.command}>{grant.command}</code>
      <dl className={css.metadata}>
        <div><dt>{t('grantTool')}</dt><dd>{grant.toolName}</dd></div>
        <div><dt>{t('grantWorkspace')}</dt><dd>{grant.workspace}</dd></div>
        {grant.workdir !== undefined && <div><dt>{t('grantWorkdir')}</dt><dd>{grant.workdir}</dd></div>}
        {grant.sandboxMode !== undefined && <div><dt>{t('grantSandbox')}</dt><dd>{grant.sandboxMode}</dd></div>}
      </dl>
    </div>
    <Button variant="outline" size="sm" disabled={revoking} onClick={onClick}>
      {isRevoking ? t('revoking') : t('revoke')}
    </Button>
  </li>
}
