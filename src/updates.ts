import { requestJson } from './native/http';
import { GITHUB_APK_URL, GITHUB_OWNER, GITHUB_REPO, GITHUB_REPO_URL } from './version';

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  commitSha: string | null;
  commitDate: string | null;
  checkedAt: string;
  repoUrl: string;
  downloadUrl: string;
  /** Preferred first, then fallbacks. Always includes the GitHub APK. */
  urls: string[];
  size: number | null;
  sha256: string | null;
  notes: string;
}

interface GitHubContentsResponse {
  content?: string;
  encoding?: string;
}

interface UpdateManifest {
  version?: unknown;
  urls?: unknown;
  size?: unknown;
  sha256?: unknown;
  notes?: unknown;
}

interface GitHubCommitResponse {
  sha?: string;
  commit?: {
    author?: { date?: string };
    message?: string;
  };
}

const API_ROOT = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}`;
const CACHE_MS = 5 * 60 * 1000;
let cache: { at: number; result: UpdateInfo } | null = null;

export function compareVersions(left: string, right: string): number {
  const normalize = (value: string) =>
    value
      .trim()
      .replace(/^v/i, '')
      .split(/[.+-]/)
      .map((part) => Number.parseInt(part, 10))
      .map((part) => (Number.isFinite(part) ? part : 0));
  const a = normalize(left);
  const b = normalize(right);
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const av = a[index] ?? 0;
    const bv = b[index] ?? 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }
  return 0;
}

function decodeBase64Utf8(value: string): string {
  const binary = atob(value.replace(/\s+/g, ''));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

function githubError(status: number, fallback: string): Error {
  if (status === 403 || status === 429) {
    return new Error('GitHub 暂时限制了检查频率，请稍后再试。');
  }
  if (status === 404) {
    return new Error('没有找到 vnote 的 GitHub 仓库。');
  }
  return new Error(fallback);
}

async function fetchLatestVersion(): Promise<string> {
  const response = await requestJson<GitHubContentsResponse>({
    url: `${API_ROOT}/contents/package.json?ref=main&t=${Date.now()}`,
    headers: { Accept: 'application/vnd.github+json' },
    timeoutMs: 12_000,
  });
  if (response.status !== 200) {
    throw githubError(response.status, `GitHub 返回异常（${response.status}）。`);
  }
  const content = response.data?.content;
  if (!content) {
    throw new Error('GitHub 上的版本文件格式异常。');
  }
  const text = response.data?.encoding === 'base64' ? decodeBase64Utf8(content) : content;
  const match = /"version"\s*:\s*"([^"]+)"/.exec(text);
  if (!match) {
    throw new Error('GitHub 上的版本号格式异常。');
  }
  return match[1];
}

function normalizeSha256(value: unknown): string | null {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return /^[0-9a-f]{64}$/.test(text) ? text : null;
}

function normalizeUrls(value: unknown, fallback: string): string[] {
  const urls: string[] = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item !== 'string') continue;
      try {
        const url = new URL(item.trim());
        if (url.protocol !== 'https:') continue;
        urls.push(url.toString());
      } catch {
        // Ignore malformed entries.
      }
    }
  }
  if (!urls.includes(fallback)) urls.push(fallback);
  return [...new Set(urls)].slice(0, 5);
}

function normalizeSize(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : null;
}

async function fetchUpdateManifest(): Promise<UpdateManifest | null> {
  try {
    const response = await requestJson<GitHubContentsResponse>({
      url: `${API_ROOT}/contents/update.json?ref=main&t=${Date.now()}`,
      headers: { Accept: 'application/vnd.github+json' },
      timeoutMs: 8_000,
    });
    if (response.status !== 200 || !response.data?.content) return null;
    const text =
      response.data.encoding === 'base64'
        ? decodeBase64Utf8(response.data.content)
        : response.data.content;
    const parsed = JSON.parse(text) as unknown;
    return typeof parsed === 'object' && parsed !== null ? (parsed as UpdateManifest) : null;
  } catch {
    return null;
  }
}

async function fetchLatestCommit(): Promise<GitHubCommitResponse | null> {
  try {
    const response = await requestJson<GitHubCommitResponse>({
      url: `${API_ROOT}/commits/main?t=${Date.now()}`,
      headers: { Accept: 'application/vnd.github+json' },
      timeoutMs: 3_500,
    });
    return response.status === 200 ? response.data : null;
  } catch {
    return null;
  }
}

export async function checkGitHubUpdate(
  currentVersion: string,
  force = false,
): Promise<UpdateInfo> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) {
    return cache.result;
  }

  const [manifestResult, commitResult] = await Promise.allSettled([
    fetchUpdateManifest(),
    fetchLatestCommit(),
  ]);
  const manifest = manifestResult.status === 'fulfilled' ? manifestResult.value : null;
  let latestVersion = '';
  let urls = [GITHUB_APK_URL];
  let size: number | null = null;
  let sha256: string | null = null;
  let notes = '';

  if (manifest && typeof manifest.version === 'string' && manifest.version.trim()) {
    latestVersion = manifest.version.trim().replace(/^v/i, '');
    urls = normalizeUrls(manifest.urls, GITHUB_APK_URL);
    size = normalizeSize(manifest.size);
    sha256 = normalizeSha256(manifest.sha256);
    notes = typeof manifest.notes === 'string' ? manifest.notes.trim() : '';
  } else {
    // Older repositories may not have update.json yet.
    const versionResult = await Promise.allSettled([fetchLatestVersion()]);
    if (versionResult[0].status === 'rejected') {
      throw versionResult[0].reason instanceof Error
        ? versionResult[0].reason
        : new Error('检查更新失败。');
    }
    latestVersion = versionResult[0].value;
  }

  const commit = commitResult.status === 'fulfilled' ? commitResult.value : null;
  const result: UpdateInfo = {
    currentVersion,
    latestVersion,
    updateAvailable: compareVersions(latestVersion, currentVersion) > 0,
    commitSha: commit?.sha ? commit.sha.slice(0, 7) : null,
    commitDate: commit?.commit?.author?.date ?? null,
    checkedAt: new Date().toISOString(),
    repoUrl: GITHUB_REPO_URL,
    downloadUrl: urls[0] ?? GITHUB_APK_URL,
    urls,
    size,
    sha256,
    notes,
  };
  cache = { at: Date.now(), result };
  return result;
}

