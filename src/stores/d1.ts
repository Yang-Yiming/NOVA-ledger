import { todayISO } from '../core/format'
import type { Tx, TxInput } from '../core/types'
import { D1_API_BASE } from '../env'
import { StoreError, type LedgerStore } from './interface'

const TOKEN_CACHE = 'nova-ledger.d1.token'
const BOOKMARK_CACHE = 'nova-ledger.d1.bookmark'
const BOOKMARK_HEADER = 'X-D1-Bookmark'

function decodeTokenExp(token: string): number | null {
  const dot = token.indexOf('.')
  if (dot <= 0) return null
  try {
    const b64url = token.slice(0, dot)
    const pad = '='.repeat((4 - (b64url.length % 4)) % 4)
    const json = atob(b64url.replace(/-/g, '+').replace(/_/g, '/') + pad)
    const parsed = JSON.parse(json) as { exp?: unknown }
    return typeof parsed.exp === 'number' ? parsed.exp : null
  } catch {
    return null
  }
}

async function readErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown }
    if (typeof data?.error === 'string' && data.error.trim()) return data.error
  } catch {
    // 非 JSON 错误体直接用兜底文案
  }
  return fallback
}

/**
 * Cloudflare Pages Functions + D1 存储适配器。
 * 与前端同源部署(/api/auth, /api/tx),数据库凭据完全留在服务端 Pages Secret,
 * 并自动维护 X-D1-Bookmark 以配合 D1 Global Read Replication 保证读写一致性。
 */
export function createD1Store(apiBase = D1_API_BASE): LedgerStore {
  const base = apiBase.replace(/\/+$/, '')

  function getToken(): string {
    const token = localStorage.getItem(TOKEN_CACHE)
    if (!token) throw new StoreError('尚未解锁')
    return token
  }

  function saveBookmark(res: Response): void {
    const bookmark = res.headers.get(BOOKMARK_HEADER)
    if (bookmark) localStorage.setItem(BOOKMARK_CACHE, bookmark)
  }

  async function request(path: string, init: RequestInit = {}): Promise<Response> {
    const token = getToken()
    const headers = new Headers(init.headers)
    headers.set('Authorization', `Bearer ${token}`)
    const bookmark = localStorage.getItem(BOOKMARK_CACHE)
    if (bookmark) headers.set(BOOKMARK_HEADER, bookmark)
    if (init.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json')
    }

    const res = await fetch(`${base}${path}`, { ...init, headers })
    saveBookmark(res)

    if (res.status === 401) {
      throw new StoreError('凭据已失效,请到「更多」页锁定后重新解锁')
    }
    return res
  }

  return {
    kind: 'd1',
    requiresAuth: true,
    async isUnlocked() {
      const token = localStorage.getItem(TOKEN_CACHE)
      if (!token) return false
      const exp = decodeTokenExp(token)
      if (exp !== null && exp <= Math.floor(Date.now() / 1000)) {
        localStorage.removeItem(TOKEN_CACHE)
        return false
      }
      return true
    },
    async authenticate(password) {
      const res = await fetch(`${base}/auth`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      if (!res.ok) {
        throw new StoreError(await readErrorMessage(res, '密码错误'))
      }
      const data = (await res.json()) as { token?: unknown }
      if (typeof data.token !== 'string' || !data.token) {
        throw new StoreError('服务端未返回有效凭据')
      }
      localStorage.setItem(TOKEN_CACHE, data.token)
    },
    lock() {
      localStorage.removeItem(TOKEN_CACHE)
      localStorage.removeItem(BOOKMARK_CACHE)
    },
    async listTx() {
      const res = await request('/tx', { method: 'GET' })
      if (!res.ok) throw new StoreError(await readErrorMessage(res, '读取失败'))
      return (await res.json()) as Tx[]
    },
    async addTx(input: TxInput) {
      const res = await request('/tx', {
        method: 'POST',
        body: JSON.stringify({
          ...input,
          occurredAt: input.occurredAt ?? todayISO(),
          metadata: input.metadata ?? {},
        }),
      })
      if (!res.ok) throw new StoreError(await readErrorMessage(res, '写入失败'))
      return (await res.json()) as Tx
    },
    async updateTx(id, patch) {
      const res = await request(`/tx/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      })
      if (!res.ok) throw new StoreError(await readErrorMessage(res, '更新失败'))
    },
    async deleteTx(id) {
      const res = await request(`/tx/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      })
      if (!res.ok) throw new StoreError(await readErrorMessage(res, '删除失败'))
    },
  }
}
