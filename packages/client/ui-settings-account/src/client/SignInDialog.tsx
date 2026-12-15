/** Account authorization dialog; errors allow retry after cancelling any active attempt. */
import { useCallback, useEffect, useState } from 'react'
import { Button, IconCloseOutlineRegular, IconCopyOutlineRegular, IconLinkOutlineRegular, IconLoadingOutlineRegular, Modal, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { AccountSnapshot } from './AccountSection.tsx'
import type { SignInAttemptId } from '@deepseek-ai/dsh-deepseek-account/types'
import type { AccountKey } from './locales.ts'
import { authorizeUrlWithTheme } from './authorize-url.ts'
import css from './SignInDialog.module.css'

/** @param props - safe account state, localized copy, and user actions. @returns login dialog. */
export function SignInDialog({ account, colorScheme, start, cancel, close, useApiKey, t }: {
  account: AccountSnapshot
  /** Resolved scheme of the active application theme; the copied link carries it. */
  colorScheme: 'light' | 'dark'
  start: () => Promise<void>
  cancel: (id: SignInAttemptId) => Promise<void>
  close: () => void
  useApiKey: () => void
  t: (key: AccountKey) => string
}) {
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [copyResult, setCopyResult] = useState<{ target: 'link' | 'code'; messageKey: 'copiedLink' | 'copiedCode' | 'copyFailed' } | null>(null)
  const attempt = account.view?.attempt
  useEffect(() => { setCopyResult(null) }, [attempt?.id, attempt?.authorizeUrl, attempt?.userCode])
  useEffect(() => {
    if (copyResult === null) return
    const timer = setTimeout(() => { setCopyResult(null) }, 2000)
    return () => { clearTimeout(timer) }
  }, [copyResult])
  const authorizeUrl = attempt?.authorizeUrl
  const phase = attempt?.phase
  const active = busy || phase === 'initializing' || phase === 'waiting-browser' || phase === 'exchanging' || phase === 'committing'
  const expired = phase === 'expired'
  const localFailure = failed || account.loginFailed || account.failed
  const error = localFailure || phase === 'failed'
  const failureKey = !localFailure
    && phase === 'failed' && attempt?.errorCode === 'no-response' ? 'noResponse' : 'failed'
  const waiting = active && !error
  const committing = phase === 'committing'
  useEffect(() => { if (account.view?.status === 'credential-stored') close() }, [account.view?.status, close])
  const run = useCallback(async (action: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setFailed(false)
    try { await action() } catch { setFailed(true) } finally { setBusy(false) }
  }, [])
  const dismiss = useCallback((): void => {
    if (committing || busy) return
    if (active && attempt) void run(async () => { await cancel(attempt.id); close() })
    else close()
  }, [active, attempt, busy, cancel, close, committing, run])
  const retry = useCallback(async (): Promise<void> => {
    if (active && attempt) await cancel(attempt.id)
    await start()
  }, [active, attempt, cancel, start])
  const copyValue = async (value: string, target: 'link' | 'code') => {
    try {
      await navigator.clipboard.writeText(value)
      setCopyResult({ target, messageKey: target === 'link' ? 'copiedLink' : 'copiedCode' })
    } catch { setCopyResult({ target, messageKey: 'copyFailed' }) }
  }
  const link = authorizeUrl ? authorizeUrlWithTheme(authorizeUrl, colorScheme) : undefined
  const linkCopyLabel = copyResult?.target === 'link' ? t(copyResult.messageKey) : t('copyLink')
  const codeCopyLabel = copyResult?.target === 'code' ? t(copyResult.messageKey) : t('copyCode')
  const startSignIn = useCallback((): void => { void run(retry) }, [retry, run])
  const title = error ? t('failureTitle') : active ? t('browserTitle') : expired ? t('timeoutTitle') : t('loginTitle')
  return <Modal open headless title={title} onClose={dismiss} className={css.dialog as string}>
    <div className={css.content}>
      <div className={css.header}>
        <h2 className={css.title}>{title}</h2>
        <button type="button" className={css.close} aria-label={t('close')} onClick={dismiss}>
          <IconCloseOutlineRegular size={14} />
        </button>
      </div>
      {waiting ? <>
        <p className={css.description}>{t('deviceInstructions')}</p>
        {(link || attempt?.userCode !== undefined) && <div className={css.fields}>
          {link && <div className={css.linkField}>
            <span className={css.linkText}>{link}</span>
            <Tooltip label={t('visitLink')} side="top" portal>
              <a className={css.iconAction} href={link} target="_blank" rel="noreferrer" aria-label={t('visitLink')}>
                <IconLinkOutlineRegular size={18} />
              </a>
            </Tooltip>
            <Tooltip label={linkCopyLabel} side="top" portal>
              <button type="button" className={css.iconAction} aria-label={linkCopyLabel} onClick={() => { void copyValue(link, 'link') }}><IconCopyOutlineRegular size={18} /></button>
            </Tooltip>
          </div>}
          {attempt?.userCode !== undefined && <div className={css.codeField}>
            <span className={css.codeText}>{attempt.userCode}</span>
            <Tooltip label={codeCopyLabel} side="top" portal>
              <button type="button" className={css.iconAction} aria-label={codeCopyLabel} onClick={() => { if (attempt.userCode !== undefined) void copyValue(attempt.userCode, 'code') }}><IconCopyOutlineRegular size={18} /></button>
            </Tooltip>
          </div>}
          <span className={css.copyStatus} role="status">{copyResult ? t(copyResult.messageKey) : ''}</span>
        </div>}
      </> : <p className={css.description}>
        {error ? t(failureKey) : expired ? t('timeoutDescription') : t('loginDescription')}
      </p>}
    </div>
    <div className={css.actions}>
      {!error && !expired && <Button variant="outline" className={css.secondaryButton} disabled={committing || busy}
        onClick={active ? dismiss : useApiKey}>{t(active ? 'cancel' : 'addApiKey')}</Button>}
      <Button variant="primary" className={css.primaryButton} disabled={busy || committing || waiting || account.view === undefined}
        aria-label={waiting ? t('waiting') : undefined} onClick={startSignIn}>
        {waiting ? <IconLoadingOutlineRegular className={css.spinner} /> : t(expired || error ? 'retry' : 'signIn')}
      </Button>
    </div>
  </Modal>
}
