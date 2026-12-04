# vnote 阅读功能后端接口（API_READING）

本文档记录阅读/取词相关新增的 HTTP 接口、`DictionaryInfo` 扩展以及 Android 原生客户端模块。
基础契约仍以 `docs/API_CONTRACT.md` 为单一事实来源；本文只补充新增内容。

## 1. 中文释义 `DictionaryInfo.chinese`

`DictionaryInfo` 新增字段（与 `src/types.ts` 的 `ChineseInfo` 一致）：

```jsonc
{
  "word": "serendipity",
  // ...原有字段不变...
  "chinese": {
    "source": "youdao",              // 'youdao' | 'deepseek'
    "groups": [
      { "partOfSpeech": "n.", "definitions": ["意外发现美好事物的运气，机缘巧合"] },
      { "partOfSpeech": "vt.", "definitions": ["偶然发现"] }
    ]
  }
}
```

- 字段**始终存在**：没有中文释义时为 `null`。
- `groups[].partOfSpeech` 保留 `n.` / `vt.` / `adj.` 等前缀（小写）；无词性的行用空字符串。
- `definitions` 已去重、限长（每组最多 8 条，每条最多 200 字符，最多 12 组）。

### 数据来源与降级

1. **有道词典**：`GET https://dict.youdao.com/jsonapi?q=<term>`，解析
   `ec.word[0].trs[].tr[].l.i[]`。请求超时 6s，失败/超时/无结果一律视为“没有中文释义”，
   **不会让 enrich 失败**。
2. **DeepSeek 兜底**：仅当有道没有结果且当前配置了 API Key（settings 或 `DEEPSEEK_API_KEY`）时，
   调用一次非流式 chat completion 生成同样结构，`source: "deepseek"`。
   调用失败同样只得到 `chinese: null`，不影响 enrich。

### 与 `POST /api/words/:id/enrich` 的关系

- 词典服务查询 dictionaryapi.dev + Datamuse 时会并行请求有道；结果中的 `chinese` 随
  DictionaryInfo 一起写入 `data/cache/dictionary/`（30 天缓存）。
- 若缓存写入时有道暂时不可用（`chinese: null`），下次 enrich 会补查一次有道并回写缓存。
- enrich 若拿到 `chinese === null` 且配置了 Key，则尝试 DeepSeek 兜底并写回该词的 dictionary。
- 中文失败不会改变成功响应：enrich 仍然返回 `200 { word: WordDetail }`，只是 `dictionary.chinese` 为 `null`。
- 词典本身失败仍按原契约返回 `502`。

## 2. 翻译 `POST /api/translate`

请求：

```json
{ "text": "hello world" }
```

- `text` 必须是字符串，按字符计 1–2000；空白视为空并返回 400。
- 允许换行，译文保留换行。

成功 `200`：

```json
{ "translation": "你好，世界", "source": "mymemory" }
```

`source`：`mymemory` | `deepseek`。流程：

1. MyMemory：`GET https://api.mymemory.translated.net/get?q=<text>&langpair=en%7Czh-CN`，
   取 `responseData.translatedText`；配额告警（`MYMEMORY WARNING` / `QUERY LENGTH LIMIT`）视为失败。
2. 失败且配置了 DeepSeek Key 时，用非流式 chat completion 翻译，`source: "deepseek"`。
3. 两者都失败：`502 { "error": "翻译服务暂时不可用，请稍后重试。", "code": "translate_failed" }`。

错误（JSON，绝不返回 HTML 错误页）：

| 状态 | code | 场景 |
| --- | --- | --- |
| 400 | `invalid_text` | 缺失/非字符串/空白/超过 2000 字符 |
| 502 | `translate_failed` | MyMemory 与 DeepSeek 均失败 |

## 3. 阅读代理 `GET /api/proxy?url=<encoded>`

浏览器版读取 RSS / 文章正文时用来绕过 CORS（APK 走原生 HTTP，不经过此接口）。

成功：

- 返回远端文本，`Content-Type` 保留上游类型（支持 `text/*`、`application/xml`、
  `application/rss+xml`、`application/atom+xml`、`application/xhtml+xml`、`application/json`）。
- 按响应头 `charset` 解码（缺省 UTF-8），例如 GBK 页面也能正确显示。
- 响应上限 **2 MB**，超时 **25 s**，最多跟随 **5** 次重定向。

安全限制：

- 只允许 `http:` / `https:`；拒绝 `file:`、`ftp:`、`javascript:` 等。
- 拒绝带用户名/密码的 URL。
- 拒绝本机与内网地址：`localhost`、`*.localhost`、`*.local`、`*.internal`、单标签主机名、
  `0.0.0.0`、`127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`、
  `100.64.0.0/10`、`::1`、`fc00::/7`、`fe80::/10`、IPv4-mapped IPv6 等。
- 每一次重定向都会重新校验，防止跳转到内网。

错误（均为 JSON）：

| 状态 | code | 场景 |
| --- | --- | --- |
| 400 | `invalid_url` | 缺失/格式错误/非 http(s)/含用户名密码 |
| 400 | `blocked_host` | 本机或内网地址（含重定向到内网） |
| 413 | `too_large` | 内容超过 2 MB |
| 415 | `unsupported_content_type` | 非文本类型（图片、PDF 等） |
| 502 | `proxy_http` / `proxy_network` / `proxy_redirect` / `proxy_read` | 上游错误/网络失败/重定向过多/读取失败 |
| 504 | `proxy_timeout` | 超时 |

## 4. Android / 原生客户端模块

浏览器和 APK 共用 `src/types.ts` 的类型；APK 端不经过 Express，由以下模块实现同等能力：

### `src/native/chinese.ts`

```ts
export function normalizeChineseInfo(raw: unknown): ChineseInfo | null;
export function parseYoudaoChinese(payload: unknown): ChineseInfo | null;
export async function lookupChinese(term: string): Promise<ChineseInfo | null>;
export function parseLlmChineseReply(reply: string): ChineseInfo | null;
export async function lookupChineseWithLlm(term: string, config: LlmConfig): Promise<ChineseInfo | null>;
export const lookupChineseWithDeepSeek: typeof lookupChineseWithLlm;
export async function lookupChineseWithFallback(
  term: string,
  config?: LlmConfig | null,
): Promise<ChineseInfo | null>;
```

- 全部使用 `src/native/http.ts` 的 `requestJson`；DeepSeek 兜底使用 `completeChat`。
- `lookupChinese` / `lookupChineseWithLlm` 永不抛错，失败返回 `null`。

### `src/native/translate.ts`

```ts
export function parseMyMemoryTranslation(payload: unknown): string;
export async function translateText(text: string, config: LlmConfig): Promise<TranslateResult>;
```

- MyMemory 优先，失败且 `config.apiKey` 非空时走 `completeChat`；都失败抛
  `ApiError('翻译服务暂时不可用，请稍后重试。', 502, 'translate_failed')`。
- `src/native/localApi.ts` 的 `VnoteApi.translate()` 可直接调用
  `translateText(text, state.settings.llm)`。

## 5. 测试

`npm test`（`node --test tests/*.test.js`）全部离线：

- `tests/chinese.test.js`：有道解析/归一化/缓存/enrich 兜底与失败容忍。
- `tests/translate.test.js`：注入 fake fetch 覆盖 MyMemory、DeepSeek、双失败与 key 不泄露。
- `tests/proxy.test.js`：注入 fake fetch 覆盖 content-type、大小限制、重定向、私网拦截与 JSON 错误。
- 已有 44 个测试保持不变（现总计见 `npm test` 输出）。
