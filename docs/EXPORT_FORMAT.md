# vnote 学习记录格式（vnote.learning）

vnote 用一份带版本号的 JSON 文件导出学习记录。目标是让人能读懂、能长期保存，也能在网页版和 Android App 之间迁移。

## 文件名

```text
vnote-learning-2026-12-05-2210.json
```

## 顶层结构

```json
{
  "format": "vnote.learning",
  "formatVersion": 1,
  "appVersion": "1.6.0",
  "exportedAt": "2026-12-05T14:10:00.000Z",
  "createdAt": "2026-11-01T09:00:00.000Z",
  "counts": {
    "groups": 2,
    "words": 42,
    "mastered": 8,
    "notes": 30,
    "chats": 5
  },
  "groups": [
    {
      "id": "grp_a1b2c3",
      "name": "雅思词汇",
      "createdAt": "2026-11-02T10:00:00.000Z"
    }
  ],
  "words": [
    {
      "id": "wrd_9f8e7d",
      "term": "serendipity",
      "status": "learning",
      "groupIds": ["grp_a1b2c3"],
      "note": "在小说里遇见，和 lucky coincidence 有点像。",
      "context": "A fortunate stroke of serendipity brought them together.",
      "dictionaryStatus": "ready",
      "dictionaryError": "",
      "dictionary": { "...": "dictionaryapi.dev + 有道中文释义的完整词典缓存" },
      "chat": [
        {
          "id": "msg_123",
          "role": "user",
          "content": "帮我区分 serendipity 和 luck。",
          "at": "2026-12-01T12:00:00.000Z"
        }
      ],
      "createdAt": "2026-11-20T08:00:00.000Z",
      "updatedAt": "2026-12-01T12:05:00.000Z",
      "masteredAt": null
    }
  ]
}
```

## 字段说明

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `format` | string | 固定为 `vnote.learning`。没有该字段的旧文件按 v1 兼容读取。 |
| `formatVersion` | number | 当前为 `1`。大于当前支持版本时拒绝导入。 |
| `appVersion` | string | 导出时的 App 版本，仅用于排查问题。 |
| `exportedAt` | ISO date | 导出时间。 |
| `createdAt` | ISO date | 学习记录最初创建时间。 |
| `counts` | object | 数量摘要，导入时重新计算，不作为可信数据。 |
| `groups` | array | 自定义词库；`id` 只在文件内有效，导入时会按名称重新映射。 |
| `words` | array | 完整词条，包括笔记、语境、词典缓存和 AI 对话。 |
| `word.status` | `"learning"` / `"mastered"` | 学习状态。 |
| `word.groupIds` | string[] | 引用文件内的 `groups[].id`。 |
| `word.dictionary` | object / null | 完整词典缓存，便于离线恢复；可为空，之后刷新会重新获取。 |
| `word.chat` | array | AI 对话记录，最多保留最近 200 条。 |

## 合并规则

导入永远采用**合并**，不会清空现有记录：

1. 词库按名称（忽略大小写）匹配；不存在则新建。词条里的旧词库 id 会自动映射到新 id。
2. 单词按拼写（忽略大小写）匹配：
   - 新词直接加入。
   - 同名单词合并：词库取并集，笔记/语境不同则追加，AI 对话去重合并。
   - 状态一旦在任一侧是 `mastered`，导入后保持已掌握。
   - 现有词典缓存不会被低版本文件覆盖；缺失的中文释义可以补入。
3. 不会导入 `settings`，因此不会覆盖当前设备的 API Key、模型或外观设置。
4. 导入是幂等的：同一份文件重复导入不会产生重复单词或重复词库。

## 隐私和边界

- **不会导出 API Key**。
- **不包含**阅读空间里的书籍和 RSS 文章缓存（它们保存在 IndexedDB）。
- **不包含**外观背景图片。
- 导入文件上限 20MB、最多 10,000 个单词、1,000 个词库；超过会拒绝。

## 兼容性

- 旧版 `vnote-backup-YYYY-MM-DD.json`（只有 `version: 1`、`groups`、`words`）仍可导入。
- 新版本可以导出旧格式兼容所需的 `version: 1` 字段，但读取时以 `formatVersion` 为准。
- 服务端接口：`GET /api/export`、`POST /api/import`。Android APK 在本地完成同样的读写，不依赖服务端。
