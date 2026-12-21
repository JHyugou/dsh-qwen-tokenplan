/**
 * Qwen Token Plan settings page.
 *
 * The browser half is intentionally dependency-free: React comes from the
 * host module table and data arrives over the same-origin `/api` RPC channel
 * the Host registers. No build step is required.
 */
window.__ModuleLoader__.load({
  id: 'dsh-qwen-tokenplan',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const { useEffect, useMemo, useState, useSyncExternalStore } = React
    const h = React.createElement

    const NS = 'dsh-qwen-tokenplan'
    const PREFIX = 'qwen-tokenplan.'
    const CONSOLE_PERSONAL = 'https://bailian.console.aliyun.com/cn-beijing/subscription/token-plan'
    const CONSOLE_TEAM = 'https://bailian.console.aliyun.com/cn-beijing/subscription/uac-admin/organization/usage'

    const zh = {
      navTitle: '千问 Token Plan',
      title: '千问 Token Plan',
      subtitle: '填写 Token Plan 专属 API Key 后即可使用套餐内的全部文本与视觉模型。',
      keyTitle: 'API Key',
      keyHelp: '使用 sk-sp- 开头的 Token Plan 专属 Key，而不是 sk- 开头的百炼通用 Key。Key 保存在 DSH 凭据库中。',
      keyPlaceholder: 'sk-sp-...',
      keySaved: '已配置',
      keyMissing: '未配置',
      keySavedPlaceholder: '已保存（输入新 Key 可替换）',
      sourceStored: '已保存的凭据',
      sourceEnvironment: '环境变量',
      sourceOther: '凭据库',
      keySource: '来源',
      keyWritable: '可写',
      keyMasked: '已保存的 Key',
      show: '显示',
      hide: '隐藏',
      save: '保存并验证',
      saving: '保存中…',
      clear: '删除 Key',
      clearing: '删除中…',
      console: '打开阿里云控制台',
      usageDetail: '查看用量明细',
      docs: '查看官方模型清单',
      plan: '套餐版本',
      planPersonal: '个人版',
      planTeam: '团队版',
      planHelp: '个人版与团队版使用不同的模型清单；切换后会重新读取对应清单。',
      catalogTitle: '模型与上下文',
      catalogMeta: '清单来源',
      catalogUpdated: '更新于',
      catalogCount: '个模型',
      refresh: '刷新模型清单',
      refreshing: '刷新中…',
      searchPlaceholder: '搜索模型 ID 或名称',
      expandModels: '展开模型设置',
      collapseModels: '收起模型设置',
      collapsedModels: '模型设置已收起。展开后可编辑每个模型的上下文长度、最大输出和默认思考强度。',
      sourceApi: 'API 实时清单',
      sourceDocsPersonal: '官方个人版清单',
      sourceDocsTeam: '官方团队版清单',
      sourceBuiltin: '内置清单',
      noModels: '当前清单为空。请检查 API Key 或点击刷新。',
      enabled: '启用',
      model: '模型',
      vision: '视觉',
      reasoning: '思考',
      contextShort: '上下文',
      byModel: '按模型',
      context: '上下文长度',
      maxTokens: '最大输出',
      defaultEffort: '默认思考强度',
      effortAuto: '自动（模型默认）',
      apply: '保存修改',
      applying: '保存中…',
      resetModel: '恢复默认',
      resetAll: '全部恢复默认',
      dirty: '项待保存',
      savedOk: '已保存。',
      savedWarning: '已保存，但模型清单刷新有警告：',
      usageTitle: '用量',
      usageLocal: '本地统计',
      usageHint: '这些数字来自本机成功完成的调用，仅供参考；Token Plan 的实际 Credits 以控制台为准。',
      requests: '调用次数',
      inputTokens: '输入 Token',
      outputTokens: '输出 Token',
      totalTokens: '总 Token',
      cacheReadTokens: '缓存命中',
      reasoningTokens: '思考 Token',
      cacheHitRate: '缓存命中率',
      cacheHitHint: '按 Token 加权的整体命中率 = 缓存命中 ÷（未缓存输入 + 缓存命中）。仅统计本机成功调用，与控制台 Credits 口径不同。',
      lastCall: '最近调用',
      quotaTitle: '套餐额度',
      quotaRefresh: '刷新额度',
      quotaRefreshing: '查询中…',
      quotaNotAvailable: 'Token Plan 尚未向 sk-sp Key 开放公共额度查询接口。',
      quotaNoKey: '保存 API Key 后再刷新额度。',
      quotaConsoleHint: '请到阿里云控制台查看剩余 Credits、重置时间和消耗明细。',
      quotaEndpoint: '查询地址',
      quotaRemaining: '剩余',
      quotaTotal: '总额',
      quotaUsed: '已用',
      quotaResetAt: '重置',
      quotaSupported: '已从接口读取额度信息。',
      quotaOfficial: '官方额度（阿里云 OpenAPI）',
      akTitle: '阿里云 AccessKey（可选，用于查询剩余额度）',
      akHelp: 'sk-sp Key 查不到剩余额度。填写只读 RAM 子账号的 AccessKey（建议仅授予 AliyunTokenPlanReadOnlyAccess），即可在 DSH 内直接显示剩余 Credits 与重置时间。凭据同样保存在 DSH 凭据库。',
      akId: 'AccessKey ID',
      akSecret: 'AccessKey Secret',
      akSave: '保存并查询',
      akClear: '移除 AccessKey',
      akConfigured: '已配置',
      akMissing: '未配置（显示本地统计与控制台链接）',
      akVerified: 'AccessKey 验证通过，额度已可在本页查看。',
      akFailed: 'AccessKey 已保存，但额度查询失败：',
      retryTitle: '限流与重试',
      retryHelp: '上游限流（TPM/RPM/并发）属于瞬时错误，插件会按退避自动重试；只有真正的额度用尽才会失败。建议保持默认。',
      retryMax: '最大重试次数',
      retryInitial: '初始退避（毫秒）',
      retryMaxDelay: '最大退避（毫秒）',
      retrySave: '保存重试策略',
      quotaError: '额度查询未成功：',
      noKeyNotice: '还没有配置 API Key。保存 Key 后模型选择器会显示千问 Token Plan 模型。',
      catalogError: '模型清单刷新警告：',
      version: '版本',
      baseURL: '接口地址',
      emptyUsage: '还没有记录到调用。',
      units: '次',
      footer: 'Token Plan 仅限在交互式工具中使用；请遵守阿里云的使用规范。',
      error: '操作失败：',
      loading: '加载中…',
      retry: '重试',
      on: '开',
      off: '关',
      close: '关闭',
    }

    const en = {
      navTitle: 'Qwen Token Plan',
      title: 'Qwen Token Plan',
      subtitle: 'Add the dedicated Token Plan API key to use every text and vision model in your plan.',
      keyTitle: 'API key',
      keyHelp: 'Use the sk-sp- Token Plan key, not a general sk- Bailian key. The key is stored in the DSH credential store.',
      keyPlaceholder: 'sk-sp-...',
      keySaved: 'Configured',
      keyMissing: 'Not configured',
      keySavedPlaceholder: 'Saved (type a new key to replace)',
      sourceStored: 'stored credential',
      sourceEnvironment: 'environment',
      sourceOther: 'credential store',
      keySource: 'Source',
      keyWritable: 'Writable',
      keyMasked: 'Saved key',
      show: 'Show',
      hide: 'Hide',
      save: 'Save and verify',
      saving: 'Saving…',
      clear: 'Remove key',
      clearing: 'Removing…',
      console: 'Open Aliyun console',
      usageDetail: 'Usage detail',
      docs: 'Official model list',
      plan: 'Plan',
      planPersonal: 'Personal',
      planTeam: 'Team',
      planHelp: 'Personal and team plans have different model lists. Switching reloads the matching list.',
      catalogTitle: 'Models and context',
      catalogMeta: 'Catalog source',
      catalogUpdated: 'Updated',
      catalogCount: 'models',
      refresh: 'Refresh models',
      refreshing: 'Refreshing…',
      searchPlaceholder: 'Search model ID or name',
      expandModels: 'Show model settings',
      collapseModels: 'Hide model settings',
      collapsedModels: 'Model settings are collapsed. Expand to edit each model’s context window, max output, and default thinking level.',
      sourceApi: 'Live API list',
      sourceDocsPersonal: 'Official personal list',
      sourceDocsTeam: 'Official team list',
      sourceBuiltin: 'Built-in list',
      noModels: 'The catalog is empty. Check the API key or refresh.',
      enabled: 'Enabled',
      model: 'Model',
      vision: 'Vision',
      reasoning: 'Reasoning',
      contextShort: 'ctx',
      byModel: 'By model',
      context: 'Context window',
      maxTokens: 'Max output',
      defaultEffort: 'Default thinking',
      effortAuto: 'Automatic (model default)',
      apply: 'Save changes',
      applying: 'Saving…',
      resetModel: 'Reset',
      resetAll: 'Reset all',
      dirty: 'unsaved',
      savedOk: 'Saved.',
      savedWarning: 'Saved, but catalog refresh reported: ',
      usageTitle: 'Usage',
      usageLocal: 'Local counters',
      usageHint: 'These numbers come from successful calls made by this installation. Actual Token Plan credits are authoritative in the console.',
      requests: 'Requests',
      inputTokens: 'Input tokens',
      outputTokens: 'Output tokens',
      totalTokens: 'Total tokens',
      cacheReadTokens: 'Cache hits',
      reasoningTokens: 'Reasoning tokens',
      cacheHitRate: 'Cache hit rate',
      cacheHitHint: 'Token-weighted rate = cached ÷ (uncached input + cached). Local successful calls only; not the console Credits accounting.',
      lastCall: 'Last call',
      quotaTitle: 'Plan quota',
      quotaRefresh: 'Refresh quota',
      quotaRefreshing: 'Checking…',
      quotaNotAvailable: 'Token Plan does not publish a public quota API for sk-sp keys yet.',
      quotaNoKey: 'Save an API key before refreshing quota.',
      quotaConsoleHint: 'Check remaining credits, reset time, and usage detail in the Aliyun console.',
      quotaEndpoint: 'Endpoint',
      quotaRemaining: 'Remaining',
      quotaTotal: 'Total',
      quotaUsed: 'Used',
      quotaResetAt: 'Resets',
      quotaSupported: 'Quota read from the provider.',
      quotaOfficial: 'Official quota (Aliyun OpenAPI)',
      akTitle: 'Aliyun AccessKey (optional, for remaining quota)',
      akHelp: 'The sk-sp key cannot read remaining quota. Add a read-only RAM AccessKey (AliyunTokenPlanReadOnlyAccess recommended) to show remaining Credits and reset time inside DSH. Stored in the DSH credential store.',
      akId: 'AccessKey ID',
      akSecret: 'AccessKey Secret',
      akSave: 'Save and query',
      akClear: 'Remove AccessKey',
      akConfigured: 'Configured',
      akMissing: 'Not configured (local counters + console link)',
      akVerified: 'AccessKey verified; quota is now visible on this page.',
      akFailed: 'AccessKey saved, but the quota query failed: ',
      retryTitle: 'Throttling and retry',
      retryHelp: 'Upstream throttling (TPM/RPM/concurrency) is transient; the plugin retries with backoff. Only genuine quota exhaustion fails. Defaults are recommended.',
      retryMax: 'Max retries',
      retryInitial: 'Initial backoff (ms)',
      retryMaxDelay: 'Max backoff (ms)',
      retrySave: 'Save retry policy',
      quotaError: 'Quota query failed: ',
      noKeyNotice: 'No API key yet. After saving one, the model selector will list Qwen Token Plan models.',
      catalogError: 'Catalog refresh warning: ',
      version: 'Version',
      baseURL: 'Endpoint',
      emptyUsage: 'No calls recorded yet.',
      units: 'requests',
      footer: 'Token Plan is for interactive tool use only. Follow Alibaba Cloud usage rules.',
      error: 'Action failed: ',
      loading: 'Loading…',
      retry: 'Retry',
      on: 'On',
      off: 'Off',
      close: 'Close',
    }

    const CSS = [
      ".qtp-page{display:flex;flex-direction:column;gap:14px;padding:4px 4px 12px 0;width:100%;max-width:980px;height:fit-content;min-height:0;align-self:flex-start;overflow:visible;box-sizing:border-box;color:var(--dsw-alias-label-primary,CanvasText);font:var(--dsw-font-sm-14,13px/1.55 system-ui,sans-serif)}",
      ".qtp-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap}",
      ".qtp-head h2{margin:0;font-size:18px;line-height:1.35;font-weight:650}",
      ".qtp-sub{margin:4px 0 0;color:var(--dsw-alias-label-tertiary,GrayText);font-size:12px;line-height:1.6}",
      ".qtp-badges{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
      ".qtp-badge{display:inline-flex;align-items:center;gap:6px;padding:3px 9px;border-radius:999px;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.35));background:var(--dsw-alias-bg-layer-2,Canvas);color:var(--dsw-alias-label-secondary,GrayText);font-size:11px;line-height:1.5;white-space:nowrap}",
      ".qtp-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary,GrayText)}",
      ".qtp-dot[data-tone=ok]{background:var(--dsw-alias-state-success-primary,#1a7f37)}",
      ".qtp-dot[data-tone=warn]{background:var(--dsw-alias-state-warn-primary,#9a6700)}",
      ".qtp-dot[data-tone=danger]{background:var(--dsw-alias-state-error-primary,#cf222e)}",
      ".qtp-card{border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.35));border-radius:10px;background:var(--dsw-alias-bg-layer-2,Canvas);padding:14px 16px}",
      ".qtp-card-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:10px}",
      ".qtp-card-head>div:first-child{flex:1 1 260px;min-width:0}",
      ".qtp-card-head>.qtp-row{flex:0 1 auto;min-width:0}",
      ".qtp-card-title{margin:0;font-size:13px;font-weight:650;line-height:1.4}",
      ".qtp-meta{color:var(--dsw-alias-label-tertiary,GrayText);font-size:11px;line-height:1.6;margin:3px 0 0;min-width:0;overflow-wrap:anywhere}",
      ".qtp-help{color:var(--dsw-alias-label-tertiary,GrayText);font-size:11px;line-height:1.6;margin:6px 0 0}",
      ".qtp-row{display:flex;align-items:center;gap:9px;flex-wrap:wrap}",
      ".qtp-key-row .qtp-grow{flex:1 1 260px;min-width:240px}",
      ".qtp-key-foot{margin-top:10px}",
      ".qtp-key-foot .qtp-msg{margin-left:auto}",
      ".qtp-grow{flex:1;min-width:220px}",
      ".qtp-field{display:flex;flex-direction:column;gap:4px;min-width:0}",
      ".qtp-label{font-size:11px;color:var(--dsw-alias-label-secondary,GrayText)}",
      ".qtp-input{box-sizing:border-box;width:100%;padding:6px 9px;border:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.45));border-radius:7px;background:var(--dsw-alias-bg-layer-1,Canvas);color:var(--dsw-alias-label-primary,CanvasText);font:inherit;font-size:12px}",
      ".qtp-input:focus{outline:none;border-color:var(--dsw-alias-brand-primary,LinkText);box-shadow:0 0 0 2px var(--dsw-alias-brand-primary-weak,rgba(49,87,213,.14))}",
      ".qtp-input[data-tone=invalid]{border-color:var(--dsw-alias-state-error-primary,#cf222e)}",
      ".qtp-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:32px;padding:6px 12px;border:.5px solid transparent;border-radius:7px;background:var(--dsw-alias-button-primary-fill,LinkText);color:var(--dsw-alias-label-primary-foreground,Canvas);font:inherit;font-size:12px;line-height:1.2;cursor:pointer;white-space:nowrap}",
      ".qtp-btn:disabled{opacity:.55;cursor:default}",
      ".qtp-btn[data-kind=ghost]{background:transparent;color:var(--dsw-alias-label-secondary,GrayText);border-color:var(--dsw-alias-border-l3,rgba(128,128,128,.4))}",
      ".qtp-btn[data-kind=ghost]:hover:not(:disabled){color:var(--dsw-alias-label-primary,CanvasText);background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15))}",
      ".qtp-btn[data-kind=danger]{background:transparent;color:var(--dsw-alias-state-error-primary,#cf222e);border-color:var(--dsw-alias-state-error-primary,#cf222e)}",
      ".qtp-btn[data-kind=link]{background:transparent;border:0;color:var(--dsw-alias-brand-primary,LinkText);padding:0;font-size:11px}",
      ".qtp-seg{display:inline-flex;border:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.45));border-radius:7px;overflow:hidden}",
      ".qtp-seg button{appearance:none;border:0;border-right:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.45));background:transparent;color:var(--dsw-alias-label-secondary,GrayText);padding:5px 12px;font:inherit;font-size:12px;cursor:pointer}",
      ".qtp-seg button:last-child{border-right:0}",
      ".qtp-seg button[data-on=true]{background:var(--dsw-alias-interactive-bg-selected,rgba(49,87,213,.12));color:var(--dsw-alias-label-primary,CanvasText);font-weight:600}",
      ".qtp-model-list{display:flex;flex-direction:column;max-height:360px;overflow-y:auto;padding-right:4px;scrollbar-width:thin;scrollbar-color:var(--dsw-alias-border-l4,rgba(128,128,128,.45)) transparent}",
      ".qtp-model-list::-webkit-scrollbar{width:8px}",
      ".qtp-model-list::-webkit-scrollbar-thumb{background:var(--dsw-alias-border-l4,rgba(128,128,128,.45));border-radius:4px}",
      ".qtp-model-row{display:flex;flex-direction:column;gap:8px;padding:10px 2px;border-bottom:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.22))}",
      ".qtp-model-row:last-child{border-bottom:0}",
      ".qtp-model-head{display:flex;align-items:flex-start;gap:8px;min-width:0}",
      ".qtp-model-check{padding-top:2px;flex:none}",
      ".qtp-model-meta{flex:1;min-width:0}",
      ".qtp-model-controls{display:grid;grid-template-columns:minmax(105px,1fr) minmax(95px,1fr) minmax(150px,1.3fr) auto;gap:8px;align-items:end;padding-left:23px}",
      ".qtp-control{display:flex;flex-direction:column;gap:3px;min-width:0}",
      ".qtp-control .qtp-label{font-size:10px;line-height:1.3}",
      ".qtp-model-name{display:flex;flex-direction:column;gap:2px;min-width:0}",
      ".qtp-model-name strong{font-size:12px;font-weight:600;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".qtp-model-id{color:var(--dsw-alias-label-tertiary,GrayText);font-size:10px;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".qtp-cap{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:3px}",
      ".qtp-tag{display:inline-flex;align-items:center;padding:1px 6px;border-radius:4px;background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15));color:var(--dsw-alias-label-tertiary,GrayText);font-size:10px;line-height:1.5;white-space:nowrap}",
      ".qtp-num{width:100%;min-width:0;text-align:right;font-variant-numeric:tabular-nums}",
      ".qtp-check{width:15px;height:15px;accent-color:var(--dsw-alias-brand-primary,LinkText)}",
      ".qtp-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px}",
      ".qtp-toolbar-actions{margin:0 0 10px}",
      ".qtp-toolbar .qtp-input{flex:1 1 220px;max-width:300px}",
      ".qtp-empty{padding:18px 6px;color:var(--dsw-alias-label-tertiary,GrayText);font-size:12px;text-align:center}",
      ".qtp-notice{padding:9px 12px;border-radius:8px;background:var(--dsw-alias-state-warn-bg,rgba(154,103,0,.1));border:.5px solid var(--dsw-alias-state-warn-primary,#9a6700);color:var(--dsw-alias-label-primary,CanvasText);font-size:12px;line-height:1.6}",
      ".qtp-notice[data-tone=error]{background:var(--dsw-alias-state-error-bg,rgba(207,34,46,.08));border-color:var(--dsw-alias-state-error-primary,#cf222e)}",
      ".qtp-notice[data-tone=ok]{background:var(--dsw-alias-state-success-bg,rgba(26,127,55,.08));border-color:var(--dsw-alias-state-success-primary,#1a7f37)}",
      ".qtp-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px}",
      ".qtp-stat{padding:9px 10px;border-radius:8px;background:var(--dsw-alias-bg-layer-1,Canvas);border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.22))}",
      ".qtp-stat b{display:block;font-size:16px;line-height:1.35;font-variant-numeric:tabular-nums;font-weight:650}",
      ".qtp-stat span{display:block;margin-top:2px;font-size:10px;color:var(--dsw-alias-label-tertiary,GrayText)}",
      ".qtp-progress{height:6px;border-radius:3px;background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16));overflow:hidden;margin:8px 0 4px}",
      ".qtp-progress div{height:100%;border-radius:3px;background:var(--dsw-alias-state-success-primary,#1a7f37)}",
      ".qtp-kv{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:4px 12px;font-size:11px;line-height:1.6}",
      ".qtp-kv span:nth-child(odd){color:var(--dsw-alias-label-tertiary,GrayText)}",
      ".qtp-kv span:nth-child(even){overflow-wrap:anywhere}",
      ".qtp-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px}",
      ".qtp-msg{font-size:11px;line-height:1.6;color:var(--dsw-alias-state-success-primary,#1a7f37)}",
      ".qtp-msg[data-tone=error]{color:var(--dsw-alias-state-error-primary,#cf222e)}",
      ".qtp-msg[data-tone=warn]{color:var(--dsw-alias-state-warn-primary,#9a6700)}",
      ".qtp-footer{color:var(--dsw-alias-label-tertiary,GrayText);font-size:10px;line-height:1.6;padding:0 2px}",
      ".qtp-code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10px;overflow-wrap:anywhere}",
      "@media (max-width:720px){.qtp-model-controls{grid-template-columns:1fr 1fr}.qtp-model-controls .qtp-control:last-child{grid-column:1 / -1}.qtp-model-controls .qtp-btn{justify-self:start}}",
    ].join('\n')

    /* ------------------------------------------------------------------ *
     * RPC store
     * ------------------------------------------------------------------ */

    function createStore(rpc) {
      let state = {
        phase: 'idle',
        status: undefined,
        usage: undefined,
        usagePhase: 'idle',
        error: undefined,
        saving: false,
        refreshing: false,
        usageError: undefined,
        message: undefined,
        messageTone: undefined,
        lastAttemptAt: 0,
      }
      const listeners = new Set()
      const emit = () => { for (const listener of [...listeners]) listener() }
      const set = (patch) => { state = { ...state, ...patch }; emit() }

      function businessError(result) {
        const error = new Error(result?.error?.message ?? 'unknown error')
        error.code = result?.error?.code ?? 'unknown'
        return error
      }

      async function plainCall(endpoint, body) {
        const response = await fetch(`/api/${PREFIX}${endpoint}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body ?? {}),
        })
        let json
        try {
          json = await response.json()
        } catch {
          throw new Error(`HTTP ${response.status}`)
        }
        const result = json?.type === 'server-response' && json.result !== undefined ? json.result : json
        if (result?.ok === true) return result.value
        throw businessError(result)
      }

      async function call(endpoint, payload) {
        const body = payload ?? {}
        if (rpc !== undefined && rpc !== null && typeof rpc.call === 'function') {
          try {
            const result = await rpc.call('/api', PREFIX + endpoint, body)
            if (result?.ok === true) return result.value
            throw businessError(result)
          } catch (error) {
            if (error !== null && typeof error === 'object' && typeof error.code === 'string') throw error
          }
        }
        return plainCall(endpoint, body)
      }

      async function load(force = false) {
        if (!force && state.phase === 'loading') return
        set({ phase: state.status === undefined ? 'loading' : state.phase, error: undefined })
        try {
          const status = await call('status')
          set({ phase: 'ready', status, error: undefined })
          return status
        } catch (error) {
          set({ phase: 'error', error })
          return undefined
        }
      }

      async function refreshUsage(force = true) {
        set({ usagePhase: 'loading', usageError: undefined })
        try {
          const usage = await call('usage', { force })
          set({ usagePhase: 'ready', usage, usageError: undefined })
          return usage
        } catch (error) {
          set({ usagePhase: 'error', usageError: error })
          return undefined
        }
      }

      async function saveKey(apiKey) {
        set({ saving: true, message: undefined, messageTone: undefined })
        try {
          const value = await call('saveKey', { apiKey })
          await load(true)
          set({ saving: false, message: value.warning ? value.warning : 'saved', messageTone: value.warning ? 'warn' : 'ok' })
          return { ok: true, value }
        } catch (error) {
          set({ saving: false, message: error.message, messageTone: 'error' })
          return { ok: false, error }
        }
      }

      async function clearKey() {
        set({ saving: true, message: undefined, messageTone: undefined })
        try {
          await call('clearKey')
          await load(true)
          set({ saving: false, message: 'saved', messageTone: 'ok' })
          return { ok: true }
        } catch (error) {
          set({ saving: false, message: error.message, messageTone: 'error' })
          return { ok: false, error }
        }
      }

      async function refreshModels() {
        set({ refreshing: true, message: undefined, messageTone: undefined })
        try {
          const value = await call('refreshModels')
          await load(true)
          set({ refreshing: false, message: value.error ? value.error : 'saved', messageTone: value.error ? 'warn' : 'ok' })
          return { ok: true, value }
        } catch (error) {
          set({ refreshing: false, message: error.message, messageTone: 'error' })
          return { ok: false, error }
        }
      }

      async function setPlan(plan) {
        set({ refreshing: true, message: undefined, messageTone: undefined })
        try {
          const value = await call('setPlan', { plan })
          await load(true)
          set({ refreshing: false, message: value.error ? value.error : 'saved', messageTone: value.error ? 'warn' : 'ok' })
          return { ok: true, value }
        } catch (error) {
          set({ refreshing: false, message: error.message, messageTone: 'error' })
          return { ok: false, error }
        }
      }

      async function saveModel(modelId, patch) {
        set({ saving: true, message: undefined, messageTone: undefined })
        try {
          await call('setModel', { modelId, ...patch })
          await load(true)
          set({ saving: false, message: 'saved', messageTone: 'ok' })
          return { ok: true }
        } catch (error) {
          set({ saving: false, message: error.message, messageTone: 'error' })
          return { ok: false, error }
        }
      }

      async function resetModels() {
        set({ saving: true, message: undefined, messageTone: undefined })
        try {
          await call('resetModels')
          await load(true)
          set({ saving: false, message: 'saved', messageTone: 'ok' })
          return { ok: true }
        } catch (error) {
          set({ saving: false, message: error.message, messageTone: 'error' })
          return { ok: false, error }
        }
      }

      async function saveAliyunAk(accessKeyId, accessKeySecret) {
        set({ saving: true })
        try {
          const value = await call('saveAliyunAk', { accessKeyId, accessKeySecret })
          await load(true)
          set({ saving: false })
          return { ok: true, value }
        } catch (error) {
          set({ saving: false })
          return { ok: false, error }
        }
      }

      async function clearAliyunAk() {
        set({ saving: true })
        try {
          await call('clearAliyunAk')
          await load(true)
          set({ saving: false })
          return { ok: true }
        } catch (error) {
          set({ saving: false })
          return { ok: false, error }
        }
      }

      async function setRetryPolicy(patch) {
        set({ saving: true })
        try {
          const value = await call('setRetryPolicy', patch)
          await load(true)
          set({ saving: false })
          return { ok: true, value }
        } catch (error) {
          set({ saving: false })
          return { ok: false, error }
        }
      }

      function clearMessage() {
        set({ message: undefined, messageTone: undefined })
      }

      return {
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener) },
        getSnapshot: () => state,
        load,
        refreshUsage,
        saveKey,
        clearKey,
        saveAliyunAk,
        clearAliyunAk,
        setRetryPolicy,
        refreshModels,
        setPlan,
        saveModel,
        resetModels,
        clearMessage,
      }
    }

    /* ------------------------------------------------------------------ *
     * Formatting
     * ------------------------------------------------------------------ */

    function fmtNum(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '0'
      return Math.round(value).toLocaleString('en-US')
    }

    function isZh() {
      const lang = (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) || 'zh-CN'
      return String(lang).toLowerCase().startsWith('zh')
    }

    function fmtTokens(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '0'
      const abs = Math.abs(value)
      if (isZh()) {
        if (abs >= 1e8) return `${(value / 1e8).toFixed(2)}亿`
        if (abs >= 1e4) return `${(value / 1e4).toFixed(1)}万`
        return Math.round(value).toLocaleString('en-US')
      }
      if (abs >= 1e9) return `${(value / 1e9).toFixed(2)}B`
      if (abs >= 1e6) return `${(value / 1e6).toFixed(2)}M`
      if (abs >= 1e3) return `${(value / 1e3).toFixed(1)}K`
      return Math.round(value).toLocaleString('en-US')
    }

    function fmtPercent(numerator, denominator) {
      if (typeof numerator !== 'number' || typeof denominator !== 'number' || !Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return '—'
      return `${((numerator / denominator) * 100).toFixed(1)}%`
    }

    function fmtTime(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      try {
        return new Date(value).toLocaleString(undefined, { hour12: false })
      } catch {
        return new Date(value).toISOString()
      }
    }

    function fmtReset(value) {
      if (value === undefined) return '—'
      if (typeof value === 'number' && value > 0) {
        const ms = value < 10_000_000_000 ? value * 1000 : value
        return fmtTime(ms)
      }
      if (typeof value === 'string') {
        const parsed = Date.parse(value)
        if (Number.isFinite(parsed)) return fmtTime(parsed)
        return value
      }
      return '—'
    }

    function sourceLabel(t, source) {
      if (source === 'api') return t('sourceApi')
      if (source === 'docs-team') return t('sourceDocsTeam')
      if (source === 'docs-personal') return t('sourceDocsPersonal')
      return t('sourceBuiltin')
    }

    function keySourceLabel(t, source) {
      if (source === undefined || source === null || source === '') return ''
      const value = String(source).toLowerCase()
      if (value === 'file' || value === 'stored' || value.includes('credential')) return t('sourceStored')
      if (value.includes('env')) return t('sourceEnvironment')
      return String(source).slice(0, 32)
    }

    /* ------------------------------------------------------------------ *
     * Components
     * ------------------------------------------------------------------ */

    function Badge({ tone, children }) {
      return h('span', { className: 'qtp-badge' },
        h('span', { className: 'qtp-dot', 'data-tone': tone ?? 'neutral' }),
        children,
      )
    }

    function Card({ title, meta, actions, children }) {
      return h('section', { className: 'qtp-card' },
        h('div', { className: 'qtp-card-head' },
          h('div', null,
            h('h3', { className: 'qtp-card-title' }, title),
            meta !== undefined ? h('p', { className: 'qtp-meta' }, meta) : null,
          ),
          actions !== undefined ? h('div', { className: 'qtp-row' }, actions) : null,
        ),
        children,
      )
    }

    function Notice({ tone, children }) {
      return h('div', { className: 'qtp-notice', 'data-tone': tone ?? 'warn' }, children)
    }

    function Stat({ label, value, title }) {
      return h('div', { className: 'qtp-stat', title },
        h('b', null, value),
        h('span', null, label),
      )
    }

    function KeyCard({ t, status, store, snapshot }) {
      const [draft, setDraft] = useState('')
      const [reveal, setReveal] = useState(false)
      const [busy, setBusy] = useState(false)
      const configured = status?.key?.configured === true
      const masked = status?.key?.masked
      const source = status?.key?.source

      async function save() {
        if (draft.trim().length === 0) return
        setBusy(true)
        await store.saveKey(draft.trim())
        setBusy(false)
        setDraft('')
      }

      async function clear() {
        setBusy(true)
        await store.clearKey()
        setBusy(false)
        setDraft('')
      }

      const sourceText = keySourceLabel(t, source)
      return h(Card, {
        title: t('keyTitle'),
        meta: configured
          ? [t('keySaved'), sourceText ? `${t('keySource')}: ${sourceText}` : ''].filter(Boolean).join(' · ')
          : t('keyMissing'),
      },
        h('div', { className: 'qtp-row qtp-key-row' },
          h('div', { className: 'qtp-field qtp-grow' },
            h('input', {
              id: 'qtp-key',
              className: 'qtp-input',
              type: reveal ? 'text' : 'password',
              autoComplete: 'new-password',
              spellCheck: false,
              'aria-label': t('keyTitle'),
              title: masked,
              placeholder: configured ? t('keySavedPlaceholder') : t('keyPlaceholder'),
              value: draft,
              onChange: (event) => setDraft(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') void save() },
            }),
          ),
          h('button', {
            type: 'button',
            className: 'qtp-btn',
            'data-kind': 'ghost',
            onClick: () => setReveal((value) => !value),
            disabled: draft.length === 0,
          }, reveal ? t('hide') : t('show')),
          h('button', {
            type: 'button',
            className: 'qtp-btn',
            onClick: save,
            disabled: busy || snapshot.saving || draft.trim().length === 0,
          }, busy || snapshot.saving ? t('saving') : t('save')),
          configured
            ? h('button', {
              type: 'button',
              className: 'qtp-btn',
              'data-kind': 'danger',
              onClick: clear,
              disabled: busy || snapshot.saving,
            }, busy ? t('clearing') : t('clear'))
            : null,
        ),
        h('p', { className: 'qtp-help' }, t('keyHelp')),
        configured ? null : h('p', { className: 'qtp-help' }, t('noKeyNotice')),
        h('div', { className: 'qtp-row qtp-key-foot' },
          h('a', {
            className: 'qtp-btn',
            'data-kind': 'ghost',
            href: status?.consoleUrl ?? CONSOLE_PERSONAL,
            target: '_blank',
            rel: 'noreferrer noopener',
          }, t('console')),
          snapshot.message !== undefined
            ? h('span', {
              className: 'qtp-msg',
              'data-tone': snapshot.messageTone === 'error' ? 'error' : snapshot.messageTone === 'warn' ? 'warn' : undefined,
            }, snapshot.message === 'saved' ? t('savedOk') : snapshot.message)
            : null,
        ),
      )
    }

    function ModelRow({ t, model, edit, onChange, onReset, disabled }) {
      const value = edit ?? {}
      const context = value.contextWindow ?? model.contextWindow
      const maxTokens = value.maxTokens ?? model.maxTokens
      const effort = value.defaultEffort ?? model.defaultEffort ?? ''
      const enabled = value.enabled ?? model.enabled
      const efforts = Array.isArray(model.efforts) ? model.efforts : []
      return h('div', { className: 'qtp-model-row' },
        h('div', { className: 'qtp-model-head' },
          h('div', { className: 'qtp-model-check' },
            h('input', {
              className: 'qtp-check',
              type: 'checkbox',
              checked: enabled,
              disabled,
              onChange: (event) => onChange({ enabled: event.target.checked }),
              'aria-label': `${t('enabled')} ${model.name}`,
            }),
          ),
          h('div', { className: 'qtp-model-meta' },
            h('div', { className: 'qtp-model-name' },
              h('strong', { title: model.name }, model.name),
              h('span', { className: 'qtp-model-id', title: model.id }, model.id),
            ),
            h('div', { className: 'qtp-cap' },
              model.vision ? h('span', { className: 'qtp-tag' }, t('vision')) : null,
              model.reasoning ? h('span', { className: 'qtp-tag' }, t('reasoning')) : null,
              model.contextWindow ? h('span', { className: 'qtp-tag' }, `${Math.round(model.contextWindow / 1000)}K ${t('contextShort')}`) : null,
            ),
          ),
        ),
        h('div', { className: 'qtp-model-controls' },
          h('label', { className: 'qtp-control' },
            h('span', { className: 'qtp-label' }, t('context')),
            h('input', {
              className: 'qtp-input qtp-num',
              type: 'number',
              min: 1024,
              step: 1024,
              value: context,
              disabled,
              onChange: (event) => onChange({ contextWindow: Number(event.target.value) }),
            }),
          ),
          h('label', { className: 'qtp-control' },
            h('span', { className: 'qtp-label' }, t('maxTokens')),
            h('input', {
              className: 'qtp-input qtp-num',
              type: 'number',
              min: 1,
              step: 1024,
              value: maxTokens,
              disabled,
              onChange: (event) => onChange({ maxTokens: Number(event.target.value) }),
            }),
          ),
          h('label', { className: 'qtp-control' },
            h('span', { className: 'qtp-label' }, t('defaultEffort')),
            model.reasoning && efforts.length > 0
              ? h('select', {
                className: 'qtp-input',
                value: effort,
                disabled,
                onChange: (event) => onChange({ defaultEffort: event.target.value }),
              },
              h('option', { value: '' }, t('effortAuto')),
              ...efforts.map((item) => h('option', { key: item.id, value: item.id }, item.name)),
              )
              : h('span', { className: 'qtp-meta' }, '—'),
          ),
          h('button', {
            type: 'button',
            className: 'qtp-btn',
            'data-kind': 'link',
            disabled,
            onClick: onReset,
          }, t('resetModel')),
        ),
      )
    }

    function ModelsCard({ t, status, store, snapshot }) {
      const [query, setQuery] = useState('')
      const [expanded, setExpanded] = useState(false)
      const [edits, setEdits] = useState({})
      const models = Array.isArray(status?.models) ? status.models : []
      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase()
        if (needle.length === 0) return models
        return models.filter((model) => model.id.toLowerCase().includes(needle) || model.name.toLowerCase().includes(needle))
      }, [models, query])
      const dirty = Object.keys(edits).length

      function update(id, patch) {
        setEdits((current) => ({
          ...current,
          [id]: { ...(current[id] ?? {}), ...patch },
        }))
      }

      async function saveAll() {
        for (const [modelId, patch] of Object.entries(edits)) {
          const result = await store.saveModel(modelId, patch)
          if (!result.ok) return
        }
        setEdits({})
      }

      async function resetModel(modelId) {
        setEdits((current) => {
          const next = { ...current }
          delete next[modelId]
          return next
        })
        await store.saveModel(modelId, { reset: true })
      }

      async function resetAll() {
        setEdits({})
        await store.resetModels()
      }

      const source = status?.catalog?.source
      const updated = status?.catalog?.updatedAt
      return h(Card, {
        title: t('catalogTitle'),
        meta: h('span', null,
          `${t('catalogMeta')}: ${sourceLabel(t, source)} · ${models.length} ${t('catalogCount')}`,
          updated ? ` · ${t('catalogUpdated')} ${fmtTime(updated)}` : '',
        ),
      },
        h('div', { className: 'qtp-toolbar qtp-toolbar-actions' },
          h('button', {
            type: 'button',
            className: 'qtp-btn',
            'data-kind': 'ghost',
            onClick: () => setExpanded((value) => !value),
          }, expanded ? t('collapseModels') : t('expandModels')),
          h('button', {
            type: 'button',
            className: 'qtp-btn',
            'data-kind': 'ghost',
            onClick: () => { void store.refreshModels() },
            disabled: snapshot.refreshing,
          }, snapshot.refreshing ? t('refreshing') : t('refresh')),
          h('button', {
            type: 'button',
            className: 'qtp-btn',
            onClick: saveAll,
            disabled: dirty === 0 || snapshot.saving,
          }, snapshot.saving ? t('applying') : `${t('apply')}${dirty > 0 ? ` (${dirty})` : ''}`),
          h('button', {
            type: 'button',
            className: 'qtp-btn',
            'data-kind': 'ghost',
            onClick: resetAll,
            disabled: snapshot.saving,
          }, t('resetAll')),
        ),
        status?.catalog?.error ? h(Notice, { tone: 'warn' }, `${t('catalogError')}${status.catalog.error}`) : null,
        expanded
          ? h('div', null,
            h('div', { className: 'qtp-toolbar' },
              h('input', {
                className: 'qtp-input',
                style: { maxWidth: 300 },
                type: 'search',
                placeholder: t('searchPlaceholder'),
                value: query,
                onChange: (event) => setQuery(event.target.value),
              }),
              dirty > 0 ? h('span', { className: 'qtp-msg', 'data-tone': 'warn' }, `${dirty} ${t('dirty')}`) : null,
            ),
            filtered.length === 0
              ? h('div', { className: 'qtp-empty' }, t('noModels'))
              : h('div', { className: 'qtp-model-list' },
                ...filtered.map((model) => h(ModelRow, {
                  key: model.id,
                  t,
                  model,
                  edit: edits[model.id],
                  disabled: snapshot.saving,
                  onChange: (patch) => update(model.id, patch),
                  onReset: () => resetModel(model.id),
                })),
              ),
          )
          : h('p', { className: 'qtp-help', style: { margin: '2px 0 0' } }, t('collapsedModels')),
      )
    }

    function AliyunAkCard({ t, status, store, snapshot }) {
      const [id, setId] = useState('')
      const [secret, setSecret] = useState('')
      const [busy, setBusy] = useState(false)
      const [note, setNote] = useState(undefined)
      const configured = status?.aliyunAk?.configured === true

      async function save() {
        if (id.trim().length === 0 || secret.trim().length === 0) return
        setBusy(true)
        const result = await store.saveAliyunAk(id.trim(), secret.trim())
        setBusy(false)
        if (result.ok) {
          setId('')
          setSecret('')
          setNote(result.value?.verified
            ? { tone: 'ok', text: t('akVerified') }
            : { tone: 'warn', text: `${t('akFailed')}${result.value?.error ?? result.value?.code ?? ''}` })
          void store.refreshUsage(true)
        } else {
          setNote({ tone: 'error', text: `${t('error')}${result.error?.message ?? ''}` })
        }
      }

      async function clear() {
        setBusy(true)
        const result = await store.clearAliyunAk()
        setBusy(false)
        setNote(result.ok ? { tone: 'ok', text: t('savedOk') } : { tone: 'error', text: `${t('error')}${result.error?.message ?? ''}` })
        void store.refreshUsage(true)
      }

      return h(Card, {
        title: t('akTitle'),
        meta: configured ? t('akConfigured') : t('akMissing'),
      },
        h('div', { className: 'qtp-row qtp-key-row' },
          h('div', { className: 'qtp-field qtp-grow' },
            h('input', {
              className: 'qtp-input',
              type: 'text',
              autoComplete: 'off',
              spellCheck: false,
              'aria-label': t('akId'),
              placeholder: t('akId'),
              value: id,
              onChange: (event) => setId(event.target.value),
            }),
          ),
          h('div', { className: 'qtp-field qtp-grow' },
            h('input', {
              className: 'qtp-input',
              type: 'password',
              autoComplete: 'new-password',
              spellCheck: false,
              'aria-label': t('akSecret'),
              placeholder: t('akSecret'),
              value: secret,
              onChange: (event) => setSecret(event.target.value),
              onKeyDown: (event) => { if (event.key === 'Enter') void save() },
            }),
          ),
          h('button', {
            type: 'button',
            className: 'qtp-btn',
            onClick: save,
            disabled: busy || snapshot.saving || id.trim().length === 0 || secret.trim().length === 0,
          }, busy ? t('saving') : t('akSave')),
          configured
            ? h('button', {
              type: 'button',
              className: 'qtp-btn',
              'data-kind': 'danger',
              onClick: clear,
              disabled: busy || snapshot.saving,
            }, t('akClear'))
            : null,
        ),
        h('p', { className: 'qtp-help' }, t('akHelp')),
        note ? h('p', { className: 'qtp-msg', 'data-tone': note.tone === 'ok' ? undefined : note.tone }, note.text) : null,
      )
    }

    function RetryCard({ t, status, store, snapshot }) {
      const policy = status?.retryPolicy ?? {}
      const backoff = policy.backoff ?? {}
      const [maxRetries, setMaxRetries] = useState(String(policy.maxRetries ?? 5))
      const [initial, setInitial] = useState(String(backoff.initialDelayMs ?? 2000))
      const [maxDelay, setMaxDelay] = useState(String(backoff.maxDelayMs ?? 90000))
      const [busy, setBusy] = useState(false)
      const [note, setNote] = useState(undefined)

      async function save() {
        setBusy(true)
        const result = await store.setRetryPolicy({
          maxRetries: Number(maxRetries),
          initialDelayMs: Number(initial),
          maxDelayMs: Number(maxDelay),
        })
        setBusy(false)
        setNote(result.ok ? { tone: 'ok', text: t('savedOk') } : { tone: 'error', text: `${t('error')}${result.error?.message ?? ''}` })
      }

      return h(Card, { title: t('retryTitle'), meta: t('retryHelp') },
        h('div', { className: 'qtp-row qtp-key-row' },
          h('label', { className: 'qtp-control qtp-grow' },
            h('span', { className: 'qtp-label' }, t('retryMax')),
            h('input', { className: 'qtp-input qtp-num', type: 'number', min: 0, max: 20, value: maxRetries, onChange: (e) => setMaxRetries(e.target.value) }),
          ),
          h('label', { className: 'qtp-control qtp-grow' },
            h('span', { className: 'qtp-label' }, t('retryInitial')),
            h('input', { className: 'qtp-input qtp-num', type: 'number', min: 100, step: 100, value: initial, onChange: (e) => setInitial(e.target.value) }),
          ),
          h('label', { className: 'qtp-control qtp-grow' },
            h('span', { className: 'qtp-label' }, t('retryMaxDelay')),
            h('input', { className: 'qtp-input qtp-num', type: 'number', min: 1000, step: 1000, value: maxDelay, onChange: (e) => setMaxDelay(e.target.value) }),
          ),
          h('button', { type: 'button', className: 'qtp-btn', onClick: save, disabled: busy || snapshot.saving }, busy ? t('saving') : t('retrySave')),
        ),
        note ? h('p', { className: 'qtp-msg', 'data-tone': note.tone === 'ok' ? undefined : note.tone }, note.text) : null,
      )
    }

    function UsageCard({ t, status, snapshot, store }) {
      const local = snapshot.usage?.local ?? status?.usage ?? {}
      const quota = snapshot.usage
      const usagePhase = snapshot.usagePhase
      const byModel = local?.byModel && typeof local.byModel === 'object' ? local.byModel : {}
      const models = Object.entries(byModel)
        .sort(([, a], [, b]) => (b.totalTokens ?? 0) - (a.totalTokens ?? 0))
        .slice(0, 6)
      const supported = quota?.supported === true
      const remaining = quota?.remaining
      const total = quota?.total
      const used = quota?.used
      const percent = supported && typeof total === 'number' && total > 0 && typeof remaining === 'number'
        ? Math.max(0, Math.min(100, ((total - remaining) / total) * 100))
        : undefined

      return h(Card, {
        title: t('usageTitle'),
        meta: t('usageHint'),
      },
        h('div', { className: 'qtp-toolbar qtp-toolbar-actions' },
          h('button', {
            type: 'button',
            className: 'qtp-btn',
            'data-kind': 'ghost',
            onClick: () => { void store.refreshUsage(true) },
            disabled: usagePhase === 'loading',
          }, usagePhase === 'loading' ? t('quotaRefreshing') : t('quotaRefresh')),
          h('a', {
            className: 'qtp-btn',
            'data-kind': 'ghost',
            href: status?.consoleUrl ?? CONSOLE_PERSONAL,
            target: '_blank',
            rel: 'noreferrer noopener',
          }, t('console')),
        ),
        h('div', { className: 'qtp-stats' },
          h(Stat, { label: t('requests'), value: fmtNum(local?.requests) }),
          h(Stat, { label: t('inputTokens'), value: fmtTokens(local?.inputTokens), title: fmtNum(local?.inputTokens) }),
          h(Stat, { label: t('outputTokens'), value: fmtTokens(local?.outputTokens), title: fmtNum(local?.outputTokens) }),
          h(Stat, { label: t('totalTokens'), value: fmtTokens(local?.totalTokens), title: fmtNum(local?.totalTokens) }),
          h(Stat, { label: t('cacheReadTokens'), value: fmtTokens(local?.cacheReadTokens), title: fmtNum(local?.cacheReadTokens) }),
          h(Stat, { label: t('reasoningTokens'), value: fmtTokens(local?.reasoningTokens), title: fmtNum(local?.reasoningTokens) }),
          h(Stat, { label: t('cacheHitRate'), value: fmtPercent(local?.cacheReadTokens, (local?.inputTokens ?? 0) + (local?.cacheReadTokens ?? 0)), title: t('cacheHitHint') }),
        ),
        local?.lastAt ? h('p', { className: 'qtp-help' }, `${t('lastCall')}: ${fmtTime(local.lastAt)}`) : h('p', { className: 'qtp-help' }, t('emptyUsage')),
        h('div', { style: { marginTop: 10 } },
          h('p', { className: 'qtp-label' }, t('quotaTitle')),
          supported
            ? h('div', null,
              typeof percent === 'number' ? h('div', { className: 'qtp-progress' }, h('div', { style: { width: `${percent}%` } })) : null,
              h('div', { className: 'qtp-kv' },
                h('span', null, t('quotaRemaining')),
                h('span', null, fmtNum(remaining)),
                h('span', null, t('quotaUsed')),
                h('span', null, fmtNum(used)),
                h('span', null, t('quotaTotal')),
                h('span', null, fmtNum(total)),
                h('span', null, t('quotaResetAt')),
                h('span', null, fmtReset(quota.resetAt)),
                h('span', null, t('quotaEndpoint')),
                h('span', { className: 'qtp-code' }, quota.source === 'aliyun-openapi' ? t('quotaOfficial') : (quota.endpoint ?? '—')),
              ),
              h('p', { className: 'qtp-help' }, t('quotaSupported')),
            )
            : h('div', null,
              h(Notice, { tone: usagePhase === 'error' || quota?.reason === 'OPENAPI_ERROR' ? 'error' : 'warn' },
                quota?.reason === 'NO_KEY' ? t('quotaNoKey')
                  : quota?.reason === 'OPENAPI_ERROR' ? `${t('akFailed')}${quota.message ?? quota.errorCode ?? ''}`
                    : t('quotaNotAvailable')),
              h('p', { className: 'qtp-help' }, t('quotaConsoleHint')),
              quota?.lastError ? h('p', { className: 'qtp-help qtp-code' }, `${t('quotaError')}${quota.lastError}`) : null,
              h('div', { className: 'qtp-row', style: { marginTop: 8 } },
                h('a', {
                  className: 'qtp-btn',
                  'data-kind': 'ghost',
                  href: status?.consoleUrl ?? CONSOLE_PERSONAL,
                  target: '_blank',
                  rel: 'noreferrer noopener',
                }, t('console')),
                status?.usageUrl
                  ? h('a', {
                    className: 'qtp-btn',
                    'data-kind': 'ghost',
                    href: status.usageUrl,
                    target: '_blank',
                    rel: 'noreferrer noopener',
                  }, t('usageDetail'))
                  : null,
              ),
            ),
        ),
        models.length > 0
          ? h('div', { style: { marginTop: 12 } },
            h('p', { className: 'qtp-label' }, t('byModel')),
            h('div', { className: 'qtp-kv' },
              ...models.flatMap(([id, value]) => [
                h('span', { key: `${id}-k` }, id),
                h('span', { key: `${id}-v` }, `${fmtTokens(value.totalTokens)} tokens · ${fmtNum(value.requests)} ${t('units')}`),
              ]),
            ),
          )
          : null,
        snapshot.usageError ? h('p', { className: 'qtp-msg', 'data-tone': 'error' }, `${t('error')}${snapshot.usageError.message}`) : null,
      )
    }

    function Page({ store, t }) {
      const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
      const status = snapshot.status

      useEffect(() => {
        void store.load()
      }, [store])

      if (snapshot.phase === 'loading' && status === undefined) {
        return h('div', { className: 'qtp-page' }, h('p', { className: 'qtp-help' }, t('loading')))
      }
      if (snapshot.phase === 'error' && status === undefined) {
        return h('div', { className: 'qtp-page' },
          h(Notice, { tone: 'error' }, `${t('error')}${snapshot.error?.message ?? ''}`),
          h('button', { className: 'qtp-btn', type: 'button', onClick: () => { void store.load(true) } }, t('retry')),
        )
      }

      const configured = status?.key?.configured === true
      const source = status?.catalog?.source
      return h('div', { className: 'qtp-page' },
        h('header', { className: 'qtp-head' },
          h('div', null,
            h('h2', null, t('title')),
            h('p', { className: 'qtp-sub' }, t('subtitle')),
          ),
          h('div', { className: 'qtp-badges' },
            h(Badge, { tone: configured ? 'ok' : 'warn' }, configured ? t('keySaved') : t('keyMissing')),
            h(Badge, { tone: source === 'builtin' ? 'warn' : 'neutral' }, sourceLabel(t, source)),
            h(Badge, { tone: 'neutral' }, `${status?.models?.length ?? 0} ${t('catalogCount')}`),
            h(Badge, { tone: 'neutral' }, `v${status?.version ?? '0.1.0'}`),
          ),
        ),
        h(KeyCard, { t, status, store, snapshot }),
        h(Card, {
          title: t('plan'),
          meta: t('planHelp'),
        },
          h('div', { className: 'qtp-row' },
            h('div', { className: 'qtp-seg' },
              ['personal', 'team'].map((plan) => h('button', {
                key: plan,
                type: 'button',
                'data-on': (status?.plan ?? 'personal') === plan,
                disabled: snapshot.refreshing,
                onClick: () => { if ((status?.plan ?? 'personal') !== plan) void store.setPlan(plan) },
              }, plan === 'personal' ? t('planPersonal') : t('planTeam'))),
            ),
            h('a', {
              className: 'qtp-btn',
              'data-kind': 'ghost',
              href: status?.docsUrl ?? 'https://help.aliyun.com/zh/model-studio/token-plan-overview',
              target: '_blank',
              rel: 'noreferrer noopener',
            }, t('docs')),
          ),
        ),
        h(ModelsCard, { t, status, store, snapshot }),
        h(AliyunAkCard, { t, status, store, snapshot }),
        h(RetryCard, { t, status, store, snapshot }),
        h(UsageCard, { t, status, snapshot, store }),
        h('footer', { className: 'qtp-footer' },
          h('div', { className: 'qtp-kv' },
            h('span', null, t('baseURL')),
            h('span', { className: 'qtp-code' }, status?.baseURL ?? ''),
            h('span', null, t('version')),
            h('span', null, status?.version ?? ''),
          ),
          h('p', { style: { margin: '8px 0 0' } }, t('footer')),
        ),
      )
    }

    /* ------------------------------------------------------------------ *
     * Plugin entry
     * ------------------------------------------------------------------ */

    const inject = ['slots', 'locale']

    function apply(ctx) {
      const warn = (message) => {
        try { console.warn('[dsh-qwen-tokenplan]', message) } catch { /* ignore */ }
      }

      try {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), `${NS}: locale`)
      } catch (error) {
        warn(`locale registration failed: ${error}`)
      }

      try {
        ctx.effect(() => {
          const style = document.createElement('style')
          style.setAttribute('data-plugin', NS)
          style.textContent = CSS
          document.head.appendChild(style)
          return () => style.remove()
        }, `${NS}: styles`)
      } catch (error) {
        warn(`style injection failed: ${error}`)
      }

      const tf = (() => {
        try {
          const bound = ctx.locale.bind(NS)
          return (key) => {
            const value = bound(key)
            return value === undefined || value === null || value === '' ? (zh[key] ?? en[key] ?? key) : value
          }
        } catch {
          return (key) => zh[key] ?? en[key] ?? key
        }
      })()

      let rpc
      try {
        const connection = ctx.get('connection')
        rpc = connection !== null && typeof connection === 'object' ? connection.rpc : undefined
      } catch (error) {
        warn(`connection is unavailable, falling back to same-origin fetch: ${error}`)
      }
      const store = createStore(rpc)

      try {
        ctx.slots.inject('settings.section', () => {
          try {
            return ctx.slots.register({
              name: 'settings.section',
              id: 'qwen-tokenplan',
              order: 96,
              label: () => tf('navTitle'),
              inject: () => ({ store, t: tf }),
            }, Page)
          } catch (error) {
            warn(`settings section registration failed: ${error}`)
            return () => {}
          }
        })
      } catch (error) {
        warn(`settings slot injection failed: ${error}`)
      }
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
