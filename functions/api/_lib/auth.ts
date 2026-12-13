import type { D1Env } from './types'

const encoder = new TextEncoder()

/** 恒定时间字节比对,防止时序侧信道泄露 */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

/** 对候选口令与服务端 LEDGER_SECRET 做 SHA-256 摘要后恒定时间比对 */
export async function verifySecret(candidate: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(candidate.normalize('NFKC'))),
    crypto.subtle.digest('SHA-256', encoder.encode(expected.trim().normalize('NFKC'))),
  ])
  return timingSafeEqual(new Uint8Array(a), new Uint8Array(b))
}

export function extractBearerToken(request: Request): string | null {
  const header = request.headers.get('Authorization')
  if (!header) return null
  const m = /^Bearer\s+(.+)$/i.exec(header.trim())
  return m ? m[1].trim() : null
}

/** 校验请求携带的 Bearer 共享口令,未配置或校验失败时直接返回错误响应 */
export async function authorizeRequest(request: Request, env: D1Env): Promise<Response | null> {
  const expected = env.LEDGER_SECRET?.trim()
  if (!expected) {
    return jsonResponse({ error: '服务端未配置 LEDGER_SECRET' }, 500)
  }
  const provided = extractBearerToken(request)
  if (!provided) {
    return jsonResponse({ error: '尚未解锁或口令已失效' }, 401)
  }
  try {
    if (!(await verifySecret(provided, expected))) {
      return jsonResponse({ error: '尚未解锁或口令已失效' }, 401)
    }
  } catch (err) {
    console.error('[api/auth] verifySecret failed:', err)
    return jsonResponse({ error: '鉴权校验失败' }, 500)
  }
  return null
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
