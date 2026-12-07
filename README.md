# vnote

> 用中积累，不专门背单词。

vnote 是一本**为「阅读中遇见的词」准备的单词笔记本**。你可以导入自己的书、拉取最新的英文文章，在阅读时选中单词直接翻译或收进 Inbox；每个词都有词典释义、中文解释、发音、自由笔记和 AI 学习搭档。

现在有两个版本：

- **网页版**：跑在电脑本地，由 Node 服务提供 API
- **Android APK**：独立安装在手机上，不需要电脑服务；数据直接存在手机 App 里

![vnote 词库](docs/screenshots/library.png)

## 功能

### 词库

- **记录单词**：输入单词即可收进笔记本；可选放进一个或多个自定义词库，附上第一印象和遇见它的原句。
- **Inbox / Done 双库**
  - `Inbox`：还在学习中的词；`Done`：已经掌握的词。
  - **自定义词库**是 Inbox 的子集，每个自定义词库都会自动拥有平行的 Inbox 和 Done 两个视图。在「雅思」里掌握的词会同时出现在 `Done` 和「雅思 · Done」里。
  - 一个词可以同时属于多个自定义词库；删除词库不会删掉里面的词。
  - **从 Inbox 选择性导入**：在自定义词库的 Inbox 页面点「从 Inbox 导入」，可搜索、多选、全选，只把勾选的词加进当前词库；导入后仍然留在 Inbox。
- **学习记录导出 / 导入**：设置 → 学习记录，可把单词、笔记、自定义词库、词典缓存和 AI 对话导出为版本化 JSON；导入采用合并方式，不会删除现有记录。格式见 [`docs/EXPORT_FORMAT.md`](docs/EXPORT_FORMAT.md)。
- **单词标签页**：每个点开的单词都是一个独立标签页，可以来回切换、关闭、刷新后恢复。
- **网络词典**：自动从 dictionaryapi.dev 拉取音标、英文释义、例句，用 Datamuse 补充近义词、反义词和联想词，并用有道词典补上**中文释义**；Youdao 没有结果且配置了 DeepSeek Key 时，用 AI 生成中文释义。
- **发音**：美式 / 英式发音按钮，优先播放词典音频，失败时回退到系统语音合成。
- **自由笔记**：每个词都有笔记区（自动保存）和「遇见它的地方」语境区。
- **AI 学习搭档**：接入 DeepSeek（兼容 OpenAI 接口），默认模型 `deepseek-chat`。AI 会结合词典释义和你的笔记回答；对话随词保存。

### 阅读空间

- **导入书籍**：支持 **EPUB** 和 **TXT**；保留 EPUB 章节结构，TXT 自动识别「第 X 章 / Chapter N」或按长度分节。阅读进度（章节 + 滚动位置）自动保存。
- **最新英文文章**：内置 4 个可访问的 RSS 源：
  - NPR World/Top
  - ScienceDaily
  - Phys.org
  - Ars Technica
- **缓存**：刷新后文章正文缓存在本机 IndexedDB，离线也能回看；支持手动删除。
- **自定义 RSS**：在「阅读 → 管理源」中添加自己的 RSS 地址。
- **阅读中取词**：在书或文章里选中英文，浮出工具条：
  - **翻译**：中文翻译（MyMemory，失败时有 Key 可走 DeepSeek）
  - **Inbox**：直接把这个词加入词库，自动获取中英文释义
- **阅读设置**：字号调整、章节切换、原文链接、进度显示。

### 中文释义

- 英文释义来自 dictionaryapi.dev；中文释义优先来自有道词典，失败时用 DeepSeek 兜底。
- 旧单词如果之前没有中文释义，打开后点「刷新」即可补上。

### App 之外取词

- **Android 系统级**：在其他 App（包括浏览器）里选中英文，通过系统「分享」或「处理文本」菜单选择 **vnote**，会打开取词确认框，可以翻译或加入 Inbox。
- **Chrome / Edge 扩展**：选中网页文字，浮出 **vnote** 按钮或右键选择「vnote：翻译 / 加入 Inbox」，会打开本机 vnote 的取词确认框。扩展在 [`browser-extension/`](browser-extension/) 目录。

![阅读文章](docs/screenshots/reading-articles.png)

![阅读中选词](docs/screenshots/reading-selection.png)

![中文释义](docs/screenshots/chinese-definitions.png)

### 外观与图标

- **图标**：使用你的 V 手写图形作为桌面图标和应用内 Logo；原始图片保存在 [`assets/app-icon-source.png`](assets/app-icon-source.png)。
- **背景模式**：纯色 / 图片两种模式，配置分别保存；默认是纸张色。
- **背景颜色**：纸张系、浅色系、深色系、莫兰迪四组预设，最后一个色块可自定义取色。
- **应用到侧边栏**：打开后保留侧边栏原有的深色渐变，只叠加所选背景色，不会变成一整块亮色。
- **背景图片**：选择图片后自动切到图片模式；可调 0–80% 背景蒙层，图片会压缩后保存在本机，不会上传。
- **文字颜色**：按深色 / 浅色分组预设 + 自定义取色；浅色文字会自动切换深色面板，深色背景也会自动搭配可读的浅色文字。
- 点击「恢复默认」即可回到原来的纸张主题。
- 设置按 **外观 / AI 与模型 / 数据与备份 / 关于与更新** 分类，外观页只展示摘要，点「背景颜色」或「文字颜色」再打开调色板，避免一屏堆满色块。

![外观设置](docs/screenshots/appearance.png)

![分组调色板与自定义取色](docs/screenshots/color-picker.png)

### GitHub 更新检查

- 设置 → 关于与更新，显示当前版本 `v1.7.0`。
- App 启动时会静默连接 GitHub 检查一次；只有发现新版本才提示，也可以在设置里手动「检查更新」。
- 版本号和下载线路来自公开仓库的 `update.json`（兼容旧的 `package.json`）；优先 jsDelivr，其次 ghproxy，最后 GitHub 原地址。
- 更新卡片显示安装包大小、SHA-256 和可用线路；点击任意线路会用系统浏览器下载，不会自动安装。
- 「GitHub 仓库」按钮随时可以打开 [Mason-lb/vnote](https://github.com/Mason-lb/vnote)。
- 镜像配置在 [`update.json`](update.json)：`version`、`size`、`sha256`、`urls`、`notes`。

### 从 Inbox 选择性导入自定义词库

- 进入任意自定义词库的 **Inbox** 页面，点工具栏里的「从 Inbox 导入」。
- 选择框会列出还在学习、且尚未加入当前词库的词；支持搜索、单选/多选、全选。
- 确认后只把勾选的词加入当前词库，**不改变学习状态、不删除笔记，也不会把词从 Inbox 移走**。
- 一个词可以同时属于多个自定义词库；以后标记已掌握，会进入对应的自定义 Done。

![从 Inbox 选择性导入](docs/screenshots/import-inbox.png)

### 学习记录导出与导入

- 设置 → 学习记录：**导出学习记录** / **导入学习记录**。
- 网页版会下载 `vnote-learning-YYYY-MM-DD-HHmm.json`；Android 会打开系统分享面板，可保存到文件或发送。
- 导出内容：单词、学习状态、笔记、语境、自定义词库、词典缓存、AI 对话。
- 不导出：DeepSeek API Key、书籍和文章缓存、外观背景图片。
- 导入会先显示新增/合并数量，确认后**合并**到现有数据；同名单词按拼写合并，词库按名称匹配，重复导入不会产生重复单词。
- 格式规范（字段、合并规则、兼容性）：[`docs/EXPORT_FORMAT.md`](docs/EXPORT_FORMAT.md)。

![学习记录导出与导入](docs/screenshots/learning-backup.png)

## Android APK（推荐手机使用）

### 直接安装

仓库根目录是构建好的 **`vnote.apk`**（signed release，版本 1.7.0，约 3–4 MB）。

1. 把 `vnote.apk` 传到 Android 手机（文件传输、网盘均可）。
2. 在手机上点开 APK，允许「安装未知来源应用」。
3. 安装完成，桌面出现 **vnote** 图标。

- 支持 Android 6.0+（minSdk 23），targetSdk 35。
- 独立运行，不需要电脑；查词、发音、AI 对话、文章抓取需要手机联网。
- 手机数据（单词、笔记、对话、书籍、文章、API Key）保存在 App 私有存储中，**卸载 App 会一并删除**。电脑网页版与手机数据互相独立。
- 手机端 AI 回复使用原生 HTTP 一次返回；电脑网页版为流式输出。
- 系统取词：选中文字 → 系统文本菜单里的「vnote 取词」，或「分享」→ vnote。
- 桌面图标和应用内 Logo 使用新的 V 图形；设置 → 外观可自定义背景图片、蒙层与文字颜色。

### 重新构建 APK

```bash
npm install
npm run apk
```

也可以直接双击 `build-apk.cmd`。生成文件会复制到根目录 `vnote.apk`。

构建需要：JDK 21（带 `jlink`）和 Android SDK Platform 35 / Build-Tools 35。本机环境已安装；脚本会自动读取 `JAVA_HOME` 或 `~/.jdks/jdk-21*`，以及 `%LOCALAPPDATA%\Android\Sdk`。

签名文件在 `android/keystore/vnote-release.jks`，密码配置在 `android/keystore.properties`。要发布后续版本请保留这两个文件；丢失后无法覆盖安装同一应用。

## 浏览器扩展安装

1. 先启动网页版（`start-vnote.cmd` 或 `npm start`），确认 <http://127.0.0.1:8787> 可访问。
2. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择项目里的 `browser-extension/` 目录。
4. 选中网页里的英文，点击浮出的 `vnote` 按钮，或右键选择「vnote：翻译 / 加入 Inbox」。

扩展只跳转到本机 vnote，不向第三方发送数据。详细说明见 [`browser-extension/README.md`](browser-extension/README.md)。

## 网页版快速开始

### Windows：双击启动

双击根目录的 `start-vnote.cmd`。第一次运行会自动安装依赖、构建前端，然后启动服务并打开浏览器。

### 命令行

```bash
npm install
npm run build
npm start
```

打开 <http://127.0.0.1:8787>。

### 开发模式

```bash
npm run dev
```

前端在 <http://127.0.0.1:5173>，API 在 `8787`，Vite 会代理 `/api`。带 `?local=1` 打开会使用和 APK 相同的本地存储模式，方便调试。

### 测试

```bash
npm test        # 后端 74 项离线测试
npm run build   # 类型检查 + 前端构建
npm run check   # 以上全部
```

## 配置 DeepSeek

1. 点击左下角齿轮 → **设置**。
2. 填入 DeepSeek API Key（在 <https://platform.deepseek.com/api_keys> 获取），Base URL 默认 `https://api.deepseek.com`，模型默认 `deepseek-chat`。
3. 保存后即可在任意单词的右侧和 AI 对话。

不填 Key 也可以查词、中文（有道）、发音、写笔记、管理词库、阅读和翻译（MyMemory），只是 AI 对话和中文释义的 AI 兜底不可用。

Key 只保存在本机：
- 网页版：`data/vnote.json`，也可用环境变量 `DEEPSEEK_API_KEY` 提供。
- APK：手机 App 私有存储。

## 使用说明

- 按 `N` 或点击「记录一个词」添加单词；按 `/` 搜索；`Esc` 关闭弹窗。
- 在词库里点击单词左侧的圆圈标记掌握；打开单词后也可以「标记已掌握 / 放回 Inbox」。
- 笔记停止输入约 0.8 秒后自动保存。
- 阅读空间：侧栏「阅读与书库」→ 文章/书库 → 导入书或刷新文章 → 打开文章/书籍 → 选中单词。
- 阅读器支持字号调整和章节切换；书籍进度自动保存。
- Android 返回键依次关闭弹窗、侧栏、回到词库，再按一次退出。

## 数据与备份

### 网页版

- 单词主数据：`data/vnote.json`
- 词典缓存：`data/cache/dictionary/`
- 书籍与文章缓存：浏览器 IndexedDB（`vnote-reading`），不进入 `data/`
- 备份：复制整个 `data/`；`GET /api/export` 可下载单词数据 JSON（不含 API Key，也不含书籍/文章）
- 服务默认只绑定 `127.0.0.1`，不对外网开放。

### APK

- 单词、笔记、对话、书籍、文章、API Key 都在 App 私有存储中。
- 目前没有手机端导出/导入；卸载 App 会删除全部手机数据。

## 技术栈 / 结构

- 前端：React 19 + TypeScript + Vite，自绘 CSS
- 网页后端：Node.js + Express 4，JSON 原子持久化
- Android：Capacitor 7 + 原生 HTTP + IndexedDB
- 词典：dictionaryapi.dev + Datamuse + 有道中文释义 + DeepSeek 兜底
- 阅读：jszip / DOMParser 解析 EPUB、RSS、文章正文
- 翻译：MyMemory + DeepSeek 兜底
- 发音：词典音频 + 有道音频 + 系统语音合成

```
vnote/
├─ src/
│  ├─ components/          # 侧栏、标签页、词库、单词详情、词典、笔记、AI 对话、弹窗
│  ├─ reading/             # 阅读 UI、ReaderPane、选中文字工具条
│  ├─ reading/core/        # 书籍/文章 IndexedDB、EPUB/RSS/正文解析
│  ├─ native/              # APK 专用：IndexedDB、原生 HTTP、词典/LLM/中文
│  ├─ capture/             # Android 系统取词桥接
│  ├─ api.ts               # 网页 / APK 双后端入口
│  └─ App.tsx
├─ server/                 # 网页版 Express API、数据存储、词典、LLM、翻译、代理
├─ tests/                  # node:test 离线测试
├─ android/                # Capacitor Android 工程
├─ browser-extension/      # Chrome / Edge 选中文字扩展
├─ assets/                 # App 图标 / 启动图源文件
├─ scripts/build-apk.mjs   # APK 构建脚本
├─ docs/                   # API 契约与截图
├─ data/                   # 网页版运行时数据（gitignore）
├─ vnote.apk               # 构建好的 Android 安装包
├─ start-vnote.cmd         # 启动网页版
├─ build-apk.cmd           # 重新构建 APK
└─ package.json
```

API 细节见 [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md) 和 [`docs/API_READING.md`](docs/API_READING.md)。

## 当前边界

- 本地单用户应用，没有登录和云同步；手机、电脑数据各自独立。
- EPUB 不支持 DRM 加密书；图片、脚注排版会省略，只保留文字。
- 文章来自公开 RSS 源，仅用于个人阅读学习；某些源可能因网络或反爬暂时失败。
- 词典/翻译/AI 依赖网络；有道和 MyMemory 都是公开接口，可能限流。
- 间隔重复、统计报表、手机端导入导出等属于后续迭代范围。
