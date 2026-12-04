import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import TypertGateway from '@deepseek-ai/dsh-api-gateway'
import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import AuthorizationService from '@deepseek-ai/dsh-authorization'
import { Peer } from '@deepseek-ai/dsh-client-connection'
import { LocalCredentialProvider } from '@deepseek-ai/dsh-credentials-local'
import TypertRegistry from '@deepseek-ai/dsh-typert-registry'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import { afterEach, expect, it, vi } from 'vitest'
import { VegaAccount } from '../src/index.ts'

const cleanups: Array<() => Promise<unknown>> = []
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()!()
  vi.unstubAllGlobals()
})

it('exposes and completes VEGA device sign-in with a stored managed key', async () => {
  const home = await mkdtemp(join(tmpdir(), 'vega-account-'))
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  const ctx = new Context()
  cleanups.push(() => ctx.fiber.dispose())
  const requests: string[] = []
  const tokenResponse = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', vi.fn((input: string | URL | Request) => {
    const url = String(input)
    requests.push(url)
    if (url.endsWith('/api/auth/device/code')) return Promise.resolve(Response.json({
      device_code: 'device-secret', user_code: 'ABCD-EFGH',
      verification_uri: 'https://api.vega.chat/device', expires_in: 60, interval: 0.01,
    }))
    if (url.endsWith('/api/auth/device/token')) return tokenResponse.promise
    if (url.endsWith('/api/v1/keys/vegaharness')) return Promise.resolve(Response.json({ key: 'sk-apivega-test' }))
    throw new Error(`Unexpected request: ${url}`)
  }))
  await ctx.plugin(LocalCredentialProvider, { path: join(home, 'credentials.yaml'), watch: false })
  await ctx.plugin(AuthorizationService)
  await ctx.plugin(TypertRegistry)
  await ctx.plugin(RemoteAccessService)
  await ctx.plugin(TypertGateway)
  await ctx.plugin(VegaAccount)
  const account = ctx.deepseekAccount
  const peer = new Peer(ctx, { principal: { kind: 'owner' } })
  const client = { version: '1', locale: 'ru', timezoneOffsetSeconds: 0 }
  const invoke = (method: string, args: Record<string, unknown>) =>
    ctx.typertGateway.invoke({ namespace: 'account', method, args, peer })
  expect(remoteMethods(account).map(method => method.exportName ?? method.method)).toContain('startSignIn')
  try {
    await expect(invoke('getNotifications', { client })).resolves.toBeNull()
    await expect(invoke('getNotificationContent', { id: 'fixture', client })).resolves.toBeNull()
    await expect(invoke('reportNotificationEvent', { id: 'fixture', event: 'displayed', client })).resolves.toBe(false)
    await expect(invoke('startSignIn', { client, callbackOrigin: 'http://localhost', loginSource: 'desktop' }))
      .resolves.toMatchObject({ attempt: { phase: 'initializing' } })
    await vi.waitFor(async () => {
      expect((await account.getState()).attempt).toMatchObject({
        phase: 'waiting-browser', userCode: 'ABCD-EFGH', authorizeUrl: 'https://api.vega.chat/device',
      })
    })
    tokenResponse.resolve(Response.json({ access_token: 'session-secret' }))
    await vi.waitFor(async () => {
      expect((await account.getState()).status).toBe('credential-stored')
    }, { timeout: 4000 })
    expect((await account.resolveRequestCredential('https://api.vega.chat/api/v1/models'))?.headers)
      .toEqual({ 'x-dsh-auth-token': 'sk-apivega-test' })
    expect(requests.map(url => new URL(url).pathname)).toEqual([
      '/api/auth/device/code', '/api/auth/device/token', '/api/v1/keys/vegaharness',
    ])
    const attempt = (await account.getState()).attempt
    await expect(invoke('cancelSignIn', { attemptId: attempt?.id })).resolves.toMatchObject({ status: 'credential-stored' })
  } finally {
    tokenResponse.resolve(Response.json({ access_token: 'session-secret' }))
  }
})
