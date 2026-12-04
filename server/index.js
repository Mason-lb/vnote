import path from 'node:path';
import process from 'node:process';
import { createApp } from './app.js';
import { createStore } from './store.js';

const PORT = Number.parseInt(process.env.PORT || '8787', 10);
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = path.resolve(process.env.VNOTE_DATA_DIR || 'data');
const DIST_DIR = path.resolve(process.env.VNOTE_DIST_DIR || 'dist');

async function openBrowser(url) {
  try {
    const { spawn } = await import('node:child_process');
    const [command, args] =
      process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
    const child = spawn(command, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
  } catch {
    // Opening a browser is a convenience; failure must not stop the server.
  }
}

async function main() {
  const store = createStore({ dataDir: DATA_DIR });
  await store.init();
  const app = createApp({ store, distDir: DIST_DIR });

  const server = app.listen(PORT, HOST, () => {
    const url = `http://${HOST}:${PORT}`;
    console.log(`[vnote] 服务已启动：${url}`);
    console.log(`[vnote] 数据文件：${store.getFilePath()}`);
    if (process.env.OPEN_BROWSER === '1') openBrowser(url);
  });

  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`[vnote] 端口 ${PORT} 已被占用，请设置 PORT 后重试。`);
    } else {
      console.error('[vnote] 启动失败：', error.message);
    }
    process.exitCode = 1;
  });

  const shutdown = (signal) => {
    console.log(`[vnote] 收到 ${signal}，正在关闭服务...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error('[vnote] 启动失败：', error?.message ?? error);
  process.exit(1);
});
