import { authorizeRequest, jsonResponse } from '../_lib/auth'
import {
  BOOKMARK_HEADER,
  rowToTx,
  validateTxInput,
  validateTxPatch,
  withDbSession,
  type DbRow,
} from '../_lib/d1'
import type { PagesContext } from '../_lib/types'

function extractTxId(params: PagesContext['params']): string | null {
  const raw = params.path
  if (!raw) return null
  if (Array.isArray(raw)) return raw.length === 1 && raw[0] ? raw[0] : null
  return raw.includes('/') ? null : raw
}

function hasExtraSegments(params: PagesContext['params']): boolean {
  const raw = params.path
  if (!raw) return false
  if (Array.isArray(raw)) return raw.length > 1
  return raw.includes('/')
}

function todayUTCDate(): string {
  return new Date().toISOString().slice(0, 10)
}

/**
 * Cloudflare Pages Functions: /api/tx 与 /api/tx/:id
 * 与前端同源部署,所有请求均校验 Bearer 共享口令,并通过 D1 Sessions API 传递读写一致性 bookmark。
 */
export async function onRequest(ctx: PagesContext): Promise<Response> {
  const { request, env, params } = ctx

  const authError = await authorizeRequest(request, env)
  if (authError) return authError

  if (!env.DB) {
    return jsonResponse({ error: '服务端未绑定 D1 数据库 (DB)' }, 500)
  }

  if (hasExtraSegments(params)) {
    return jsonResponse({ error: '路径不存在' }, 404)
  }

  const id = extractTxId(params)
  const method = request.method.toUpperCase()

  try {
    // GET /api/tx — 全量拉取流水
    if (method === 'GET' && !id) {
      const { result: results, bookmark } = await withDbSession(
        env.DB,
        request,
        'read',
        async (executor) => {
          const res = await executor
            .prepare(
              'SELECT id, type, amount_cents, category, note, occurred_at, metadata, created_at FROM transactions ORDER BY occurred_at DESC, created_at DESC',
            )
            .all<DbRow>()
          return res.results
        },
      )
      return jsonResponse(results.map(rowToTx), 200, { [BOOKMARK_HEADER]: bookmark })
    }

    // POST /api/tx — 新增流水
    if (method === 'POST' && !id) {
      let body: unknown
      try {
        body = await request.json()
      } catch {
        return jsonResponse({ error: '请求体必须为 JSON' }, 400)
      }
      const checked = validateTxInput(body, todayUTCDate())
      if ('error' in checked) return jsonResponse({ error: checked.error }, 400)

      const v = checked.value
      const newId = crypto.randomUUID()
      const createdAt = new Date().toISOString()
      const { bookmark } = await withDbSession(env.DB, request, 'write', async (executor) => {
        await executor
          .prepare(
            'INSERT INTO transactions (id, type, amount_cents, category, note, occurred_at, metadata, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
          )
          .bind(
            newId,
            v.type,
            v.amountCents,
            v.category,
            v.note,
            v.occurredAt,
            JSON.stringify(v.metadata),
            createdAt,
          )
          .run()
      })

      return jsonResponse(
        {
          id: newId,
          type: v.type,
          amountCents: v.amountCents,
          category: v.category,
          note: v.note,
          occurredAt: v.occurredAt,
          metadata: v.metadata,
          createdAt,
        },
        201,
        { [BOOKMARK_HEADER]: bookmark },
      )
    }

    // PATCH /api/tx/:id — 局部更新流水
    if (method === 'PATCH' && id) {
      let body: unknown
      try {
        body = await request.json()
      } catch {
        return jsonResponse({ error: '请求体必须为 JSON' }, 400)
      }
      const checked = validateTxPatch(body)
      if ('error' in checked) return jsonResponse({ error: checked.error }, 400)

      const p = checked.value
      const sets: string[] = []
      const values: unknown[] = []
      if (p.type !== undefined) {
        sets.push('type = ?')
        values.push(p.type)
      }
      if (p.amountCents !== undefined) {
        sets.push('amount_cents = ?')
        values.push(p.amountCents)
      }
      if (p.category !== undefined) {
        sets.push('category = ?')
        values.push(p.category)
      }
      if (p.note !== undefined) {
        sets.push('note = ?')
        values.push(p.note)
      }
      if (p.occurredAt !== undefined) {
        sets.push('occurred_at = ?')
        values.push(p.occurredAt)
      }
      if (p.metadata !== undefined) {
        sets.push('metadata = ?')
        values.push(JSON.stringify(p.metadata))
      }

      if (sets.length === 0) return jsonResponse({ ok: true }, 200)

      values.push(id)
      const { result: res, bookmark } = await withDbSession(
        env.DB,
        request,
        'write',
        (executor) =>
          executor
            .prepare(`UPDATE transactions SET ${sets.join(', ')} WHERE id = ?`)
            .bind(...values)
            .run(),
      )

      if (res.meta?.changes === 0) {
        return jsonResponse({ error: '记录不存在' }, 404, { [BOOKMARK_HEADER]: bookmark })
      }
      return jsonResponse({ ok: true }, 200, { [BOOKMARK_HEADER]: bookmark })
    }

    // DELETE /api/tx/:id — 删除流水
    if (method === 'DELETE' && id) {
      const { bookmark } = await withDbSession(env.DB, request, 'write', (executor) =>
        executor.prepare('DELETE FROM transactions WHERE id = ?').bind(id).run(),
      )
      const headers = new Headers({ 'Cache-Control': 'no-store' })
      if (bookmark) headers.set(BOOKMARK_HEADER, bookmark)
      return new Response(null, { status: 204, headers })
    }

    return jsonResponse({ error: '不支持的请求方法' }, 405)
  } catch (err) {
    console.error('[api/tx]', err)
    return jsonResponse({ error: '数据库操作失败' }, 500)
  }
}
