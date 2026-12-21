import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { __test } from '../index.js'

process.env.DSH_PROFILE_DIR = await mkdtemp(join(tmpdir(), 'qtp-test-'))

const {
  parseDocModels,
  parseModelDocLimits,
  parseModelDocIndex,
  modelDocSlug,
  normalizeCatalogModels,
  resolveAdapterRetryPolicy,
  inferFacts,
  effectiveModel,
  buildBody,
  estimatePromptTokens,
  clampMaxTokensForContext,
  createAdapter,
  serializeMessages,
} = __test

function sse(events) {
  return events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') + 'data: [DONE]\n\n'
}

async function withServer(handler, fn) {
  const server = createServer(handler)
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    return await fn(port)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

const ctx = {
  get(name) {
    if (name === 'credentials') {
      return {
        resolve: async () => ({ value: 'sk-sp-test-key', source: 'stored' }),
        describe: async () => ({ configured: true, writable: true, masked: 'sk-sp-…test' }),
      }
    }
    return undefined
  },
  logger: { warn() {}, error() {} },
  emit() {},
}

async function collect(options, runtime = {}) {
  return withServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const parsed = JSON.parse(body)
    runtime.captured = parsed
    runtime.auth = req.headers.authorization
    res.writeHead(200, { 'content-type': 'text/event-stream', 'x-request-id': 'req-test' })
    res.end(sse(runtime.events ?? []))
  }, async (port) => {
    const adapter = createAdapter(ctx, { baseURL: `http://127.0.0.1:${port}`, providerName: 'Test' })
    const chunks = []
    for await (const chunk of adapter.stream({ provider: 'qwen-tokenplan', ...options })) chunks.push(chunk)
    return chunks
  })
}

test('official Token Plan table parses chat models', () => {
  const markdown = `
<table><tbody>
<tr><td><p>模型 ID（Model ID）</p></td><td><p>模型能力</p></td></tr>
<tr><td><p>qwen4-max</p></td><td><p>推理模型、视觉理解、文本生成</p></td></tr>
<tr><td><p>qwen3.8-flash</p></td><td><p>推理模型、视觉理解、文本生成</p></td></tr>
<tr><td><p>qwen-image-3.0-pro</p></td><td><p>图片生成</p></td></tr>
<tr><td><p>wan2.7-image-pro</p></td><td><p>图片生成</p></td></tr>
</tbody></table>`
  const models = parseDocModels(markdown)
  assert.ok(models.some((model) => model.id === 'qwen4-max'))
  assert.ok(models.some((model) => model.id === 'qwen3.8-flash'))
  assert.ok(!models.some((model) => model.id === 'qwen-image-3.0-pro'))
  assert.ok(!models.some((model) => model.id === 'wan2.7-image-pro'))
})

test('catalog normalization keeps chat models and drops media and internal service models', () => {
  const ids = normalizeCatalogModels([
    { id: 'qwen4-max' },
    { id: 'auto' },
    { id: 'decision-model' },
    { id: 'happywan' },
    { id: 'wan2.7-image' },
    { id: 'qwen-audio-3.0-tts-plus' },
    { id: 'qwen-image-3.0-pro' },
  ]).map((model) => model.id)
  assert.deepEqual(ids, ['qwen4-max', 'auto'])
})

test('model facts and overrides', () => {
  const facts = inferFacts('qwen3.7-plus', '推理模型、视觉理解、文本生成')
  assert.equal(facts.vision, true)
  assert.equal(facts.effortMode, 'qwen')
  assert.deepEqual(facts.allowedEffortIds, ['off', 'minimal', 'low', 'medium', 'high'])
  assert.equal(facts.supportsReasoningEffort, false)
  const model = effectiveModel('qwen4-max', '推理模型、视觉理解、文本生成', {
    'qwen4-max': { contextWindow: 500_000, maxTokens: 400_000, defaultEffort: 'high' },
  })
  assert.equal(model.contextWindow, 500_000)
  assert.equal(model.maxTokens, 400_000)
  assert.equal(model.defaultEffort, 'high')
  assert.deepEqual(model.allowedEfforts, ['off', 'low', 'high', 'xhigh'])
  for (const [id, expected] of Object.entries({
    'deepseek-v4.1-flash-1214': ['low', 'high', 'max'],
    'deepseek-v4-pro': ['high', 'max'],
    'deepseek-v4-pro-0813': ['low', 'high', 'max'],
    'deepseek-v4-flash-0731': ['low', 'high', 'max'],
    'qwen3.8-flash': ['low', 'medium', 'xhigh'],
    'qwen3.7-max': ['off', 'minimal', 'low', 'medium', 'high'],
    'qwen3.6-flash': ['off', 'minimal', 'low', 'medium', 'high'],
    'glm-5.4': ['low', 'high', 'max'],
    'glm-5.3': ['low', 'high', 'max'],
    'glm-5.2': ['high', 'max'],
    'glm-5.1': ['off', 'high', 'max'],
    'kimi-k3.1-pro': ['low', 'medium', 'high', 'max'],
    'kimi-k2.6': ['off', 'minimal', 'low', 'medium', 'high'],
  })) {
    assert.deepEqual(effectiveModel(id, '', {}).allowedEfforts, expected, id)
  }
  // Snapshot IDs inherit the documented base model thinking profile.
  assert.deepEqual(effectiveModel('deepseek-v4.1-flash-2027', '', {}).allowedEfforts, ['low', 'high', 'max'])
  assert.equal(effectiveModel('glm-5.4', '', {}).alwaysThinking, true)
  assert.equal(effectiveModel('qwen3.8-flash', '', {}).alwaysThinking, true)
  assert.equal(effectiveModel('qwen3.7-plus', '', {}).alwaysThinking, false)
  assert.equal(effectiveModel('deepseek-v4.1-flash-1017', '', {}).name, 'DeepSeek V4.1 Flash 1017')
  assert.equal(effectiveModel('deepseek-v4.1-flash-1214', '', {}).name, 'DeepSeek V4.1 Flash 1214')
  assert.equal(effectiveModel('deepseek-v4.1-flash-2099', '', {}).name, 'DeepSeek V4.1 Flash 2099')
  assert.equal(effectiveModel('glm-5.4', '', {}).name, 'GLM-5.4')
  assert.equal(effectiveModel('qwen3.6-plus', '', {}).name, 'Qwen3.6 Plus')
})

test('model limits and vision flags match current official Token Plan metadata', () => {
  const expected = {
    'qwen4-max': 262_144,
    'qwen3.8-max': 131_072,
    'qwen3.8-flash': 131_072,
    'qwen3.7-max': 131_072,
    'qwen3.7-plus': 131_072,
    'qwen3.6-flash': 65_536,
    'qwen3.6-plus': 65_536,
    'deepseek-v4.1-flash': 393_216,
    'deepseek-v4.1-flash-1017': 393_216,
    'deepseek-v4.1-flash-1214': 393_216,
    'deepseek-v4-pro': 393_216,
    'deepseek-v4-pro-0813': 393_216,
    'deepseek-v4-flash-0731': 393_216,
    'glm-5.4': 131_072,
    'glm-5.3': 131_072,
    'glm-5.2': 131_072,
    'glm-5.1': 131_072,
    'kimi-k3.1-pro': 1_048_576,
    'kimi-k2.7-code': 16_384,
    'kimi-k2.6': 16_384,
    'kimi-k2.5': 16_384,
    'MiniMax-M2.5': 32_768,
    auto: 393_216,
  }
  for (const [id, maxTokens] of Object.entries(expected)) {
    assert.equal(inferFacts(id).maxTokens, maxTokens, id)
  }
  assert.deepEqual(
    [inferFacts('deepseek-v4.1-flash-1214').contextWindow, inferFacts('deepseek-v4.1-flash-1214').maxTokens],
    [1_000_000, 393_216],
  )
  for (const id of [
    'qwen4-max', 'qwen3.8-max', 'qwen3.8-flash', 'qwen3.7-plus', 'qwen3.6-flash',
    'deepseek-v4.1-flash', 'deepseek-v4.1-flash-1017', 'deepseek-v4.1-flash-1214',
    'glm-5.4', 'kimi-k3.1-pro', 'auto',
  ]) {
    assert.equal(inferFacts(id).vision, true, id)
  }
  for (const id of [
    'qwen3.7-max', 'glm-5.3', 'glm-5.2', 'MiniMax-M2.5',
    // These accept image_url syntactically but ignore the pixels.
    'deepseek-v4-pro', 'deepseek-v4-pro-0813', 'deepseek-v4-flash-0731',
  ]) {
    assert.equal(inferFacts(id).vision, false, id)
  }
  // Snapshot ids that are not in the static table keep the family's limits
  // and image capability instead of falling back to 64K/text-only.
  assert.equal(inferFacts('deepseek-v4.1-flash-2027').maxTokens, 393_216)
  assert.equal(inferFacts('deepseek-v4.1-flash-2027').vision, true)
  assert.equal(inferFacts('qwen3.8-flash-2027').maxTokens, 131_072)
  assert.equal(inferFacts('qwen3.8-flash-2027').vision, true)
  assert.equal(inferFacts('qwen3.7-plus-2027').vision, true)
  assert.equal(inferFacts('qwen3.7-max-2027').vision, false)

  const deep = effectiveModel('deepseek-v4.1-flash-1214', '', {})
  assert.equal(deep.vision, true)
  assert.equal(deep.maxTokens, 393_216)
  assert.equal(effectiveModel('deepseek-v4-pro', '', {}).vision, false)
  assert.equal(effectiveModel('deepseek-v4-flash-0731', '', {}).vision, false)
  assert.equal(effectiveModel('auto', '', {}).vision, true)
})

test('official model docs limits parse, persist and override static defaults', () => {
  const markdown = [
    '# deepseek-v4.1-flash（最新模型）',
    '## 上下文限制',
    '<table><tbody>',
    '<tr><td><p>最大输入长度</p></td><td><p>1000000</p></td><td><p>最大输出长度</p></td><td><p>131,072</p></td></tr>',
    '<tr><td><p>上下文长度</p></td><td><p>1000000</p></td><td><p>最大输出长度（思考模式下）</p></td><td><p>131,072</p></td></tr>',
    '</tbody></table>',
    '### `deepseek-v4.1-flash-1214` <span id="snapshot" />',
    '| 最大输入长度 | 1000000 | 最大输出长度 | 393216 |',
    '| 上下文长度 | 1000000 | 最大输出长度（思考模式下） | 393216 |',
  ].join('\n')
  const parsed = parseModelDocLimits(markdown)
  assert.deepEqual(parsed['deepseek-v4.1-flash'], { contextWindow: 1_000_000, maxTokens: 131_072 })
  assert.deepEqual(parsed['deepseek-v4.1-flash-1214'], { contextWindow: 1_000_000, maxTokens: 393_216 })
  assert.equal(modelDocSlug('deepseek-v4.1-flash-1214'), 'deepseek-v4-1-flash')
  assert.equal(modelDocSlug('deepseek-v4-flash-0731'), 'deepseek-v4-flash')
  assert.equal(modelDocSlug('auto'), undefined)

  const limits = { contextWindow: 900_000, maxTokens: 300_000 }
  const model = effectiveModel('deepseek-v4.1-flash-1214', '', {}, limits)
  assert.equal(model.contextWindow, 900_000)
  assert.equal(model.maxTokens, 300_000)
  // User overrides remain the highest priority.
  const overridden = effectiveModel(
    'deepseek-v4.1-flash-1214',
    '',
    { 'deepseek-v4.1-flash-1214': { maxTokens: 200_000 } },
    limits,
  )
  assert.equal(overridden.maxTokens, 200_000)

  const body = buildBody(
    { __messages: [], maxTokens: undefined },
    'deepseek-v4.1-flash-1214',
    'high',
    { ...inferFacts('deepseek-v4.1-flash-1214'), ...limits },
  )
  assert.equal(body.max_tokens, 300_000)
  const clamped = buildBody(
    { __messages: [] },
    'deepseek-v4.1-flash-1214',
    'high',
    { contextWindow: 200_000, maxTokens: 393_216 },
  )
  assert.ok(clamped.max_tokens < 200_000 && clamped.max_tokens > 190_000)
  assert.equal(
    buildBody({ __messages: [] }, 'qwen4-max', 'off', { contextWindow: 1_000_000, maxTokens: 262_144 }).max_tokens,
    131_072,
  )
  assert.deepEqual(
    normalizeCatalogModels([{ id: 'qwen3.8-flash', capabilities: '', limits }])[0].limits,
    { contextWindow: 900_000, maxTokens: 300_000 },
  )
})

test('max_tokens keeps a usable answer budget after compaction of a large bilingual context', () => {
  // Regression: a 1M-window session whose recorded provider prompt was
  // 797,803 tokens was estimated at ~993K by the old per-character estimator
  // and received max_tokens=2344. With reasoningEffort=max that left only
  // ~656 visible tokens after thinking and cut the answer mid-sentence.
  const promptTokens = 700_440 // pi-ai-style char/3.5 estimate for that request
  assert.equal(clampMaxTokensForContext(393_216, 1_000_000, promptTokens), 194_494)
  // Near the end of the window the fixed-margin fallback still keeps 32K
  // output instead of collapsing to a handful of tokens.
  assert.equal(clampMaxTokensForContext(393_216, 1_000_000, 950_000), 32_768)
  // The estimator uses pi-ai's chars/3.5 rule rather than counting each
  // non-ASCII character as more than one token.
  assert.equal(estimatePromptTokens([{ role: 'user', content: '你'.repeat(700_000) }]), Math.ceil((700_000 + 4) / 3.5))
  const large = buildBody(
    { __messages: [{ role: 'user', content: '中'.repeat(900_000) }] },
    'deepseek-v4.1-flash-1214',
    'max',
    { contextWindow: 1_000_000, maxTokens: 393_216 },
  )
  assert.equal(large.max_tokens, 393_216)
})

test('official docs index discovers new model slugs and input modalities', () => {
  const indexMarkdown = [
    '- [newmodel-v9（最新模型）](https://docs.bailian.console.aliyun.com/zh/model-studio/newmodel-v9-doc.md)',
    '- [qwen3.9-max](https://docs.bailian.console.aliyun.com/zh/model-studio/qwen3-9-max.md)',
  ].join('\n')
  const index = parseModelDocIndex(indexMarkdown)
  assert.equal(modelDocSlug('newmodel-v9', index), 'newmodel-v9-doc')
  assert.equal(modelDocSlug('newmodel-v9-2027', index), 'newmodel-v9-doc')
  assert.equal(modelDocSlug('qwen3.9-max', index), 'qwen3-9-max')
  assert.equal(modelDocSlug('auto', index), undefined)

  const markdown = [
    '# newmodel-v9',
    '## 模型能力',
    '<table><tbody>',
    '<tr><td><p>输入模态</p></td><td><p><strong>Text</strong> <strong>Image</strong></p></td><td><p>输出模态</p></td><td><p>Text</p></td></tr>',
    '</tbody></table>',
    '## 上下文限制',
    '| 上下文长度 | 2000000 | 最大输出长度 | 524288 |',
    '### `newmodel-v9-2027` <span id="s" />',
    '| 输入模态 | 文本、图片 |',
    '| 上下文长度 | 1000000 | 最大输出长度 | 131072 |',
  ].join('\n')
  const parsed = parseModelDocLimits(markdown)
  assert.deepEqual(parsed['newmodel-v9'].inputModalities, ['text', 'image'])
  assert.deepEqual(parsed['newmodel-v9-2027'].inputModalities, ['text', 'image'])
  assert.equal(parsed['newmodel-v9'].maxTokens, 524_288)

  const newModel = effectiveModel(
    'newmodel-v9',
    '推理模型、文本生成',
    {},
    { contextWindow: 2_000_000, maxTokens: 524_288 },
    ['text', 'image'],
  )
  assert.equal(newModel.contextWindow, 2_000_000)
  assert.equal(newModel.maxTokens, 524_288)
  assert.equal(newModel.vision, true)
  // Positive docs evidence also upgrades a correctly named snapshot from the
  // family's old text-only rule.
  assert.equal(inferFacts('qwen3.7-max-2026-06-08', '', undefined, ['text', 'image']).vision, true)
  // Negative docs evidence must not remove a verified vision capability.
  assert.equal(effectiveModel('deepseek-v4.1-flash', '', {}, undefined, ['text']).vision, true)
  // Conversely, syntactic image_url acceptance is not vision: V4 Pro ignores
  // the pixels and must stay text-only even if an old cache claimed otherwise.
  assert.equal(effectiveModel('deepseek-v4-pro', '', {}, undefined, ['text']).vision, false)
  assert.deepEqual(
    normalizeCatalogModels([{ id: 'qwen3.8-flash', capabilities: '', limits: { contextWindow: 900_000, maxTokens: 300_000 }, inputModalities: ['text', 'image'] }])[0].inputModalities,
    ['text', 'image'],
  )
})

test('streams reasoning, text, usage and finish in order', async () => {
  const runtime = {
    events: [
      { id: 'x', choices: [{ index: 0, delta: { reasoning_content: 'think ' } }] },
      { id: 'x', choices: [{ index: 0, delta: { content: 'hello ' } }] },
      { id: 'x', choices: [{ index: 0, delta: { content: 'world' } }] },
      { id: 'x', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
      {
        id: 'x',
        choices: [],
        usage: {
          prompt_tokens: 10,
          completion_tokens: 4,
          total_tokens: 14,
          prompt_tokens_details: { cached_tokens: 2 },
          completion_tokens_details: { reasoning_tokens: 1 },
        },
      },
    ],
  }
  const chunks = await collect({
    model: 'qwen4-max',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }],
    maxTokens: 128,
    reasoningEffort: 'high',
  }, runtime)

  assert.equal(runtime.auth, 'Bearer sk-sp-test-key')
  assert.equal(runtime.captured.model, 'qwen4-max')
  assert.equal(runtime.captured.reasoning_effort, 'high')
  assert.equal(runtime.captured.enable_thinking, true)
  assert.equal(runtime.captured.max_tokens, 128)
  assert.deepEqual(chunks.map((chunk) => chunk.type), [
    'block-start', 'reasoning-delta', 'block-end',
    'block-start', 'text-delta', 'text-delta', 'block-end',
    'usage', 'finish',
  ])
  assert.deepEqual(chunks.find((chunk) => chunk.type === 'reasoning-delta'), { type: 'reasoning-delta', index: 0, text: 'think ' })
  assert.deepEqual(chunks.at(-1), { type: 'finish', reason: { kind: 'stop' } })
  assert.deepEqual(chunks.find((chunk) => chunk.type === 'usage').usage, {
    inputTokens: 8,
    outputTokens: 4,
    cacheReadTokens: 2,
    reasoningTokens: 1,
    totalTokens: 14,
  })
})

test('streams tool calls and emits one block end', async () => {
  const chunks = await collect({
    model: 'qwen3.8-flash',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'weather' }] }],
    tools: [{ name: 'weather', description: 'Get weather', parameters: { type: 'object', properties: { city: { type: 'string' } } } }],
  }, {
    events: [
      { id: 'x', choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'weather', arguments: '{"city":' } }] } }] },
      { id: 'x', choices: [{ index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '"Hangzhou"}' } }] } }] },
      { id: 'x', choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] },
      { id: 'x', choices: [], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } },
    ],
  })
  const toolEnd = chunks.find((chunk) => chunk.type === 'block-end')
  assert.deepEqual(toolEnd.block, {
    type: 'tool-call',
    id: 'call_1',
    name: 'weather',
    arguments: '{"city":"Hangzhou"}',
  })
  assert.equal(chunks.filter((chunk) => chunk.type === 'block-end').length, 1)
  assert.equal(chunks.at(-1).reason.kind, 'tool-calls')
})

test('qwen thinking format uses enable_thinking and only sends reasoning_effort when supported', async () => {
  const runtime = { events: [{ id: 'x', choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] }] }
  await collect({
    model: 'qwen3.7-plus',
    messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }],
    reasoningEffort: 'high',
  }, runtime)
  assert.equal(runtime.captured.enable_thinking, true)
  assert.equal(runtime.captured.thinking_budget, undefined)
  assert.equal(runtime.captured.reasoning_effort, undefined)
})

test('HTTP 401 becomes AUTH finish', async () => {
  const chunks = await withServer(async (req, res) => {
    for await (const _ of req) { /* drain */ }
    res.writeHead(401, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: { message: 'Invalid API key' } }))
  }, async (port) => {
    const adapter = createAdapter(ctx, { baseURL: `http://127.0.0.1:${port}`, providerName: 'Test' })
    const out = []
    for await (const chunk of adapter.stream({
      provider: 'qwen-tokenplan',
      model: 'qwen3.8-flash',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }],
    })) out.push(chunk)
    return out
  })
  assert.equal(chunks.at(-1).type, 'finish')
  assert.equal(chunks.at(-1).reason.kind, 'error')
  assert.equal(chunks.at(-1).reason.failure.code, 'AUTH')
  assert.equal(chunks.at(-1).reason.failure.status, 401)
})

test('429 throttling is retryable RATE_LIMIT, only exhaustion is QUOTA', async () => {
  const cases = [
    { body: { code: 'Throttling.RateQuota', message: 'Allocated quota exceeded, please increase your quota limit.' }, expect: 'RATE_LIMIT' },
    { body: { code: 'Throttling', message: 'Requests rate limit exceeded, please try again later.' }, expect: 'RATE_LIMIT' },
    { body: { code: 'ConcurrencyLimit', message: 'Too many concurrent requests.' }, expect: 'RATE_LIMIT' },
    { body: { code: 'insufficient_quota', message: 'Your token-plan quota has been exhausted.' }, expect: 'QUOTA' },
    // Aliyun reuses the insufficient_quota code for TPM throttling; the message
    // is the only reliable discriminator.
    { body: { code: 'insufficient_quota', message: 'Allocated quota exceeded, please increase your quota limit.' }, expect: 'RATE_LIMIT' },
    { body: { code: 'Throttling.AllocationQuota', message: 'You exceeded your current quota, please check your plan and billing details.' }, expect: 'RATE_LIMIT' },
  ]
  for (const item of cases) {
    const chunks = await withServer(async (req, res) => {
      for await (const _ of req) { /* drain */ }
      res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '30' })
      res.end(JSON.stringify(item.body))
    }, async (port) => {
      const adapter = createAdapter(ctx, { baseURL: `http://127.0.0.1:${port}`, providerName: 'Test' })
      const out = []
      for await (const chunk of adapter.stream({
        provider: 'qwen-tokenplan',
        model: 'qwen3.8-flash',
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }],
      })) out.push(chunk)
      return out
    })
    const failure = chunks.at(-1).reason.failure
    assert.equal(failure.code, item.expect, JSON.stringify(item.body))
    assert.equal(failure.providerRetryAfterMs, 30000)
  }
})

test('ACS3 signature matches the official fixed-parameter example', () => {
  const headers = {
    host: 'ecs.cn-shanghai.aliyuncs.com',
    'x-acs-action': 'RunInstances',
    'x-acs-content-sha256': __test.sha256Hex(''),
    'x-acs-date': '2023-10-26T10:22:32Z',
    'x-acs-signature-nonce': '3156853299f313e23d1673dc12e1703d',
    'x-acs-version': '2014-05-26',
  }
  const authorization = __test.buildAcsAuthorization({
    method: 'POST',
    path: '/',
    query: {
      ImageId: 'win2019_1809_x64_dtc_zh-cn_40G_alibase_20230811.vhd',
      RegionId: 'cn-shanghai',
    },
    headers,
    body: '',
    accessKeyId: 'YourAccessKeyId',
    accessKeySecret: 'YourAccessKeySecret',
  })
  assert.equal(
    authorization,
    'ACS3-HMAC-SHA256 Credential=YourAccessKeyId,SignedHeaders=host;x-acs-action;x-acs-content-sha256;x-acs-date;x-acs-signature-nonce;x-acs-version,Signature=06563a9e1b43f5dfe96b81484da74bceab24a1d853912eee15083a6f0f3283c0',
  )
})

test('messages convert system, assistant tool calls and tool results', async () => {
  const messages = await serializeMessages(ctx, {
    system: 'system prompt',
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'hi' }] },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'calling' },
          { type: 'tool-call', id: 'call_1', name: 'weather', arguments: '{"city":"Hangzhou"}' },
        ],
      },
      { role: 'tool', toolCallId: 'call_1', content: [{ type: 'text', text: 'sunny' }] },
    ],
  })
  assert.equal(messages[0].role, 'system')
  assert.equal(messages[0].content, 'system prompt')
  assert.equal(messages[1].content, 'hi')
  assert.deepEqual(messages[2].tool_calls[0].function, { name: 'weather', arguments: '{"city":"Hangzhou"}' })
  assert.deepEqual(messages[3], { role: 'tool', tool_call_id: 'call_1', content: 'sunny' })
})

test('thinking wire format follows each model official Token Plan capabilities', async () => {
  const cases = [
    ['qwen4-max', 'high', { enable_thinking: true, reasoning_effort: 'high' }],
    ['qwen4-max', 'off', { enable_thinking: false }],
    ['qwen4-max', 'xhigh', { enable_thinking: true, reasoning_effort: 'xhigh' }],
    ['qwen3.8-flash', 'medium', { enable_thinking: true, reasoning_effort: 'medium' }],
    ['qwen3.8-flash', 'xhigh', { enable_thinking: true, reasoning_effort: 'xhigh' }],
    ['qwen3.7-plus', 'high', { enable_thinking: true }],
    ['qwen3.6-flash', 'low', { enable_thinking: true }],
    ['glm-5.4', 'high', { enable_thinking: true, reasoning_effort: 'high' }],
    ['glm-5.2', 'max', { enable_thinking: true, reasoning_effort: 'max' }],
    ['kimi-k3.1-pro', 'medium', { enable_thinking: true, reasoning_effort: 'medium' }],
    ['deepseek-v4.1-flash-1214', 'max', { enable_thinking: true, reasoning_effort: 'max' }],
  ]
  for (const [model, effort, expected] of cases) {
    const runtime = { events: [{ id: 'x', choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] }] }
    await collect({
      model,
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }],
      reasoningEffort: effort,
    }, runtime)
    assert.equal(runtime.captured.enable_thinking, expected.enable_thinking, `${model}/${effort}`)
    assert.equal(runtime.captured.reasoning_effort, expected.reasoning_effort, `${model}/${effort}`)
    assert.equal(runtime.captured.thinking_budget, undefined, `${model}/${effort}`)
  }
  // Unsupported saved levels are dropped instead of being sent blindly.
  assert.equal(
    effectiveModel('qwen4-max', '', { 'qwen4-max': { defaultEffort: 'medium' } }).defaultEffort,
    undefined,
  )
  assert.equal(
    effectiveModel('glm-5.4', '', { 'glm-5.4': { defaultEffort: 'off' } }).defaultEffort,
    undefined,
  )
})

test('assistant reasoning is replayed only for this route and tool-result images are forwarded', async () => {
  const sameRoute = await serializeMessages(ctx, {
    provider: 'qwen-tokenplan',
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'go' }] },
      {
        role: 'assistant',
        source: { provider: 'qwen-tokenplan' },
        content: [
          { type: 'reasoning', text: 'first think' },
          { type: 'text', text: 'calling' },
          { type: 'tool-call', id: 'call_1', name: 'weather', arguments: '{"city":"Hangzhou"}' },
        ],
      },
      { role: 'tool', toolCallId: 'call_1', content: [{ type: 'text', text: 'sunny' }] },
    ],
  })
  assert.equal(sameRoute[1].reasoning_content, 'first think')
  assert.equal(sameRoute[1].content, 'calling')

  const foreign = await serializeMessages(ctx, {
    provider: 'qwen-tokenplan',
    messages: [
      { role: 'user', content: [{ type: 'text', text: 'go' }] },
      {
        role: 'assistant',
        source: { provider: 'deepseek-account' },
        content: [{ type: 'reasoning', text: 'other route thinking' }, { type: 'text', text: 'hello' }],
      },
    ],
  })
  assert.equal(foreign[1].reasoning_content, undefined)

  const requestedImageTargets = []
  const imageCtx = {
    ...ctx,
    get(name) {
      if (name === 'attachments') {
        return {
          readImageRequest: async (_ref, target) => {
            requestedImageTargets.push(target)
            return { data: new Uint8Array([1, 2, 3]), mediaType: 'image/png' }
          },
        }
      }
      return ctx.get(name)
    },
  }
  const imageBlock = (id) => ({
    type: 'image',
    attachment: { attachmentId: `sha256:${id}`, mediaType: 'image/png', width: 32, height: 32, bytes: 3, name: `${id}.png` },
  })
  const history = [
    { role: 'user', content: [{ type: 'text', text: 'look' }] },
    { role: 'assistant', content: [{ type: 'tool-call', id: 'shot_1', name: 'screenshot', arguments: '{}' }] },
    { role: 'tool', toolCallId: 'shot_1', content: [{ type: 'text', text: 'took screenshot' }, imageBlock('a')] },
    { role: 'tool', toolCallId: 'shot_2', content: [imageBlock('b')] },
    { role: 'user', content: [{ type: 'text', text: 'next' }] },
  ]
  const withImages = await serializeMessages(imageCtx, { provider: 'qwen-tokenplan', messages: history }, { vision: true })
  const toolMessages = withImages.filter((message) => message.role === 'tool')
  assert.equal(toolMessages.length, 2)
  assert.equal(toolMessages[0].content, 'took screenshot')
  assert.equal(toolMessages[1].content, '(see attached image)')
  const imageCarrier = withImages.find((message) => Array.isArray(message.content) && message.content.some((part) => part.type === 'image_url'))
  assert.ok(imageCarrier)
  assert.equal(imageCarrier.role, 'user')
  assert.equal(imageCarrier.content.filter((part) => part.type === 'image_url').length, 2)
  assert.equal(imageCarrier.content[1].image_url.url, 'data:image/png;base64,AQID')
  assert.equal(withImages.at(-1).content, 'next')
  assert.equal(requestedImageTargets.length, 2)
  assert.equal(requestedImageTargets[0].maxImageBytes, 3_538_944)

  const withoutVision = await serializeMessages(imageCtx, { provider: 'qwen-tokenplan', messages: history }, { vision: false })
  assert.equal(withoutVision.some((message) => Array.isArray(message.content)), false)

  const targetAdapter = createAdapter(ctx, { baseURL: 'http://127.0.0.1:1', providerName: 'Test' })
  const capped = targetAdapter.imageRequestTarget('qwen-tokenplan', 'qwen3.8-flash', {
    width: 4_000, height: 1_000, bytes: 9_000_000,
  })
  assert.deepEqual(capped, { width: 2_000, height: 1_000, maxImageBytes: 3_538_944, imageTargetBytes: 3_538_944 })
  const pricing = targetAdapter.imageRequestPricing('qwen-tokenplan', 'qwen3.8-flash')
  assert.deepEqual(pricing.priceImages([{ type: 'image' }, { type: 'image', offloaded: true }]), [
    { visualTokens: 1_372, text: '' },
    { visualTokens: 0, text: '[Image omitted from this request]' },
  ])
  assert.equal(targetAdapter.imageRequestPricing('qwen-tokenplan', 'qwen3.7-max'), undefined)
})

test('provider retry policy is returned in DSH resolved shape with finite numbers', () => {
  const statePolicy = {
    mode: 'normal',
    maxRetries: 8,
    retryableCodes: ['TIMEOUT', 'RATE_LIMIT', 'TIMEOUT'],
    backoff: { initialDelayMs: 5000, maxDelayMs: 120000, jitterRatio: 0.1 },
  }
  const resolved = resolveAdapterRetryPolicy(statePolicy)
  assert.equal(resolved.mode, 'normal')
  assert.equal(resolved.maxRetries, 8)
  assert.deepEqual(resolved.retryableCodes, ['TIMEOUT', 'RATE_LIMIT'])
  assert.equal(resolved.initialDelayMs, 5000)
  assert.equal(resolved.maxDelayMs, 120000)
  assert.equal(resolved.jitterRatio, 0.1)
  assert.equal('backoff' in resolved, false)
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(resolved)))
  for (const key of ['initialDelayMs', 'maxDelayMs', 'jitterRatio', 'maxRetries']) {
    assert.ok(Number.isFinite(resolved[key]), key)
  }

  const adapter = createAdapter(ctx, {
    baseURL: 'http://127.0.0.1:1',
    providerName: 'Test',
    retryPolicy: statePolicy,
  })
  const exposed = adapter.providerRetryPolicy('qwen-tokenplan')
  assert.equal(exposed.initialDelayMs, 5000)
  assert.equal('backoff' in exposed, false)

  // A malformed persisted policy must never turn DSH's local delay into NaN.
  const malformed = resolveAdapterRetryPolicy({
    mode: 'normal',
    maxRetries: 8,
    retryableCodes: [],
    backoff: { initialDelayMs: undefined, maxDelayMs: 'bad', jitterRatio: Number.NaN },
  })
  for (const key of ['initialDelayMs', 'maxDelayMs', 'jitterRatio', 'maxRetries']) {
    assert.ok(Number.isFinite(malformed[key]), key)
  }
  assert.ok(malformed.retryableCodes.length > 0)
})

test('stream error payloads without numeric status remain losslessly JSON-serializable', async () => {
  for (const error of [
    { message: 'upstream unavailable', code: 'server_error' },
    { message: 'upstream unavailable', code: 'server_error', status: 'not-a-number' },
  ]) {
    const chunks = await collect({
      model: 'deepseek-v4.1-flash-1214',
      messages: [{ role: 'user', content: [{ type: 'text', text: 'Hi' }] }],
    }, { events: [{ error }] })
    const failure = chunks.at(-1).reason.failure
    assert.equal(typeof failure.code, 'string')
    assert.equal(typeof failure.message, 'string')
    assert.equal(failure.status, undefined)
    assert.doesNotThrow(() => JSON.stringify(failure))
    for (const value of Object.values(failure)) {
      if (typeof value === 'number') assert.ok(Number.isFinite(value), JSON.stringify(failure))
    }
  }
})
