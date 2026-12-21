import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

process.env.DSH_PROFILE_DIR = await mkdtemp(join(tmpdir(), 'qtp-host-test-'))
delete process.env.DSH_PROFILE

const personalDoc = `<table><tbody>
<tr><td><p>模型 ID（Model ID）</p></td><td><p>模型能力</p></td></tr>
<tr><td><p>qwen4-max</p></td><td><p>推理模型、视觉理解、文本生成</p></td></tr>
<tr><td><p>qwen3.8-flash</p></td><td><p>推理模型、视觉理解、文本生成</p></td></tr>
<tr><td><p>deepseek-v5</p></td><td><p>推理模型、文本生成</p></td></tr>
</tbody></table>`

const teamDoc = `<table><tbody>
<tr><td><p>模型 ID（Model ID）</p></td><td><p>模型能力</p></td></tr>
<tr><td><p>qwen4-max</p></td><td><p>推理模型、视觉理解、文本生成</p></td></tr>
<tr><td><p>qwen3.6-plus</p></td><td><p>推理模型、视觉理解、文本生成</p></td></tr>
<tr><td><p>glm-5.1</p></td><td><p>推理模型、文本生成</p></td></tr>
<tr><td><p>wan2.7-image</p></td><td><p>图片生成</p></td></tr>
</tbody></table>`

// Synthetic doc pages used only to prove automatic docs discovery picks up
// documented limits and input modalities for a newly listed model.
const qwen4LimitDoc = `# qwen4-max（最新模型）
## 上下文限制
<table><tbody>
<tr><td><p>输入模态</p></td><td><p>Text Image</p></td><td><p>输出模态</p></td><td><p>Text</p></td></tr>
<tr><td><p>上下文长度</p></td><td><p>900000</p></td><td><p>最大输出长度</p></td><td><p>300000</p></td></tr>
</tbody></table>`

const deepseekV5Doc = `# deepseek-v5
## 模型能力
<table><tbody>
<tr><td><p>输入模态</p></td><td><p><strong>Text</strong> <strong>Image</strong></p></td><td><p>输出模态</p></td><td><p>Text</p></td></tr>
</tbody></table>
## 上下文限制
<table><tbody>
<tr><td><p>上下文长度</p></td><td><p>2000000</p></td><td><p>最大输出长度</p></td><td><p>524288</p></td></tr>
</tbody></table>`

const docsIndex = [
  '- [qwen4-max（最新模型）](https://docs.bailian.console.aliyun.com/zh/model-studio/qwen4-max.md)',
  '- [deepseek-v5](https://docs.bailian.console.aliyun.com/zh/model-studio/deepseek-v5-doc.md)',
].join('\n')

const realFetch = globalThis.fetch
let lastOpenApiAuth
globalThis.fetch = async (url, options = {}) => {
  const value = String(url)
  if (value.includes('token-plan-personal-overview.md')) return new Response(personalDoc, { status: 200 })
  if (value.includes('token-plan-team-overview.md')) return new Response(teamDoc, { status: 200 })
  if (value === 'https://docs.bailian.console.aliyun.com/llms.txt') return new Response(docsIndex, { status: 200 })
  if (value.includes('/zh/model-studio/qwen4-max.md')) return new Response(qwen4LimitDoc, { status: 200 })
  if (value.includes('/zh/model-studio/deepseek-v5-doc.md')) return new Response(deepseekV5Doc, { status: 200 })
  if (value.includes('modelstudio.cn-beijing.aliyuncs.com')) {
    lastOpenApiAuth = options.headers?.authorization ?? options.headers?.Authorization
    if (value.includes('/tokenplan/subscription/stats')) {
      return new Response(JSON.stringify({
        Success: true,
        Data: {
          Items: [{ SeatType: 'standard', SeatCredits: 20000, SeatRemainingCredits: 12345, SeatRefreshTime: 1796213685000 }],
        },
      }), { status: 200 })
    }
    return new Response(JSON.stringify({ Success: true, Data: { Items: [] } }), { status: 200 })
  }
  if (value.endsWith('/models')) return new Response(JSON.stringify({ error: { message: 'model list is unavailable' } }), { status: 404 })
  if (value.includes('/chat/completions')) return new Response('not used', { status: 500 })
  return new Response(JSON.stringify({ error: { message: 'not found' } }), { status: 404 })
}

const routes = new Map()
const cleanups = []
let adapter
const credentials = {
  values: new Map(),
  async resolve(ref) { const value = this.values.get(ref); return value === undefined ? undefined : { value, source: 'stored' } },
  async describe(ref) { const value = this.values.get(ref); return { configured: value !== undefined, writable: true, masked: value ? '…test' : undefined } },
  async set(ref, value) { this.values.set(ref, value) },
  async unset(ref) { this.values.delete(ref) },
}
const connection = {
  fetch: {
    register(route) {
      routes.set(route.path, route)
      return () => routes.delete(route.path)
    },
  },
}
const child = {
  get(name) { return name === 'connection' ? connection : undefined },
  effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup); return cleanup },
}
const ctx = {
  get(name) { return name === 'credentials' ? credentials : undefined },
  effect(fn) { const cleanup = fn(); if (typeof cleanup === 'function') cleanups.push(cleanup); return cleanup },
  inject(_deps, cb) { cb(child) },
  emit() {},
  logger: { info() {}, warn() {}, error() {} },
  llm: {
    registerAdapter(_providers, value) {
      adapter = value
      const handle = () => {}
      handle.replace = () => {}
      return handle
    },
  },
}

async function call(endpoint, payload) {
  const route = routes.get(`/api/qwen-tokenplan.${endpoint}`)
  assert.ok(route, `route ${endpoint}`)
  const response = await route.fetch(new Request(`http://127.0.0.1/api/qwen-tokenplan.${endpoint}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type: 'client-request', rpcId: '1', method: `qwen-tokenplan.${endpoint}`, payload }),
  }))
  return (await response.json()).result
}

const mod = await import('../index.js')

test('host registers routes, status, key save, plan switch and overrides', async () => {
  mod.apply(ctx, { baseURL: 'http://tokenplan.test/compatible-mode/v1' })
  const status0 = await call('status', {})
  assert.equal(status0.ok, true)
  assert.equal(status0.value.key.configured, false)
  assert.equal(status0.value.catalog.source, 'docs-personal')
  assert.deepEqual(status0.value.models.map((model) => model.id), ['qwen4-max', 'qwen3.8-flash', 'deepseek-v5'])
  // Metadata is enriched automatically during the first refresh, without
  // waiting for the user to click "Refresh models".
  assert.equal(status0.value.models.find((model) => model.id === 'qwen4-max').maxTokens, 300_000)
  const newModel = status0.value.models.find((model) => model.id === 'deepseek-v5')
  assert.equal(newModel.contextWindow, 2_000_000)
  assert.equal(newModel.maxTokens, 524_288)
  assert.equal(newModel.vision, true)
  const listed0 = await adapter.listModels('qwen-tokenplan')
  assert.deepEqual(listed0.find((model) => model.id === 'qwen4-max').inputModalities, ['text', 'image'])
  assert.deepEqual(listed0.find((model) => model.id === 'deepseek-v5').inputModalities, ['text', 'image'])
  const deepseek = await adapter.resolveModel('qwen-tokenplan', 'deepseek-v4.1-flash-1214')
  assert.deepEqual(deepseek.inputModalities, ['text', 'image'])
  assert.equal('defaultMaxTokens' in deepseek, false)
  assert.equal(deepseek.context.contextWindow, 1_000_000)
  assert.deepEqual(deepseek.reasoning.efforts.map((effort) => effort.id), ['low', 'high', 'max'])

  const saved = await call('saveKey', { apiKey: 'sk-sp-test-key' })
  assert.equal(saved.ok, true)
  assert.equal(saved.value.saved, true)
  const status1 = await call('status', {})
  assert.equal(status1.value.key.configured, true)
  assert.equal(status1.value.models.find((model) => model.id === 'qwen4-max').maxTokens, 300_000)
  // The explicit "Refresh models" action re-reads the official model docs.
  const refreshed = await call('refreshModels', {})
  assert.equal(refreshed.ok, true)
  const status1b = await call('status', {})
  const refreshedQwen4 = status1b.value.models.find((model) => model.id === 'qwen4-max')
  assert.equal(refreshedQwen4.contextWindow, 900_000)
  assert.equal(refreshedQwen4.maxTokens, 300_000)

  const team = await call('setPlan', { plan: 'team' })
  assert.equal(team.ok, true)
  const status2 = await call('status', {})
  assert.equal(status2.value.plan, 'team')
  assert.deepEqual(status2.value.models.map((model) => model.id), ['qwen4-max', 'qwen3.6-plus', 'glm-5.1'])

  const override = await call('setModel', { modelId: 'qwen4-max', contextWindow: 500000, maxTokens: 100000, defaultEffort: 'low', enabled: false })
  assert.equal(override.ok, true)
  const status3 = await call('status', {})
  const qwen4 = status3.value.models.find((model) => model.id === 'qwen4-max')
  assert.equal(qwen4.contextWindow, 500000)
  assert.equal(qwen4.maxTokens, 100000)
  assert.equal(qwen4.defaultEffort, 'low')
  assert.equal(qwen4.enabled, false)
  const qwen4Resolved = await adapter.resolveModel('qwen-tokenplan', 'qwen4-max')
  assert.equal(qwen4Resolved.defaultMaxTokens, 100_000)
  const listed = await adapter.listModels('qwen-tokenplan')
  assert.equal(listed.some((model) => model.id === 'qwen4-max'), false)

  const usage = await call('usage', { force: true })
  assert.equal(usage.ok, true)
  assert.equal(usage.value.supported, false)
  assert.equal(typeof usage.value.message, 'string')

  const invalid = await call('saveKey', { apiKey: 'sk-invalid' })
  assert.equal(invalid.ok, false)
  assert.equal(invalid.error.code, 'INVALID_CREDENTIAL')
})

test('optional Aliyun AccessKey unlocks official remaining quota', async () => {
  const saved = await call('saveAliyunAk', { accessKeyId: 'LTAI-test-id', accessKeySecret: 'test-secret-value' })
  assert.equal(saved.ok, true)
  assert.equal(saved.value.verified, true)
  assert.match(String(lastOpenApiAuth), /^ACS3-HMAC-SHA256 Credential=LTAI-test-id,SignedHeaders=(accept;)?host;x-acs-action;x-acs-content-sha256;x-acs-date;x-acs-signature-nonce;x-acs-version,Signature=[0-9a-f]{64}$/)

  const usage = await call('usage', { force: true })
  assert.equal(usage.ok, true)
  assert.equal(usage.value.supported, true)
  assert.equal(usage.value.source, 'aliyun-openapi')
  assert.equal(usage.value.remaining, 12345)
  assert.equal(usage.value.total, 20000)
  assert.equal(usage.value.used, 7655)
  assert.equal(usage.value.resetAt, 1796213685000)

  const status = await call('status', {})
  assert.equal(status.value.aliyunAk.configured, true)

  const cleared = await call('clearAliyunAk', {})
  assert.equal(cleared.ok, true)
  const usage2 = await call('usage', { force: true })
  assert.equal(usage2.value.supported, false)
})

test.after(async () => {
  globalThis.fetch = realFetch
  for (const cleanup of cleanups.reverse()) { try { await cleanup() } catch { /* ignore */ } }
})
