import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import TypertGateway from '@deepseek-ai/dsh-api-gateway'
import RemoteAccessService from '@deepseek-ai/dsh-api-remote-access'
import AuthorizationService from '@deepseek-ai/dsh-authorization'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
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

it.each(['desktop', 'web'] as const)('recovers VEGA device sign-in from temporary failures through %s RPC', async (loginSource) => {
  const home = await mkdtemp(join(tmpdir(), 'vega-account-'))
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  const ctx = new Context()
  cleanups.push(() => ctx.fiber.dispose())
  const requests: string[] = []
  let codeRequests = 0
  let tokenRequests = 0
  const tokenResponse = Promise.withResolvers<Response>()
  vi.stubGlobal('fetch', vi.fn((url: string, init?: RequestInit) => {
    requests.push(url)
    const headers = new Headers(init?.headers)
    expect(headers.get('x-test-deployment')).toBe('fixture')
    if (url.endsWith('/api/auth/device/code')) {
      if (++codeRequests === 1 && loginSource === 'desktop') return Promise.resolve(new Response(null, { status: 503 }))
      return Promise.resolve(Response.json({
        device_code: 'device-secret', user_code: 'ABCD-EFGH',
        verification_uri: 'https://api.vega.chat/device', expires_in: 60, interval: 0.01,
      }))
    }
    if (url.endsWith('/api/auth/device/token')) {
      if (++tokenRequests === 1) return Promise.reject(new DOMException('timed out', 'TimeoutError'))
      return tokenResponse.promise
    }
    if (url.endsWith('/api/v1/keys/vegaharness')) {
      expect(headers.get('authorization')).toBe('Bearer session-secret')
      return Promise.resolve(Response.json({ key: 'sk-apivega-test' }))
    }
    throw new Error(`Unexpected request: ${url}`)
  }))
  await ctx.plugin(LocalCredentialProvider, { path: join(home, 'credentials.yaml'), watch: false })
  await ctx.credentials.modifyRecord(credentialKey('vega-account', 'default'), () => Promise.resolve({
    kind: 'grant', payload: { version: 1, token: 'sk-apivega-old', issuer: 'https://api.vega.chat' },
  }))
  await ctx.plugin(AuthorizationService)
  await ctx.plugin(TypertRegistry)
  await ctx.plugin(RemoteAccessService)
  await ctx.plugin(TypertGateway)
  await ctx.plugin(VegaAccount, { requestHeaders: { 'x-test-deployment': 'fixture' } })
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
    await expect(invoke('startSignIn', { client, callbackOrigin: 'http://localhost', loginSource }))
      .resolves.toMatchObject({ attempt: { phase: 'initializing' } })
    await vi.waitFor(async () => {
      expect((await account.getState()).attempt).toMatchObject({
        phase: 'waiting-browser', userCode: 'ABCD-EFGH', authorizeUrl: 'https://api.vega.chat/device',
      })
    }, { timeout: 7000 })
    const old = await account.resolveRequestCredential('https://api.vega.chat/api/v1/models')
    expect(old?.headers['x-dsh-auth-token']).toBe('sk-apivega-old')
    await old?.reject()
    expect((await account.getState()).attempt?.phase).toBe('waiting-browser')
    tokenResponse.resolve(Response.json({ access_token: 'session-secret' }))
    await vi.waitFor(async () => {
      expect(await account.getState()).toMatchObject({ status: 'credential-stored', attempt: { phase: 'succeeded' } })
    }, { timeout: 6000 })
    expect((await account.resolveRequestCredential('https://api.vega.chat/api/v1/models'))?.headers)
      .toEqual({ 'x-dsh-auth-token': 'sk-apivega-test' })
    expect(requests.map(url => new URL(url).pathname)).toEqual([
      ...Array.from({ length: loginSource === 'desktop' ? 2 : 1 }, () => '/api/auth/device/code'),
      '/api/auth/device/token', '/api/auth/device/token', '/api/v1/keys/vegaharness',
    ])
    const attempt = (await account.getState()).attempt
    await expect(invoke('cancelSignIn', { attemptId: attempt?.id })).resolves.toMatchObject({ status: 'credential-stored' })
  } finally {
    tokenResponse.resolve(Response.json({ access_token: 'session-secret' }))
  }
}, 16_000)
