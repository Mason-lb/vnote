# vnote 阅读与取词功能 — 内部实现契约

本文件给并行开发的队友使用。页面 UI 由 Lead 编写，下面只定义必须遵守的数据结构和文件边界。

## 中文释义

`DictionaryInfo` 新增字段（前端 `src/types.ts` 已加，后端需同步）：

```ts
interface ChineseDefinitionGroup { partOfSpeech: string; definitions: string[] }
interface ChineseInfo { source: 'youdao' | 'deepseek'; groups: ChineseDefinitionGroup[] }

DictionaryInfo.chinese: ChineseInfo | null
```

- 有道词典来源：`GET https://dict.youdao.com/jsonapi?q=<term>`。
  - 中文释义在 `ec.word[0].trs[].tr[].l.i[]`，字符串形如 `n. 意外发现美好事物的运气，机缘巧合`。
  - 解析时把 `n.` / `vt.` / `adj.` 等前缀抽到 `partOfSpeech`，后面是释义。
  - 只取第一组 `ec.word[0]`，去重、限长。
- 如果 Youdao 没有结果，且当前设置了 DeepSeek API Key，则用 LLM 生成同样结构的中文释义作为 fallback（`source: 'deepseek'`）。
- 失败不应让整个 enrich 失败：`chinese: null` 即可。

## 翻译

`TranslateResult { translation: string; source: 'mymemory' | 'deepseek' | 'youdao' }`

- 文本 1–2000 字符。
- 优先 MyMemory：`https://api.mymemory.translated.net/get?q=<text>&langpair=en%7Czh-CN`，取 `responseData.translatedText`。
- 失败且有 DeepSeek Key 时用 LLM 翻译，source=deepseek。
- 两者都失败返回 502，中文错误信息。
- 单行纯文本返回，保留换行。

## 阅读代理

- `GET /api/proxy?url=<encoded>`：仅允许 http/https；限制响应 2 MB；超时 25s；返回原始文本（content-type 保留 text/html、application/xml、text/xml、text/plain）。
- 不跟随到 `file://` / 内网地址（block hostname localhost、127.0.0.1、::1、私有 IP 段）。
- 用于浏览器里抓 RSS 和文章页，绕过 CORS。APK 内客户端走原生 HTTP 不经此接口。
- 错误 JSON；不可返回 HTML 错误页。

## 阅读数据（客户端 IndexedDB）

书籍与文章存在客户端 IndexedDB（网页版和 APK 都如此），不进入 `data/vnote.json`。

```ts
type BookFormat = 'epub' | 'txt'
interface ReadingProgress { chapter: number; scroll: number }
interface BookMeta {
  id: string
  title: string
  author: string
  format: BookFormat
  chapterCount: number
  createdAt: string
  updatedAt: string
  progress: ReadingProgress
}
interface BookChapter { title: string; paragraphs: string[] }
interface ImportedBook { book: BookMeta; chapters: BookChapter[] }

interface ArticleSource {
  id: string
  name: string
  url: string
  builtin: boolean
}
interface ArticleMeta {
  id: string
  title: string
  url: string
  sourceId: string
  sourceName: string
  publishedAt: string
  excerpt: string
  fetchedAt: string
}
interface ArticleDetail extends ArticleMeta { paragraphs: string[] }
interface RefreshProgress { done: number; total: number; label: string }
interface RefreshResult { added: number; failed: number; errors: string[] }
```

### `src/reading/core/books.ts`

```ts
export async function importBook(file: File): Promise<ImportedBook>
export async function listBooks(): Promise<BookMeta[]>
export async function getBook(bookId: string): Promise<{ meta: BookMeta; chapters: BookChapter[] } | null>
export async function deleteBook(bookId: string): Promise<void>
export async function updateBookProgress(bookId: string, progress: ReadingProgress): Promise<void>
```

- 支持 `.epub` 与 `.txt`。
- EPUB 用 `jszip` 解包：`META-INF/container.xml` → OPF → manifest/spine；按 spine 顺序取 XHTML 文本；用 DOMParser 去 script/style/nav；每章拆 `paragraphs`。
- TXT：UTF-8 优先，失败尝试 `gb18030`；按常见章节标题（第X章/Chapter N）拆分；没有章节则按 8k 字符左右分节。
- IndexedDB DB：`vnote-reading`，stores：`books`、`bookChapters`、`articles`、`sources`、`meta`。书籍全文不要放在 `books` 列表记录里，放 `bookChapters`，key 可用 `${bookId}:${index}`。
- 章节标题从 `<title>` 或第一个 heading 取，fallback `第 N 章`。

### `src/reading/core/articles.ts`

```ts
export const DEFAULT_ARTICLE_SOURCES: ArticleSource[]
export async function listBooks(): ...
export async function listSources(): Promise<ArticleSource[]>
export async function addSource(name: string, url: string): Promise<ArticleSource>
export async function removeSource(id: string): Promise<void>
export async function listArticles(): Promise<ArticleMeta[]>
export async function getArticle(id: string): Promise<ArticleDetail | null>
export async function refreshArticles(onProgress?: (p: RefreshProgress) => void, signal?: AbortSignal): Promise<RefreshResult>
export async function deleteArticle(id: string): Promise<void>
export async function clearArticles(): Promise<void>
```

内置源（已确认本机网络可访问）：
- NPR World/Top: `https://feeds.npr.org/1001/rss.xml`
- ScienceDaily: `https://www.sciencedaily.com/rss/top/science.xml`
- Phys.org: `https://phys.org/rss-feed/`
- Ars Technica: `https://feeds.arstechnica.com/arstechnica/index`

- 获取 RSS：Web 走 `/api/proxy?url=...`；APK 走 `src/native/http.ts` 的 `requestText`。
- 解析 RSS 2.0 `<item>` 与 Atom `<entry>`；每源取最新 5 条。
- 文章正文：优先 RSS 的 `content:encoded`（>400 字符）；否则抓取 `link` 页面，DOMParser 提取 `<article>` 或段落文本。清理 nav/footer/aside/script/style。
- 缓存按 URL 去重；新文章加在最前；最多保留 80 篇；每篇存 `paragraphs`（每段一个字符串）。
- 文章正文抓取失败时，用 RSS description 作为 fallback。
- 提供给 UI 的列表不能包含正文大字段（`ArticleMeta`）。
- 对外部 URL 做基本校验；补全相对链接。

### `src/native/http.ts`
已有 `requestJson` 和 `requestText`，直接使用。

## 外部取词

### 浏览器扩展
`browser-extension/`，由 Lead 或扩展开发队友负责。选择文字 → 打开
`http://127.0.0.1:8787/?capture=<text>&source=<pageUrl>`，由 App 的 CaptureDialog 处理。

### Android
`android/app/src/main/java/com/vnote/app/QuickCapturePlugin.java` + `MainActivity.java`：
- 接收 `ACTION_SEND`（text/plain）和 `ACTION_PROCESS_TEXT`。
- 把选中文字交给 JS：`getPending()` + `notifyListeners('capture', { text })`；JS 消费后清空。
- 产出 `src/capture/nativeCapture.ts`：
```ts
export async function getPendingCapture(): Promise<string | null>
export function addCaptureListener(cb: (text: string) => void): Promise<() => void>
```
- 应用启动/前台恢复时读取；打开 CaptureDialog。
- `android:exported` 已有；在 MainActivity 加两个 intent-filter，并处理 `onNewIntent`。

## 文件边界

- 后端队友：`server/**`、`tests/**`、`src/native/chinese.ts`、`src/native/translate.ts`、`docs/API_READING.md`；不要改 UI/App。
- 阅读核心队友：`src/reading/core/**`；不要改 UI/App/后端。
- Android 队友：`android/app/src/main/**`、`src/capture/**`；不要改其他 src。
- Lead：`src/App.tsx`、`src/components/**`、`src/reading/ui/**`、`src/apiTypes.ts`、`src/httpApi.ts`、`src/native/localApi.ts`、`src/styles.css`、README、扩展。
