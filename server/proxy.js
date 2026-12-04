export const PROXY_MAX_BYTES = 2 * 1024 * 1024;
export const PROXY_TIMEOUT_MS = 25_000;
export const PROXY_MAX_REDIRECTS = 5;

const PRIVATE_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  '0.0.0.0',
]);

const PRIVATE_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.home.arpa'];

const ALLOWED_BINARY_TYPES = new Set([
  'application/xml',
  'application/rss+xml',
  'application/atom+xml',
  'application/xhtml+xml',
  'application/json',
]);

export class ProxyError extends Error {
  constructor(message, { status = 502, code = 'proxy_error', cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'ProxyError';
    this.status = status;
    this.code = code;
  }
}

function parseIpv4(hostname) {
  const parts = hostname.split('.');
  if (parts.length !== 4) return null;
  const numbers = parts.map((part) => Number(part));
  if (numbers.some((number) => !Number.isInteger(number) || number < 0 || number > 255)) {
    return null;
  }
  return numbers;
}

export function isPrivateIpv4(hostname) {
  const numbers = parseIpv4(hostname);
  if (!numbers) return false;
  const [a, b] = numbers;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 198 && (b === 18 || b === 19)) return true;
  return false;
}

export function isPrivateIpv6(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  if (!host) return false;
  if (host === '::' || host === '::1') return true;
  if (host.startsWith('::ffff:')) {
    const mapped = host.slice('::ffff:'.length);
    if (mapped.includes('.')) return isPrivateIpv4(mapped);
    // WHATWG URLs normalize IPv4-mapped addresses to hex, e.g. ::ffff:7f00:1.
    const words = mapped
      .split(':')
      .filter(Boolean)
      .map((part) => Number.parseInt(part, 16));
    if (words.length >= 2) {
      const high = words[words.length - 2];
      const low = words[words.length - 1];
      if (Number.isFinite(high) && Number.isFinite(low)) {
        return isPrivateIpv4(`${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`);
      }
    }
    return true;
  }
  const first = Number.parseInt(host.slice(0, 4), 16);
  if (Number.isFinite(first)) {
    if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
    if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  }
  return false;
}

export function isBlockedHost(hostname) {
  const host = String(hostname ?? '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (PRIVATE_HOSTNAMES.has(host)) return true;
  if (PRIVATE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return true;
  if (parseIpv4(host)) return isPrivateIpv4(host);
  if (host.includes(':')) return isPrivateIpv6(host);
  // Single-label hostnames (e.g. "router", "intranet-host") resolve on the local network.
  if (!host.includes('.')) return true;
  return false;
}

/** Validates an external article/RSS URL for the proxy. Throws ProxyError(400). */
export function validateProxyUrl(raw) {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new ProxyError('缺少 url 参数', { status: 400, code: 'invalid_url' });
  }
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ProxyError('url 格式不正确', { status: 400, code: 'invalid_url' });
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new ProxyError('只支持 http/https 地址', { status: 400, code: 'invalid_url' });
  }
  if (url.username || url.password) {
    throw new ProxyError('url 不能包含用户名或密码', { status: 400, code: 'invalid_url' });
  }
  if (isBlockedHost(url.hostname)) {
    throw new ProxyError('不允许访问本机或内网地址', { status: 400, code: 'blocked_host' });
  }
  return url;
}

function isTextContentType(contentType) {
  const base = String(contentType ?? '').split(';')[0].trim().toLowerCase();
  if (!base) return true;
  if (base.startsWith('text/')) return true;
  return ALLOWED_BINARY_TYPES.has(base);
}

function parseCharset(contentType) {
  const match = /charset\s*=\s*"?([^";\s]+)"?/i.exec(String(contentType ?? ''));
  return match ? match[1] : 'utf-8';
}

function decodeText(bytes, contentType) {
  const charset = parseCharset(contentType);
  try {
    return new TextDecoder(charset, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  }
}

async function readLimitedBytes(response, maxBytes) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) {
      throw new ProxyError('内容超过 2 MB 限制。', { status: 413, code: 'too_large' });
    }
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        throw new ProxyError('内容超过 2 MB 限制。', { status: 413, code: 'too_large' });
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof ProxyError) throw error;
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') {
      throw new ProxyError('抓取超时，请稍后重试。', {
        status: 504,
        code: 'proxy_timeout',
        cause: error,
      });
    }
    throw new ProxyError('读取目标内容失败，请稍后重试。', {
      status: 502,
      code: 'proxy_read',
      cause: error,
    });
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Already closed/aborted.
    }
  }
  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return buffer;
}

/**
 * Fetches a remote HTML/XML/text document for the browser reader, blocking
 * private hosts and re-validating every redirect hop. Returns decoded text plus
 * the upstream content-type. Throws ProxyError on any failure.
 */
export async function fetchProxiedText({
  url,
  fetchImpl = globalThis.fetch,
  maxBytes = PROXY_MAX_BYTES,
  timeoutMs = PROXY_TIMEOUT_MS,
  maxRedirects = PROXY_MAX_REDIRECTS,
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new ProxyError('代理服务不可用。', { status: 500, code: 'proxy_unavailable' });
  }
  let current = validateProxyUrl(url);
  const timeoutSignal = AbortSignal.timeout(timeoutMs);

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    let response;
    try {
      response = await fetchImpl(current.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept:
            'text/html,application/xhtml+xml,application/xml,application/rss+xml,application/atom+xml,text/plain,*/*;q=0.1',
          'User-Agent': 'vnote/1.0 (local reading proxy)',
        },
        signal: timeoutSignal,
      });
    } catch (error) {
      if (timeoutSignal.aborted || error?.name === 'TimeoutError') {
        throw new ProxyError('抓取超时，请稍后重试。', {
          status: 504,
          code: 'proxy_timeout',
          cause: error,
        });
      }
      throw new ProxyError('无法连接目标网站，请检查网络后重试。', {
        status: 502,
        code: 'proxy_network',
        cause: error,
      });
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers?.get?.('location');
      if (!location) {
        throw new ProxyError('目标网站返回了无效的重定向。', {
          status: 502,
          code: 'proxy_redirect',
        });
      }
      if (hop === maxRedirects) {
        throw new ProxyError('重定向次数过多，无法抓取。', {
          status: 502,
          code: 'proxy_redirect',
        });
      }
      let next;
      try {
        next = new URL(location, current);
      } catch {
        throw new ProxyError('目标网站返回了无效的重定向地址。', {
          status: 502,
          code: 'proxy_redirect',
        });
      }
      current = validateProxyUrl(next.toString());
      continue;
    }

    if (!response.ok) {
      throw new ProxyError(`目标网站返回错误（HTTP ${response.status}）。`, {
        status: 502,
        code: 'proxy_http',
      });
    }

    const contentType = response.headers?.get?.('content-type') ?? '';
    if (!isTextContentType(contentType)) {
      throw new ProxyError('目标内容不是文本类型，无法在阅读器中显示。', {
        status: 415,
        code: 'unsupported_content_type',
      });
    }
    const contentLengthHeader = response.headers?.get?.('content-length');
    if (contentLengthHeader !== null && contentLengthHeader !== undefined) {
      const declaredLength = Number(contentLengthHeader);
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        throw new ProxyError('内容超过 2 MB 限制。', { status: 413, code: 'too_large' });
      }
    }

    const bytes = await readLimitedBytes(response, maxBytes);
    return {
      text: decodeText(bytes, contentType),
      contentType: contentType || 'text/plain; charset=utf-8',
    };
  }

  throw new ProxyError('重定向次数过多，无法抓取。', {
    status: 502,
    code: 'proxy_redirect',
  });
}
