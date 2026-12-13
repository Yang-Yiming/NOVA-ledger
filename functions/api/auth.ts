import { authorizeRequest, jsonResponse, verifySecret } from './_lib/auth'
import type { PagesContext } from './_lib/types'

/** GET /api/auth: 校验当前 Bearer 共享口令是否有效 */
export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const authError = await authorizeRequest(request, env)
  if (authError) return authError
  return jsonResponse({ ok: true })
}

/** POST /api/auth: 校验共享口令 */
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

  const expected = env.LEDGER_SECRET?.trim()
  if (!expected) {
    return jsonResponse({ error: '服务端未配置 LEDGER_SECRET' }, 500)
  }

  try {
    const ok = await verifySecret(password, expected)
    if (!ok) {
      return jsonResponse({ error: '密码错误' }, 401)
    }
    return jsonResponse({ ok: true }, 200)
  } catch (err) {
    console.error('[api/auth] POST failed:', err)
    return jsonResponse({ error: '鉴权校验失败' }, 500)
  }
}
