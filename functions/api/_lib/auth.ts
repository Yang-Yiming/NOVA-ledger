import type { D1Env } from './types'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** 默认会话有效期:30 天 */
const DEFAULT_TTL_SECONDS = 30 * 24 * 60 * 60

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length === 0 || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2))
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function base64UrlToBytes(b64url: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(b64url)) return null
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4)
  const b64 = b64url.replace(/-/g, '+').replace(/_/g, '/') + pad
  try {
    const bin = atob(b64)
    const out = new Uint8Array(new ArrayBuffer(bin.length))
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
    return out
  } catch {
    return null
  }
}

/** 恒定时间字节比对,防止时序侧信道泄露 */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

function tokenSecret(env: D1Env): string | null {
  const s = env.LEDGER_TOKEN_SECRET?.trim() || env.LEDGER_PASSWORD_HASH?.trim() || env.LEDGER_PASSWORD?.trim()
  return s || null
}

/**
 * 校验用户输入密码。
 * 优先匹配 LEDGER_PASSWORD_HASH (格式: pbkdf2$<iter>$<saltHex>$<hashHex>),
 * 未配置哈希时回退到 LEDGER_PASSWORD (双端 SHA-256 后恒定时间比对)。
 */
export async function verifyPassword(password: string, env: D1Env): Promise<boolean> {
  const normalized = password.normalize('NFKC')

  if (env.LEDGER_PASSWORD_HASH?.trim()) {
    const parts = env.LEDGER_PASSWORD_HASH.trim().split('$')
    if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false
    const iter = Number.parseInt(parts[1], 10)
    const salt = hexToBytes(parts[2])
    const expected = hexToBytes(parts[3])
    if (!Number.isInteger(iter) || iter < 10_000 || !salt || !expected) return false

    const baseKey = await crypto.subtle.importKey(
      'raw',
      encoder.encode(normalized),
      'PBKDF2',
      false,
      ['deriveBits'],
    )
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' },
      baseKey,
      expected.length * 8,
    )
    return timingSafeEqual(new Uint8Array(bits), expected)
  }

  if (env.LEDGER_PASSWORD?.trim()) {
    const [a, b] = await Promise.all([
      crypto.subtle.digest('SHA-256', encoder.encode(normalized)),
      crypto.subtle.digest('SHA-256', encoder.encode(env.LEDGER_PASSWORD.trim().normalize('NFKC'))),
    ])
    return timingSafeEqual(new Uint8Array(a), new Uint8Array(b))
  }

  return false
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
}

export interface SignedToken {
  token: string
  expiresAt: number
}

/** 签发无状态 HMAC-SHA256 Bearer Token,前端仅持签名凭据,不接触任何数据库密钥 */
export async function signSessionToken(
  env: D1Env,
  ttlSeconds = DEFAULT_TTL_SECONDS,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<SignedToken> {
  const secret = tokenSecret(env)
  if (!secret) throw new Error('服务端未配置鉴权密钥')

  const expiresAt = nowSeconds + ttlSeconds
  const payload = bytesToBase64Url(encoder.encode(JSON.stringify({ v: 1, iat: nowSeconds, exp: expiresAt })))
  const key = await importHmacKey(secret)
  const sigBuf = await crypto.subtle.sign('HMAC', key, encoder.encode(payload))
  const sig = bytesToBase64Url(new Uint8Array(sigBuf))
  return { token: `${payload}.${sig}`, expiresAt }
}

export async function verifySessionToken(
  token: string,
  env: D1Env,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const secret = tokenSecret(env)
  if (!secret) return false

  const dot = token.indexOf('.')
  if (dot <= 0 || dot !== token.lastIndexOf('.')) return false
  const payloadB64 = token.slice(0, dot)
  const sigB64 = token.slice(dot + 1)
  const providedSig = base64UrlToBytes(sigB64)
  if (!providedSig) return false

  const key = await importHmacKey(secret)
  const expectedSig = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64)))
  if (!timingSafeEqual(providedSig, expectedSig)) return false

  const payloadBytes = base64UrlToBytes(payloadB64)
  if (!payloadBytes) return false
  try {
    const parsed = JSON.parse(decoder.decode(payloadBytes)) as { exp?: unknown }
    return typeof parsed.exp === 'number' && parsed.exp > nowSeconds
  } catch {
    return false
  }
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization')
  if (!header) return null
  const m = /^Bearer\s+(.+)$/i.exec(header.trim())
  return m ? m[1].trim() : null
}

export function jsonResponse(
  body: unknown,
  status = 200,
  extraHeaders?: Record<string, string | null | undefined>,
): Response {
  const headers = new Headers({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) {
      if (v) headers.set(k, v)
    }
  }
  return new Response(JSON.stringify(body), { status, headers })
}
