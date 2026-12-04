# vnote

> 用中积累，不专门背单词。

vnote 是一本**为「阅读中遇见的词」准备的单词笔记本**。遇到生词时随手记下来，它会自动帮你查音标、释义、例句和同义词；你可以写自己的笔记，标记掌握，也可以随时叫 AI 一起把这个词弄懂。

现在有两个版本：

- **网页版**：跑在电脑本地，由 Node 服务提供 API
- **Android APK**：独立安装在手机上，不需要电脑服务；数据直接存在手机 App 里

![vnote 词库](docs/screenshots/library.png)

## 功能

- **记录单词**：输入单词即可收进笔记本；可选放进一个或多个自定义词库，附上第一印象和遇见它的原句。
- **Inbox / Done 双库**
  - `Inbox`：还在学习中的词。
  - `Done`：已经掌握的词。
  - **自定义词库**是 Inbox 的子集，每个自定义词库都会自动拥有平行的 Inbox 和 Done 两个视图。因此在「雅思」里掌握的词会同时出现在 `Done` 和「雅思 · Done」里。
  - 一个词可以同时属于多个自定义词库；删除词库不会删掉里面的词。
- **单词标签页**：每个点开的单词都是一个独立标签页，可以来回切换、关闭、刷新后恢复。
- **网络词典**：自动从 dictionaryapi.dev 拉取释义、音标、例句，并用 Datamuse 补充近义词、反义词和联想词；结果随单词保存，断网时也能回看。
- **发音**：美式 / 英式发音按钮，优先播放词典音频，失败时回退到系统语音合成。
- **自由笔记**：每个词都有笔记区（自动保存）和「遇见它的地方」语境区。
- **AI 学习搭档**：接入 DeepSeek（兼容 OpenAI 接口），默认模型 `deepseek-chat`。AI 会结合这个词的词典释义和你的笔记回答；对话随词保存。
- **本地优先**：单词、笔记、对话和 API Key 都只保存在本机，不需要账号、不上云。

![单词详情](docs/screenshots/word-detail.png)

![AI 对话](docs/screenshots/chat.png)

## Android APK（推荐手机使用）

### 直接安装

仓库根目录已经构建好 **`vnote.apk`**（signed release，约 3.5 MB）。

1. 把 `vnote.apk` 传到 Android 手机（微信文件传输、数据线、网盘均可）。
2. 在手机上点开 APK，允许「安装未知来源应用」。
3. 安装完成，桌面出现 **vnote** 图标。

- 支持 Android 6.0+（minSdk 23），targetSdk 35。
- 独立运行，不需要电脑；查词典、发音、AI 对话需要手机联网。
- 手机数据保存在 App 私有存储中，**卸载 App 会一并删除**。电脑网页版的数据和手机数据互相独立。
- 手机端 AI 回复使用原生 HTTP 一次返回（WebView 不便使用流式响应）；电脑网页版仍是流式输出。

### 重新构建 APK

```bash
npm install
npm run apk
```

也可以直接双击 `build-apk.cmd`。生成文件会复制到根目录 `vnote.apk`。

构建需要：JDK 21（带 `jlink`）和 Android SDK Platform 35 / Build-Tools 35。本机环境已安装；脚本会自动读取 `JAVA_HOME` 或 `~/.jdks/jdk-21*`，以及 `%LOCALAPPDATA%\Android\Sdk`。

签名文件在 `android/keystore/vnote-release.jks`，密码配置在 `android/keystore.properties`。如果要发布后续版本，请保留这两个文件；丢失后就无法覆盖安装同一应用。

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
npm test        # 后端 44 项离线测试
npm run build   # 类型检查 + 前端构建
npm run check   # 以上全部
```

## 配置 DeepSeek

1. 点击左下角齿轮 → **设置**。
2. 填入 DeepSeek API Key（在 <https://platform.deepseek.com/api_keys> 获取），Base URL 默认 `https://api.deepseek.com`，模型默认 `deepseek-chat`。
3. 保存后即可在任意单词的右侧和 AI 对话。

不填 Key 也可以查词、发音、写笔记、管理词库，只是不能使用 AI 对话。Key 不会上传到 vnote 的服务器：
- 网页版：保存在本机 `data/vnote.json`，也可用环境变量 `DEEPSEEK_API_KEY` 提供。
- APK：保存在手机 App 的私有存储中。

## 使用说明

- 按 `N` 或点击「记录一个词」添加单词。
- 按 `/` 聚焦搜索框；`Esc` 关闭弹窗 / 收起手机端侧栏。
- 在词库里点击单词左侧的圆圈可直接标记掌握；打开单词后也可以「标记已掌握 / 放回 Inbox」。
- 笔记停止输入约 0.8 秒后自动保存，切换单词或关闭标签页时也会保存。
- 每个单词标签页可以单独关闭；刷新后恢复上次打开的词和词库。
- 手机 / 窄屏下侧栏通过左上角菜单按钮打开；Android 返回键依次关闭弹窗、侧栏、回到词库，再按一次退出。

## 数据与备份

### 网页版

- 主数据文件：`data/vnote.json`
- 词典缓存：`data/cache/dictionary/`
- 备份：直接复制整个 `data/` 目录；也可以访问 `GET /api/export` 下载一份完整 JSON（不含 API Key）。
- 服务默认只绑定 `127.0.0.1`，不对外网开放。
- 如果数据文件损坏，服务会把它备份成 `vnote.corrupt-<时间>.json`，然后以空数据启动，不会静默删除原文件。

### APK

- 数据在 App 的 IndexedDB 私有存储中，路径由 Android 管理，普通文件管理器看不到。
- 目前还没有手机端导出 / 导入；后续可加备份、分享和同步。

## 技术栈 / 结构

- 前端：React 19 + TypeScript + Vite，自绘 CSS（无 UI 框架）
- 网页后端：Node.js + Express 4，JSON 原子持久化
- Android：Capacitor 7 + 原生 HTTP（绕开 WebView 跨域）+ IndexedDB
- 词典：dictionaryapi.dev + Datamuse
- 发音：词典音频 + 有道词典音频回退 + 系统语音合成
- LLM：DeepSeek / 任意 OpenAI Chat Completions 兼容服务

```
vnote/
├─ src/                    # React 前端
│  ├─ components/          # 侧栏、标签页、词库、单词详情、词典、笔记、AI 对话、弹窗
│  ├─ native/              # APK 专用：IndexedDB、原生 HTTP、词典/LLM 客户端
│  ├─ api.ts               # 网页 / APK 双后端入口
│  └─ App.tsx              # 应用状态与编排
├─ server/                 # 网页版 Express API、数据存储、词典、LLM
├─ tests/                  # node:test 离线测试
├─ android/                # Capacitor Android 工程
├─ assets/                 # App 图标 / 启动图源文件
├─ scripts/build-apk.mjs   # APK 构建脚本
├─ docs/                   # API 契约与截图
├─ data/                   # 网页版运行时数据（gitignore）
├─ vnote.apk               # 构建好的 Android 安装包
├─ start-vnote.cmd         # 启动网页版
├─ build-apk.cmd           # 重新构建 APK
└─ package.json
```

API 细节见 [`docs/API_CONTRACT.md`](docs/API_CONTRACT.md)。

## 当前边界

- 本地单用户应用，没有登录和云同步；手机、电脑数据各自独立。
- APK 目前没有手机端数据导出，卸载 App 会删除数据。
- 词典释义来自公开 API，个别生僻词可能查不到；查不到时不影响记笔记和手动管理。
- 发音依赖网络音频或系统语音；不同设备音色不同。
- 间隔重复、统计报表、导入等属于后续非功能迭代范围。
