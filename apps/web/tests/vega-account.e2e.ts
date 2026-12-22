import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { ModelCatalog } from '@deepseek-ai/dsh-api-settings-controller/types'
import type {} from '@deepseek-ai/dsh-api-settings-controller'
import { chromium } from 'playwright'
import { expect, it, onTestFinished, vi } from 'vitest'
import { launchWebScaffold, type WebScaffold } from './scaffold.ts'

type AccountState = {
  status: 'signed-out' | 'credential-stored'
  attempt: { id: string; phase: string; userCode?: string; authorizeUrl?: string } | null
}

async function accountRpc(target: WebScaffold, method: string, args: Record<string, unknown>): Promise<AccountState> {
  const endpoint = `account/${method}`
  const response = await target.hostFetch(`/api/${endpoint}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: randomUUID(), method: endpoint, payload: { args } }),
  })
  expect(response.status).toBe(200)
  const result = (await response.json() as { result: { ok: boolean; value: AccountState } }).result
  expect(result.ok).toBe(true)
  return result.value
}

it('signs in through the VEGA device flow and recovers the Web model catalog after a failed load', async () => {
  vi.stubEnv('VEGA_API_KEY', '')
  vi.stubEnv('DEEPSEEK_API_KEY', '')
  onTestFinished(() => { vi.unstubAllEnvs() })
  const tokenResponse = Promise.withResolvers<undefined>()
  const calls: string[] = []
  const listingCredentials: (string | undefined)[] = []
  let listingAvailable = false
  let tokenPolls = 0
  const completions: { authorization: string | undefined; body: string }[] = []
  const server = createServer((req, res) => {
    const path = req.url ?? ''
    calls.push(path)
    const reply = (body: object): void => { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(body)) }
    if (path === '/api/auth/device/code') {
      reply({ device_code: 'private-device', user_code: 'ABCD-EFGH',
        verification_uri: 'https://vega.example.test/device', expires_in: 60, interval: 0.01 })
    } else if (path === '/api/auth/device/token') {
      if (++tokenPolls === 1) res.writeHead(503).end()
      else void tokenResponse.promise.then(() => { if (!res.destroyed) reply({ access_token: 'private-session' }) })
    } else if (path === '/api/v1/keys/vegaharness') {
      if (req.headers.authorization === 'Bearer private-session') reply({ key: 'sk-apivega-test' })
      else res.writeHead(401).end()
    } else if (path === '/api/v1/account') {
      reply({ id: 'fixture', name: 'VEGA User', balance: 5 })
    } else if (path === '/api/v1/models?include_pricing=1') {
      listingCredentials.push(req.headers.authorization)
      if (listingAvailable) reply({ data: [{ id: 'deepseek/deepseek-v4.1-flash-1017', name: 'VEGA Flash' }] })
      else res.writeHead(503).end()
    } else if (path === '/api/v1/chat/completions') {
      let body = ''
      req.setEncoding('utf8')
      req.on('data', (chunk: string) => { body += chunk })
      req.on('end', () => {
        completions.push({ authorization: req.headers.authorization, body })
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        for (const event of [
          '{"choices":[{"delta":{"role":"assistant","content":""},"index":0,"finish_reason":null}]}',
          '{"choices":[{"delta":{"content":"hello"},"index":0,"finish_reason":null}]}',
          '{"choices":[{"delta":{},"index":0,"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":1}}',
          '[DONE]',
        ]) res.write(`data: ${event}\n\n`)
        res.end()
      })
    } else {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve) })
  onTestFinished(async () => {
    tokenResponse.resolve(undefined)
    await new Promise<void>((resolve, reject) => {
      server.close((error) => { if (error) reject(error); else resolve() })
      server.closeAllConnections()
    })
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('missing VEGA fixture address')
  const origin = `http://127.0.0.1:${address.port}`
  const dir = await mkdtemp(join(tmpdir(), 'vega-web-'))
  onTestFinished(async () => { await rm(dir, { recursive: true, force: true }) })
  const overlay = join(dir, 'vega.patch.yml')
  await writeFile(overlay, `- id: deepseek-account\n  config:\n    platformOrigin: "${origin}"\n    allowLoopbackHttp: true\n`
    + `- id: llm-vega-account\n  config:\n    baseURL: "${origin}/api/v1"\n`)
  const scaffold = await launchWebScaffold({ extraOverlayPath: overlay, deepSeekMissingCredential: true })
  onTestFinished(async () => { await scaffold.close() })
  const browser = await chromium.launch()
  onTestFinished(async () => { await browser.close() })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  await expect.poll(() => page.locator('body').innerText(), { timeout: 10_000 }).toMatch(/\bVEGA\b/)
  expect(await page.getByText('Reply with exactly: ok').count()).toBe(0)
  const provider = 'api-vega'
  const model = 'deepseek/deepseek-v4.1-flash-1017'
  expect(scaffold.ctx.agentDefaultModel.currentSelection()).toMatchObject({ provider, model })

  try {
    const client = { version: '0.2.5', locale: 'en', timezoneOffsetSeconds: 0 }
    expect(await accountRpc(scaffold, 'getState', {})).toMatchObject({ status: 'signed-out' })
    await expect(scaffold.ctx.llm.listModels(provider)).resolves.toEqual([])
    expect(listingCredentials).toEqual([])
    await accountRpc(scaffold, 'startSignIn', { client, callbackOrigin: scaffold.baseUrl, loginSource: 'desktop' })
    await vi.waitFor(async () => {
      expect(await accountRpc(scaffold, 'getState', {})).toMatchObject({
        attempt: { phase: 'waiting-browser', userCode: 'ABCD-EFGH', authorizeUrl: 'https://vega.example.test/device' },
      })
    }, { timeout: 10_000 })
    tokenResponse.resolve(undefined)
    await vi.waitFor(async () => {
      expect(await accountRpc(scaffold, 'getState', {})).toMatchObject({ status: 'credential-stored' })
    }, { timeout: 10_000 })
    expect(calls).toContain('/api/auth/device/code')
    expect(tokenPolls).toBe(2)
    expect(calls).toContain('/api/v1/keys/vegaharness')
    await expect(scaffold.ctx.modelController.catalog()).resolves.toMatchObject({
      // oxlint-disable-next-line typescript/no-unsafe-assignment -- Context merge from settings-controller plugin.
      failures: expect.arrayContaining([{ id: provider, name: 'API VEGA', accountManaged: true,
        message: 'vega model listing failed with HTTP 503' }]),
    })
    listingAvailable = true
    const catalog: ModelCatalog = await scaffold.ctx.modelController.catalog()
    expect(catalog.failures.find(failure => failure.id === provider)).toBeUndefined()
    expect(catalog.groups.find(group => group.id === provider)?.models).toMatchObject([{ id: model, name: 'VEGA Flash' }])
    expect(listingCredentials.length).toBeGreaterThanOrEqual(2)
    expect(new Set(listingCredentials)).toEqual(new Set(['Bearer sk-apivega-test']))
    await expect(scaffold.ctx.llm.resolveModelInfo(provider, model)).resolves.toMatchObject({ name: 'VEGA Flash' })
    const assembler = new BlockAssembler()
    for await (const chunk of scaffold.ctx.llm.stream({ provider, model, messages: [createUserMessage({
      content: [{ type: 'text', text: 'hello' }], source: { kind: 'model', provider, model },
    })] })) assembler.push(chunk)
    expect(assembler.message({ provider, model }).content).toEqual([{ type: 'text', text: 'hello' }])
    expect(assembler.finish).toEqual({ kind: 'stop' })
    expect(completions).toHaveLength(1)
    expect(completions[0]?.authorization).toBe('Bearer sk-apivega-test')
    expect(JSON.parse(completions[0]!.body)).toMatchObject({ model, stream: true })
  } finally {
    tokenResponse.resolve(undefined)
  }
})
