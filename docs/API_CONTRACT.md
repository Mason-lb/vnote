# vnote — API & Data Contract (v1)

This document is the single source of truth for the vnote backend. The frontend is built against this contract. Do not change payload shapes without telling the Lead.

## Product in one line

vnote is a local-first **vocabulary notebook**: save words you meet while reading, keep them in `Inbox`, enrich them from online dictionaries, study them with a DeepSeek (OpenAI-compatible) chat, take free-form notes, and mark them `Done` when mastered.

## Runtime

- Node.js 24, ES modules (`"type": "module"`).
- Express 4 (`express@^4.22.3`). No other runtime deps needed.
- Server: `server/index.js`; default port `8787`, bind `127.0.0.1` for privacy.
- Data dir: `data/` (override with `VNOTE_DATA_DIR`). Main file: `data/vnote.json`. Dictionary cache: `data/cache/dictionary/`.
- Serve built frontend from `dist/` when it exists. In dev, Vite proxies `/api` to port 8787.
- Listen port override: `PORT`.
- Optional `OPEN_BROWSER=1` opens the app URL on boot (Windows/macOS/Linux).
- All API responses are JSON unless noted. Errors: non-2xx with `{ "error": "human readable Chinese message", "code"?: "..." }`.
- Never log API keys.

## Core domain semantics

- A word has `status`: `"learning"` (Inbox) or `"mastered"` (Done).
- A word may belong to zero or more **custom library groups** via `groupIds`.
  - Custom **Inbox library** = words with `status === "learning"` AND `groupIds` contains the group.
  - Custom **Done library** = words with `status === "mastered"` AND `groupIds` contains the group.
  - Therefore a group's two libraries are parallel projections; when a word in `group a` is marked mastered it appears in `Done` **and** `a Done`. Do not physically copy words into a separate done group.
- `Inbox` = all words with `status === "learning"`; `Done` = all words with `status === "mastered"`; `All` = all words.
- A word can belong to multiple custom groups. Deleting a group removes that id from every word but never deletes words.
- Word terms are unique case-insensitively. `POST /api/words` with an existing term adds any supplied groups to the existing word and returns it with `created: false`.

## Entities

### LibraryGroup
```json
{ "id": "grp_xxx", "name": "雅思", "createdAt": "2026-01-01T00:00:00.000Z" }
```

### WordSummary (list payload — no notes/chat bodies)
```json
{
  "id": "wrd_xxx",
  "term": "serendipity",
  "status": "learning",
  "groupIds": ["grp_xxx"],
  "phonetic": "/ˌserənˈdɪpəti/",
  "preview": "The occurrence of events by chance in a happy or beneficial way.",
  "notePreview": "from a novel, p.42",
  "hasDictionary": true,
  "hasChat": false,
  "createdAt": "...",
  "updatedAt": "...",
  "masteredAt": null
}
```
`preview` = first definition (text only, trimmed to ~160 chars), or empty string. `notePreview` = first ~80 chars of note. `phonetic` = preferred phonetic text or empty string.

### WordDetail
```json
{
  "id": "wrd_xxx",
  "term": "serendipity",
  "status": "learning",
  "groupIds": [],
  "phonetic": "/.../",
  "preview": "...",
  "notePreview": "...",
  "hasDictionary": true,
  "hasChat": false,
  "createdAt": "...",
  "updatedAt": "...",
  "masteredAt": null,
  "note": "free-form note text",
  "context": "sentence where I met the word",
  "dictionaryStatus": "ready",
  "dictionaryError": "",
  "dictionary": { "...DictionaryInfo..." },
  "chat": [
    { "id": "msg_xxx", "role": "user", "content": "...", "at": "..." },
    { "id": "msg_yyy", "role": "assistant", "content": "...", "at": "..." }
  ]
}
```
`dictionaryStatus`: `idle | loading | ready | error`. `dictionary` is `null` until ready. `dictionaryError` omitted/empty when none. `chat` oldest-first, max 200 stored messages.

### DictionaryInfo
Normalized from dictionaryapi.dev, optionally enriched by Datamuse:
```json
{
  "word": "serendipity",
  "phonetic": "/.../",
  "phonetics": [
    { "text": "/.../", "audio": "https://...mp3", "sourceUrl": "https://..." }
  ],
  "meanings": [
    {
      "partOfSpeech": "noun",
      "definitions": [
        {
          "definition": "...",
          "example": "...",
          "synonyms": ["..."],
          "antonyms": ["..."]
        }
      ],
      "synonyms": ["..."],
      "antonyms": ["..."]
    }
  ],
  "origin": "",
  "sourceUrls": ["https://en.wiktionary.org/wiki/serendipity"],
  "synonyms": ["chance", "luck"],
  "antonyms": [],
  "related": ["serendipitous", "fluke"],
  "chinese": {
    "source": "youdao",
    "groups": [
      { "partOfSpeech": "n.", "definitions": ["意外发现美好事物的运气，机缘巧合"] }
    ]
  },
  "fetchedAt": "2026-01-01T00:00:00.000Z",
  "source": "dictionaryapi.dev+datamuse"
}
```
All arrays always present (may be empty). `chinese` is always present, `null` when Youdao/DeepSeek could not provide Chinese definitions. Normalize fields defensively; dictionaryapi.dev may omit them.

### AppSettings (never return the raw key)
```json
{
  "llm": {
    "baseUrl": "https://api.deepseek.com",
    "model": "deepseek-chat",
    "hasApiKey": true,
    "apiKeySource": "settings"
  }
}
```
`apiKeySource`: `settings | env | none`. Environment variable: `DEEPSEEK_API_KEY` (fallback). Settings API key wins over env.

### AppState
```json
{
  "groups": [ /* LibraryGroup[] */ ],
  "words": [ /* WordSummary[] */ ],
  "counts": {
    "all": 12,
    "inbox": 9,
    "done": 3,
    "groups": { "grp_xxx": { "inbox": 4, "done": 2 } }
  },
  "settings": { /* AppSettings */ }
}
```

## Endpoints

### Health
`GET /api/health` → `{ "ok": true, "name": "vnote", "version": "1.0.0" }`

### State
`GET /api/state` → `AppState`

### Groups (custom libraries)
- `POST /api/groups` body `{ "name": "雅思" }` → `201 LibraryGroup`. Trim name; 1–24 chars; reject case-insensitive duplicate with 409.
- `PATCH /api/groups/:id` body `{ "name": "..." }` → `LibraryGroup`. 404 if absent.
- `DELETE /api/groups/:id` → `{ "ok": true }`; removes id from all words. Built-in Inbox/Done cannot be deleted (they are not groups).

### Words
- `GET /api/words/:id` → `WordDetail` (404 if absent).
- `POST /api/words` body:
  ```json
  { "term": "serendipity", "groupIds": ["grp_xxx"], "note": "", "context": "" }
  ```
  → `201 { "word": WordDetail, "created": true }`; existing term → `200 { "word": WordDetail, "created": false }` with supplied new groups merged (and any genuinely new note/context appended).
  - `term`: required, trimmed, 1–80 chars. Reject empty/non-string with 400.
  - Unknown group ids are ignored.
  - New words get `status: "learning"`, empty dictionary, empty chat. **Do not** block on dictionary fetch.
- `PATCH /api/words/:id` body may contain any of: `term`, `note`, `context`, `groupIds` (full replacement), `status` (`learning|mastered`).
  - Renaming validates uniqueness (409 on collision).
  - Changing status to mastered sets `masteredAt`; back to learning sets `masteredAt = null`.
  - Returns updated `WordDetail`.
- `DELETE /api/words/:id` → `{ "ok": true }`.
- `POST /api/words/:id/enrich` → `{ "word": WordDetail }`.
  - Sets `dictionaryStatus: "loading"` then fetches dictionary + Datamuse (timeouts 12s total-ish; failures tolerated for Datamuse). On success sets dictionary/ready. On failure sets error + `dictionaryError` and responds 502 with `{ "error": "...", "word": WordDetail }`.
  - Cache normalized dictionary per lowercase term on disk for 30 days; cache hit still updates word. If the word already has dictionary, allow re-fetch (refresh).
  - Idempotent and safe to retry.
- `DELETE /api/words/:id/chat` → `WordDetail` with chat cleared.

### Chat (streaming)
`POST /api/words/:id/chat` body `{ "message": "..." }`, 1–4000 chars.

- Content type `text/event-stream; charset=utf-8`; disable buffering (`X-Accel-Buffering: no`).
- Validation errors (missing word, empty message) → normal JSON 4xx.
- If no API key: `400 { "error": "还没有配置 DeepSeek API Key，请先在设置中填写。", "code": "missing_api_key" }`.
- Otherwise emit SSE events, one JSON object per `data:` line, separated by blank lines:
  ```
  data: {"type":"start","userMessage":{...ChatMessage...}}

  data: {"type":"delta","content":"partial"}

  data: {"type":"done","message":{...assistant ChatMessage...}}
  ```
  On upstream failure after headers sent:
  ```
  data: {"type":"error","error":"..."}

  ```
- Build messages server-side: system prompt + last 20 prior chat messages + new user message. Store the user message immediately; store assistant message when complete. If upstream fails, keep the user message, no assistant message.
- System prompt (Chinese) establishes an English-vocabulary tutor that answers in Chinese by default, uses the current word + dictionary meanings + user's note/context as context, gives concise practical explanations, examples with translations, and never invents an etymology it is unsure about.
- Call upstream: `POST {baseUrl}/chat/completions` (base URL may end in `/v1`; if the baseUrl already ends with `/chat/completions`, use it as-is), body `{ model, messages, stream: true, temperature: 0.7 }`, `Authorization: Bearer <key>`. Parse upstream SSE robustly (`data: [DONE]`, multi-line, keep-alive comments).
- Support client abort: if the request closes, abort upstream; persist nothing extra.
- LLM request timeout 90s.

### Settings
- `GET /api/settings` → `AppSettings`.
- `PUT /api/settings` body:
  ```json
  { "llm": { "apiKey": "sk-...", "baseUrl": "https://api.deepseek.com", "model": "deepseek-chat" } }
  ```
  - Omitted fields keep current value. Empty `apiKey` string keeps current (so the masked UI can save other fields); `"clearApiKey": true` clears the saved key.
  - Validate `baseUrl` starts with `http://` or `https://`; model non-empty if supplied.
  - Return masked `AppSettings`.
  - Persist. Never include apiKey in any response.

### Translation
`POST /api/translate` body `{ "text": "The quick brown fox…" }` (1–2000 chars) → `{ "translation": "…", "source": "mymemory" | "deepseek" }`.
- MyMemory first; DeepSeek fallback only when an API key is configured; 502 `translate_failed` when both fail.
- Used by the reader/capture dialogs for phrases.

### Reading proxy
`GET /api/proxy?url=<encoded>` → remote text (HTML/RSS/Atom/plain text) with upstream content-type preserved.
- http/https only, 2 MB cap, 25s timeout, private/loopback hosts blocked; JSON errors only.
- Required so the browser can fetch RSS/article pages and parse them client-side; the Android APK uses native HTTP directly.
- Books and cached articles are stored in the client's IndexedDB (`vnote-reading`), not in `data/vnote.json`.

### Learning records export / import
`GET /api/export` → attachment JSON in the `vnote.learning` format (`Content-Disposition: attachment; filename="vnote-learning-YYYY-MM-DD-HHmm.json"`). Includes full word details (notes/chat/dictionary) and groups; API key is **never** exported. See [`EXPORT_FORMAT.md`](EXPORT_FORMAT.md).

`POST /api/import` → accepts a merged `vnote.learning` document (`groups`, `words`, `format`, `formatVersion`), normalizes it, replaces groups/words, and preserves the existing settings (including API key). Returns `{ ok, groups, words }`. Max 10,000 words; JSON request limit is 10 MB.

## Persistence schema (`data/vnote.json`)
```json
{
  "version": 1,
  "createdAt": "...",
  "groups": [ /* LibraryGroup */ ],
  "words": [ /* internal Word objects, superset of WordDetail: note, context, dictionary, chat, updatedAt... */ ],
  "settings": {
    "llm": { "apiKey": "", "baseUrl": "https://api.deepseek.com", "model": "deepseek-chat" }
  }
}
```
- Atomic writes: write temp file, fsync optional, rename over. Serialize writes so concurrent PATCHes cannot corrupt the file.
- Create data dir/file on first boot. If file is corrupt, fail loudly rather than silently deleting user data; back up corrupt file to `vnote.corrupt-<timestamp>.json` and start fresh only with a clear log.
- IDs: `wrd_`, `grp_`, `msg_` + random hex (crypto.randomUUID-derived is fine).
- Timestamps ISO strings.

## Frontend contract expectations
- The frontend may call `GET /api/state` on boot and then lazily `GET /api/words/:id`.
- After writing, frontend replaces its summary from the returned `WordDetail` fields (`id, term, status, groupIds, phonetic, preview, notePreview, hasDictionary, hasChat, updatedAt, masteredAt`).
- Counts are recomputed by the frontend from summaries; `/api/state` counts are for initial verification and API completeness.
- Dictionary/LLM network failures must never lose user notes or words.

## Acceptance criteria (backend)
1. `node --test tests/*.test.js` passes offline (mock/inject external dictionary + LLM; no test may require internet or a real API key).
2. Can add group, add word to group, mark mastered, list state: word appears in Inbox→Done and in the group's Inbox→Done projections with correct counts.
3. Notes and context survive a server restart.
4. `POST /api/words/:id/chat` with a fake OpenAI-compatible upstream streams deltas and persists both messages; missing key returns the documented 400.
5. Export omits the API key.
6. Static fallback serves `dist/index.html` for unknown non-API GETs, but `/api/*` never falls back to HTML.

## For the backend teammate
- Own `server/` and `tests/` only. Do **not** edit `src/`, `package.json`, `docs/`, or run GitHub/git write operations.
- Keep runtime deps to `express`; use Node built-ins for everything else. No new npm packages without Lead approval.
- Use the test seam `createApp({ store, dictionaryService, llmService })` (or equivalent) so tests never touch the real network.
- Send the Lead a concise report: files, endpoints, test command/result, anything not implemented.
