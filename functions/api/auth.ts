import {
  extractBearerToken,
  jsonResponse,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './_lib/auth'
import type { PagesContext } from './_lib/types'

/** GET /api/auth: 校验当前 Bearer Token 是否仍有效 */
export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const token = extractBearerToken(request)
  if (!token || !(await verifySessionToken(token, env))) {
    return jsonResponse({ error: '未解锁或凭据已失效' }, 401)
  }
  return jsonResponse({ ok: true })
}

/** POST /api/auth: 校验共享口令并签发短期签名 Token */
export async function onRequestPost({ request, env }: PagesContext): Promise<Response> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return jsonResponse({ error: '请求体必须为 JSON' }, 400)
  }

  const password =
    body && typeof body === 'object' && typeof (body as { password?: unknown }).password === 'string'
      ? (body as { password: string }).password
      : ''

  if (!password) {
    return jsonResponse({ error: '请输入密码' }, 400)
  }

  if (!env.LEDGER_PASSWORD_HASH?.trim() && !env.LEDGER_PASSWORD?.trim()) {
    return jsonResponse({ error: '服务端未配置 LEDGER_PASSWORD_HASH' }, 500)
  }

  const ok = await verifyPassword(password, env)
  if (!ok) {
    return jsonResponse({ error: '密码错误' }, 401)
  }

  const signed = await signSessionToken(env)
  return jsonResponse(signed, 200)
}
