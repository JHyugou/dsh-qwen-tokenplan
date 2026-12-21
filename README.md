# Qwen Token Plan for DeepSeek Harness

Adds an Aliyun Bailian **Qwen Token Plan** provider to DeepSeek Harness. You only need the plan's dedicated `sk-sp-` API key; the endpoint, model catalog, thinking levels, and context controls are handled here.

[GitHub repository](https://github.com/JHyugou/dsh-qwen-tokenplan) · [Report an issue](https://github.com/JHyugou/dsh-qwen-tokenplan/issues)

## Features

- **One key to configure.** The settings page stores the key through the DSH credential seam as `QWEN_TOKENPLAN_API_KEY`. It never writes the key into `cordis.patch.yml`, a model profile, or the plugin's state file.
- **Every chat model in your plan.** The provider registers one route, `qwen-tokenplan`, and advertises the text/vision models in the selected plan. The built-in fallback list covers the current personal plan, and the official model list is used when the endpoint's `/models` route is unavailable.
- **Live catalog.** **Settings → Qwen Token Plan → Refresh models** first asks the Token Plan endpoint for its model list, then falls back to the official Token Plan overview page. New models appear without reinstalling the plugin. The catalog is cached for ten minutes and refreshed in the background; when a refresh sees a new model id it also enriches that model's official metadata automatically.
- **Thinking effort per request.** Every reasoning model exposes only the levels the official Token Plan capability metadata says it supports (for example `qwen4-max`: Off / Low / High / Extra high; `deepseek-v4.1-flash`: Low / High / Max). Non-off levels use the `qwen` thinking format (`enable_thinking: true`), and `reasoning_effort` is sent only to models that accept it. Models that cannot disable thinking do not offer Off.
- **Default thinking per model.** The settings table can set each model's default level. `Automatic` leaves the provider's own default in place.
- **Context and output limits.** Defaults come from the current official Bailian model pages (for example, DeepSeek V4.1 Flash allows 393,216 output tokens and a 1,000,000-token context window). The plugin discovers model pages dynamically from the public official documentation index (`llms.txt`), parses each page's context window, maximum output and `输入模态` table, and caches the result. New models therefore inherit their documented limits and image capability without a code edit; metadata is retried when a new model id appears and re-read after six hours or on **Refresh models**. Expand **Model settings** to edit each model's context-window and max-output values; these per-model overrides take priority and **Reset** / **Reset all** restores defaults. Without a manual max-output override, the documented maximum is only a ceiling: `max_tokens` is clamped to the context remaining after the prompt, and DSH compaction does not reserve the entire maximum for every request (which used to shrink a 1M-token window to roughly 541K usable tokens).
- **Image input for vision models.** `inputModalities` includes `image` from the official `输入模态` documentation and verified Token Plan behaviour (`auto` is verified even though its docs do not list an image modality). Image input is not advertised merely because a model accepts the HTTP field: DeepSeek V4 Pro, V4 Pro 0813 and V4 Flash 0731 accept `image_url` but ignore the image, so they remain text-only. Images attached in user messages and images returned by tools are resized to the route's request limits (2000 px long side, ~4.5 MB encoded) and sent as `image_url` data URLs. Assistant reasoning blocks are replayed through `reasoning_content` so multi-step tool use keeps its plan across turns. A model with no published metadata falls back to family heuristics rather than a single hard-coded list.
- **Usage view.** The page shows locally observed requests and tokens, a best-effort query of the provider's usage endpoints, and direct links to the official Aliyun subscription and usage-detail pages.

## Install

From this directory, with the DSH Desktop profile:

```text
Plugins → Add plugin → install the local directory
```

or from a terminal with the DSH CLI:

```sh
dsh plugin --profile desktop add <absolute path to this directory>
```

The bundle inserts the `qwen-tokenplan` Host row and discovers `client.js` through `dsh.client`.

If you downloaded a ZIP, extract it first and install the extracted `dsh-qwen-tokenplan` directory. Run `npm test` to repeat the adapter and host test suite.

## Configure

1. Open **Settings → Qwen Token Plan**.
2. Paste the `sk-sp-...` Token Plan key and choose **Save and verify**.
3. Pick **Personal** or **Team** to match the subscription.
4. Open the model picker in the composer and select **Qwen Token Plan** and a model.
5. Optional: set a default thinking level, context window, or max output per model.

The default endpoint is:

```text
https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1
```

It is the Beijing Token Plan OpenAI-compatible endpoint. The general Bailian endpoint (`dashscope.aliyuncs.com`) and a general `sk-` key cannot bill against Token Plan.

## Model support

The catalog is filtered to chat-capable models. Image-generation, video-generation, TTS, ASR, realtime, and embedding models are intentionally omitted because they do not speak the chat-completions protocol used by the Harness LLM seam. The `/models` endpoint also lists the internal `decision-model` and `happywan` helpers; both answer `/chat/completions` with HTTP 400 `url error`, so they are omitted too.

Examples in the current personal plan include `qwen4-max`, `qwen3.8-max`, `qwen3.8-flash`, `qwen3.7-max`, `qwen3.7-plus`, `qwen3.6-flash`, the `deepseek-v4.*` family, `glm-5.3`, and `glm-5.2`.

## Usage and quota

The `sk-sp-` key itself cannot read the remaining Credits: the Token Plan gateway exposes no quota fields on `/models`, chat responses, or usage paths (verified against the live endpoint).

To show the **official remaining quota inside DSH**, add an Aliyun AccessKey in the optional **阿里云 AccessKey** card:

1. Create a RAM user with only `AliyunTokenPlanReadOnlyAccess` (read-only) and generate an AccessKey pair.
2. Paste the pair into the card and choose **Save and query**. The pair is stored in the DSH credential store (`QWEN_TOKENPLAN_ACCESS_KEY_ID` / `..._SECRET`), never in config files.
3. The usage card then shows remaining / total Credits, used amount, and the cycle reset time, read from the official ModelStudio OpenAPI (`GetSubscriptionStats`, falling back to `GetSubscriptionSeatDetails`), signed with ACS3-HMAC-SHA256.

Without an AccessKey the plugin still probes the common OpenAI-compatible usage paths, and otherwise shows a clear explanation, console links, and the locally observed token counters.

The local counters are derived from successful responses (`usage` chunks) for this profile. They are not an authoritative Credits balance. Use **Aliyun Console → Token Plan → 我的订阅 / 用量分析** for the real remaining quota and reset time.

## Throttling vs. quota exhaustion

The Token Plan FAQ distinguishes two kinds of HTTP 429:

- `insufficient_quota` / "quota has been exhausted" — the subscription really is out of Credits. This fails the turn (non-retryable) and points you to the console.
- `Requests rate limit exceeded`, `Allocated quota exceeded` (Throttling.RateQuota), concurrency limits — transient TPM/RPM throttling. These are classified `RATE_LIMIT` and retried automatically with exponential backoff (default: up to 8 retries, 5s initial, 120s cap), honoring the upstream `Retry-After` header.

Earlier versions misread any 429 containing "quota" as exhaustion, which surfaced as "当前请求的额度已用尽" even though Credits remained. That is fixed; the retry policy is editable in **Settings → Qwen Token Plan → 限流与重试**.

## Thinking mapping

The model picker offers only levels listed in the official Token Plan metadata for that model:

| Models | Selectable levels | Request fields |
| --- | --- | --- |
| `qwen4-max` | Off, Low, High, Extra high | Off: `enable_thinking: false`; otherwise `enable_thinking: true` + `reasoning_effort` `low`/`high`/`xhigh` |
| `qwen3.8-max`, `qwen3.8-flash` | Low, Medium, Extra high | `enable_thinking: true` + `reasoning_effort` `low`/`medium`/`xhigh` |
| `qwen3.7-*`, `qwen3.6-*`, `kimi-k2.*` | Off, Minimal, Low, Medium, High | `enable_thinking` boolean only; non-off levels are equivalent |
| `deepseek-v4.1-flash*`, `deepseek-v4-flash-0731`, `glm-5.3`, `glm-5.4` | Low, High, Max | `enable_thinking: true` + `reasoning_effort` |
| `deepseek-v4-pro`, `glm-5.2` | High, Max | `enable_thinking: true` + `reasoning_effort` |
| `deepseek-v4-pro-0813` | Low, High, Max | `enable_thinking: true` + `reasoning_effort` |
| `glm-5.1` | Off, High, Max | boolean `enable_thinking` + `reasoning_effort` |
| `kimi-k3.1-pro` | Low, Medium, High, Max | `enable_thinking: true` + `reasoning_effort` |

Models whose metadata does not support disabling thinking omit **Off**; unsupported saved levels are ignored until a valid one is chosen.

## Privacy and safety

- The API key is stored in the DSH credential store and is resolved for each request.
- Conversation content is sent to Aliyun's Token Plan endpoint. Vision models receive images referenced in user messages and tool results as base64 data URLs.
- The plugin makes no request to any host other than the configured Token Plan endpoint, the official `help.aliyun.com` model-list page, the public official model documentation at `docs.bailian.console.aliyun.com` (both without credentials), and — only when an AccessKey is configured — `modelstudio.cn-beijing.aliyuncs.com` for the read-only quota APIs.
- Token Plan is intended for interactive AI tools. Do not use this provider for unattended backend automation where Aliyun's terms prohibit it.

## Files

| File | Purpose |
| --- | --- |
| `index.js` | Host LLM adapter, catalog refresh, credential handling, usage counters, `/api/qwen-tokenplan.*` routes |
| `client.js` | No-build React settings page |
| `cordis.patch.yml` | Inserts the Host row |
| `locale/*.json` | Plugin Manager title and description |
| `icon.svg` | Plugin icon |
| `test/adapter.test.mjs` | Mock-server adapter tests |
| `test/host.test.mjs` | Host routes, credential, catalog and override tests |
| `LICENSE` | MIT license |

## License

MIT © 2026 JHyugou
