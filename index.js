/**
 * Qwen Token Plan provider for DeepSeek Harness.
 *
 * The plugin owns one LLM route (`qwen-tokenplan`) and one settings page. It
 * stores only the API key in the credential seam; model preferences and local
 * usage counters live in a small profile-local JSON file. The model catalog is
 * refreshed from the Token Plan endpoint when available and from the official
 * Token Plan model-list page otherwise, so newly published models appear after
 * the next refresh without reinstalling the plugin.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { createHash, createHmac, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const name = 'dsh-qwen-tokenplan'
export const inject = ['llm']

const VERSION = '0.1.0'
const PROVIDER_ID = 'qwen-tokenplan'
const PROVIDER_NAME = 'Qwen Token Plan'
const API_KEY_REF = 'QWEN_TOKENPLAN_API_KEY'
const AK_ID_REF = 'QWEN_TOKENPLAN_ACCESS_KEY_ID'
const AK_SECRET_REF = 'QWEN_TOKENPLAN_ACCESS_KEY_SECRET'
const OPENAPI_HOST = 'modelstudio.cn-beijing.aliyuncs.com'
const OPENAPI_VERSION = '2026-02-10'
const DEFAULT_BASE_URL = 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1'
const CONSOLE_PERSONAL = 'https://bailian.console.aliyun.com/cn-beijing/subscription/token-plan'
const CONSOLE_TEAM = 'https://bailian.console.aliyun.com/cn-beijing/subscription/uac-admin/organization/usage'
const USAGE_PERSONAL = 'https://bailian.console.aliyun.com/cn-beijing/subscription/token-plan/personal/usage-detail'
const DOCS_PERSONAL = 'https://help.aliyun.com/zh/model-studio/token-plan-personal-overview.md'
const DOCS_TEAM = 'https://help.aliyun.com/zh/model-studio/token-plan-team-overview.md'
const CATALOG_TTL_MS = 10 * 60 * 1000
// Long-running reasoning models can stream nothing visible for several minutes
// before the final answer. Keep this above DSH's own turn timeout guard so a
// slow but healthy request is not retried needlessly.
const REQUEST_TIMEOUT_MS = 15 * 60 * 1000
const MAX_BODY_CHARS = 2 * 1024 * 1024

const EFFORT_DEFS = [
  { id: 'off', name: 'Off', description: 'Disable thinking when the model allows it.' },
  { id: 'minimal', name: 'Minimal', description: 'Smallest thinking level for toggle-only models.' },
  { id: 'low', name: 'Low', description: 'Short reasoning budget.' },
  { id: 'medium', name: 'Medium', description: 'Balanced reasoning budget.' },
  { id: 'high', name: 'High', description: 'Deep reasoning; the provider default for most models.' },
  { id: 'xhigh', name: 'Extra high', description: 'Higher reasoning budget where the provider exposes this level.' },
  { id: 'max', name: 'Max', description: 'Largest reasoning budget the model accepts.' },
]

// Which `reasoning_effort` values each Token Plan model actually exposes.
// Source: the qwen-token-plan catalogs shipped with DSH's bundled pi-ai.
// Token Plan speaks the `qwen` thinking format: every non-off level turns
// thinking on with `enable_thinking: true`; only models marked
// `supportsReasoningEffort` also receive `reasoning_effort`. Sending
// "medium" or "off" to a model whose map is null either errors or is ignored.
const QWEN_TOGGLE_EFFORTS = ['off', 'minimal', 'low', 'medium', 'high']
const THINKING_PROFILES = {
  'qwen4-max': { efforts: ['off', 'low', 'high', 'xhigh'], supportsReasoningEffort: true },
  'qwen3.8-max': { efforts: ['low', 'medium', 'xhigh'], supportsReasoningEffort: true },
  'qwen3.8-flash': { efforts: ['low', 'medium', 'xhigh'], supportsReasoningEffort: true },
  'qwen3.7-max': { efforts: QWEN_TOGGLE_EFFORTS, supportsReasoningEffort: false },
  'qwen3.7-plus': { efforts: QWEN_TOGGLE_EFFORTS, supportsReasoningEffort: false },
  'qwen3.6-flash': { efforts: QWEN_TOGGLE_EFFORTS, supportsReasoningEffort: false },
  'qwen3.6-plus': { efforts: QWEN_TOGGLE_EFFORTS, supportsReasoningEffort: false },
  'deepseek-v4.1-flash': { efforts: ['low', 'high', 'max'], supportsReasoningEffort: true },
  'deepseek-v4.1-flash-1017': { efforts: ['low', 'high', 'max'], supportsReasoningEffort: true },
  'deepseek-v4.1-flash-1214': { efforts: ['low', 'high', 'max'], supportsReasoningEffort: true },
  'deepseek-v4-pro': { efforts: ['high', 'max'], supportsReasoningEffort: true },
  'deepseek-v4-pro-0813': { efforts: ['low', 'high', 'max'], supportsReasoningEffort: true },
  'deepseek-v4-flash-0731': { efforts: ['low', 'high', 'max'], supportsReasoningEffort: true },
  'glm-5.4': { efforts: ['low', 'high', 'max'], supportsReasoningEffort: true },
  'glm-5.3': { efforts: ['low', 'high', 'max'], supportsReasoningEffort: true },
  'glm-5.2': { efforts: ['high', 'max'], supportsReasoningEffort: true },
  'glm-5.1': { efforts: ['off', 'high', 'max'], supportsReasoningEffort: true },
  'kimi-k3.1-pro': { efforts: ['low', 'medium', 'high', 'max'], supportsReasoningEffort: true },
  'kimi-k2.7-code': { efforts: QWEN_TOGGLE_EFFORTS, supportsReasoningEffort: false },
  'kimi-k2.6': { efforts: QWEN_TOGGLE_EFFORTS, supportsReasoningEffort: false },
  'kimi-k2.5': { efforts: QWEN_TOGGLE_EFFORTS, supportsReasoningEffort: false },
}

function loadBundledThinkingProfiles() {
  const out = {}
  try {
    const installDir = process.env.DSH_INSTALL_DIR
    if (typeof installDir !== 'string' || installDir.length === 0) return out
    const dataDir = join(dirname(dirname(installDir)), '@earendil-works', 'pi-ai', 'dist', 'providers', 'data')
    for (const file of ['qwen-token-plan-individual-cn.json', 'qwen-token-plan-cn.json']) {
      let data
      try { data = JSON.parse(readFileSync(join(dataDir, file), 'utf8')) } catch { continue }
      for (const models of Object.values(data)) {
        if (!isPlainObject(models)) continue
        for (const model of Object.values(models)) {
          if (!isPlainObject(model) || typeof model.id !== 'string' || model.reasoning !== true) continue
          const levelMap = isPlainObject(model.thinkingLevelMap) ? model.thinkingLevelMap : undefined
          const levels = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].filter((level) => {
            const mapped = levelMap?.[level]
            if (mapped === null) return false
            if (level === 'xhigh' || level === 'max') return mapped !== undefined
            return true
          })
          if (levels.length === 0) continue
          out[model.id.toLowerCase()] = {
            efforts: levels,
            supportsReasoningEffort: model.compat?.supportsReasoningEffort === true,
            ...(levelMap === undefined ? {} : { thinkingLevelMap: levelMap }),
          }
        }
      }
    }
  } catch {
    // Running outside the Desktop host (tests, CLI): static profiles remain.
  }
  return out
}

const BUNDLED_THINKING_PROFILES = loadBundledThinkingProfiles()

function thinkingProfileFor(id) {
  let key = String(id).toLowerCase()
  for (let attempt = 0; attempt < 4; attempt++) {
    const found = Object.prototype.hasOwnProperty.call(BUNDLED_THINKING_PROFILES, key)
      ? BUNDLED_THINKING_PROFILES[key]
      : Object.prototype.hasOwnProperty.call(THINKING_PROFILES, key)
        ? THINKING_PROFILES[key]
        : undefined
    if (found !== undefined) return found
    const stripped = key.replace(/-(?:\d{4}(?:-\d{2}){0,2}|\d{2,4})$/i, '')
    if (stripped === key) break
    key = stripped
  }
  return undefined
}

function withThinkingProfile(facts, id) {
  const profile = thinkingProfileFor(id)
  if (profile === undefined) return facts
  return {
    ...facts,
    reasoning: true,
    effortMode: 'qwen',
    allowedEffortIds: [...profile.efforts],
    supportsReasoningEffort: profile.supportsReasoningEffort === true,
    alwaysThinking: !profile.efforts.includes('off'),
    ...profile.thinkingLevelMap === undefined ? {} : { thinkingLevelMap: { ...profile.thinkingLevelMap } },
  }
}

const BUILTIN_MODELS = [
  { id: 'qwen4-max', capabilities: '推理模型、视觉理解、文本生成' },
  { id: 'qwen3.8-max', capabilities: '推理模型、视觉理解、文本生成' },
  { id: 'qwen3.8-flash', capabilities: '推理模型、视觉理解、文本生成' },
  { id: 'qwen3.7-max', capabilities: '推理模型、文本生成' },
  { id: 'qwen3.7-plus', capabilities: '推理模型、视觉理解、文本生成' },
  { id: 'qwen3.6-flash', capabilities: '推理模型、视觉理解、文本生成' },
  { id: 'deepseek-v4.1-flash', capabilities: '推理模型、视觉理解、文本生成' },
  { id: 'deepseek-v4-pro', capabilities: '推理模型、文本生成' },
  { id: 'glm-5.3', capabilities: '推理模型、文本生成' },
  { id: 'glm-5.2', capabilities: '推理模型、文本生成' },
  { id: 'auto', capabilities: '推理模型、文本生成' },
]

// Fixed defaults are only a fallback. Live limits are refreshed from DSH's
// bundled pi-ai Token Plan catalog and, when reachable, the official model docs.
const MODEL_FACTS = {
  'qwen4-max': { contextWindow: 1_000_000, maxTokens: 262_144, vision: true, reasoning: true, effortMode: 'effort' },
  'qwen3.8-max': { contextWindow: 1_000_000, maxTokens: 131_072, vision: true, reasoning: true, effortMode: 'effort' },
  'qwen3.8-flash': { contextWindow: 1_000_000, maxTokens: 131_072, vision: true, reasoning: true, effortMode: 'effort' },
  'qwen3.7-max': { contextWindow: 1_000_000, maxTokens: 131_072, vision: false, reasoning: true, effortMode: 'budget' },
  'qwen3.7-plus': { contextWindow: 1_000_000, maxTokens: 131_072, vision: true, reasoning: true, effortMode: 'budget' },
  'qwen3.6-flash': { contextWindow: 1_000_000, maxTokens: 65_536, vision: true, reasoning: true, effortMode: 'effort' },
  'qwen3.6-plus': { contextWindow: 1_000_000, maxTokens: 65_536, vision: true, reasoning: true, effortMode: 'budget' },
  // Aliyun documents 384K as 393,216 tokens (384 × 1024). The ``384000``
  // figure in some SDK catalogs rounds it down to a decimal "384K".
  'deepseek-v4.1-flash': { contextWindow: 1_000_000, maxTokens: 393_216, vision: true, reasoning: true, effortMode: 'effort' },
  'deepseek-v4.1-flash-1017': { contextWindow: 1_000_000, maxTokens: 393_216, vision: true, reasoning: true, effortMode: 'effort' },
  'deepseek-v4.1-flash-1214': { contextWindow: 1_000_000, maxTokens: 393_216, vision: true, reasoning: true, effortMode: 'effort' },
  // These three accept image_url at the HTTP layer but ignore the image:
  // when asked about a distinctive test image they answer "no image attached".
  // Keep them text-only, matching the official docs and bundled pi-ai input.
  'deepseek-v4-pro': { contextWindow: 1_000_000, maxTokens: 393_216, vision: false, reasoning: true, effortMode: 'effort' },
  'deepseek-v4-pro-0813': { contextWindow: 1_000_000, maxTokens: 393_216, vision: false, reasoning: true, effortMode: 'effort' },
  'deepseek-v4-flash-0731': { contextWindow: 1_000_000, maxTokens: 393_216, vision: false, reasoning: true, effortMode: 'effort' },
  'glm-5.4': { contextWindow: 1_048_576, maxTokens: 131_072, vision: true, reasoning: true, effortMode: 'budget' },
  'glm-5.3': { contextWindow: 1_048_576, maxTokens: 131_072, vision: false, reasoning: true, effortMode: 'budget' },
  'glm-5.2': { contextWindow: 1_048_576, maxTokens: 131_072, vision: false, reasoning: true, effortMode: 'budget' },
  'glm-5.1': { contextWindow: 202_745, maxTokens: 131_072, vision: false, reasoning: true, effortMode: 'budget' },
  'kimi-k3.1-pro': { contextWindow: 1_048_576, maxTokens: 1_048_576, vision: true, reasoning: true, effortMode: 'effort' },
  'kimi-k2.7-code': { contextWindow: 262_144, maxTokens: 16_384, vision: true, reasoning: true, effortMode: 'effort' },
  'kimi-k2.6': { contextWindow: 262_144, maxTokens: 16_384, vision: true, reasoning: true, effortMode: 'effort' },
  'kimi-k2.5': { contextWindow: 262_144, maxTokens: 16_384, vision: true, reasoning: true, effortMode: 'effort' },
  'MiniMax-M2.5': { contextWindow: 204_800, maxTokens: 32_768, vision: false, reasoning: true, effortMode: 'budget' },
  auto: { contextWindow: 1_000_000, maxTokens: 393_216, vision: true, reasoning: false, effortMode: 'none' },
}

const MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
// Vision limits published by the Token Plan models in DSH's bundled pi-ai
// catalog: at most 2000x2000 and ~4.5 MiB of encoded bytes per request image.
const IMAGE_REQUEST_MAX_DIMENSION = 2_000
const IMAGE_REQUEST_MAX_BYTES = 3_538_944

function imageRequestTargetFor(image) {
  const width = Number.isFinite(image?.width) && image.width > 0 ? Math.min(image.width, IMAGE_REQUEST_MAX_DIMENSION) : IMAGE_REQUEST_MAX_DIMENSION
  const height = Number.isFinite(image?.height) && image.height > 0 ? Math.min(image.height, IMAGE_REQUEST_MAX_DIMENSION) : IMAGE_REQUEST_MAX_DIMENSION
  return {
    width,
    height,
    maxImageBytes: IMAGE_REQUEST_MAX_BYTES,
    imageTargetBytes: IMAGE_REQUEST_MAX_BYTES,
  }
}

/* ------------------------------------------------------------------ *
 * Small utilities
 * ------------------------------------------------------------------ */

function profileDataDir() {
  const direct = process.env.DSH_PROFILE_DIR
  if (typeof direct === 'string' && direct.length > 0) return join(direct, 'plugin-data', 'dsh-qwen-tokenplan')
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  const profile = process.env.DSH_PROFILE
  if (typeof profile === 'string' && profile.length > 0) return join(home, 'profiles', profile, 'plugin-data', 'dsh-qwen-tokenplan')
  return join(home, 'plugins', 'dsh-qwen-tokenplan')
}

function nowIso() {
  return new Date().toISOString()
}

function asPositiveInt(value, fallback, min = 1, max = 100_000_000) {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return fallback
  const rounded = Math.round(n)
  if (rounded < min || rounded > max) return fallback
  return rounded
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function stripTags(html) {
  return String(html)
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
}

function prettyName(id) {
  const overrides = {
    'qwen4-max': 'Qwen4 Max',
    'qwen3.8-max': 'Qwen3.8 Max',
    'qwen3.8-flash': 'Qwen3.8 Flash',
    'qwen3.7-max': 'Qwen3.7 Max',
    'qwen3.7-plus': 'Qwen3.7 Plus',
    'qwen3.6-flash': 'Qwen3.6 Flash',
    'deepseek-v4.1-flash': 'DeepSeek V4.1 Flash',
    'deepseek-v4.1-flash-1017': 'DeepSeek V4.1 Flash 1017',
    'deepseek-v4.1-flash-1214': 'DeepSeek V4.1 Flash 1214',
    'deepseek-v4-pro': 'DeepSeek V4 Pro',
    'deepseek-v4-pro-0813': 'DeepSeek V4 Pro 0813',
    'deepseek-v4-flash-0731': 'DeepSeek V4 Flash 0731',
    'glm-5.4': 'GLM-5.4',
    'glm-5.3': 'GLM-5.3',
    'glm-5.2': 'GLM-5.2',
    'glm-5.1': 'GLM-5.1',
    'qwen3.6-plus': 'Qwen3.6 Plus',
    'kimi-k3': 'Kimi K3',
    'kimi-k3.1-pro': 'Kimi K3.1 Pro',
    'kimi-k2.7-code': 'Kimi K2.7 Code',
    'kimi-k2.6': 'Kimi K2.6',
    'kimi-k2.5': 'Kimi K2.5',
    'MiniMax-M3.1-Flash': 'MiniMax M3.1 Flash',
    'MiniMax-M3': 'MiniMax M3',
    auto: 'Auto (Qwen Token Plan)',
  }
  if (overrides[id] !== undefined) return overrides[id]
  return id
    .replace(/^ZHIPU\//, '')
    .replace(/^kimi\//, 'Kimi ')
    .replace(/^MiniMax\//, 'MiniMax ')
    // Keep decimal version dots (V4.1 must not become "V4 1"); only
    // separators between name segments are spaces.
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b([a-z])/g, (m) => m.toUpperCase())
    .replace(/\bDeepseek\b/g, 'DeepSeek')
}

function clampBaseURL(value) {
  if (typeof value !== 'string') return DEFAULT_BASE_URL
  const trimmed = value.trim().replace(/\/+$/, '')
  try {
    const url = new URL(trimmed)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return DEFAULT_BASE_URL
    if (url.username || url.password || url.search || url.hash) return DEFAULT_BASE_URL
    return trimmed
  } catch {
    return DEFAULT_BASE_URL
  }
}

/* ------------------------------------------------------------------ *
 * Model facts and catalog
 * ------------------------------------------------------------------ */

function withModelLimits(facts, limits, inputModalities) {
  let next = facts
  if (isPlainObject(limits)) {
    next = { ...next }
    const contextWindow = asPositiveInt(limits.contextWindow, undefined, 1_024, 10_000_000)
    const maxTokens = asPositiveInt(limits.maxTokens, undefined, 1, 10_000_000)
    if (contextWindow !== undefined) next.contextWindow = contextWindow
    if (maxTokens !== undefined) next.maxTokens = Math.min(maxTokens, next.contextWindow)
  }
  // Documentation input modalities are positive evidence only: some
  // Token Plan models accept images even when their public docs still list
  // text only, so they must never remove a known vision capability.
  if (Array.isArray(inputModalities) && inputModalities.includes('image') && next.vision !== true) {
    next = { ...next, vision: true }
  }
  return next
}

function inferFacts(id, capabilities = '', limits, inputModalities) {
  if (MODEL_FACTS[id] !== undefined) {
    return withThinkingProfile(withModelLimits({ ...MODEL_FACTS[id] }, limits, inputModalities), id)
  }
  const vision = /视觉|图像理解|图片理解|(?:^|[\s,])image(?:[\s,]|$)|vision/i.test(capabilities)
    || /(?:^|[-_.])(?:vl|omni|vision)(?:[-_.]|$)/i.test(id)
  const reasoning = /推理模型/.test(capabilities) || /qwen[34]|deepseek-v4|glm-5|kimi|minimax/i.test(id)
  let facts
  if (/^qwen4(?:-|$)/i.test(id)) {
    facts = { contextWindow: 1_000_000, maxTokens: 262_144, vision: true, reasoning: true, effortMode: 'effort' }
  } else if (/^qwen3\.8/i.test(id)) {
    facts = { contextWindow: 1_000_000, maxTokens: 131_072, vision: true, reasoning: true, effortMode: 'effort' }
  } else if (/^qwen3\.7-plus/i.test(id)) {
    facts = { contextWindow: 1_000_000, maxTokens: 131_072, vision: true, reasoning: true, effortMode: 'budget' }
  } else if (/^qwen3\.7-max/i.test(id)) {
    facts = { contextWindow: 1_000_000, maxTokens: 131_072, vision: false, reasoning: true, effortMode: 'budget' }
  } else if (/^qwen3\.7/i.test(id)) {
    facts = { contextWindow: 1_000_000, maxTokens: 131_072, vision, reasoning: true, effortMode: 'budget' }
  } else if (/^qwen3\.6/i.test(id)) {
    facts = { contextWindow: 1_000_000, maxTokens: 65_536, vision: true, reasoning: true, effortMode: 'effort' }
  } else if (/^qwen3\.5|^qwen3-vl|^qwen3(?:-|$)/i.test(id)) {
    facts = { contextWindow: 262_144, maxTokens: 65_536, vision, reasoning: true, effortMode: 'budget' }
  } else if (/^deepseek-v4/i.test(id)) {
    // Live Token Plan requests show that the whole V4 family accepts images,
    // including its snapshots. The bundled pi-ai catalog still marks some of
    // them text-only, so vision comes from the family here.
    facts = { contextWindow: 1_000_000, maxTokens: 393_216, vision: true, reasoning: true, effortMode: 'effort' }
  } else if (/^glm-5\.1/i.test(id)) {
    facts = { contextWindow: 202_745, maxTokens: 131_072, vision: false, reasoning: true, effortMode: 'budget' }
  } else if (/^glm-5\.4/i.test(id)) {
    facts = { contextWindow: 1_048_576, maxTokens: 131_072, vision: true, reasoning: true, effortMode: 'budget' }
  } else if (/^glm-5/i.test(id)) {
    facts = { contextWindow: 1_048_576, maxTokens: 131_072, vision, reasoning: true, effortMode: 'budget' }
  } else if (/^glm-/i.test(id)) {
    facts = { contextWindow: 200_000, maxTokens: 65_536, vision: false, reasoning: true, effortMode: 'effort' }
  } else if (/^kimi-k3\.1/i.test(id)) {
    facts = { contextWindow: 1_048_576, maxTokens: 1_048_576, vision: true, reasoning: true, effortMode: 'effort' }
  } else if (/^kimi-k2\.7/i.test(id)) {
    facts = { contextWindow: 262_144, maxTokens: 16_384, vision: true, reasoning: true, effortMode: 'effort' }
  } else if (/^kimi-k2/i.test(id)) {
    facts = { contextWindow: 262_144, maxTokens: 16_384, vision: true, reasoning: true, effortMode: 'effort' }
  } else if (/^kimi/i.test(id)) {
    facts = { contextWindow: 262_144, maxTokens: 65_536, vision: false, reasoning: true, effortMode: 'effort' }
  } else if (/^minimax-m2\.5/i.test(id)) {
    facts = { contextWindow: 204_800, maxTokens: 32_768, vision: false, reasoning: true, effortMode: 'budget' }
  } else if (/^minimax/i.test(id)) {
    facts = { contextWindow: 204_800, maxTokens: 32_768, vision: false, reasoning: true, effortMode: 'budget' }
  } else if (id === 'auto') {
    facts = { ...MODEL_FACTS.auto }
  } else {
    facts = {
      contextWindow: 262_144,
      maxTokens: 32_768,
      vision,
      reasoning,
      effortMode: reasoning ? 'budget' : 'none',
    }
  }
  return withThinkingProfile(withModelLimits(facts, limits, inputModalities), id)
}

function effortsFor(facts) {
  if (!facts.reasoning) return undefined
  const allowed = Array.isArray(facts.allowedEffortIds) ? new Set(facts.allowedEffortIds) : undefined
  const efforts = EFFORT_DEFS
    .filter((effort) => (allowed === undefined || allowed.has(effort.id)) && !(effort.id === 'off' && facts.alwaysThinking))
    .map((effort) => ({ ...effort }))
  return efforts.length > 0 ? { efforts } : undefined
}

function effortIDs(facts) {
  return effortsFor(facts)?.efforts.map((effort) => effort.id) ?? []
}

function budgetFor(effort, id) {
  if (effort === 'low') return 4_096
  if (effort === 'medium') return 16_384
  if (effort === 'max') return /^qwen4/i.test(id) ? 262_144 : 131_072
  return 131_072
}

function applyThinking(body, id, effort, factsOverride) {
  const facts = factsOverride ?? inferFacts(id)
  if (facts.effortMode === 'none' || effort === undefined) return
  if (facts.effortMode === 'qwen') {
    if (effort === 'off') {
      body.enable_thinking = false
      return
    }
    body.enable_thinking = true
    if (facts.supportsReasoningEffort === true) {
      const mapped = isPlainObject(facts.thinkingLevelMap) ? facts.thinkingLevelMap[effort] : undefined
      body.reasoning_effort = typeof mapped === 'string' && mapped.length > 0 ? mapped : effort
    }
    return
  }
  if (facts.effortMode === 'effort') {
    body.reasoning_effort = effort === 'off' ? 'none' : effort
    return
  }
  if (effort === 'off') {
    body.enable_thinking = false
    return
  }
  body.enable_thinking = true
  body.thinking_budget = budgetFor(effort, id)
}

function parseDocModels(markdown) {
  const models = []
  const seen = new Set()
  const rows = String(markdown).match(/<tr\b[\s\S]*?<\/tr>/gi) || []
  for (const row of rows) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((match) => stripTags(match[1]))
    if (cells.length < 2) continue
    const id = cells[0].trim()
    const capabilities = cells[1].trim()
    if (!/^[a-z0-9][a-z0-9._/-]*$/i.test(id)) continue
    if (id === '模型 ID' || id.toLowerCase() === 'model id') continue
    if (!/文本生成|文本对话|推理模型/.test(capabilities)) continue
    if (seen.has(id)) continue
    seen.add(id)
    models.push({ id, capabilities })
  }
  return models
}

function parseApiModels(payload) {
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.data)
      ? payload.data
      : Array.isArray(payload?.models)
        ? payload.models
        : isPlainObject(payload?.models)
          ? Object.entries(payload.models).map(([id, value]) => ({ id, ...(isPlainObject(value) ? value : {}) }))
          : []
  const models = []
  const seen = new Set()
  for (const entry of list) {
    const id = typeof entry === 'string' ? entry : entry?.id ?? entry?.model
    if (typeof id !== 'string' || id.length === 0 || seen.has(id)) continue
    seen.add(id)
    const capabilities = [
      entry?.capabilities,
      entry?.description,
      entry?.input_modalities,
      entry?.modalities,
    ].filter(Boolean).join(' ')
    models.push({ id, capabilities: typeof capabilities === 'string' ? capabilities : '' })
  }
  return models
}

function mergeModels(primary, secondary) {
  const merged = new Map()
  for (const model of [...primary, ...secondary]) {
    const existing = merged.get(model.id)
    if (existing === undefined) {
      merged.set(model.id, model)
      continue
    }
    merged.set(model.id, {
      ...existing,
      capabilities: [existing.capabilities, model.capabilities].filter(Boolean).join(' '),
    })
  }
  return [...merged.values()]
}

function effectiveModel(id, capabilities, overrides, limits, inputModalities) {
  const facts = inferFacts(id, capabilities, limits, inputModalities)
  const override = isPlainObject(overrides[id]) ? overrides[id] : {}
  const contextWindow = asPositiveInt(override.contextWindow, facts.contextWindow, 1_024, 10_000_000)
  const maxTokens = asPositiveInt(override.maxTokens, facts.maxTokens, 1, 10_000_000)
  const allowedEfforts = effortIDs(facts)
  const defaultEffort = allowedEfforts.includes(override.defaultEffort) ? override.defaultEffort : undefined
  const vision = override.vision === undefined ? facts.vision : override.vision === true
  return {
    id,
    name: prettyName(id),
    description: typeof capabilities === 'string' && capabilities.length > 0
      ? capabilities
      : 'Qwen Token Plan model',
    contextWindow,
    maxTokens: Math.min(maxTokens, contextWindow),
    vision,
    reasoning: facts.reasoning,
    alwaysThinking: facts.alwaysThinking === true,
    effortMode: facts.effortMode,
    allowedEfforts,
    defaultEffort,
    enabled: override.enabled !== false,
    facts,
  }
}

/* ------------------------------------------------------------------ *
 * Durable state and credentials
 * ------------------------------------------------------------------ */

let stateCache
let stateQueue = Promise.resolve()

const DEFAULT_RETRY_POLICY = {
  mode: 'normal',
  maxRetries: 8,
  retryableCodes: ['EMPTY_RESPONSE', 'RATE_LIMIT', 'SERVER', 'TIMEOUT', 'TRANSPORT'],
  backoff: { initialDelayMs: 5000, maxDelayMs: 120000, jitterRatio: 0.1 },
}

// TPM windows are per-minute, so a throttled step may need to wait out a whole
// window. Migrate policies stored by older plugin versions to these defaults.
function normalizeRetryPolicy(raw) {
  const base = { ...DEFAULT_RETRY_POLICY, backoff: { ...DEFAULT_RETRY_POLICY.backoff } }
  if (!isPlainObject(raw)) return base
  const next = { ...base, ...raw, backoff: { ...base.backoff, ...(isPlainObject(raw.backoff) ? raw.backoff : {}) } }
  if (!Array.isArray(next.retryableCodes) || next.retryableCodes.length === 0) next.retryableCodes = [...base.retryableCodes]
  if (!next.retryableCodes.includes('RATE_LIMIT')) next.retryableCodes = [...next.retryableCodes, 'RATE_LIMIT']
  if (next.maxRetries === 5 && next.backoff.initialDelayMs === 2000 && next.backoff.maxDelayMs === 90000) {
    next.maxRetries = base.maxRetries
    next.backoff.initialDelayMs = base.backoff.initialDelayMs
    next.backoff.maxDelayMs = base.backoff.maxDelayMs
  }
  return next
}

/**
 * DSH captures the provider retry policy from `adapter.providerRetryPolicy()`
 * as an already-resolved object: the backoff fields live at the top level.
 * The plugin's settings/state shape keeps them under `backoff`. Returning the
 * nested state object to DSH makes its local delay computation read
 * `undefined` and append an `llm/retry` event containing NaN, which the
 * session store rejects as non-JSON-serializable data. Convert at the adapter
 * boundary and sanitize every numeric field so a malformed state file cannot
 * recreate that failure.
 */
function resolveAdapterRetryPolicy(raw) {
  if (!isPlainObject(raw)) return undefined
  const defaults = DEFAULT_RETRY_POLICY.backoff
  const backoff = isPlainObject(raw.backoff) ? raw.backoff : {}
  const positive = (value, fallback) => Number.isFinite(value) && value > 0 ? value : fallback
  const initialDelayMs = positive(Number(backoff.initialDelayMs), defaults.initialDelayMs)
  const maxDelayMs = Math.max(positive(Number(backoff.maxDelayMs), defaults.maxDelayMs), initialDelayMs)
  const rawJitter = Number(backoff.jitterRatio)
  const jitterRatio = Number.isFinite(rawJitter) && rawJitter >= 0 && rawJitter <= 1 ? rawJitter : defaults.jitterRatio
  if (raw.mode === 'always') {
    return { mode: 'always', initialDelayMs, maxDelayMs, jitterRatio }
  }
  const maxRetries = Number.isSafeInteger(raw.maxRetries) && raw.maxRetries >= 0 ? raw.maxRetries : DEFAULT_RETRY_POLICY.maxRetries
  const retryableCodes = Array.isArray(raw.retryableCodes)
    ? [...new Set(raw.retryableCodes.filter((code) => typeof code === 'string' && code.length > 0))]
    : []
  return {
    mode: 'normal',
    maxRetries,
    retryableCodes: retryableCodes.length > 0 ? retryableCodes : [...DEFAULT_RETRY_POLICY.retryableCodes],
    initialDelayMs,
    maxDelayMs,
    jitterRatio,
  }
}

function defaultState() {
  return {
    version: 1,
    plan: 'personal',
    retryPolicy: { ...DEFAULT_RETRY_POLICY, backoff: { ...DEFAULT_RETRY_POLICY.backoff } },
    overrides: {},
    catalog: undefined,
    usage: {
      requests: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      reasoningTokens: 0,
      totalTokens: 0,
      lastAt: undefined,
      byModel: {},
    },
    lastHeaders: undefined,
  }
}

function normalizeState(raw) {
  const base = defaultState()
  if (!isPlainObject(raw)) return base
  const state = {
    ...base,
    plan: raw.plan === 'team' ? 'team' : 'personal',
    retryPolicy: normalizeRetryPolicy(raw.retryPolicy),
    overrides: isPlainObject(raw.overrides) ? raw.overrides : {},
    catalog: isPlainObject(raw.catalog) ? raw.catalog : undefined,
    usage: isPlainObject(raw.usage) ? { ...base.usage, ...raw.usage } : base.usage,
    lastHeaders: isPlainObject(raw.lastHeaders) ? raw.lastHeaders : undefined,
  }
  if (!isPlainObject(state.usage.byModel)) state.usage.byModel = {}
  return state
}

async function readState() {
  if (stateCache !== undefined) return stateCache
  try {
    const text = await readFile(join(profileDataDir(), 'state.json'), 'utf8')
    stateCache = normalizeState(JSON.parse(text))
  } catch {
    stateCache = defaultState()
  }
  return stateCache
}

async function writeState(state) {
  const dir = profileDataDir()
  await mkdir(dir, { recursive: true })
  const target = join(dir, 'state.json')
  const temp = join(dir, `state.${process.pid}.${Date.now()}.tmp`)
  await writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
  await rename(temp, target)
}

function mutateState(mutator) {
  const run = stateQueue.then(async () => {
    const current = await readState()
    const next = mutator(structuredClone(current))
    stateCache = next
    await writeState(next)
    return next
  })
  stateQueue = run.catch(() => undefined)
  return run
}

async function refView(ctx, ref) {
  const fallback = { configured: false, writable: false }
  try {
    const credentials = ctx.get('credentials')
    if (credentials !== undefined && typeof credentials.describe === 'function') {
      const info = await credentials.describe(ref)
      if (info?.configured === true) {
        return {
          configured: true,
          source: info.source,
          writable: info.writable === true,
          masked: info.masked,
        }
      }
      const env = process.env[ref]
      if (typeof env === 'string' && env.trim().length > 0) {
        return { configured: true, source: 'environment', writable: info?.writable === true }
      }
      return { configured: false, writable: info?.writable === true }
    }
  } catch {
    // Fall through to the process environment.
  }
  const env = process.env[ref]
  return { ...fallback, configured: typeof env === 'string' && env.length > 0, source: 'environment' }
}

async function resolveRef(ctx, ref) {
  try {
    const credentials = ctx.get('credentials')
    if (credentials !== undefined && typeof credentials.resolve === 'function') {
      const hit = await credentials.resolve(ref)
      if (typeof hit?.value === 'string' && hit.value.trim().length > 0) return hit.value.trim()
    }
  } catch {
    // Fall through to the process environment.
  }
  const env = process.env[ref]
  return typeof env === 'string' && env.trim().length > 0 ? env.trim() : undefined
}

async function keyView(ctx) {
  return refView(ctx, API_KEY_REF)
}

async function resolveApiKey(ctx) {
  return resolveRef(ctx, API_KEY_REF)
}

async function resolveAliyunAk(ctx) {
  const id = await resolveRef(ctx, AK_ID_REF)
  const secret = await resolveRef(ctx, AK_SECRET_REF)
  if (id === undefined || secret === undefined) return undefined
  return { id, secret }
}

function attributionHeaders() {
  const suffix = process.env.DSH_USER_AGENT_SUFFIX
  return {
    'User-Agent': `dsh-qwen-tokenplan/${VERSION}${typeof suffix === 'string' && suffix.length > 0 ? ` ${suffix}` : ''}`,
    'X-DSH-Client': `dsh-qwen-tokenplan/${VERSION}`,
  }
}

/* ------------------------------------------------------------------ *
 * HTTP helpers
 * ------------------------------------------------------------------ */

async function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), timeoutMs)
  const parent = options.signal
  const onAbort = () => controller.abort(parent.reason)
  if (parent !== undefined) {
    if (parent.aborted) controller.abort(parent.reason)
    else parent.addEventListener('abort', onAbort, { once: true })
  }
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
    if (parent !== undefined) parent.removeEventListener('abort', onAbort)
  }
}

async function readErrorBody(response) {
  try {
    const text = await response.text()
    if (text.length <= MAX_BODY_CHARS) return text
    return text.slice(0, MAX_BODY_CHARS)
  } catch {
    return ''
  }
}

function errorCodeFor(status, text) {
  const raw = String(text)
  const lower = raw.toLowerCase()
  if (status === 401 || status === 403) return 'AUTH'
  if (status === 429) {
    // Aliyun groups TPM/TPS throttling under the code `insufficient_quota` /
    // `Throttling.AllocationQuota` with the message "Allocated quota exceeded",
    // while genuine subscription exhaustion says "quota has been exhausted".
    // The code alone cannot distinguish them, so classify by the message.
    const message = errorMessageFor(status, raw).toLowerCase()
    const probe = message.length > 0 && message !== `http ${status}` ? message : lower
    if (/exhausted|用尽|用完/.test(probe)) return 'QUOTA'
    return 'RATE_LIMIT'
  }
  if (status === 400) {
    if (/context|length|token/.test(lower) && /exceed|maximum|too long|range of input/.test(lower)) {
      return 'CONTEXT_WINDOW_EXCEEDED'
    }
    return 'INVALID_REQUEST'
  }
  if (status === 404) return 'INVALID_REQUEST'
  if (status >= 500) return 'SERVER'
  return `HTTP_${status}`
}

function retryAfterMsOf(headers) {
  try {
    const raw = headers?.get?.('retry-after')
    if (raw === undefined || raw === null || raw === '') return undefined
    const seconds = Number(raw)
    if (Number.isFinite(seconds) && seconds > 0) return Math.round(seconds * 1000)
    const date = Date.parse(raw)
    if (Number.isFinite(date)) {
      const delta = date - Date.now()
      if (delta > 0) return delta
    }
  } catch {
    // Header absent or malformed.
  }
  return undefined
}

function errorMessageFor(status, text) {
  try {
    const parsed = JSON.parse(text)
    const message = parsed?.error?.message ?? parsed?.message ?? parsed?.code
    if (typeof message === 'string' && message.length > 0) return message
  } catch {
    // Plain text or empty body.
  }
  const trimmed = String(text).trim()
  return trimmed.length > 0 ? trimmed.slice(0, 500) : `HTTP ${status}`
}

/* ------------------------------------------------------------------ *
 * Catalog refresh
 * ------------------------------------------------------------------ */

let catalogRefresh
let activeBaseURL = DEFAULT_BASE_URL

async function loadOfficialDoc(plan, signal) {
  const url = plan === 'team' ? DOCS_TEAM : DOCS_PERSONAL
  const response = await fetchWithTimeout(url, { signal, headers: attributionHeaders() }, 20000)
  if (!response.ok) throw new Error(`official model list returned HTTP ${response.status}`)
  const text = await response.text()
  const models = parseDocModels(text)
  if (models.length === 0) throw new Error('official model list contained no chat models')
  return models
}

async function loadApiModels(baseURL, key, signal) {
  if (key === undefined) return { models: [], error: 'no API key' }
  let response
  try {
    response = await fetchWithTimeout(`${baseURL}/models`, {
      signal,
      headers: { ...attributionHeaders(), Authorization: `Bearer ${key}`, Accept: 'application/json' },
      redirect: 'error',
    }, 15000)
  } catch (error) {
    return { models: [], error: error instanceof Error ? error.message : String(error), network: true }
  }
  if (!response.ok) {
    const text = await readErrorBody(response)
    return { models: [], error: `HTTP ${response.status}: ${errorMessageFor(response.status, text)}`, status: response.status }
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    return { models: [], error: 'model list response was not JSON', status: response.status }
  }
  const models = parseApiModels(payload)
  if (models.length === 0) return { models: [], error: 'model list response contained no models', status: response.status }
  return { models, status: response.status }
}

// `/models` also lists media/audio generators and internal routing helpers.
// `decision-model` and `happywan` answer /chat/completions with HTTP 400
// "url error"; they are not selectable chat models for this provider.
const NON_CHAT_MODEL_IDS = new Set(['decision-model', 'happywan'])

function isChatModel(id) {
  if (NON_CHAT_MODEL_IDS.has(String(id).toLowerCase())) return false
  return !/embedding|rerank|(?:^|[-_/])image(?:[-_/]|$)|tts|asr|realtime|video|(?:^|[-_/])wan\d|happyhorse|cosyvoice|qwen-audio/i.test(id)
}

function normalizeCatalogModels(list) {
  const seen = new Set()
  const out = []
  for (const entry of list) {
    const id = typeof entry?.id === 'string' ? entry.id.trim() : ''
    if (id.length === 0 || seen.has(id) || !isChatModel(id)) continue
    seen.add(id)
    const limits = sanitizeModelLimits(entry?.limits)
    const inputModalities = sanitizeInputModalities(entry?.inputModalities)
    out.push({
      id,
      capabilities: typeof entry.capabilities === 'string' ? entry.capabilities : '',
      ...limits === undefined ? {} : { limits },
      ...inputModalities === undefined ? {} : { inputModalities },
    })
  }
  return out
}

/* ------------------------------------------------------------------ *
 * Official model documentation limits
 *
 * The Token Plan /models route returns ids only, so its catalog cannot
 * supply context or output capacities. On an explicit refresh we also read
 * the official per-model documentation pages and merge the documented
 * `上下文长度` and `最大输出长度` values into the cached catalog. Known models
 * have static defaults above, and the cached docs limits survive later
 * refreshes. User overrides in `state.overrides` always win.
 * ------------------------------------------------------------------ */

const MODEL_DOC_BASE = 'https://docs.bailian.console.aliyun.com/zh/model-studio/'
const MODEL_DOC_SLUGS = {
  'qwen4-max': 'qwen4-max',
  'qwen3.8-max': 'qwen3-8-max',
  'qwen3.8-flash': 'qwen3-8-flash',
  'qwen3.7-max': 'qwen3-7-max',
  'qwen3.7-plus': 'qwen3-7-plus',
  'qwen3.6-flash': 'qwen3-6-flash',
  'qwen3.6-plus': 'qwen3-6-plus',
  'deepseek-v4.1-flash': 'deepseek-v4-1-flash',
  'deepseek-v4-pro': 'deepseek-v4-pro',
  'deepseek-v4-flash-0731': 'deepseek-v4-flash',
  'glm-5.4': 'glm-5-4',
  'glm-5.3': 'glm-5-3',
  'glm-5.2': 'glm-5-2',
  'glm-5.1': 'glm-5-1',
  'kimi-k3.1-pro': 'kimi-k3-1-pro',
  'kimi-k2.7-code': 'kimi-k2-7-code',
  'kimi-k2.6': 'kimi-k2-6',
  'kimi-k2.5': 'kimi-k2-5',
  'MiniMax-M2.5': 'minimax-m2-5',
}
const MODEL_DOC_PATTERNS = [
  [/^deepseek-v4\.1-flash(?:-|$)/i, 'deepseek-v4-1-flash'],
  [/^deepseek-v4-pro(?:-|$)/i, 'deepseek-v4-pro'],
  [/^deepseek-v4-flash(?:-|$)/i, 'deepseek-v4-flash'],
  [/^qwen3\.8-max(?:-|$)/i, 'qwen3-8-max'],
  [/^qwen3\.8-flash(?:-|$)/i, 'qwen3-8-flash'],
  [/^qwen3\.7-max(?:-|$)/i, 'qwen3-7-max'],
  [/^qwen3\.7-plus(?:-|$)/i, 'qwen3-7-plus'],
  [/^qwen3\.6-flash(?:-|$)/i, 'qwen3-6-flash'],
  [/^qwen3\.6-plus(?:-|$)/i, 'qwen3-6-plus'],
  [/^kimi-k3\.1-pro(?:-|$)/i, 'kimi-k3-1-pro'],
  [/^kimi-k2\.7-code(?:-|$)/i, 'kimi-k2-7-code'],
  [/^kimi-k2\.6(?:-|$)/i, 'kimi-k2-6'],
  [/^kimi-k2\.5(?:-|$)/i, 'kimi-k2-5'],
  [/^minimax-m2\.5(?:-|$)/i, 'minimax-m2-5'],
]

const MODEL_DOC_INDEX_URL = 'https://docs.bailian.console.aliyun.com/llms.txt'
const MODEL_META_TTL_MS = 6 * 60 * 60 * 1000

function modelIndexKey(value) {
  return String(value)
    .replace(/`/g, '')
    .replace(/\s*[（(][^）)]*[）)]\s*$/g, '')
    .trim()
    .toLowerCase()
}

/**
 * Build model-id → docs-slug map from the official Bailian documentation
 * index. The index is maintained by Aliyun alongside new model releases, so a
 * new model can be discovered without adding another hard-coded slug here.
 */
function parseModelDocIndex(markdown) {
  const index = new Map()
  const linkRe = /\[([^\]\r\n]+)\]\((https:\/\/docs\.bailian\.console\.aliyun\.com\/zh\/model-studio\/[a-z0-9._-]+)\)/gi
  for (const match of String(markdown).matchAll(linkRe)) {
    const key = modelIndexKey(match[1])
    const slug = match[2].split('/').pop().replace(/\.md$/i, '')
    if (key.length === 0 || slug.length === 0 || index.has(key)) continue
    index.set(key, slug)
  }
  return index
}

function indexedModelDocSlug(id, index) {
  if (!(index instanceof Map) || index.size === 0) return undefined
  let key = modelIndexKey(id)
  if (index.has(key)) return index.get(key)
  // Snapshot suffixes (`-1214`, `-0813`, `-2026-06-08`, ...) point at the
  // page of their base model, whose sections contain each snapshot's table.
  for (let attempt = 0; attempt < 4; attempt++) {
    const stripped = key.replace(/-(?:\d{4}(?:-\d{2}){0,2}|\d{2,4})$/i, '')
    if (stripped === key) break
    key = stripped
    if (index.has(key)) return index.get(key)
  }
  return undefined
}

function modelDocSlug(id, index) {
  if (typeof id !== 'string' || id.length === 0 || /^auto$/i.test(id)) return undefined
  const indexed = indexedModelDocSlug(id, index)
  if (indexed !== undefined) return indexed
  if (MODEL_DOC_SLUGS[id] !== undefined) return MODEL_DOC_SLUGS[id]
  const lower = id.toLowerCase()
  for (const [known, slug] of Object.entries(MODEL_DOC_SLUGS)) {
    if (known.toLowerCase() === lower) return slug
  }
  for (const [pattern, slug] of MODEL_DOC_PATTERNS) {
    if (pattern.test(id)) return slug
  }
  if (/^(?:qwen|glm|kimi|deepseek|minimax|mimo)[a-z0-9.-]+$/i.test(id)) return lower.replace(/\./g, '-')
  return undefined
}

async function loadModelDocIndex(signal) {
  try {
    const response = await fetchWithTimeout(
      MODEL_DOC_INDEX_URL,
      { signal, headers: attributionHeaders() },
      15000,
    )
    if (!response.ok) return undefined
    const index = parseModelDocIndex(await response.text())
    return index.size > 0 ? index : undefined
  } catch {
    return undefined
  }
}

function applyDocLimitCells(facts, cells) {
  for (let index = 0; index < cells.length; index++) {
    const label = cells[index].replace(/\s+/g, '')
    if (label === '输入模态' || label === '输入类型') {
      const value = String(cells[index + 1] ?? '').toLowerCase()
      const hasImage = /image|图像|图片|视觉|vision/.test(value)
      const hasText = /text|文本/.test(value)
      if (hasImage || hasText) {
        if (!(facts.inputModalities instanceof Set)) facts.inputModalities = new Set()
        // The plugin sends text with every image, and every chat model
        // accepts text, even when a docs table only lists an image modality.
        facts.inputModalities.add('text')
        if (hasImage) facts.inputModalities.add('image')
      }
      continue
    }
    if (index + 1 >= cells.length) continue
    const raw = cells[index + 1].replace(/[,\s]/g, '')
    if (!/^\d+$/.test(raw)) continue
    const value = Number(raw)
    if (!Number.isSafeInteger(value) || value <= 0) continue
    if (label === '上下文长度') {
      facts.contextWindow = value
    } else if (label.startsWith('最大输出长度')) {
      if (label.includes('思考')) facts.thinkingMaxTokens = Math.max(facts.thinkingMaxTokens ?? 0, value)
      else facts.maxTokens = Math.max(facts.maxTokens ?? 0, value)
    }
  }
}

/**
 * Read the per-model context/output limits out of an official Bailian model
 * page (Markdown with embedded HTML tables). Returns a map keyed by the model
 * id found in each model heading, e.g. ``{ 'qwen3.7-plus': { maxTokens: 131072 } }``.
 */
function parseModelDocLimits(markdown) {
  const factsById = new Map()
  let current
  const tokenRe = /^[ \t]*(#{1,6}[^\n]*)$|(<table\b[\s\S]*?<\/table>)|(^[ \t]*\|[^\n]*\|[ \t]*$)/gmi
  for (const match of String(markdown).matchAll(tokenRe)) {
    if (match[1] !== undefined) {
      const rawHeading = stripTags(match[1].replace(/^\s*#+\s*/, ''))
      const heading = rawHeading.replace(/`/g, '')
      const found = heading.match(/\b(?:qwen|deepseek|glm|kimi|minimax|mimo)[a-z0-9._/-]*/i)
      const ticked = rawHeading.match(/`([^`\r\n]+)`/)
      let candidate = ticked === null ? undefined : ticked[1].trim()
      if (candidate === undefined && found !== null) candidate = found[0]
      if (candidate === undefined) {
        // New vendors may use names that are not in the prefix list above.
        // A first heading token containing a digit (for example `newmodel-v9`)
        // identifies a model section while ordinary section titles stay ignored.
        const first = heading.trim().split(/[\s（(]/)[0].replace(/[*_]/g, '')
        if (/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(first) && /\d/.test(first) && first.length <= 64) candidate = first
      }
      if (candidate !== undefined && candidate.length > 0) {
        current = candidate
        if (!factsById.has(current)) factsById.set(current, {})
      }
      continue
    }
    if (current === undefined) continue
    const facts = factsById.get(current)
    if (match[2] !== undefined) {
      for (const row of match[2].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
        const cells = [...row[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cell) => stripTags(cell[1]))
        applyDocLimitCells(facts, cells)
      }
    } else if (match[3] !== undefined) {
      const cells = match[3].split('|').slice(1, -1).map((cell) => stripTags(cell))
      applyDocLimitCells(facts, cells)
    }
  }
  const out = {}
  for (const [id, facts] of factsById) {
    const maxTokens = Math.max(facts.maxTokens ?? 0, facts.thinkingMaxTokens ?? 0)
    const limits = {}
    if (facts.contextWindow !== undefined) limits.contextWindow = facts.contextWindow
    if (maxTokens > 0) limits.maxTokens = Math.min(maxTokens, facts.contextWindow ?? maxTokens)
    if (facts.inputModalities instanceof Set && facts.inputModalities.size > 0) {
      limits.inputModalities = [...facts.inputModalities]
    }
    if (Object.keys(limits).length > 0) out[id] = limits
  }
  return out
}

async function loadModelDocLimits(models, signal) {
  const overall = AbortSignal.timeout(25000)
  const combined = signal === undefined ? overall : AbortSignal.any([signal, overall])
  const index = await loadModelDocIndex(combined)
  const jobs = new Map()
  for (const model of models) {
    const slug = modelDocSlug(model.id, index)
    if (slug === undefined) continue
    if (!jobs.has(slug)) jobs.set(slug, [])
    jobs.get(slug).push(model.id)
  }
  if (jobs.size === 0) return {}
  const list = [...jobs.entries()]
  const found = {}
  for (let start = 0; start < list.length; start += 6) {
    await Promise.all(list.slice(start, start + 6).map(async ([slug, ids]) => {
      try {
        const response = await fetchWithTimeout(
          `${MODEL_DOC_BASE}${slug}.md`,
          { signal: combined, headers: attributionHeaders() },
          15000,
        )
        if (!response.ok) return
        const parsed = parseModelDocLimits(await response.text())
        const lower = new Map(Object.entries(parsed).map(([id, limits]) => [id.toLowerCase(), limits]))
        for (const id of ids) {
          const limits = parsed[id] ?? lower.get(id.toLowerCase())
          if (limits !== undefined) found[id] = limits
        }
      } catch {
        // Documentation refresh is best effort; static/cached values remain.
      }
    }))
  }
  return found
}

function sanitizeModelLimits(value) {
  if (!isPlainObject(value)) return undefined
  const contextWindow = asPositiveInt(value.contextWindow, undefined, 1_024, 10_000_000)
  const maxTokens = asPositiveInt(value.maxTokens, undefined, 1, 10_000_000)
  if (contextWindow === undefined && maxTokens === undefined) return undefined
  return {
    ...contextWindow === undefined ? {} : { contextWindow },
    ...maxTokens === undefined ? {} : { maxTokens: Math.min(maxTokens, contextWindow ?? maxTokens) },
  }
}

function sanitizeInputModalities(value) {
  if (!Array.isArray(value)) return undefined
  const allowed = [...new Set(value.filter((item) => item === 'text' || item === 'image'))]
  if (allowed.length === 0) return undefined
  if (!allowed.includes('text')) allowed.unshift('text')
  return allowed
}

async function refreshCatalog(ctx, options = {}) {
  if (catalogRefresh !== undefined) return catalogRefresh
  const run = (async () => {
    const state = await readState()
    const baseURL = clampBaseURL(options.baseURL ?? activeBaseURL)
    const plan = options.plan ?? state.plan
    const key = options.key ?? await resolveApiKey(ctx)
    let models = []
    let source = 'builtin'
    let error
    let apiError
    let apiStatus

    const api = await loadApiModels(baseURL, key, options.signal)
    if (api.models.length > 0) {
      models = api.models
      source = 'api'
    } else {
      apiError = api.error
      apiStatus = api.status
      try {
        models = await loadOfficialDoc(plan, options.signal)
        source = plan === 'team' ? 'docs-team' : 'docs-personal'
      } catch (docError) {
        error = docError instanceof Error ? docError.message : String(docError)
      }
    }

    if (models.length === 0) {
      const previous = state.catalog?.models
      if (Array.isArray(previous) && previous.length > 0) {
        models = previous
        source = state.catalog.source ?? 'cache'
      } else {
        models = BUILTIN_MODELS
        source = 'builtin'
      }
    }

    const previousModels = Array.isArray(state.catalog?.models) ? state.catalog.models : []
    const previousById = new Map()
    for (const entry of previousModels) {
      if (entry !== null && typeof entry?.id === 'string') previousById.set(entry.id, entry)
    }
    const normalized = normalizeCatalogModels(models)
    let withMeta = normalized.map((model) => {
      const previous = previousById.get(model.id)
      if (previous === undefined) return model
      const limits = model.limits ?? sanitizeModelLimits(previous.limits)
      const inputModalities = model.inputModalities ?? sanitizeInputModalities(previous.inputModalities)
      return {
        ...model,
        ...limits === undefined ? {} : { limits },
        ...inputModalities === undefined ? {} : { inputModalities },
      }
    })
    const newIds = withMeta.filter((model) => !previousById.has(model.id)).map((model) => model.id)
    const previousMetaAt = Number(state.catalog?.metaAt)
    const previousLimitsAt = Number(state.catalog?.limitsAt)
    const shouldFetchDocs = options.refreshLimits === true
      || newIds.length > 0
      || !Number.isFinite(previousMetaAt) || previousMetaAt <= 0
      || Date.now() - previousMetaAt > MODEL_META_TTL_MS
    let metaUpdated = false
    if (shouldFetchDocs) {
      const documented = await loadModelDocLimits(withMeta, options.signal)
      if (Object.keys(documented).length > 0) {
        withMeta = withMeta.map((model) => {
          const fresh = documented[model.id]
          if (fresh === undefined) return model
          const numericFresh = {}
          if (fresh.contextWindow !== undefined) numericFresh.contextWindow = fresh.contextWindow
          if (fresh.maxTokens !== undefined) numericFresh.maxTokens = fresh.maxTokens
          const limits = sanitizeModelLimits({ ...(model.limits ?? {}), ...numericFresh })
          const inputModalities = sanitizeInputModalities([
            ...(model.inputModalities ?? []),
            ...(fresh.inputModalities ?? []),
          ])
          return {
            ...model,
            ...limits === undefined ? {} : { limits },
            ...inputModalities === undefined ? {} : { inputModalities },
          }
        })
        metaUpdated = true
      }
    }
    const now = Date.now()
    const limitsAt = metaUpdated
      ? now
      : Number.isFinite(previousLimitsAt) && previousLimitsAt > 0 ? previousLimitsAt : undefined
    const metaAt = shouldFetchDocs
      ? now
      : Number.isFinite(previousMetaAt) && previousMetaAt > 0 ? previousMetaAt : undefined
    const catalog = {
      at: now,
      source,
      models: withMeta,
      error,
      apiError,
      apiStatus,
      ...limitsAt === undefined ? {} : { limitsAt },
      ...metaAt === undefined ? {} : { metaAt },
    }
    await mutateState((current) => ({ ...current, plan, catalog }))
    try {
      ctx.emit('llm/models-updated', PROVIDER_ID)
    } catch {
      // Notification is best effort; the catalog is already persisted.
    }
    return catalog
  })()
  catalogRefresh = run
  try {
    return await run
  } finally {
    catalogRefresh = undefined
  }
}

async function ensureCatalog(ctx, force = false) {
  const state = await readState()
  const catalog = state.catalog
  const fresh = !force && catalog !== undefined && Array.isArray(catalog.models) && catalog.models.length > 0
    && catalog.models.every((entry) => isChatModel(entry?.id))
    && Date.now() - Number(catalog.at ?? 0) < CATALOG_TTL_MS
  if (fresh) {
    // Catalogues cached by older versions (or a first run just after an
    // upgrade) have no metadata stamp yet. Refresh once so official docs
    // capacities/modalities are filled without waiting for the next TTL or a
    // manual click.
    if (!(Number(catalog.metaAt) > 0)) {
      try {
        return await refreshCatalog(ctx, {})
      } catch {
        return catalog
      }
    }
    return catalog
  }
  try {
    return await refreshCatalog(ctx, { force })
  } catch {
    return catalog ?? { at: 0, source: 'builtin', models: BUILTIN_MODELS }
  }
}

function catalogModels(ctx) {
  return ensureCatalog(ctx, false).then((catalog) => catalog.models.filter((entry) => isChatModel(entry?.id)).map((entry) => ({
    ...entry,
    facts: inferFacts(entry.id, entry.capabilities, entry.limits, entry.inputModalities),
  })))
}

/* ------------------------------------------------------------------ *
 * Usage accounting
 * ------------------------------------------------------------------ */

function normalizeUsage(usage) {
  if (!isPlainObject(usage)) return undefined
  const prompt = num(usage.prompt_tokens) ?? num(usage.input_tokens) ?? 0
  const completion = num(usage.completion_tokens) ?? num(usage.output_tokens) ?? 0
  const cached = num(usage.prompt_tokens_details?.cached_tokens)
    ?? num(usage.input_tokens_details?.cached_tokens)
    ?? num(usage.cache_read_input_tokens)
    ?? 0
  const reasoning = num(usage.completion_tokens_details?.reasoning_tokens) ?? num(usage.reasoning_tokens)
  const total = num(usage.total_tokens) ?? prompt + completion
  const input = Math.max(0, prompt - cached)
  return {
    inputTokens: input,
    outputTokens: completion,
    ...cached > 0 ? { cacheReadTokens: cached } : {},
    ...reasoning !== undefined && reasoning > 0 ? { reasoningTokens: reasoning } : {},
    totalTokens: total,
  }
}

async function recordUsage(model, usage) {
  if (usage === undefined) return
  try {
    await mutateState((state) => {
      const current = state.usage
      const byModel = isPlainObject(current.byModel) ? current.byModel : {}
      const previous = isPlainObject(byModel[model]) ? byModel[model] : {}
      const next = {
        requests: (current.requests ?? 0) + 1,
        inputTokens: (current.inputTokens ?? 0) + (usage.inputTokens ?? 0),
        outputTokens: (current.outputTokens ?? 0) + (usage.outputTokens ?? 0),
        cacheReadTokens: (current.cacheReadTokens ?? 0) + (usage.cacheReadTokens ?? 0),
        reasoningTokens: (current.reasoningTokens ?? 0) + (usage.reasoningTokens ?? 0),
        totalTokens: (current.totalTokens ?? 0) + (usage.totalTokens ?? 0),
        lastAt: Date.now(),
        byModel: {
          ...byModel,
          [model]: {
            requests: (previous.requests ?? 0) + 1,
            inputTokens: (previous.inputTokens ?? 0) + (usage.inputTokens ?? 0),
            outputTokens: (previous.outputTokens ?? 0) + (usage.outputTokens ?? 0),
            totalTokens: (previous.totalTokens ?? 0) + (usage.totalTokens ?? 0),
            lastAt: Date.now(),
          },
        },
      }
      return { ...state, usage: next }
    })
  } catch {
    // Usage accounting must never break a model call.
  }
}

function captureHeaders(headers) {
  const out = {}
  try {
    for (const [key, value] of headers.entries()) {
      if (!key.toLowerCase().startsWith('x-')) continue
      if (/auth|key|token|secret|credential/i.test(key)) continue
      out[key.toLowerCase()] = String(value).slice(0, 300)
    }
  } catch {
    return undefined
  }
  return Object.keys(out).length > 0 ? out : undefined
}

async function saveHeaders(headers) {
  if (headers === undefined) return
  try {
    await mutateState((state) => ({ ...state, lastHeaders: headers }))
  } catch {
    // Diagnostics only.
  }
}

/* ------------------------------------------------------------------ *
 * Request translation
 * ------------------------------------------------------------------ */

function textOf(blocks) {
  if (!Array.isArray(blocks)) return ''
  const parts = []
  for (const block of blocks) {
    if (block?.type === 'text') parts.push(block.text ?? '')
    else if (block?.type === 'file') parts.push(`[File: ${block.attachment?.name ?? 'attachment'}]`)
  }
  return parts.join('')
}

function reasoningTextOf(blocks) {
  if (!Array.isArray(blocks)) return ''
  const parts = []
  for (const block of blocks) {
    if (block?.type === 'reasoning' && typeof block.text === 'string' && block.text.length > 0) parts.push(block.text)
  }
  return parts.join('\n')
}

function toolCallsOf(blocks) {
  if (!Array.isArray(blocks)) return []
  return blocks
    .filter((block) => block?.type === 'tool-call')
    .map((block) => ({
      id: String(block.id ?? `call_${block.name ?? 'tool'}`),
      type: 'function',
      function: {
        name: String(block.name ?? 'tool'),
        arguments: typeof block.arguments === 'string' ? block.arguments : '{}',
      },
    }))
}

async function imagePart(ctx, block, signal) {
  if (block?.offloaded === true) return { type: 'text', text: '[Image omitted from this request]' }
  const ref = block?.attachment
  if (!isPlainObject(ref) || typeof ref.attachmentId !== 'string') {
    return { type: 'text', text: '[Image unavailable]' }
  }
  try {
    const attachments = ctx.get('attachments')
    if (attachments === undefined) {
      return { type: 'text', text: '[Image unavailable: attachment service is not mounted]' }
    }
    let data
    let mime
    if (typeof attachments.readImageRequest === 'function') {
      // Use the route's request-image variant (downscaled/re-encoded when
      // needed). Sending a raw multi-megapixel photo can exceed the model's
      // pixel or encoded-byte limit and fail the whole request.
      const requestImage = await attachments.readImageRequest(ref, imageRequestTargetFor(ref), signal)
      data = requestImage?.data
      mime = requestImage?.mediaType ?? ref.mediaType
    } else if (typeof attachments.readImage === 'function') {
      const stored = await attachments.readImage(ref, signal)
      data = stored?.data
      mime = stored?.ref?.mediaType ?? ref.mediaType
    } else {
      return { type: 'text', text: '[Image unavailable: attachment service is not mounted]' }
    }
    if (!(data instanceof Uint8Array) || data.byteLength === 0) {
      return { type: 'text', text: '[Image unavailable]' }
    }
    const safeMime = typeof mime === 'string' && mime.startsWith('image/') ? mime : 'image/png'
    return {
      type: 'image_url',
      image_url: { url: `data:${safeMime};base64,${Buffer.from(data).toString('base64')}` },
    }
  } catch {
    return { type: 'text', text: '[Image could not be read]' }
  }
}

async function userContent(ctx, blocks, signal) {
  if (!Array.isArray(blocks)) return ''
  const hasImage = blocks.some((block) => block?.type === 'image')
  if (!hasImage) {
    const text = textOf(blocks)
    return text.length > 0 ? text : ''
  }
  const parts = []
  let text = ''
  for (const block of blocks) {
    if (block?.type === 'text') {
      text += block.text ?? ''
      continue
    }
    if (block?.type === 'file') {
      text += `[File: ${block.attachment?.name ?? 'attachment'}]`
      continue
    }
    if (block?.type === 'image') {
      if (text.length > 0) {
        parts.push({ type: 'text', text })
        text = ''
      }
      parts.push(await imagePart(ctx, block, signal))
    }
  }
  if (text.length > 0) parts.push({ type: 'text', text })
  if (parts.length === 0) return ''
  if (parts.every((part) => part.type === 'text')) return parts.map((part) => part.text).join('\n')
  return parts
}

async function serializeMessages(ctx, options, facts) {
  const system = []
  const messages = []
  if (typeof options.system === 'string' && options.system.length > 0) system.push(options.system)
  const inputMessages = Array.isArray(options.messages) ? options.messages : []
  for (let index = 0; index < inputMessages.length; index++) {
    const message = inputMessages[index]
    if (!isPlainObject(message)) continue
    if (message.role === 'system') {
      const text = textOf(message.content)
      if (text.length > 0) system.push(text)
      continue
    }
    if (message.role === 'developer') {
      const text = textOf(message.content)
      if (text.length > 0) system.push(text)
      continue
    }
    if (message.role === 'user') {
      const content = await userContent(ctx, message.content, options.signal)
      if (content === '' || (Array.isArray(content) && content.length === 0)) continue
      messages.push({ role: 'user', content })
      continue
    }
    if (message.role === 'assistant') {
      const content = textOf(message.content)
      const toolCalls = toolCallsOf(message.content)
      if (content.length === 0 && toolCalls.length === 0) continue
      const assistant = {
        role: 'assistant',
        ...content.length > 0 ? { content } : { content: null },
        ...toolCalls.length > 0 ? { tool_calls: toolCalls } : {},
      }
      // Thinking models on Token Plan read their own reasoning back through
      // `reasoning_content` on assistant tool-call turns. Dropping it can
      // make multi-step tool use forget its plan between calls. Only replay
      // reasoning produced by this route; another provider's thinking blocks
      // are provider-neutral history.
      const reasoning = reasoningTextOf(message.content)
      const sourceProvider = message.source?.provider
      if (reasoning.length > 0 && (sourceProvider === undefined || sourceProvider === (options.provider ?? PROVIDER_ID))) {
        assistant.reasoning_content = reasoning
      }
      messages.push(assistant)
      continue
    }
    if (message.role === 'tool') {
      const toolImages = []
      while (index < inputMessages.length && inputMessages[index]?.role === 'tool') {
        const toolMessage = inputMessages[index]
        if (isPlainObject(toolMessage)) {
          const blocks = Array.isArray(toolMessage.content) ? toolMessage.content : []
          const text = textOf(blocks)
          const hasImage = blocks.some((block) => block?.type === 'image')
          if (!(text.length === 0 && !hasImage && !Array.isArray(toolMessage.content))) {
            const content = text.length > 0
              ? text
              : hasImage ? '(see attached image)' : '(no tool output)'
            messages.push({
              role: 'tool',
              tool_call_id: String(toolMessage.toolCallId ?? toolMessage.source?.callId ?? ''),
              content,
            })
            if (hasImage && facts?.vision === true) {
              for (const block of blocks) {
                if (block?.type !== 'image') continue
                toolImages.push(await imagePart(ctx, block, options.signal))
              }
            }
          }
        }
        index++
      }
      index--
      if (toolImages.length > 0) {
        // OpenAI Chat Completions has no image parts on the `tool` role.
        // Follow the tool result batch with a user message carrying the
        // screenshots/images, exactly as DSH's bundled pi-ai adapter does.
        messages.push({
          role: 'user',
          content: [{ type: 'text', text: 'Attached image(s) from tool result:' }, ...toolImages],
        })
      }
      continue
    }
  }
  if (system.length > 0) messages.unshift({ role: 'system', content: system.join('\n\n') })
  if (messages.length === 0) messages.push({ role: 'user', content: 'Hello' })
  return messages
}

function serializeTools(tools) {
  if (!Array.isArray(tools) || tools.length === 0) return undefined
  const out = []
  for (const tool of tools) {
    if (!isPlainObject(tool) || typeof tool.name !== 'string' || tool.name.length === 0) continue
    out.push({
      type: 'function',
      function: {
        name: tool.name,
        description: typeof tool.description === 'string' ? tool.description : '',
        parameters: isPlainObject(tool.parameters) ? tool.parameters : { type: 'object', properties: {} },
      },
    })
  }
  return out.length > 0 ? out : undefined
}

const PROMPT_CHARS_PER_TOKEN = 3.5
const PROMPT_IMAGE_CHARS = 4_800
const CONTEXT_SAFETY_TOKENS = 4_096
const CONTEXT_SAFETY_RATIO = 0.15
const MIN_OUTPUT_WITH_RATIO_MARGIN = 32_768

// Match the estimator and clamping policy used by DSH's bundled pi-ai
// adapter. Counting every Chinese character as a full token (the previous
// implementation counted 1.1) overestimated a large bilingual session by
// roughly 200K tokens: a request whose real prompt was 797,803 tokens was
// estimated at ~993K, leaving max_tokens=2344 for a max-effort reply. The
// thinking phase used 1688 of those tokens, so the visible answer was cut off
// mid-sentence even though the provider had ~202K tokens of room.
function estimatePromptTokens(messages, tools) {
  let chars = 0
  for (const message of Array.isArray(messages) ? messages : []) {
    if (!isPlainObject(message)) continue
    chars += 4 // role/message framing is small but real
    if (typeof message.content === 'string') {
      chars += message.content.length
    } else if (Array.isArray(message.content)) {
      for (const part of message.content) {
        if (part?.type === 'text') chars += String(part.text ?? '').length
        else if (part?.type === 'image_url') chars += PROMPT_IMAGE_CHARS
      }
    }
    if (Array.isArray(message.tool_calls)) {
      for (const call of message.tool_calls) {
        chars += String(call?.id ?? '').length
        chars += String(call?.function?.name ?? '').length
        chars += String(call?.function?.arguments ?? '').length
      }
    }
    if (typeof message.reasoning_content === 'string') chars += message.reasoning_content.length
    if (typeof message.tool_call_id === 'string') chars += message.tool_call_id.length
  }
  if (Array.isArray(tools) && tools.length > 0) chars += JSON.stringify(tools).length
  return Math.ceil(chars / PROMPT_CHARS_PER_TOKEN)
}

function clampMaxTokensForContext(maxTokens, contextWindow, promptTokens) {
  if (!(contextWindow > 0)) return Math.max(1, maxTokens)
  const margin = Math.max(CONTEXT_SAFETY_TOKENS, Math.ceil(promptTokens * CONTEXT_SAFETY_RATIO))
  let room = contextWindow - promptTokens - margin
  // Near a full window keeping the 15% margin would leave too little room for
  // an answer (and would make reasoning burn the entire allowance). Fall back
  // to the fixed safety margin and at most 32K output, as official pi-ai does.
  if (room < MIN_OUTPUT_WITH_RATIO_MARGIN) {
    room = Math.min(MIN_OUTPUT_WITH_RATIO_MARGIN, contextWindow - promptTokens - CONTEXT_SAFETY_TOKENS)
  }
  return Math.min(maxTokens, Math.max(1, room))
}

function buildBody(options, modelID, effort, factsOverride) {
  const body = {
    model: modelID,
    messages: options.__messages,
    stream: true,
    stream_options: { include_usage: true },
  }
  if (Array.isArray(options.__tools) && options.__tools.length > 0) {
    body.tools = options.__tools
  }
  if (typeof options.temperature === 'number' && Number.isFinite(options.temperature)) body.temperature = options.temperature
  const facts = factsOverride ?? inferFacts(modelID)
  const requestedMax = asPositiveInt(options.maxTokens, undefined, 1, 10_000_000)
  const maxTokens = requestedMax
    ?? asPositiveInt(facts.maxTokens, undefined, 1, 10_000_000)
    ?? 32_768
  const nonThinkingCap = /^qwen4/i.test(modelID) && effort === 'off' ? 131_072 : 10_000_000
  const ceiling = Math.min(maxTokens, facts.contextWindow, nonThinkingCap)
  body.max_tokens = clampMaxTokensForContext(ceiling, facts.contextWindow, estimatePromptTokens(body.messages, body.tools))
  if (Array.isArray(options.stop) && options.stop.length > 0) body.stop = options.stop.slice(0, 4)
  applyThinking(body, modelID, effort, facts)
  return body
}

/* ------------------------------------------------------------------ *
 * Streaming
 * ------------------------------------------------------------------ */

async function* parseSSE(body) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      while (true) {
        const boundary = buffer.indexOf('\n\n')
        if (boundary < 0) break
        const raw = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        const data = raw
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .join('\n')
        if (data.length > 0) yield data
      }
    }
    buffer += decoder.decode()
    const data = buffer
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .join('\n')
    if (data.length > 0) yield data
  } finally {
    reader.releaseLock()
  }
}

function finishError(code, message, status, requestId, providerRetryAfterMs) {
  const safeStatus = Number(status)
  const safeRetryAfter = Number(providerRetryAfterMs)
  return {
    type: 'finish',
    reason: {
      kind: 'error',
      failure: {
        code: typeof code === 'string' && code.length > 0 ? code : 'UNKNOWN',
        message: String(message).slice(0, 2000),
        // Session events must be losslessly JSON-serializable: undefined,
        // NaN and Infinity make DSH reject the following llm/retry event.
        ...Number.isFinite(safeStatus) && safeStatus > 0 ? { status: safeStatus } : {},
        ...typeof requestId === 'string' && requestId.length > 0 ? { requestId } : {},
        ...Number.isFinite(safeRetryAfter) && safeRetryAfter > 0 ? { providerRetryAfterMs: safeRetryAfter } : {},
      },
    },
  }
}

function finishAborted(message = 'The request was aborted.') {
  return {
    type: 'finish',
    reason: {
      kind: 'aborted',
      failure: { code: 'ABORTED', message },
    },
  }
}

async function* streamChat(ctx, options, runtime) {
  const key = await resolveApiKey(ctx)
  if (key === undefined) {
    yield finishError('MISSING_CREDENTIAL', `No Token Plan API key is configured. Add ${API_KEY_REF} in Settings → Qwen Token Plan.`)
    return
  }
  if (!key.startsWith('sk-sp-')) {
    yield finishError('INVALID_CREDENTIAL', 'The Token Plan API key must start with "sk-sp-".')
    return
  }
  const modelID = typeof options.model === 'string' ? options.model : ''
  if (modelID.length === 0) {
    yield finishError('INVALID_REQUEST', 'No model id was supplied.')
    return
  }
  const baseFacts = inferFacts(modelID)
  const facts = runtime.limits === undefined
    ? baseFacts
    : {
        ...baseFacts,
        contextWindow: runtime.limits.contextWindow,
        maxTokens: runtime.limits.maxTokens,
        ...runtime.vision === undefined ? {} : { vision: runtime.vision === true },
      }
  const effort = options.reasoningEffort ?? runtime.defaultEffort
  let messages
  try {
    messages = await serializeMessages(ctx, options, facts)
  } catch (error) {
    yield finishError('INVALID_REQUEST', error instanceof Error ? error.message : String(error))
    return
  }
  const body = buildBody(
    { ...options, __messages: messages, __tools: serializeTools(options.tools) },
    modelID,
    effort,
    facts,
  )
  const controller = new AbortController()
  const parent = options.signal
  const onAbort = () => controller.abort(parent.reason)
  if (parent !== undefined) {
    if (parent.aborted) controller.abort(parent.reason)
    else parent.addEventListener('abort', onAbort, { once: true })
  }
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(new Error('Token Plan request timed out'))
  }, REQUEST_TIMEOUT_MS)

  let sawFinish = false
  let finishKind = { kind: 'stop' }
  let usageRecorded = false
  let nextIndex = 0
  let current
  const toolBlocks = new Map()

  const closeCurrent = function* () {
    if (current === undefined) return
    if (current.type === 'text' || current.type === 'reasoning') {
      yield {
        type: 'block-end',
        index: current.index,
        block: current.type === 'text'
          ? { type: 'text', text: current.text }
          : { type: 'reasoning', text: current.text },
      }
    }
    current = undefined
  }

  try {
    const response = await fetch(`${runtime.baseURL}/chat/completions`, {
      method: 'POST',
      headers: {
        ...attributionHeaders(),
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify(body),
      signal: controller.signal,
      redirect: 'error',
    })
    const headers = captureHeaders(response.headers)
    if (headers !== undefined) void saveHeaders(headers)
    if (!response.ok) {
      const text = await readErrorBody(response)
      yield finishError(
        errorCodeFor(response.status, text),
        errorMessageFor(response.status, text),
        response.status,
        headers?.['x-request-id'],
        retryAfterMsOf(response.headers),
      )
      return
    }
    if (response.body === null) {
      yield finishError('MALFORMED_RESPONSE', 'The provider returned an empty stream.')
      return
    }

    for await (const data of parseSSE(response.body)) {
      if (data === '[DONE]') break
      let payload
      try {
        payload = JSON.parse(data)
      } catch {
        continue
      }
      if (isPlainObject(payload?.error)) {
        const message = payload.error.message ?? payload.error.code ?? 'Provider error'
        const errorStatus = Number(payload.error.status)
        yield finishError(
          errorCodeFor(Number.isFinite(errorStatus) ? errorStatus : 500, String(message)),
          String(message),
          Number.isFinite(errorStatus) ? errorStatus : undefined,
        )
        return
      }
      const usage = normalizeUsage(payload?.usage)
      if (usage !== undefined && !usageRecorded) {
        usageRecorded = true
        yield { type: 'usage', usage }
        void recordUsage(modelID, usage)
      }
      const choice = Array.isArray(payload?.choices) ? payload.choices[0] : undefined
      if (!isPlainObject(choice)) continue
      if (sawFinish) continue
      const delta = choice.delta ?? choice.message ?? {}
      const reasoningDelta = typeof delta.reasoning_content === 'string'
        ? delta.reasoning_content
        : typeof delta.reasoning === 'string'
          ? delta.reasoning
          : typeof delta.reasoning_text === 'string'
            ? delta.reasoning_text
            : ''
      if (reasoningDelta.length > 0) {
        if (current === undefined || current.type !== 'reasoning') {
          yield* closeCurrent()
          current = { index: nextIndex++, type: 'reasoning', text: '' }
          yield { type: 'block-start', index: current.index, blockType: 'reasoning' }
        }
        current.text += reasoningDelta
        yield { type: 'reasoning-delta', index: current.index, text: reasoningDelta }
      }
      const textDelta = typeof delta.content === 'string' ? delta.content : ''
      if (textDelta.length > 0) {
        if (current === undefined || current.type !== 'text') {
          yield* closeCurrent()
          current = { index: nextIndex++, type: 'text', text: '' }
          yield { type: 'block-start', index: current.index, blockType: 'text' }
        }
        current.text += textDelta
        yield { type: 'text-delta', index: current.index, text: textDelta }
      }
      const calls = Array.isArray(delta.tool_calls) ? delta.tool_calls : []
      for (const call of calls) {
        if (!isPlainObject(call)) continue
        const callIndex = Number.isInteger(call.index) ? call.index : toolBlocks.size
        let block = toolBlocks.get(callIndex)
        if (block === undefined) {
          yield* closeCurrent()
          block = {
            index: nextIndex++,
            id: String(call.id ?? `call_${callIndex}`),
            name: String(call.function?.name ?? 'tool'),
            arguments: '',
          }
          toolBlocks.set(callIndex, block)
          yield { type: 'block-start', index: block.index, blockType: 'tool-call' }
        }
        if (typeof call.id === 'string' && call.id.length > 0) block.id = call.id
        if (typeof call.function?.name === 'string' && call.function.name.length > 0) block.name = call.function.name
        const argumentsDelta = typeof call.function?.arguments === 'string' ? call.function.arguments : ''
        if (argumentsDelta.length > 0) {
          block.arguments += argumentsDelta
          yield {
            type: 'tool-call-delta',
            index: block.index,
            id: block.id,
            name: block.name,
            argumentsDelta,
          }
        }
      }
      if (typeof choice.finish_reason === 'string' && choice.finish_reason.length > 0) {
        sawFinish = true
        finishKind = choice.finish_reason === 'tool_calls'
          ? { kind: 'tool-calls' }
          : choice.finish_reason === 'length'
            ? { kind: 'max-tokens' }
            : { kind: 'stop' }
        yield* closeCurrent()
        for (const block of toolBlocks.values()) {
          yield {
            type: 'block-end',
            index: block.index,
            block: { type: 'tool-call', id: block.id, name: block.name, arguments: block.arguments || '{}' },
          }
        }
        toolBlocks.clear()
        // Do not emit the terminal finish yet: OpenAI-compatible streams send
        // usage in a following choices-empty chunk, and usage must precede it.
      }
    }

    yield* closeCurrent()
    for (const block of toolBlocks.values()) {
      yield {
        type: 'block-end',
        index: block.index,
        block: { type: 'tool-call', id: block.id, name: block.name, arguments: block.arguments || '{}' },
      }
    }
    toolBlocks.clear()
    yield { type: 'finish', reason: finishKind }
  } catch (error) {
    if (parent?.aborted === true) {
      yield finishAborted()
      return
    }
    if (timedOut || (error instanceof Error && error.name === 'AbortError')) {
      yield finishError('TIMEOUT', timedOut ? 'The Token Plan request exceeded its time limit.' : 'The Token Plan request was aborted.')
      return
    }
    yield finishError('TRANSPORT', error instanceof Error ? error.message : String(error))
  } finally {
    clearTimeout(timer)
    if (parent !== undefined) parent.removeEventListener('abort', onAbort)
  }
}

/* ------------------------------------------------------------------ *
 * Adapter and plugin
 * ------------------------------------------------------------------ */

function createAdapter(ctx, runtime) {
  const modelInfo = (entry, overrides) => effectiveModel(
    entry.id,
    entry.capabilities,
    overrides,
    entry.limits,
    entry.inputModalities,
  )

  async function modelEntries() {
    const state = await readState()
    const catalog = await ensureCatalog(ctx, false)
    return catalog.models.filter((entry) => isChatModel(entry?.id)).map((entry) => modelInfo(entry, state.overrides))
  }

  const adapter = {
    providerInfo(provider) {
      return { id: provider, name: runtime.providerName }
    },

    providerRetryPolicy() {
      return resolveAdapterRetryPolicy(runtime.retryPolicy)
    },

    imageRequestPricing(_provider, modelID) {
      if (!inferFacts(modelID).vision) return undefined
      // Match pi-ai's request-side estimate: an image occurrence is about
      // 4,800 text characters (~1,372 tokens). Without this DSH's token meter
      // prices only the tiny attachment reference, so screenshot-heavy
      // sessions look far smaller than the provider really sees them.
      return {
        priceImages(images) {
          return images.map((block) => block?.offloaded === true
            ? { visualTokens: 0, text: '[Image omitted from this request]' }
            : { visualTokens: 1_372, text: '' })
        },
      }
    },

    imageRequestTarget(_provider, _model, image) {
      return imageRequestTargetFor(image)
    },

    async listModels(provider) {
      const models = await modelEntries()
      return models
        .filter((model) => model.enabled)
        .map((model) => ({
          provider,
          id: model.id,
          name: model.name,
          description: model.description,
          inputModalities: model.vision ? ['text', 'image'] : ['text'],
        }))
    },

    async resolveModel(provider, modelID) {
      const state = await readState()
      const catalog = await ensureCatalog(ctx, false)
      const entry = catalog.models.find((item) => item.id === modelID)
      const model = modelInfo(entry ?? { id: modelID, capabilities: '' }, state.overrides)
      const reasoning = effortsFor(model.facts)
      const override = isPlainObject(state.overrides[modelID]) ? state.overrides[modelID] : undefined
      const explicitMaxTokens = override !== undefined && override.maxTokens !== undefined
      return {
        provider,
        id: modelID,
        name: model.name,
        description: model.description,
        ...model.vision ? { inputModalities: ['text', 'image'] } : { inputModalities: ['text'] },
        context: { contextWindow: model.contextWindow },
        // Like DSH's own pi-ai adapter, only a user-configured cap is a
        // per-request default. Publishing the catalogue maximum here makes
        // compaction reserve hundreds of thousands of tokens for every
        // request and cuts the usable conversation window roughly in half.
        // Without an explicit cap the stream still uses this model's safe
        // maximum (clamped to the prompt's remaining context) for max_tokens.
        ...explicitMaxTokens ? { defaultMaxTokens: model.maxTokens } : {},
        ...reasoning === undefined ? {} : {
          reasoning: {
            efforts: reasoning.efforts,
            ...model.defaultEffort === undefined ? {} : { defaultEffort: model.defaultEffort },
          },
        },
      }
    },

    async prepareCall(provider, modelID, signal) {
      const state = await readState()
      await ensureCatalog(ctx, false)
      const entry = (await readState()).catalog?.models?.find((item) => item.id === modelID)
      const model = modelInfo(entry ?? { id: modelID, capabilities: '' }, state.overrides)
      return {
        model: await this.resolveModel(provider, modelID, signal),
        stream: (options) => streamChat(ctx, options, {
          baseURL: runtime.baseURL,
          providerName: runtime.providerName,
          defaultEffort: model.defaultEffort,
          limits: { contextWindow: model.contextWindow, maxTokens: model.maxTokens },
          vision: model.vision,
        }),
      }
    },

    stream(options) {
      return streamChat(ctx, options, {
        baseURL: runtime.baseURL,
        providerName: runtime.providerName,
        defaultEffort: undefined,
      })
    },
  }

  return adapter
}

/* ------------------------------------------------------------------ *
 * Aliyun OpenAPI (ACS3-HMAC-SHA256) — official quota source
 * ------------------------------------------------------------------ */

function acsEncode(value) {
  return encodeURIComponent(String(value))
    .replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
}

function sha256Hex(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function buildAcsAuthorization({ method, path, query = {}, headers, body = '', accessKeyId, accessKeySecret }) {
  const canonicalQuery = Object.keys(query)
    .filter((key) => query[key] !== undefined && query[key] !== null)
    .sort()
    .map((key) => `${acsEncode(key)}=${acsEncode(query[key])}`)
    .join('&')
  const signedKeys = Object.keys(headers).map((key) => key.toLowerCase()).sort()
  const canonicalHeaders = signedKeys.map((key) => `${key}:${String(headers[key]).trim()}\n`).join('')
  const signedHeaders = signedKeys.join(';')
  const hashedPayload = sha256Hex(body)
  const canonicalRequest = [method, path, canonicalQuery, canonicalHeaders, signedHeaders, hashedPayload].join('\n')
  const stringToSign = `ACS3-HMAC-SHA256\n${sha256Hex(canonicalRequest)}`
  const signature = createHmac('sha256', accessKeySecret).update(stringToSign, 'utf8').digest('hex')
  return `ACS3-HMAC-SHA256 Credential=${accessKeyId},SignedHeaders=${signedHeaders},Signature=${signature}`
}

async function callModelStudioOpenApi(ctx, action, path, query = {}) {
  const ak = await resolveAliyunAk(ctx)
  if (ak === undefined) return { ok: false, code: 'NO_AK' }
  const headers = {
    host: OPENAPI_HOST,
    'x-acs-action': action,
    'x-acs-version': OPENAPI_VERSION,
    'x-acs-date': new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    'x-acs-signature-nonce': randomUUID(),
    'x-acs-content-sha256': sha256Hex(''),
    accept: 'application/json',
  }
  headers.authorization = buildAcsAuthorization({
    method: 'GET',
    path,
    query,
    headers,
    accessKeyId: ak.id,
    accessKeySecret: ak.secret,
  })
  const qs = Object.keys(query)
    .filter((key) => query[key] !== undefined && query[key] !== null)
    .sort()
    .map((key) => `${acsEncode(key)}=${acsEncode(query[key])}`)
    .join('&')
  const url = `https://${OPENAPI_HOST}${path}${qs.length > 0 ? `?${qs}` : ''}`
  let response
  try {
    response = await fetchWithTimeout(url, { headers, redirect: 'error' }, 15000)
  } catch (error) {
    return { ok: false, code: 'NETWORK', message: error instanceof Error ? error.message : String(error) }
  }
  let payload
  try {
    payload = await response.json()
  } catch {
    return { ok: false, code: `HTTP_${response.status}`, message: `HTTP ${response.status}` }
  }
  if (!response.ok || payload?.Success === false) {
    return {
      ok: false,
      code: String(payload?.Code ?? `HTTP_${response.status}`),
      message: String(payload?.Message ?? `HTTP ${response.status}`).slice(0, 300),
    }
  }
  return { ok: true, data: payload?.Data ?? {} }
}

function sumNumbers(values) {
  let total = 0
  let seen = false
  for (const value of values) {
    if (typeof value === 'number' && Number.isFinite(value)) {
      total += value
      seen = true
    }
  }
  return seen ? total : undefined
}

async function fetchOfficialQuota(ctx) {
  const stats = await callModelStudioOpenApi(ctx, 'GetSubscriptionStats', '/tokenplan/subscription/stats')
  if (!stats.ok) return { ok: false, code: stats.code, message: stats.message }
  const items = Array.isArray(stats.data?.Items) ? stats.data.Items : []
  let total = sumNumbers(items.map((item) => item?.SeatCredits))
  let remaining = sumNumbers(items.map((item) => item?.SeatRemainingCredits))
  const resetCandidates = items
    .map((item) => item?.SeatRefreshTime)
    .filter((value) => typeof value === 'number' && value > 0)
  let resetAt = resetCandidates.length > 0 ? Math.min(...resetCandidates) : undefined

  if (remaining === undefined) {
    const seats = await callModelStudioOpenApi(ctx, 'GetSubscriptionSeatDetails', '/tokenplan/subscription/seat-detail', { PageNo: 1, PageSize: 100 })
    if (seats.ok) {
      const seatItems = Array.isArray(seats.data?.Items) ? seats.data.Items : []
      const equities = seatItems.flatMap((seat) => (Array.isArray(seat?.EquityList) ? seat.EquityList : []))
        .filter((equity) => equity?.EquityType === 'CREDITS')
      total = sumNumbers(equities.map((equity) => equity?.CycleTotalValue)) ?? total
      remaining = sumNumbers(equities.map((equity) => equity?.CycleSurplusValue))
      const ends = equities.map((equity) => equity?.CycleEndTime).filter((value) => typeof value === 'number' && value > 0)
      if (ends.length > 0) resetAt = Math.min(...ends)
    }
  }
  if (remaining === undefined && total === undefined) {
    return { ok: false, code: 'NO_QUOTA_DATA', message: 'The account returned no Credits equity for this subscription.' }
  }
  return {
    ok: true,
    total,
    remaining,
    used: total !== undefined && remaining !== undefined ? Math.max(0, total - remaining) : undefined,
    resetAt,
    seats: items.map((item) => ({
      type: item?.SeatType,
      total: item?.SeatCredits,
      remaining: item?.SeatRemainingCredits,
    })),
  }
}

/* ------------------------------------------------------------------ *
 * Usage probe (best effort)
 * ------------------------------------------------------------------ */

function extractQuota(payload) {
  if (payload === null || typeof payload !== 'object') return undefined
  const candidates = []
  const walk = (value, path, depth) => {
    if (depth > 4 || value === null || typeof value !== 'object') return
    for (const [key, child] of Object.entries(value)) {
      const nextPath = path.length === 0 ? key : `${path}.${key}`
      if (typeof child === 'number' && Number.isFinite(child)) candidates.push({ path: nextPath, key, value: child })
      else if (typeof child === 'string' && /^-?\d+(?:\.\d+)?$/.test(child)) {
        candidates.push({ path: nextPath, key, value: Number(child) })
      } else if (typeof child === 'object') walk(child, nextPath, depth + 1)
    }
  }
  walk(payload, '', 0)
  const pick = (pattern) => candidates.find((candidate) => pattern.test(candidate.key))
  const remaining = pick(/remaining|surplus|balance|available|left/i)
  const total = pick(/total|quota|limit|granted|amount/i)
  const used = pick(/used|consumed|spent/i)
  const reset = pick(/reset|expire|end|renew/i)
  if (remaining === undefined && total === undefined && used === undefined) return undefined
  return {
    remaining: remaining?.value,
    total: total?.value,
    used: used?.value,
    resetAt: reset?.value,
    sourcePath: (remaining ?? total ?? used).path,
  }
}

async function probeUsage(ctx, baseURL, force) {
  const state = await readState()
  const akView = await refView(ctx, AK_ID_REF)
  if (akView.configured) {
    const official = await fetchOfficialQuota(ctx)
    if (official.ok) {
      return {
        supported: true,
        source: 'aliyun-openapi',
        remaining: official.remaining,
        total: official.total,
        used: official.used,
        resetAt: official.resetAt,
        seats: official.seats,
        fetchedAt: Date.now(),
        local: state.usage,
        consoleUrl: state.plan === 'team' ? CONSOLE_TEAM : CONSOLE_PERSONAL,
        usageUrl: state.plan === 'team' ? CONSOLE_TEAM : USAGE_PERSONAL,
      }
    }
    if (official.code !== 'NO_AK') {
      return {
        supported: false,
        reason: 'OPENAPI_ERROR',
        errorCode: official.code,
        message: official.message,
        local: state.usage,
        consoleUrl: state.plan === 'team' ? CONSOLE_TEAM : CONSOLE_PERSONAL,
        usageUrl: state.plan === 'team' ? CONSOLE_TEAM : USAGE_PERSONAL,
        fetchedAt: Date.now(),
      }
    }
  }
  const key = await resolveApiKey(ctx)
  if (key === undefined) {
    return { supported: false, reason: 'NO_KEY', message: 'Add a Token Plan API key to query usage.' }
  }
  const origin = new URL(baseURL).origin
  const candidates = [
    `${baseURL}/usage`,
    `${baseURL}/dashboard/billing/credit_grants`,
    `${baseURL}/dashboard/billing/subscription`,
    `${origin}/usage`,
    `${origin}/v1/usage`,
  ]
  let lastError = 'No usage endpoint answered.'
  for (const url of candidates) {
    let response
    try {
      response = await fetchWithTimeout(url, {
        headers: { ...attributionHeaders(), Authorization: `Bearer ${key}`, Accept: 'application/json' },
        redirect: 'error',
        signal: undefined,
      }, 8000)
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error)
      continue
    }
    if (response.status === 401 || response.status === 403) {
      lastError = `HTTP ${response.status}: the API key was rejected.`
      break
    }
    if (response.status === 404) {
      lastError = `HTTP 404 at ${url}`
      continue
    }
    if (!response.ok) {
      lastError = `HTTP ${response.status} at ${url}`
      continue
    }
    let payload
    try {
      payload = await response.json()
    } catch {
      lastError = `HTTP ${response.status} at ${url} returned non-JSON`
      continue
    }
    const quota = extractQuota(payload)
    if (quota !== undefined) {
      return {
        supported: true,
        endpoint: url,
        ...quota,
        fetchedAt: Date.now(),
        local: state.usage,
        keySource: 'configured',
        raw: payload,
      }
    }
    lastError = `${url} returned JSON without quota fields`
  }
  return {
    supported: false,
    reason: 'NOT_AVAILABLE',
    message: 'Token Plan does not publish a public quota API for sk-sp keys. Remaining Credits are shown in the Aliyun console; the counters below are locally observed for this profile.',
    consoleUrl: state.plan === 'team' ? CONSOLE_TEAM : CONSOLE_PERSONAL,
    usageUrl: state.plan === 'team' ? CONSOLE_TEAM : USAGE_PERSONAL,
    local: state.usage,
    lastError,
    fetchedAt: Date.now(),
  }
}

async function saveAliyunAk(ctx, payload) {
  if (!isPlainObject(payload) || typeof payload.accessKeyId !== 'string' || typeof payload.accessKeySecret !== 'string') {
    return rpcError('bad-request', 'accessKeyId and accessKeySecret are required')
  }
  const id = payload.accessKeyId.trim()
  const secret = payload.accessKeySecret.trim()
  if (id.length < 8 || secret.length < 8) return rpcError('INVALID_CREDENTIAL', 'The AccessKey pair looks too short.')
  const credentials = ctx.get('credentials')
  if (credentials === undefined || typeof credentials.set !== 'function') {
    return rpcError('UNAVAILABLE', 'The credentials service is not mounted in this profile.')
  }
  await credentials.set(AK_ID_REF, id)
  await credentials.set(AK_SECRET_REF, secret)
  const probe = await fetchOfficialQuota(ctx)
  return rpcResult({ saved: true, verified: probe.ok, error: probe.ok ? undefined : probe.message, code: probe.ok ? undefined : probe.code })
}

async function clearAliyunAk(ctx) {
  const credentials = ctx.get('credentials')
  if (credentials === undefined || typeof credentials.unset !== 'function') {
    return rpcError('UNAVAILABLE', 'The credentials service is not mounted in this profile.')
  }
  await credentials.unset(AK_ID_REF)
  await credentials.unset(AK_SECRET_REF)
  return rpcResult({ cleared: true })
}

/* ------------------------------------------------------------------ *
 * RPC surface
 * ------------------------------------------------------------------ */

const RPC_PREFIX = 'qwen-tokenplan.'
const RPC_ENDPOINTS = ['status', 'saveKey', 'clearKey', 'saveAliyunAk', 'clearAliyunAk', 'refreshModels', 'setModel', 'resetModels', 'setPlan', 'setRetryPolicy', 'usage', 'test']

function rpcResult(value) {
  return { ok: true, value }
}

function rpcError(code, message) {
  return { ok: false, error: { code, message } }
}

function readEnvelope(body) {
  if (!isPlainObject(body)) return undefined
  if (body.type !== 'client-request' || typeof body.rpcId !== 'string' || typeof body.method !== 'string') return undefined
  return { rpcId: body.rpcId, method: body.method, payload: body.payload }
}

function serverResponse(rpcId, result) {
  return Response.json({ type: 'server-response', rpcId, result })
}

function fetchRouteFor(endpoint, ctx, runtime) {
  const method = `${RPC_PREFIX}${endpoint}`
  return {
    path: `/api/${method}`,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      const contentType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
      if (contentType !== 'application/json') return new Response('content type must be application/json', { status: 415 })
      let body
      try {
        body = await request.json()
      } catch {
        return new Response('body is not JSON', { status: 400 })
      }
      const envelope = readEnvelope(body)
      if (envelope === undefined) {
        if (!isPlainObject(body)) return serverResponse('invalid-request', rpcError('gateway/bad-request', 'invalid request body'))
        return serverResponse('bare', await dispatch(ctx, runtime, endpoint, body))
      }
      if (envelope.method !== method) {
        return serverResponse(envelope.rpcId, rpcError('gateway/bad-request', `method does not match endpoint ${method}`))
      }
      return serverResponse(envelope.rpcId, await dispatch(ctx, runtime, endpoint, envelope.payload))
    },
  }
}

async function statusValue(ctx, runtime) {
  const state = await readState()
  const key = await keyView(ctx)
  const catalog = await ensureCatalog(ctx, false)
  const models = catalog.models.filter((entry) => isChatModel(entry?.id)).map((entry) => effectiveModel(
    entry.id,
    entry.capabilities,
    state.overrides,
    entry.limits,
    entry.inputModalities,
  ))
  return {
    version: VERSION,
    provider: PROVIDER_ID,
    providerName: runtime.providerName,
    baseURL: runtime.baseURL,
    plan: state.plan,
    key,
    aliyunAk: await refView(ctx, AK_ID_REF),
    retryPolicy: state.retryPolicy,
    catalog: {
      source: catalog.source,
      updatedAt: catalog.at,
      error: catalog.error,
      apiError: catalog.apiError,
      apiStatus: catalog.apiStatus,
      count: models.length,
    },
    models: models.map((model) => ({
      id: model.id,
      name: model.name,
      description: model.description,
      contextWindow: model.contextWindow,
      maxTokens: model.maxTokens,
      vision: model.vision,
      reasoning: model.reasoning,
      defaultEffort: model.defaultEffort,
      enabled: model.enabled,
      efforts: effortsFor(model.facts)?.efforts ?? [],
      alwaysThinking: model.alwaysThinking,
    })),
    usage: state.usage,
    consoleUrl: state.plan === 'team' ? CONSOLE_TEAM : CONSOLE_PERSONAL,
    usageUrl: state.plan === 'team' ? CONSOLE_TEAM : USAGE_PERSONAL,
    docsUrl: state.plan === 'team' ? DOCS_TEAM : DOCS_PERSONAL,
  }
}

async function dispatch(ctx, runtime, endpoint, payload) {
  try {
    switch (endpoint) {
      case 'status':
        return rpcResult(await statusValue(ctx, runtime))
      case 'saveKey': {
        if (!isPlainObject(payload) || typeof payload.apiKey !== 'string') return rpcError('bad-request', 'apiKey is required')
        const key = payload.apiKey.trim()
        if (key.length < 10) return rpcError('INVALID_CREDENTIAL', 'The API key is too short.')
        if (!key.startsWith('sk-sp-')) {
          return rpcError('INVALID_CREDENTIAL', 'Token Plan API keys start with "sk-sp-". Do not use a general Bailian sk- key or a Coding Plan key.')
        }
        const credentials = ctx.get('credentials')
        if (credentials === undefined || typeof credentials.set !== 'function') {
          return rpcError('UNAVAILABLE', 'The credentials service is not mounted in this profile.')
        }
        try {
          const probe = await loadApiModels(runtime.baseURL, key)
          if (probe.status === 401 || probe.status === 403) {
            return rpcError('AUTH', `The API key was rejected: ${probe.error ?? 'unauthorized'}`)
          }
        } catch {
          // A network failure must not prevent saving a key the user can use
          // once connectivity returns.
        }
        await credentials.set(API_KEY_REF, key)
        const catalog = await refreshCatalog(ctx, { force: true })
        return rpcResult({
          saved: true,
          warning: catalog.error,
          catalog: { source: catalog.source, count: catalog.models.length, error: catalog.error },
        })
      }
      case 'clearKey': {
        const credentials = ctx.get('credentials')
        if (credentials === undefined || typeof credentials.unset !== 'function') {
          return rpcError('UNAVAILABLE', 'The credentials service is not mounted in this profile.')
        }
        await credentials.unset(API_KEY_REF)
        return rpcResult({ cleared: true })
      }
      case 'refreshModels': {
        const catalog = await refreshCatalog(ctx, { force: true, refreshLimits: true })
        return rpcResult({ source: catalog.source, count: catalog.models.length, error: catalog.error, apiStatus: catalog.apiStatus, at: catalog.at })
      }
      case 'setPlan': {
        if (!isPlainObject(payload) || (payload.plan !== 'personal' && payload.plan !== 'team')) {
          return rpcError('bad-request', 'plan must be "personal" or "team"')
        }
        await mutateState((state) => ({ ...state, plan: payload.plan }))
        const catalog = await refreshCatalog(ctx, { force: true, plan: payload.plan })
        return rpcResult({ plan: payload.plan, source: catalog.source, count: catalog.models.length, error: catalog.error })
      }
      case 'setRetryPolicy': {
        if (!isPlainObject(payload)) return rpcError('bad-request', 'payload must be an object')
        const current = (await readState()).retryPolicy
        const next = { ...current, backoff: { ...current.backoff } }
        if (payload.maxRetries !== undefined) {
          const value = Number(payload.maxRetries)
          if (!Number.isSafeInteger(value) || value < 0 || value > 20) return rpcError('bad-request', 'maxRetries must be an integer between 0 and 20')
          next.maxRetries = value
        }
        if (payload.initialDelayMs !== undefined) {
          const value = Number(payload.initialDelayMs)
          if (!Number.isFinite(value) || value < 100 || value > 120000) return rpcError('bad-request', 'initialDelayMs must be between 100 and 120000')
          next.backoff.initialDelayMs = Math.round(value)
        }
        if (payload.maxDelayMs !== undefined) {
          const value = Number(payload.maxDelayMs)
          if (!Number.isFinite(value) || value < 1000 || value > 300000) return rpcError('bad-request', 'maxDelayMs must be between 1000 and 300000')
          next.backoff.maxDelayMs = Math.round(value)
        }
        if (next.backoff.initialDelayMs > next.backoff.maxDelayMs) {
          return rpcError('bad-request', 'initialDelayMs must not exceed maxDelayMs')
        }
        await mutateState((state) => ({ ...state, retryPolicy: next }))
        runtime.retryPolicy = next
        try {
          runtime.replaceRoutes?.()
        } catch {
          // Keep the previous registration if replacement is refused.
        }
        return rpcResult({ retryPolicy: next })
      }
      case 'setModel': {
        if (!isPlainObject(payload) || typeof payload.modelId !== 'string' || payload.modelId.length === 0) {
          return rpcError('bad-request', 'modelId is required')
        }
        const modelId = payload.modelId
        const state = await readState()
        const current = isPlainObject(state.overrides[modelId]) ? state.overrides[modelId] : {}
        const next = { ...current }
        if (payload.contextWindow !== undefined) {
          const value = Number(payload.contextWindow)
          if (!Number.isFinite(value) || value < 1024 || value > 10_000_000) return rpcError('bad-request', 'contextWindow must be between 1,024 and 10,000,000')
          next.contextWindow = Math.round(value)
        }
        if (payload.maxTokens !== undefined) {
          const value = Number(payload.maxTokens)
          if (!Number.isFinite(value) || value < 1 || value > 10_000_000) return rpcError('bad-request', 'maxTokens must be between 1 and 10,000,000')
          next.maxTokens = Math.round(value)
        }
        if (payload.defaultEffort !== undefined) {
          if (payload.defaultEffort !== '' && !EFFORT_DEFS.some((effort) => effort.id === payload.defaultEffort)) {
            return rpcError('bad-request', 'unknown reasoning effort')
          }
          if (payload.defaultEffort === '') delete next.defaultEffort
          else next.defaultEffort = payload.defaultEffort
        }
        if (payload.enabled !== undefined) next.enabled = payload.enabled !== false
        if (payload.reset === true) delete state.overrides[modelId]
        else state.overrides[modelId] = next
        await mutateState((value) => ({ ...value, overrides: state.overrides }))
        ctx.emit('llm/models-updated', PROVIDER_ID)
        return rpcResult({ modelId })
      }
      case 'resetModels': {
        await mutateState((state) => ({ ...state, overrides: {} }))
        ctx.emit('llm/models-updated', PROVIDER_ID)
        return rpcResult({ reset: true })
      }
      case 'saveAliyunAk':
        return await saveAliyunAk(ctx, payload)
      case 'clearAliyunAk':
        return await clearAliyunAk(ctx)
      case 'usage':
        return rpcResult(await probeUsage(ctx, runtime.baseURL, payload?.force === true))
      case 'test': {
        const key = await resolveApiKey(ctx)
        if (key === undefined) return rpcError('MISSING_CREDENTIAL', 'No API key is configured.')
        const probe = await loadApiModels(runtime.baseURL, key)
        return rpcResult({
          ok: probe.models.length > 0,
          status: probe.status,
          error: probe.error,
          models: probe.models.slice(0, 8).map((model) => model.id),
        })
      }
      default:
        return rpcError('bad-request', `unknown endpoint "${endpoint}"`)
    }
  } catch (error) {
    return rpcError('internal', error instanceof Error ? error.message : String(error))
  }
}

/* ------------------------------------------------------------------ *
 * Apply
 * ------------------------------------------------------------------ */

export const __test = {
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
  serializeMessages,
  createAdapter,
  buildAcsAuthorization,
  sha256Hex,
}

export function apply(ctx, config = {}) {
  const runtime = {
    baseURL: clampBaseURL(config.baseURL),
    providerName: typeof config.providerName === 'string' && config.providerName.length > 0 ? config.providerName : PROVIDER_NAME,
  }
  activeBaseURL = runtime.baseURL
  const adapter = createAdapter(ctx, runtime)

  let releaseAdapter
  try {
    releaseAdapter = ctx.llm.registerAdapter([PROVIDER_ID], adapter)
    ctx.effect(() => () => releaseAdapter?.(), 'qwen-tokenplan: LLM adapter')
  } catch (error) {
    ctx.logger?.error?.('qwen-tokenplan: failed to register the LLM adapter')
    ctx.logger?.error?.(error)
    throw error
  }
  runtime.replaceRoutes = () => releaseAdapter?.replace?.([PROVIDER_ID])

  // The retry policy is captured at registration; re-register in place when the
  // stored policy loads so the next failed step picks it up.
  void readState().then((state) => {
    runtime.retryPolicy = state.retryPolicy
    try {
      runtime.replaceRoutes()
    } catch {
      // Keep the previous registration if replacement is refused.
    }
  }).catch(() => undefined)

  // Warm the catalog without blocking activation. A network failure keeps the
  // built-in fallback and never prevents the route from registering.
  void ensureCatalog(ctx, false).catch(() => undefined)

  ctx.inject(['connection'], (child) => {
    try {
      const connection = child.get('connection')
      const register = connection?.fetch?.register
      if (typeof register !== 'function') {
        ctx.logger?.warn?.('qwen-tokenplan: connection.fetch.register is unavailable; the settings page cannot load data')
        return
      }
      for (const endpoint of RPC_ENDPOINTS) {
        child.effect(
          () => register(fetchRouteFor(endpoint, ctx, runtime)),
          `qwen-tokenplan: /api/${RPC_PREFIX}${endpoint}`,
        )
      }
    } catch (error) {
      ctx.logger?.warn?.('qwen-tokenplan: failed to register the settings RPC routes')
      ctx.logger?.warn?.(error)
    }
  })
}
