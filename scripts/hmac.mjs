// HMAC-SHA256 hex over `${minute}.${body}` for POST /ingest (GitHub collector -> Worker).
// Web Crypto: works in Cloudflare Workers, Node 20+ and browsers. Zero dependencies.
export async function sign(key, minute, body) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const s = await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(`${minute}.${body}`));
  return [...new Uint8Array(s)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Constant-time string compare for hex signatures. Different lengths still scan, then fail.
export function timingSafeEqual(a, b) {
  const x = String(a ?? ''), y = String(b ?? '');
  const n = Math.max(x.length, y.length);
  let d = x.length ^ y.length;
  for (let i = 0; i < n; i++) d |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return d === 0;
}
