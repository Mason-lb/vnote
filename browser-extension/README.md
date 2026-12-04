# vnote Capture — 浏览器扩展

选中网页里的英文，点击浮出的 **vnote** 按钮（或右键 → vnote），会打开本机 vnote 的取词确认框；在那里可以：

- 翻译成中文
- 加入 Inbox
- 修改选中的文本后再处理

## 安装（Chrome / Edge）

1. 先启动 vnote 网页版：双击项目根目录的 `start-vnote.cmd`，或运行 `npm start`，确保 <http://127.0.0.1:8787> 能打开。
2. 打开浏览器扩展页：
   - Chrome：`chrome://extensions`
   - Edge：`edge://extensions`
3. 打开右上角「开发者模式」。
4. 点击「加载已解压的扩展程序」，选择本目录 `browser-extension/`。
5. 选中网页里的英文，浮出 `vnote` 按钮后点击即可；也可以右键选择「vnote：翻译 / 加入 Inbox」。

快捷键：`Alt+Shift+V` 发送当前选中文本。

## 说明

- 扩展只跳转到本机 `http://127.0.0.1:8787`，不向任何第三方服务器发送数据。
- 如果 vnote 没启动，打开会显示连接失败；先启动 vnote 即可。
- Chrome 移动版不支持扩展；Android 上请使用 APK 的系统分享 / 文本处理入口。
