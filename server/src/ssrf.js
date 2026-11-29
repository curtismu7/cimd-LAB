import net from 'node:net';
import http from 'node:http';
import https from 'node:https';
import { Readable } from 'node:stream';
import dns from 'node:dns/promises';

export class FetchRefused extends Error {
  constructor(check, message) {
    super(message);
    this.check = check;
  }
}

function ipv4Private(ip) {
  const [a, b, c] = ip.split('.').map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0)
    || (a === 192 && b === 88 && c === 99)
    || (a === 198 && (b === 18 || b === 19))
    || (a === 198 && b === 51 && c === 100)
    || (a === 203 && b === 0 && c === 113);
}

// Expand an IPv6 literal to its 8 16-bit groups (a trailing dotted IPv4 counts as two groups). null when it is not one.
function parseIpv6(ip) {
  if (ip.includes('%')) return null;
  const halves = ip.split('::');
  if (halves.length > 2) return null;
  const toGroups = (text) => {
    if (text === '') return [];
    const out = [];
    const parts = text.split(':');
    for (let i = 0; i < parts.length; i += 1) {
      const part = parts[i];
      if (part.includes('.')) {
        if (i !== parts.length - 1 || !net.isIPv4(part)) return null;
        const [a, b, c, d] = part.split('.').map(Number);
        out.push((a << 8) | b, (c << 8) | d);
      } else {
        if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
        out.push(parseInt(part, 16));
      }
    }
    return out;
  };
  const head = toGroups(halves[0]);
  const tail = halves.length === 2 ? toGroups(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const fill = 8 - head.length - tail.length;
  if (fill < 1) return null;
  return [...head, ...new Array(fill).fill(0), ...tail];
}

const v4Of = (hi, lo) => `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;

function ipv6Private(ip) {
  const g = parseIpv6(ip);
  if (!g) return true; // anything that does not parse is refused
  const zero = (from, to) => g.slice(from, to).every((x) => x === 0);
  if (zero(0, 6)) return true; // ::, ::1 and the IPv4-compatible ::a.b.c.d / ::x:y range
  if (zero(0, 5) && g[5] === 0xffff) return ipv4Private(v4Of(g[6], g[7])); // IPv4-mapped
  if (zero(0, 4) && g[4] === 0xffff && g[5] === 0) return true; // SIIT ::ffff:0:a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b) {
    if (g[2] === 1) return true; // 64:ff9b:1::/48 local-use NAT64: never public
    if (zero(2, 6)) return ipv4Private(v4Of(g[6], g[7])); // 64:ff9b::/96 NAT64
  }
  if (g[0] === 0x2002) return ipv4Private(v4Of(g[1], g[2])); // 6to4
  if (g[0] === 0x2001 && g[1] === 0) return true; // Teredo 2001::/32
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if ((g[0] & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((g[0] & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((g[0] & 0xffc0) === 0xfec0) return true; // site-local fec0::/10
  if ((g[0] & 0xff00) === 0xff00) return true; // multicast
  return false;
}

export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) return ipv4Private(ip);
  if (net.isIPv6(ip)) return ipv6Private(ip);
  return true;
}

// The transport: connect to the address that was checked, never to whatever the name resolves to a second time.
// Global fetch cannot take a custom lookup, so this is node:https / node:http `request` with a `lookup` option that
// answers only from `addresses` (the list fetchDocument already validated), re-validating each one. The URL host stays
// the name, so the Host header and the TLS server name (SNI and certificate check) are the host the client_id names.
// A host with several addresses keeps all of them, because they were all checked (dual-stack hosts still connect:
// Node's own address-family fallback chooses among them). `agent: false` and `Connection: close` mean no pooled
// socket from an earlier request can be reused. `allowPrivate` is only for the lab's own loopback fixture origin.
export function pinnedFetch(url, { addresses = [], allowPrivate = false, headers = {}, signal } = {}) {
  const entries = addresses.map(({ address }) => ({ address, family: net.isIPv6(address) ? 6 : 4 }));
  if (!entries.length || (!allowPrivate && entries.some((e) => isPrivateAddress(e.address)))) {
    return Promise.reject(new Error('no public address to connect to'));
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const secure = url.protocol === 'https:';
  const lookup = (_host, options, callback) => {
    const cb = typeof options === 'function' ? options : callback;
    const opts = typeof options === 'function' ? {} : (options ?? {});
    const list = entries.filter((e) => !opts.family || opts.family === e.family);
    process.nextTick(() => {
      if (!list.length || (!allowPrivate && list.some((e) => isPrivateAddress(e.address)))) {
        cb(Object.assign(new Error('address not allowed'), { code: 'ENOTFOUND' }));
      } else if (opts.all) cb(null, list.map((e) => ({ ...e })));
      else cb(null, list[0].address, list[0].family);
    });
  };
  return new Promise((resolve, reject) => {
    const req = (secure ? https : http).request({
      hostname,
      port: url.port || (secure ? 443 : 80),
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      headers: { ...headers, Host: url.host, Connection: 'close' },
      lookup,
      agent: false,
      ...(secure && !net.isIP(hostname) ? { servername: hostname } : {}),
      signal,
    }, (res) => {
      const head = new Headers();
      for (let i = 0; i < res.rawHeaders.length; i += 2) head.append(res.rawHeaders[i], res.rawHeaders[i + 1]);
      const bodyless = [204, 205, 304].includes(res.statusCode);
      if (bodyless) res.resume();
      resolve(new Response(bodyless ? null : Readable.toWeb(res), { status: res.statusCode, headers: head }));
    });
    req.on('error', reject);
    req.end();
  });
}

// Fetch a metadata document the way a CIMD authorization server must: HTTPS, a public host, no
// redirects, a size cap, a timeout, JSON only. `allowLoopback` is the lab's one switch for fetching its own
// fixtures: it opens exactly `loopbackOrigin` (http://127.0.0.1:<its own port>) and only paths under
// `loopbackPathPrefix`; any other loopback port or path is refused like any other http URL.
// The host is resolved once, here, every address is checked, and the request connects to those addresses only
// (see pinnedFetch), so a rebinding DNS answer cannot send it anywhere the check did not see. `fetchImpl` is a
// test seam: a function other than the global fetch replaces the pinned transport (global fetch is never used,
// because it would resolve the name again).
export async function fetchDocument(urlString, {
  fetchImpl = null,
  lookup = (host) => dns.lookup(host, { all: true }),
  allowLoopback = false,
  loopbackOrigin = null,
  loopbackPathPrefix = '/fixtures/',
  maxBytes = 5120,
  timeoutMs = 5000,
} = {}) {
  const transport = fetchImpl && fetchImpl !== globalThis.fetch ? fetchImpl : pinnedFetch;
  let url;
  try { url = new URL(urlString); } catch { throw new FetchRefused('not_a_url', 'client_id is not a URL'); }
  if (url.username || url.password) throw new FetchRefused('credentials_in_url', 'client_id must not carry credentials');
  const loopbackOk = allowLoopback && Boolean(loopbackOrigin) && url.protocol === 'http:'
    && url.origin === loopbackOrigin && url.pathname.startsWith(loopbackPathPrefix);
  if (url.protocol !== 'https:' && !loopbackOk) throw new FetchRefused('not_https', 'client_id must be an HTTPS URL');

  let addresses = [{ address: url.hostname.replace(/^\[|\]$/g, '') }];
  if (!loopbackOk) {
    const literal = url.hostname.replace(/^\[|\]$/g, '');
    if (!net.isIP(literal)) {
      try { addresses = await lookup(url.hostname); } catch { throw new FetchRefused('unresolvable_host', 'The host did not resolve'); }
    }
    if (!addresses.length || addresses.some((entry) => isPrivateAddress(entry.address))) {
      throw new FetchRefused('private_host', 'The host is not a public address');
    }
  }

  let response;
  try {
    response = await transport(url, {
      redirect: 'manual',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
      addresses,
      allowPrivate: loopbackOk,
    });
  } catch {
    throw new FetchRefused('fetch_failed', 'The document could not be fetched');
  }
  if (response.status >= 300 && response.status < 400) throw new FetchRefused('redirected', 'Redirects are not followed');
  if (response.status !== 200) throw new FetchRefused('fetch_status', `The document answered HTTP ${response.status}`);
  if (!/json/i.test(response.headers.get('content-type') ?? '')) throw new FetchRefused('not_json', 'The document is not served as JSON');

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel();
        throw new FetchRefused('too_large', `The document is larger than ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof FetchRefused) throw error;
    throw new FetchRefused('fetch_failed', 'The document could not be read');
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new FetchRefused('not_json', 'The document is not valid JSON');
  }
}
