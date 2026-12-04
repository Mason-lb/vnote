#!/usr/bin/env node
/**
 * Build the standalone vnote Android APK.
 *
 * - builds the web bundle
 * - syncs it into the Capacitor Android project
 * - runs the signed release build
 * - copies the APK to ./vnote.apk
 *
 * Usage: npm run apk
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

const root = path.resolve(import.meta.dirname, '..');
const isWindows = process.platform === 'win32';

function firstExisting(candidates) {
  return candidates.filter(Boolean).find((candidate) => {
    try {
      return fs.existsSync(candidate);
    } catch {
      return false;
    }
  });
}

function findJdk() {
  const candidates = [process.env.JAVA_HOME];
  const home = os.homedir();
  for (const parent of [
    path.join(home, '.jdks'),
    'C:\\Program Files\\Microsoft',
    'C:\\Program Files\\Eclipse Adoptium',
    'C:\\Program Files\\Java',
  ]) {
    try {
      for (const entry of fs.readdirSync(parent)) {
        if (/jdk|jbr|java/i.test(entry)) candidates.push(path.join(parent, entry));
      }
    } catch {
      // The directory does not exist on this machine.
    }
  }
  return firstExisting(
    candidates
      .filter(Boolean)
      .filter((candidate) =>
        fs.existsSync(path.join(candidate, 'bin', isWindows ? 'jlink.exe' : 'jlink')),
      ),
  );
}

function findAndroidSdk() {
  const candidates = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT];
  if (process.env.LOCALAPPDATA) {
    candidates.push(path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk'));
  }
  candidates.push(path.join(os.homedir(), 'Android', 'Sdk'));
  return firstExisting(
    candidates
      .filter(Boolean)
      .filter((candidate) =>
        fs.existsSync(path.join(candidate, 'platforms', 'android-35', 'android.jar')),
      ),
  );
}

function run(command, args, options) {
  execFileSync(command, args, { stdio: 'inherit', ...options });
}

const jdk = findJdk();
const sdk = findAndroidSdk();
if (!jdk) {
  console.error('[vnote-apk] 找不到带 jlink 的 JDK 21。请安装 JDK 21 并设置 JAVA_HOME。');
  process.exit(1);
}
if (!sdk) {
  console.error('[vnote-apk] 找不到 Android SDK（需要 platforms/android-35）。请设置 ANDROID_HOME。');
  process.exit(1);
}

const env = {
  ...process.env,
  JAVA_HOME: jdk,
  ANDROID_HOME: sdk,
  ANDROID_SDK_ROOT: sdk,
};

console.log(`[vnote-apk] JAVA_HOME  = ${jdk}`);
console.log(`[vnote-apk] ANDROID_HOME = ${sdk}`);

const npmCommand = isWindows ? 'cmd.exe' : 'npm';
const npmArgs = isWindows ? ['/c', 'npm', 'run', 'cap:sync'] : ['run', 'cap:sync'];
run(npmCommand, npmArgs, { cwd: root, env });

const gradle = isWindows ? 'cmd.exe' : './gradlew';
const gradleArgs = isWindows
  ? ['/c', 'gradlew.bat', 'assembleRelease', '--no-daemon']
  : ['assembleRelease', '--no-daemon'];
run(gradle, gradleArgs, { cwd: path.join(root, 'android'), env });

const candidateApks = [
  path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk'),
  path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release-unsigned.apk'),
];
const builtApk = firstExisting(candidateApks);
if (!builtApk) {
  console.error('[vnote-apk] Gradle 完成但没有找到 release APK。');
  process.exit(1);
}

const output = path.join(root, 'vnote.apk');
fs.copyFileSync(builtApk, output);
const sizeMb = (fs.statSync(output).size / 1024 / 1024).toFixed(2);
console.log('');
console.log(`[vnote-apk] APK 已生成：${output}`);
console.log(`[vnote-apk] 大小：${sizeMb} MB`);
console.log('[vnote-apk] 把这个文件传到手机安装即可。');
